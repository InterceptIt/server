import { v4 as uuidv4 } from 'uuid';
import { insert, query } from '../../db/clickhouse.js';
import {
  CreatePromptInput,
  UpdatePromptInput,
  CreateVersionInput,
  PromptQuery,
  RenderPromptInput,
  SetVersionLabelInput,
  RollbackInput,
  Prompt,
  PromptVersion,
  PromptWithVersion,
  DiffResult,
  DiffChunk,
  VariableDefinition,
} from '../../domain/prompt.js';
import { logger } from '../../lib/logger.js';
import { toClickHouseDateTime } from '../../lib/datetime.js';

/**
 * Extract macros from prompt content
 * Syntax: {{include:prompt-name}} or {{include:prompt-name:v3}}
 */
function extractMacros(content: string): string[] {
  const macroRegex = /\{\{include:([a-z0-9-]+)(?::[a-z0-9]+)?\}\}/gi;
  const macros: string[] = [];
  let match;
  while ((match = macroRegex.exec(content)) !== null) {
    if (match[1]) {
      macros.push(match[1]);
    }
  }
  return [...new Set(macros)];
}

/**
 * Extract variables from prompt content
 * Syntax: {{variable_name}} or {{variable_name | default:"value"}}
 */
function extractVariables(content: string): string[] {
  // Match {{variable}} but not {{include:...}} or {{#if...}} or {{/if}} or {{#each...}} or {{/each}}
  const varRegex = /\{\{([a-zA-Z_][a-zA-Z0-9_]*(?:\s*\|[^}]+)?)\}\}/g;
  const variables: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = varRegex.exec(content)) !== null) {
    const varName = match[1]?.split('|')[0]?.trim();
    if (varName && !['include', 'if', 'else', 'each', 'unless'].some(kw => content.substring((match as RegExpExecArray).index - 1, (match as RegExpExecArray).index + 3).includes('#'))) {
      variables.push(varName);
    }
  }
  return [...new Set(variables)];
}

/**
 * Simple diff algorithm for comparing prompt versions
 * Returns character-level diff chunks
 */
function computeDiff(oldText: string, newText: string): DiffChunk[] {
  const chunks: DiffChunk[] = [];
  
  // Simple line-based diff for now
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');
  
  let i = 0;
  let j = 0;
  
  while (i < oldLines.length || j < newLines.length) {
    if (i >= oldLines.length) {
      // Remaining new lines are insertions
      chunks.push({ type: 'insert', value: newLines[j]! + '\n' });
      j++;
    } else if (j >= newLines.length) {
      // Remaining old lines are deletions
      chunks.push({ type: 'delete', value: oldLines[i]! + '\n' });
      i++;
    } else if (oldLines[i] === newLines[j]) {
      // Lines are equal
      chunks.push({ type: 'equal', value: oldLines[i]! + '\n' });
      i++;
      j++;
    } else {
      // Lines differ - look ahead to find matching line
      let foundInNew = newLines.slice(j + 1, j + 5).indexOf(oldLines[i]!);
      let foundInOld = oldLines.slice(i + 1, i + 5).indexOf(newLines[j]!);
      
      if (foundInNew !== -1 && (foundInOld === -1 || foundInNew <= foundInOld)) {
        // Insert lines until we find the match
        for (let k = 0; k <= foundInNew; k++) {
          chunks.push({ type: 'insert', value: newLines[j]! + '\n' });
          j++;
        }
      } else if (foundInOld !== -1) {
        // Delete lines until we find the match
        for (let k = 0; k <= foundInOld; k++) {
          chunks.push({ type: 'delete', value: oldLines[i]! + '\n' });
          i++;
        }
      } else {
        // No match found, treat as delete + insert
        chunks.push({ type: 'delete', value: oldLines[i]! + '\n' });
        chunks.push({ type: 'insert', value: newLines[j]! + '\n' });
        i++;
        j++;
      }
    }
  }
  
  // Merge consecutive chunks of the same type
  const merged: DiffChunk[] = [];
  for (const chunk of chunks) {
    const last = merged[merged.length - 1];
    if (last && last.type === chunk.type) {
      last.value += chunk.value;
    } else {
      merged.push({ ...chunk });
    }
  }
  
  return merged;
}

/**
 * Prompt Service - handles prompt CRUD operations and versioning
 */
export class PromptService {
  private projectId: string;
  private userId: string;

  constructor(projectId: string, userId: string = 'system') {
    this.projectId = projectId;
    this.userId = userId;
  }

  /**
   * Create a new prompt with initial version
   */
  async create(input: CreatePromptInput): Promise<PromptWithVersion> {
    const now = new Date();
    const promptId = uuidv4();
    const versionId = uuidv4();
    const macros = extractMacros(input.content);

    // Create the prompt
    const prompt: Record<string, unknown> = {
      prompt_id: promptId,
      project_id: this.projectId,
      folder_id: input.folder_id ?? null,
      name: input.name,
      display_name: input.display_name,
      description: input.description ?? null,
      current_version: 1,
      production_version: null,
      staging_version: null,
      expected_model: input.expected_model ?? null,
      expected_tokens: input.expected_tokens ?? null,
      tags: input.tags ?? [],
      is_archived: false,
      created_by: this.userId,
      created_at: toClickHouseDateTime(now),
      updated_at: toClickHouseDateTime(now),
    };

    // Create the first version
    const version: Record<string, unknown> = {
      version_id: versionId,
      prompt_id: promptId,
      project_id: this.projectId,
      version: 1,
      branch: 'main',
      content: input.content,
      compiled_content: null,
      commit_message: input.commit_message ?? 'Initial version',
      variables: JSON.stringify(input.variables ?? []),
      macros: macros,
      metadata: JSON.stringify({}),
      label: null,
      created_by: this.userId,
      created_at: toClickHouseDateTime(now),
    };

    await insert('prompts', [prompt]);
    await insert('prompt_versions', [version]);

    logger.debug({ promptId, name: input.name }, 'Prompt created');

    return {
      ...this.mapToPrompt(prompt),
      content: input.content,
      variables: input.variables ?? [],
      macros,
    };
  }

  /**
   * Get prompt by ID with current version
   */
  async getById(promptId: string): Promise<PromptWithVersion | null> {
    const sql = `
      SELECT p.*, pv.content, pv.variables, pv.macros, pv.commit_message as version_commit_message
      FROM prompts AS p FINAL
      LEFT JOIN prompt_versions pv ON p.prompt_id = pv.prompt_id AND p.current_version = pv.version
      WHERE p.prompt_id = {prompt_id:UUID} AND p.project_id = {project_id:UUID}
      ORDER BY p.updated_at DESC
      LIMIT 1
    `;

    const results = await query<Record<string, unknown>>(sql, {
      prompt_id: promptId,
      project_id: this.projectId,
    });

    if (results.length === 0) return null;
    return this.mapToPromptWithVersion(results[0]!);
  }

  /**
   * Get prompt by name with current version
   */
  async getByName(name: string): Promise<PromptWithVersion | null> {
    const sql = `
      SELECT p.*, pv.content, pv.variables, pv.macros
      FROM prompts AS p FINAL
      LEFT JOIN prompt_versions pv ON p.prompt_id = pv.prompt_id AND p.current_version = pv.version
      WHERE p.name = {name:String} AND p.project_id = {project_id:UUID}
      ORDER BY p.updated_at DESC
      LIMIT 1
    `;

    const results = await query<Record<string, unknown>>(sql, {
      name,
      project_id: this.projectId,
    });

    if (results.length === 0) return null;
    return this.mapToPromptWithVersion(results[0]!);
  }

  /**
   * List prompts with filters
   */
  async list(queryParams: PromptQuery): Promise<{ prompts: Prompt[]; total: number }> {
    const conditions: string[] = ['project_id = {project_id:UUID}'];
    const params: Record<string, unknown> = { project_id: this.projectId };

    // Archived filter
    conditions.push('is_archived = {is_archived:Bool}');
    params['is_archived'] = queryParams.is_archived;

    // Folder filter
    if (queryParams.folder_id) {
      conditions.push('folder_id = {folder_id:UUID}');
      params['folder_id'] = queryParams.folder_id;
    }

    // Search filter (name, display_name, description)
    if (queryParams.search) {
      conditions.push('(name ILIKE {search:String} OR display_name ILIKE {search:String} OR description ILIKE {search:String})');
      params['search'] = `%${queryParams.search}%`;
    }

    // Tags filter
    if (queryParams.tags && queryParams.tags.length > 0) {
      conditions.push('hasAny(tags, {tags:Array(String)})');
      params['tags'] = queryParams.tags;
    }

    const whereClause = conditions.join(' AND ');
    const orderBy = `${queryParams.sort} ${queryParams.order.toUpperCase()}`;

    // Get total count
    const countSql = `SELECT count() as total FROM prompts FINAL WHERE ${whereClause}`;
    const countResult = await query<{ total: number }>(countSql, params);
    const total = countResult[0]?.total ?? 0;

    // Get paginated results
    const dataSql = `
      SELECT *
      FROM prompts
      FINAL
      WHERE ${whereClause}
      ORDER BY ${orderBy}
      LIMIT {limit:UInt32}
      OFFSET {offset:UInt32}
    `;

    params['limit'] = queryParams.limit;
    params['offset'] = queryParams.offset;

    const results = await query<Record<string, unknown>>(dataSql, params);
    const prompts = results.map((r) => this.mapToPrompt(r));

    return { prompts, total };
  }

  /**
   * Update prompt metadata (not content - that creates a new version)
   * Uses INSERT for ReplacingMergeTree - newer row replaces older
   */
  async update(promptId: string, input: UpdatePromptInput): Promise<void> {
    // Get current prompt data
    const current = await this.getById(promptId);
    if (!current) {
      throw new Error(`Prompt ${promptId} not found`);
    }

    const now = new Date();
    
    // Build updated prompt with merged values
    const updatedPrompt: Record<string, unknown> = {
      prompt_id: current.prompt_id,
      project_id: current.project_id,
      folder_id: input.folder_id !== undefined ? input.folder_id : current.folder_id,
      name: current.name,
      display_name: input.display_name ?? current.display_name,
      description: input.description !== undefined ? input.description : current.description,
      current_version: current.current_version,
      production_version: current.production_version,
      staging_version: current.staging_version,
      expected_model: input.expected_model !== undefined ? input.expected_model : current.expected_model,
      expected_tokens: input.expected_tokens !== undefined ? input.expected_tokens : current.expected_tokens,
      tags: input.tags ?? current.tags,
      is_archived: input.is_archived ?? current.is_archived,
      created_by: current.created_by,
      created_at: toClickHouseDateTime(current.created_at),
      updated_at: toClickHouseDateTime(now),
    };

    await insert('prompts', [updatedPrompt]);
    logger.debug({ promptId }, 'Prompt updated');
  }

  /**
   * Archive a prompt (soft delete)
   */
  async archive(promptId: string): Promise<void> {
    await this.update(promptId, { is_archived: true });
    logger.debug({ promptId }, 'Prompt archived');
  }

  /**
   * Create a new version of a prompt
   */
  async createVersion(promptId: string, input: CreateVersionInput): Promise<PromptVersion> {
    // Get current prompt to determine next version number
    const prompt = await this.getById(promptId);
    if (!prompt) {
      throw new Error(`Prompt ${promptId} not found`);
    }

    const now = new Date();
    const versionId = uuidv4();
    const nextVersion = prompt.current_version + 1;
    const macros = extractMacros(input.content);

    // Create the new version
    const version: Record<string, unknown> = {
      version_id: versionId,
      prompt_id: promptId,
      project_id: this.projectId,
      version: nextVersion,
      branch: input.branch ?? 'main',
      content: input.content,
      compiled_content: null,
      commit_message: input.commit_message ?? null,
      variables: JSON.stringify(input.variables ?? []),
      macros: macros,
      metadata: JSON.stringify({}),
      label: input.label ?? null,
      created_by: this.userId,
      created_at: toClickHouseDateTime(now),
    };

    await insert('prompt_versions', [version]);

    // Update prompt's current version by inserting a new row (ReplacingMergeTree)
    const updatedPrompt: Record<string, unknown> = {
      prompt_id: prompt.prompt_id,
      project_id: prompt.project_id,
      folder_id: prompt.folder_id,
      name: prompt.name,
      display_name: prompt.display_name,
      description: prompt.description,
      current_version: nextVersion,
      production_version: prompt.production_version,
      staging_version: prompt.staging_version,
      expected_model: prompt.expected_model,
      expected_tokens: prompt.expected_tokens,
      tags: prompt.tags,
      is_archived: prompt.is_archived,
      created_by: prompt.created_by,
      created_at: toClickHouseDateTime(prompt.created_at),
      updated_at: toClickHouseDateTime(now),
    };

    await insert('prompts', [updatedPrompt]);

    logger.debug({ promptId, version: nextVersion }, 'Prompt version created');

    return this.mapToVersion(version);
  }

  /**
   * Get a specific version of a prompt
   */
  async getVersion(promptId: string, version: number): Promise<PromptVersion | null> {
    const sql = `
      SELECT *
      FROM prompt_versions
      WHERE prompt_id = {prompt_id:UUID} AND version = {version:UInt32}
      LIMIT 1
    `;

    const results = await query<Record<string, unknown>>(sql, {
      prompt_id: promptId,
      version,
    });

    if (results.length === 0) return null;
    return this.mapToVersion(results[0]!);
  }

  /**
   * List all versions of a prompt
   */
  async listVersions(promptId: string): Promise<PromptVersion[]> {
    const sql = `
      SELECT *
      FROM prompt_versions
      WHERE prompt_id = {prompt_id:UUID}
      ORDER BY version DESC
    `;

    const results = await query<Record<string, unknown>>(sql, {
      prompt_id: promptId,
    });

    return results.map((r) => this.mapToVersion(r));
  }

  /**
   * Compare two versions of a prompt (diff)
   */
  async diffVersions(promptId: string, v1: number, v2: number): Promise<DiffResult> {
    const [version1, version2] = await Promise.all([
      this.getVersion(promptId, v1),
      this.getVersion(promptId, v2),
    ]);

    if (!version1) {
      throw new Error(`Version ${v1} not found for prompt ${promptId}`);
    }
    if (!version2) {
      throw new Error(`Version ${v2} not found for prompt ${promptId}`);
    }

    const diff = computeDiff(version1.content, version2.content);

    // Calculate change statistics
    let linesAdded = 0;
    let linesRemoved = 0;
    let charsAdded = 0;
    let charsRemoved = 0;

    for (const chunk of diff) {
      const lines = chunk.value.split('\n').length - 1;
      const chars = chunk.value.length;

      if (chunk.type === 'insert') {
        linesAdded += lines;
        charsAdded += chars;
      } else if (chunk.type === 'delete') {
        linesRemoved += lines;
        charsRemoved += chars;
      }
    }

    return {
      prompt_id: promptId,
      from_version: v1,
      to_version: v2,
      from_content: version1.content,
      to_content: version2.content,
      diff,
      changes: {
        lines_added: linesAdded,
        lines_removed: linesRemoved,
        characters_added: charsAdded,
        characters_removed: charsRemoved,
      },
    };
  }

  /**
   * Set a label on a version
   */
  async setVersionLabel(promptId: string, version: number, input: SetVersionLabelInput): Promise<void> {
    const sql = `
      ALTER TABLE prompt_versions
      UPDATE label = {label:Nullable(String)}
      WHERE prompt_id = {prompt_id:UUID} AND version = {version:UInt32}
    `;

    await query(sql, {
      prompt_id: promptId,
      version,
      label: input.label,
    });

    logger.debug({ promptId, version, label: input.label }, 'Version label set');
  }

  /**
   * Rollback to a previous version (creates a new version with the old content)
   */
  async rollback(promptId: string, input: RollbackInput): Promise<PromptVersion> {
    const targetVersion = await this.getVersion(promptId, input.target_version);
    if (!targetVersion) {
      throw new Error(`Version ${input.target_version} not found for prompt ${promptId}`);
    }

    // Create a new version with the old content
    const newVersion = await this.createVersion(promptId, {
      content: targetVersion.content,
      commit_message: input.commit_message ?? `Rollback to v${input.target_version}`,
      variables: targetVersion.variables,
      branch: targetVersion.branch,
    });

    logger.info({ promptId, fromVersion: input.target_version, toVersion: newVersion.version }, 'Prompt rolled back');

    return newVersion;
  }

  /**
   * Render a prompt with variable substitution
   */
  async render(promptId: string, input: RenderPromptInput): Promise<string> {
    let version: PromptVersion | null;
    
    if (input.version) {
      version = await this.getVersion(promptId, input.version);
    } else {
      const prompt = await this.getById(promptId);
      if (!prompt) {
        throw new Error(`Prompt ${promptId} not found`);
      }
      version = await this.getVersion(promptId, prompt.current_version);
    }

    if (!version) {
      throw new Error(`Version not found for prompt ${promptId}`);
    }

    let content = version.content;

    // Substitute variables
    for (const [key, value] of Object.entries(input.variables)) {
      const regex = new RegExp(`\\{\\{${key}(?:\\s*\\|[^}]+)?\\}\\}`, 'g');
      content = content.replace(regex, String(value));
    }

    // Apply defaults for missing variables
    for (const varDef of version.variables) {
      if (varDef.default !== undefined && !(varDef.name in input.variables)) {
        const regex = new RegExp(`\\{\\{${varDef.name}(?:\\s*\\|[^}]+)?\\}\\}`, 'g');
        content = content.replace(regex, String(varDef.default));
      }
    }

    // TODO: Expand macros if expand_macros is true (Phase 2, Sprint 3-4)

    return content;
  }

  /**
   * Get variable definitions for a prompt
   */
  async getVariables(promptId: string, version?: number): Promise<VariableDefinition[]> {
    let promptVersion: PromptVersion | null;
    
    if (version) {
      promptVersion = await this.getVersion(promptId, version);
    } else {
      const prompt = await this.getById(promptId);
      if (!prompt) {
        throw new Error(`Prompt ${promptId} not found`);
      }
      promptVersion = await this.getVersion(promptId, prompt.current_version);
    }

    if (!promptVersion) {
      throw new Error(`Version not found for prompt ${promptId}`);
    }

    return promptVersion.variables;
  }

  /**
   * Get macro dependencies for a prompt
   */
  async getDependencies(promptId: string): Promise<{ name: string; prompt_id: string | null }[]> {
    const prompt = await this.getById(promptId);
    if (!prompt) {
      throw new Error(`Prompt ${promptId} not found`);
    }

    // Get the prompt IDs for each macro name
    const dependencies: { name: string; prompt_id: string | null }[] = [];
    
    for (const macroName of prompt.macros) {
      const macroPrompt = await this.getByName(macroName);
      dependencies.push({
        name: macroName,
        prompt_id: macroPrompt?.prompt_id ?? null,
      });
    }

    return dependencies;
  }

  /**
   * Map database row to Prompt object
   */
  private mapToPrompt(row: Record<string, unknown>): Prompt {
    return {
      prompt_id: String(row['prompt_id']),
      project_id: String(row['project_id']),
      folder_id: row['folder_id'] ? String(row['folder_id']) : null,
      name: String(row['name']),
      display_name: String(row['display_name']),
      description: row['description'] ? String(row['description']) : null,
      current_version: Number(row['current_version']),
      production_version: row['production_version'] ? Number(row['production_version']) : null,
      staging_version: row['staging_version'] ? Number(row['staging_version']) : null,
      expected_model: row['expected_model'] ? String(row['expected_model']) : null,
      expected_tokens: row['expected_tokens'] ? Number(row['expected_tokens']) : null,
      tags: Array.isArray(row['tags']) ? row['tags'] as string[] : [],
      is_archived: Boolean(row['is_archived']),
      created_by: String(row['created_by']),
      created_at: new Date(String(row['created_at'])),
      updated_at: new Date(String(row['updated_at'])),
    };
  }

  /**
   * Map database row to PromptWithVersion object
   */
  private mapToPromptWithVersion(row: Record<string, unknown>): PromptWithVersion {
    const prompt = this.mapToPrompt(row);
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

    return {
      ...prompt,
      content: row['content'] ? String(row['content']) : '',
      variables,
      macros: Array.isArray(row['macros']) ? row['macros'] as string[] : [],
    };
  }

  /**
   * Map database row to PromptVersion object
   */
  private mapToVersion(row: Record<string, unknown>): PromptVersion {
    let variables: VariableDefinition[] = [];
    let metadata: Record<string, unknown> = {};

    if (row['variables']) {
      try {
        variables = typeof row['variables'] === 'string' 
          ? JSON.parse(row['variables']) 
          : row['variables'] as VariableDefinition[];
      } catch {
        variables = [];
      }
    }

    if (row['metadata']) {
      try {
        metadata = typeof row['metadata'] === 'string' 
          ? JSON.parse(row['metadata']) 
          : row['metadata'] as Record<string, unknown>;
      } catch {
        metadata = {};
      }
    }

    return {
      version_id: String(row['version_id']),
      prompt_id: String(row['prompt_id']),
      project_id: String(row['project_id']),
      version: Number(row['version']),
      branch: String(row['branch']),
      content: String(row['content']),
      compiled_content: row['compiled_content'] ? String(row['compiled_content']) : null,
      commit_message: row['commit_message'] ? String(row['commit_message']) : null,
      variables,
      macros: Array.isArray(row['macros']) ? row['macros'] as string[] : [],
      metadata,
      label: row['label'] ? String(row['label']) : null,
      created_by: String(row['created_by']),
      created_at: new Date(String(row['created_at'])),
    };
  }
}

