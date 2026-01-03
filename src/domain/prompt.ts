import { z } from 'zod';

// ============================================
// VARIABLE DEFINITIONS
// ============================================

/**
 * Variable type enum
 */
export const VariableType = {
  STRING: 'string',
  NUMBER: 'number',
  BOOLEAN: 'boolean',
  ARRAY: 'array',
  OBJECT: 'object',
  ENUM: 'enum',
} as const;

export type VariableType = (typeof VariableType)[keyof typeof VariableType];

/**
 * Variable definition schema
 */
export const VariableDefinitionSchema = z.object({
  name: z.string().min(1).max(64).regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, 'Variable name must be a valid identifier'),
  type: z.enum(['string', 'number', 'boolean', 'array', 'object', 'enum']).default('string'),
  required: z.boolean().default(false),
  default: z.unknown().optional(),
  description: z.string().max(500).optional(),
  enum_values: z.array(z.string()).optional(),
  min_length: z.number().int().min(0).optional(),
  max_length: z.number().int().min(0).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  pattern: z.string().optional(),
});

export type VariableDefinition = z.infer<typeof VariableDefinitionSchema>;

// ============================================
// PROMPT SCHEMAS
// ============================================

/**
 * Create prompt request schema
 */
export const CreatePromptSchema = z.object({
  name: z.string()
    .min(1)
    .max(128)
    .regex(/^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/, 'Name must be a valid slug (lowercase letters, numbers, hyphens)'),
  display_name: z.string().min(1).max(255),
  description: z.string().max(2000).optional(),
  folder_id: z.string().uuid().optional(),
  content: z.string().min(1).max(100000),
  variables: z.array(VariableDefinitionSchema).optional().default([]),
  commit_message: z.string().max(500).optional(),
  expected_model: z.string().max(64).optional(),
  expected_tokens: z.number().int().min(0).optional(),
  tags: z.array(z.string().max(64)).max(20).optional().default([]),
});

export type CreatePromptInput = z.infer<typeof CreatePromptSchema>;

/**
 * Update prompt metadata schema
 */
export const UpdatePromptSchema = z.object({
  display_name: z.string().min(1).max(255).optional(),
  description: z.string().max(2000).optional().nullable(),
  folder_id: z.string().uuid().optional().nullable(),
  expected_model: z.string().max(64).optional().nullable(),
  expected_tokens: z.number().int().min(0).optional().nullable(),
  tags: z.array(z.string().max(64)).max(20).optional(),
  is_archived: z.boolean().optional(),
});

export type UpdatePromptInput = z.infer<typeof UpdatePromptSchema>;

/**
 * Create version request schema
 */
export const CreateVersionSchema = z.object({
  content: z.string().min(1).max(100000),
  commit_message: z.string().max(500).optional(),
  variables: z.array(VariableDefinitionSchema).optional().default([]),
  branch: z.string().max(64).optional().default('main'),
  label: z.string().max(64).optional(),
});

export type CreateVersionInput = z.infer<typeof CreateVersionSchema>;

/**
 * Prompt query parameters
 */
export const PromptQuerySchema = z.object({
  folder_id: z.string().uuid().optional(),
  search: z.string().max(255).optional(),
  tags: z.preprocess(
    (val) => typeof val === 'string' ? val.split(',').filter(Boolean) : val,
    z.array(z.string()).optional()
  ),
  is_archived: z.preprocess(
    (val) => val === 'true' ? true : val === 'false' ? false : val,
    z.boolean().optional().default(false)
  ),
  limit: z.coerce.number().min(1).max(100).optional().default(50),
  offset: z.coerce.number().min(0).optional().default(0),
  sort: z.enum(['name', 'display_name', 'created_at', 'updated_at']).optional().default('updated_at'),
  order: z.enum(['asc', 'desc']).optional().default('desc'),
});

export type PromptQuery = z.infer<typeof PromptQuerySchema>;

/**
 * Render prompt request schema
 */
export const RenderPromptSchema = z.object({
  version: z.number().int().min(1).optional(),
  variables: z.record(z.unknown()).optional().default({}),
  expand_macros: z.boolean().optional().default(true),
});

export type RenderPromptInput = z.infer<typeof RenderPromptSchema>;

/**
 * Version label request schema
 */
export const SetVersionLabelSchema = z.object({
  label: z.string().max(64).nullable(),
});

export type SetVersionLabelInput = z.infer<typeof SetVersionLabelSchema>;

/**
 * Rollback request schema
 */
export const RollbackSchema = z.object({
  target_version: z.number().int().min(1),
  commit_message: z.string().max(500).optional(),
});

export type RollbackInput = z.infer<typeof RollbackSchema>;

/**
 * Diff query schema
 */
export const DiffQuerySchema = z.object({
  v1: z.coerce.number().int().min(1),
  v2: z.coerce.number().int().min(1),
});

export type DiffQuery = z.infer<typeof DiffQuerySchema>;

// ============================================
// PROMPT MODELS
// ============================================

/**
 * Full prompt model (from database)
 */
export interface Prompt {
  prompt_id: string;
  project_id: string;
  folder_id: string | null;
  name: string;
  display_name: string;
  description: string | null;
  current_version: number;
  production_version: number | null;
  staging_version: number | null;
  expected_model: string | null;
  expected_tokens: number | null;
  tags: string[];
  is_archived: boolean;
  created_by: string;
  created_at: Date;
  updated_at: Date;
}

/**
 * Prompt version model
 */
export interface PromptVersion {
  version_id: string;
  prompt_id: string;
  project_id: string;
  version: number;
  branch: string;
  content: string;
  compiled_content: string | null;
  commit_message: string | null;
  variables: VariableDefinition[];
  macros: string[];
  metadata: Record<string, unknown>;
  label: string | null;
  created_by: string;
  created_at: Date;
}

/**
 * Prompt with current version (for API response)
 */
export interface PromptWithVersion extends Prompt {
  content: string;
  variables: VariableDefinition[];
  macros: string[];
}

/**
 * Diff result
 */
export interface DiffResult {
  prompt_id: string;
  from_version: number;
  to_version: number;
  from_content: string;
  to_content: string;
  diff: DiffChunk[];
  changes: {
    lines_added: number;
    lines_removed: number;
    characters_added: number;
    characters_removed: number;
  };
}

export interface DiffChunk {
  type: 'equal' | 'insert' | 'delete';
  value: string;
}

// ============================================
// FEW-SHOT EXAMPLE SCHEMAS
// ============================================

/**
 * Create example request schema
 */
export const CreateExampleSchema = z.object({
  name: z.string().min(1).max(255),
  input: z.record(z.unknown()).optional().default({}),
  output: z.string().min(1).max(50000),
  order_num: z.number().int().min(0).optional(),
  is_active: z.boolean().optional().default(true),
});

export type CreateExampleInput = z.infer<typeof CreateExampleSchema>;

/**
 * Update example request schema
 */
export const UpdateExampleSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  input: z.record(z.unknown()).optional(),
  output: z.string().min(1).max(50000).optional(),
  order_num: z.number().int().min(0).optional(),
  is_active: z.boolean().optional(),
});

export type UpdateExampleInput = z.infer<typeof UpdateExampleSchema>;

/**
 * Reorder examples request schema
 */
export const ReorderExamplesSchema = z.object({
  example_ids: z.array(z.string().uuid()).min(1),
});

export type ReorderExamplesInput = z.infer<typeof ReorderExamplesSchema>;

/**
 * Few-shot example model
 */
export interface PromptExample {
  example_id: string;
  prompt_id: string;
  project_id: string;
  name: string;
  input: Record<string, unknown>;
  output: string;
  order_num: number;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

// ============================================
// DEPLOYMENT SCHEMAS
// ============================================

export const DeploymentEnvironment = {
  PRODUCTION: 'production',
  STAGING: 'staging',
  DEVELOPMENT: 'development',
} as const;

export type DeploymentEnvironment = (typeof DeploymentEnvironment)[keyof typeof DeploymentEnvironment];

export const DeploymentStatus = {
  ACTIVE: 'active',
  ROLLING_OUT: 'rolling_out',
  ROLLED_BACK: 'rolled_back',
} as const;

export type DeploymentStatus = (typeof DeploymentStatus)[keyof typeof DeploymentStatus];

/**
 * Deploy prompt request schema
 */
export const DeployPromptSchema = z.object({
  version: z.number().int().min(1),
  environment: z.enum(['production', 'staging', 'development']),
  traffic_percentage: z.number().int().min(0).max(100).optional().default(100),
});

export type DeployPromptInput = z.infer<typeof DeployPromptSchema>;

/**
 * Update canary request schema
 */
export const UpdateCanarySchema = z.object({
  traffic_percentage: z.number().int().min(0).max(100),
});

export type UpdateCanaryInput = z.infer<typeof UpdateCanarySchema>;

/**
 * Deployment model
 */
export interface Deployment {
  deployment_id: string;
  prompt_id: string;
  project_id: string;
  version: number;
  environment: DeploymentEnvironment;
  traffic_percentage: number;
  deployed_by: string;
  deployed_at: Date;
  rollback_from: number | null;
  status: DeploymentStatus;
}

