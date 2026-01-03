import { VariableDefinition } from '../../domain/prompt.js';

/**
 * Built-in transformation functions for variables
 */
type TransformFunction = (value: unknown, ...args: string[]) => unknown;

const TRANSFORMS: Record<string, TransformFunction> = {
  // String transformations
  uppercase: (value) => String(value).toUpperCase(),
  lowercase: (value) => String(value).toLowerCase(),
  capitalize: (value) => {
    const str = String(value);
    return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
  },
  titlecase: (value) => {
    return String(value)
      .split(' ')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
  },
  trim: (value) => String(value).trim(),
  
  // Truncation
  truncate: (value, length, suffix = '...') => {
    const str = String(value);
    const len = parseInt(length, 10) || 100;
    if (str.length <= len) return str;
    return str.slice(0, len - suffix.length) + suffix;
  },
  
  // Escaping
  escape_html: (value) => {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  },
  escape_json: (value) => {
    return JSON.stringify(value);
  },
  
  // Formatting
  json: (value, indent) => {
    const spaces = parseInt(indent, 10) || 2;
    return JSON.stringify(value, null, spaces);
  },
  join: (value, separator = ', ') => {
    if (Array.isArray(value)) {
      return value.join(separator);
    }
    return String(value);
  },
  
  // Default value
  default: (value, defaultValue) => {
    if (value === null || value === undefined || value === '') {
      return defaultValue;
    }
    return value;
  },
  
  // Number formatting
  number: (value, decimals = '0') => {
    const num = Number(value);
    if (isNaN(num)) return value;
    return num.toFixed(parseInt(decimals, 10));
  },
  currency: (value, currency = 'USD', locale = 'en-US') => {
    const num = Number(value);
    if (isNaN(num)) return value;
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(num);
  },
  
  // Date formatting
  date: (value, format = 'iso') => {
    const date = new Date(value as string | number | Date);
    if (isNaN(date.getTime())) return value;
    
    switch (format) {
      case 'iso':
        return date.toISOString();
      case 'date':
        return date.toLocaleDateString();
      case 'time':
        return date.toLocaleTimeString();
      case 'datetime':
        return date.toLocaleString();
      default:
        return date.toISOString();
    }
  },
  
  // Length/count
  length: (value) => {
    if (Array.isArray(value)) return value.length;
    if (typeof value === 'string') return value.length;
    if (typeof value === 'object' && value !== null) return Object.keys(value).length;
    return 0;
  },
  
  // Boolean
  yesno: (value, yes = 'Yes', no = 'No') => {
    return value ? yes : no;
  },
  
  // Array operations
  first: (value) => {
    if (Array.isArray(value)) return value[0];
    return value;
  },
  last: (value) => {
    if (Array.isArray(value)) return value[value.length - 1];
    return value;
  },
  reverse: (value) => {
    if (Array.isArray(value)) return [...value].reverse();
    if (typeof value === 'string') return value.split('').reverse().join('');
    return value;
  },
  sort: (value) => {
    if (Array.isArray(value)) return [...value].sort();
    return value;
  },
  unique: (value) => {
    if (Array.isArray(value)) return [...new Set(value)];
    return value;
  },
  slice: (value, start, end) => {
    const s = parseInt(start, 10) || 0;
    const e = end ? parseInt(end, 10) : undefined;
    if (Array.isArray(value)) return value.slice(s, e);
    if (typeof value === 'string') return value.slice(s, e);
    return value;
  },
};

/**
 * Parse transformation pipeline from variable reference
 * Syntax: {{variable | transform1 | transform2:arg1:arg2}}
 */
interface ParsedTransform {
  name: string;
  args: string[];
}

function parseTransforms(transformString: string): ParsedTransform[] {
  const parts = transformString.split('|').map(p => p.trim()).filter(Boolean);
  return parts.map(part => {
    const [name, ...args] = part.split(':').map(s => s.trim());
    return { name: name!, args };
  });
}

/**
 * VariableTransformer - Handles variable substitution with transformations
 */
export class VariableTransformer {
  private customTransforms: Map<string, TransformFunction> = new Map();

  /**
   * Register a custom transformation function
   */
  registerTransform(name: string, fn: TransformFunction): void {
    this.customTransforms.set(name, fn);
  }

  /**
   * Get a transform function by name
   */
  private getTransform(name: string): TransformFunction | undefined {
    return this.customTransforms.get(name) || TRANSFORMS[name];
  }

  /**
   * Apply transformations to a value
   */
  applyTransforms(value: unknown, transforms: ParsedTransform[]): unknown {
    let result = value;
    
    for (const transform of transforms) {
      const fn = this.getTransform(transform.name);
      if (fn) {
        result = fn(result, ...transform.args);
      }
    }
    
    return result;
  }

  /**
   * Render content with variable substitution and transformations
   */
  render(
    content: string,
    variables: Record<string, unknown>,
    definitions: VariableDefinition[] = []
  ): RenderResult {
    const errors: RenderError[] = [];
    const defMap = new Map(definitions.map(d => [d.name, d]));

    // Match variables with optional transforms: {{name | transform}}
    const varRegex = /\{\{([a-zA-Z_][a-zA-Z0-9_]*)(\s*\|[^}]+)?\}\}/g;
    
    let rendered = content.replace(varRegex, (match, varName, transformPart) => {
      const def = defMap.get(varName);
      let value = variables[varName];

      // Check if required but missing
      if (value === undefined || value === null) {
        if (def?.required) {
          errors.push({
            variable: varName,
            message: `Required variable "${varName}" is missing`,
          });
          return match; // Keep original placeholder
        }
        
        // Apply default value
        if (def?.default !== undefined) {
          value = def.default;
        } else {
          return match; // Keep original placeholder
        }
      }

      // Validate type
      if (def) {
        const typeError = this.validateType(value, def);
        if (typeError) {
          errors.push({
            variable: varName,
            message: typeError,
          });
        }
      }

      // Apply transforms if present
      if (transformPart) {
        const transforms = parseTransforms(transformPart);
        value = this.applyTransforms(value, transforms);
      }

      // Convert to string
      if (typeof value === 'object' && value !== null) {
        return JSON.stringify(value);
      }
      return String(value);
    });

    return {
      content: rendered,
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Validate a value against a variable definition
   */
  private validateType(value: unknown, def: VariableDefinition): string | null {
    switch (def.type) {
      case 'string':
        if (typeof value !== 'string') {
          return `Expected string for "${def.name}", got ${typeof value}`;
        }
        if (def.min_length !== undefined && value.length < def.min_length) {
          return `"${def.name}" must be at least ${def.min_length} characters`;
        }
        if (def.max_length !== undefined && value.length > def.max_length) {
          return `"${def.name}" must be at most ${def.max_length} characters`;
        }
        if (def.pattern) {
          const regex = new RegExp(def.pattern);
          if (!regex.test(value)) {
            return `"${def.name}" does not match pattern ${def.pattern}`;
          }
        }
        break;
        
      case 'number':
        if (typeof value !== 'number') {
          return `Expected number for "${def.name}", got ${typeof value}`;
        }
        if (def.min !== undefined && value < def.min) {
          return `"${def.name}" must be at least ${def.min}`;
        }
        if (def.max !== undefined && value > def.max) {
          return `"${def.name}" must be at most ${def.max}`;
        }
        break;
        
      case 'boolean':
        if (typeof value !== 'boolean') {
          return `Expected boolean for "${def.name}", got ${typeof value}`;
        }
        break;
        
      case 'array':
        if (!Array.isArray(value)) {
          return `Expected array for "${def.name}", got ${typeof value}`;
        }
        break;
        
      case 'object':
        if (typeof value !== 'object' || value === null || Array.isArray(value)) {
          return `Expected object for "${def.name}", got ${typeof value}`;
        }
        break;
        
      case 'enum':
        if (def.enum_values && !def.enum_values.includes(String(value))) {
          return `"${def.name}" must be one of: ${def.enum_values.join(', ')}`;
        }
        break;
    }

    return null;
  }

  /**
   * Extract all variable names from content
   */
  extractVariables(content: string): string[] {
    const varRegex = /\{\{([a-zA-Z_][a-zA-Z0-9_]*)(?:\s*\|[^}]+)?\}\}/g;
    const variables: string[] = [];
    let match: RegExpExecArray | null;

    while ((match = varRegex.exec(content)) !== null) {
      if (!variables.includes(match[1]!)) {
        variables.push(match[1]!);
      }
    }

    return variables;
  }

  /**
   * List all available transformation functions
   */
  listTransforms(): string[] {
    return [
      ...Object.keys(TRANSFORMS),
      ...this.customTransforms.keys(),
    ];
  }
}

/**
 * Render result
 */
export interface RenderResult {
  content: string;
  valid: boolean;
  errors: RenderError[];
}

/**
 * Render error
 */
export interface RenderError {
  variable: string;
  message: string;
}

