import { z } from 'zod';

// ============================================
// FOLDER SCHEMAS
// ============================================

/**
 * Create folder request schema
 */
export const CreateFolderSchema = z.object({
  name: z.string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9-_ ]*[a-zA-Z0-9]$|^[a-zA-Z0-9]$/, 'Folder name must be alphanumeric with hyphens, underscores, or spaces'),
  parent_folder_id: z.string().uuid().optional(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Color must be a valid hex color').optional(),
  icon: z.string().max(64).optional(),
});

export type CreateFolderInput = z.infer<typeof CreateFolderSchema>;

/**
 * Update folder request schema
 */
export const UpdateFolderSchema = z.object({
  name: z.string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9-_ ]*[a-zA-Z0-9]$|^[a-zA-Z0-9]$/, 'Folder name must be alphanumeric with hyphens, underscores, or spaces')
    .optional(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Color must be a valid hex color').optional().nullable(),
  icon: z.string().max(64).optional().nullable(),
});

export type UpdateFolderInput = z.infer<typeof UpdateFolderSchema>;

/**
 * Move prompt to folder request schema
 */
export const MovePromptSchema = z.object({
  folder_id: z.string().uuid().nullable(),
});

export type MovePromptInput = z.infer<typeof MovePromptSchema>;

// ============================================
// FOLDER MODELS
// ============================================

/**
 * Folder model (from database)
 */
export interface Folder {
  folder_id: string;
  project_id: string;
  parent_folder_id: string | null;
  name: string;
  path: string;
  color: string | null;
  icon: string | null;
  created_at: Date;
  updated_at: Date;
}

/**
 * Folder with children (tree structure)
 */
export interface FolderTree extends Folder {
  children: FolderTree[];
  prompt_count?: number;
}

/**
 * Folder with prompts (for detailed view)
 */
export interface FolderWithPrompts extends Folder {
  prompts: import('./prompt.js').Prompt[];
}

