import { query } from '../../db/clickhouse.js';
import { logger } from '../../lib/logger.js';
import { VariableDefinition } from '../../domain/prompt.js';

/**
 * Error thrown when macro resolution fails
 */
export class MacroResolutionError extends Error {
  constructor(
    message: string,
    public macroName: string,
    public cause?: Error
  ) {
    super(message);
    this.name = 'MacroResolutionError';
  }
}

/**
 * Error thrown when circular dependency is detected
 */
export class CircularDependencyError extends Error {
  public path: string[];
  
  constructor(path: string[]) {
    super(`Circular dependency detected: ${path.join(' → ')}`);
    this.name = 'CircularDependencyError';
    this.path = path;
  }
}

/**
 * Parsed macro reference
 */
interface MacroReference {
  fullMatch: string;
  name: string;
  version?: number;
  environment?: string;
}

/**
 * Resolved prompt data
 */
interface ResolvedPrompt {
  promptId: string;
  name: string;
  version: number;
  content: string;
  variables: VariableDefinition[];
  macros: string[];
}

/**
 * Cache entry for resolved prompts
 */
interface CacheEntry {
  prompt: ResolvedPrompt;
  timestamp: number;
}

/**
 * MacroResolver - Recursively resolves nested prompt macros
 * 
 * Macro syntax:
 * - {{include:prompt-name}} - Latest version
 * - {{include:prompt-name:v3}} - Specific version
 * - {{include:prompt-name:production}} - Environment version
 */
export class MacroResolver {
  private projectId: string;
  private cache: Map<string, CacheEntry> = new Map();
  private cacheTTL: number = 5 * 60 * 1000; // 5 minutes
  private maxDepth: number = 10; // Maximum nesting depth

  constructor(projectId: string, options?: { cacheTTL?: number; maxDepth?: number }) {
    this.projectId = projectId;
    if (options?.cacheTTL) this.cacheTTL = options.cacheTTL;
    if (options?.maxDepth) this.maxDepth = options.maxDepth;
  }

  /**
   * Parse macro references from content
   * Supports: {{include:name}}, {{include:name:v3}}, {{include:name:production}}
   */
  parseMacros(content: string): MacroReference[] {
    const macroRegex = /\{\{include:([a-z0-9-]+)(?::([a-z0-9]+))?\}\}/gi;
    const macros: MacroReference[] = [];
    let match: RegExpExecArray | null;

    while ((match = macroRegex.exec(content)) !== null) {
      const name = match[1]!;
      const modifier = match[2];

      let version: number | undefined;
      let environment: string | undefined;

      if (modifier) {
        if (modifier.startsWith('v') && /^\d+$/.test(modifier.slice(1))) {
          version = parseInt(modifier.slice(1), 10);
        } else if (['production', 'staging', 'development'].includes(modifier)) {
          environment = modifier;
        }
      }

      const macroRef: MacroReference = {
        fullMatch: match[0],
        name,
      };
      if (version !== undefined) macroRef.version = version;
      if (environment !== undefined) macroRef.environment = environment;
      macros.push(macroRef);
    }

    return macros;
  }

  /**
   * Resolve all macros in content recursively
   */
  async resolve(content: string, variables: Record<string, unknown> = {}): Promise<string> {
    return this.resolveRecursive(content, variables, [], 0);
  }

  /**
   * Internal recursive resolution
   */
  private async resolveRecursive(
    content: string,
    variables: Record<string, unknown>,
    visitedPath: string[],
    depth: number
  ): Promise<string> {
    // Check depth limit
    if (depth > this.maxDepth) {
      throw new MacroResolutionError(
        `Maximum macro nesting depth (${this.maxDepth}) exceeded`,
        visitedPath[visitedPath.length - 1] || 'unknown'
      );
    }

    // Parse macros in current content
    const macros = this.parseMacros(content);
    
    if (macros.length === 0) {
      return content;
    }

    let resolved = content;

    for (const macro of macros) {
      // Check for circular dependency
      if (visitedPath.includes(macro.name)) {
        throw new CircularDependencyError([...visitedPath, macro.name]);
      }

      // Fetch the macro prompt
      const prompt = await this.fetchPrompt(macro.name, macro.version, macro.environment);
      
      if (!prompt) {
        throw new MacroResolutionError(
          `Macro prompt "${macro.name}" not found`,
          macro.name
        );
      }

      // Recursively resolve nested macros in the fetched prompt
      const resolvedMacroContent = await this.resolveRecursive(
        prompt.content,
        variables,
        [...visitedPath, macro.name],
        depth + 1
      );

      // Replace the macro with resolved content
      resolved = resolved.replace(macro.fullMatch, resolvedMacroContent);
    }

    return resolved;
  }

  /**
   * Fetch a prompt by name, optionally with version or environment
   */
  private async fetchPrompt(
    name: string,
    version?: number,
    environment?: string
  ): Promise<ResolvedPrompt | null> {
    // Build cache key
    const cacheKey = `${this.projectId}:${name}:${version ?? environment ?? 'latest'}`;
    
    // Check cache
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < this.cacheTTL) {
      return cached.prompt;
    }

    // Determine which version to fetch
    let targetVersion: number | undefined = version;

    if (!targetVersion && environment) {
      // Fetch environment-specific version
      const envSql = `
        SELECT 
          CASE 
            WHEN {env:String} = 'production' THEN production_version
            WHEN {env:String} = 'staging' THEN staging_version
            ELSE current_version
          END as target_version
        FROM prompts AS p FINAL
        WHERE p.name = {name:String} AND p.project_id = {project_id:UUID}
        LIMIT 1
      `;

      const envResult = await query<{ target_version: number | null }>(envSql, {
        name,
        project_id: this.projectId,
        env: environment,
      });

      if (envResult.length > 0 && envResult[0]!.target_version) {
        targetVersion = envResult[0]!.target_version;
      }
    }

    // Fetch the prompt with version
    const sql = targetVersion
      ? `
        SELECT p.prompt_id, p.name, pv.version, pv.content, pv.variables, pv.macros
        FROM prompts AS p FINAL
        JOIN prompt_versions pv ON p.prompt_id = pv.prompt_id AND pv.version = {version:UInt32}
        WHERE p.name = {name:String} AND p.project_id = {project_id:UUID}
        LIMIT 1
      `
      : `
        SELECT p.prompt_id, p.name, p.current_version as version, pv.content, pv.variables, pv.macros
        FROM prompts AS p FINAL
        JOIN prompt_versions pv ON p.prompt_id = pv.prompt_id AND p.current_version = pv.version
        WHERE p.name = {name:String} AND p.project_id = {project_id:UUID}
        LIMIT 1
      `;

    const params: Record<string, unknown> = {
      name,
      project_id: this.projectId,
    };
    if (targetVersion) {
      params['version'] = targetVersion;
    }

    const results = await query<Record<string, unknown>>(sql, params);

    if (results.length === 0) {
      return null;
    }

    const row = results[0]!;
    let variables: VariableDefinition[] = [];
    
    if (row['variables']) {
      try {
        variables = typeof row['variables'] === 'string'
          ? JSON.parse(row['variables'])
          : row['variables'] as VariableDefinition[];
      } catch {
        variables = [];
      }
    }

    const prompt: ResolvedPrompt = {
      promptId: String(row['prompt_id']),
      name: String(row['name']),
      version: Number(row['version']),
      content: String(row['content']),
      variables,
      macros: Array.isArray(row['macros']) ? row['macros'] as string[] : [],
    };

    // Cache the result
    this.cache.set(cacheKey, { prompt, timestamp: Date.now() });

    return prompt;
  }

  /**
   * Build dependency graph for a prompt
   */
  async buildDependencyGraph(promptName: string): Promise<DependencyNode> {
    return this.buildGraphRecursive(promptName, [], 0);
  }

  private async buildGraphRecursive(
    name: string,
    visitedPath: string[],
    depth: number
  ): Promise<DependencyNode> {
    if (visitedPath.includes(name)) {
      return {
        name,
        version: null,
        found: false,
        circular: true,
        dependencies: [],
      };
    }

    if (depth > this.maxDepth) {
      return {
        name,
        version: null,
        found: false,
        circular: false,
        dependencies: [],
        error: 'Max depth exceeded',
      };
    }

    const prompt = await this.fetchPrompt(name);

    if (!prompt) {
      return {
        name,
        version: null,
        found: false,
        circular: false,
        dependencies: [],
      };
    }

    const macros = this.parseMacros(prompt.content);
    const dependencies: DependencyNode[] = [];

    for (const macro of macros) {
      const child = await this.buildGraphRecursive(
        macro.name,
        [...visitedPath, name],
        depth + 1
      );
      dependencies.push(child);
    }

    return {
      name,
      version: prompt.version,
      found: true,
      circular: false,
      dependencies,
    };
  }

  /**
   * Validate that all macros can be resolved (no missing or circular deps)
   */
  async validate(content: string): Promise<ValidationResult> {
    const issues: ValidationIssue[] = [];
    const macros = this.parseMacros(content);

    for (const macro of macros) {
      try {
        const graph = await this.buildDependencyGraph(macro.name);
        this.collectIssues(graph, issues);
      } catch (err) {
        if (err instanceof CircularDependencyError) {
          issues.push({
            type: 'circular_dependency',
            macro: macro.name,
            message: err.message,
            path: err.path,
          });
        } else {
          issues.push({
            type: 'error',
            macro: macro.name,
            message: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    return {
      valid: issues.length === 0,
      issues,
    };
  }

  private collectIssues(node: DependencyNode, issues: ValidationIssue[]): void {
    if (!node.found && !node.circular) {
      issues.push({
        type: 'not_found',
        macro: node.name,
        message: `Macro prompt "${node.name}" not found`,
      });
    }

    if (node.circular) {
      issues.push({
        type: 'circular_dependency',
        macro: node.name,
        message: `Circular dependency detected for "${node.name}"`,
      });
    }

    if (node.error) {
      issues.push({
        type: 'error',
        macro: node.name,
        message: node.error,
      });
    }

    for (const dep of node.dependencies) {
      this.collectIssues(dep, issues);
    }
  }

  /**
   * Clear the cache
   */
  clearCache(): void {
    this.cache.clear();
    logger.debug({ projectId: this.projectId }, 'Macro cache cleared');
  }

  /**
   * Get cache statistics
   */
  getCacheStats(): { size: number; hits: number; misses: number } {
    return {
      size: this.cache.size,
      hits: 0, // Would need to track this separately
      misses: 0,
    };
  }
}

/**
 * Dependency graph node
 */
export interface DependencyNode {
  name: string;
  version: number | null;
  found: boolean;
  circular: boolean;
  dependencies: DependencyNode[];
  error?: string;
}

/**
 * Validation result
 */
export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

/**
 * Validation issue
 */
export interface ValidationIssue {
  type: 'not_found' | 'circular_dependency' | 'error';
  macro: string;
  message: string;
  path?: string[];
}

