import { v4 as uuidv4 } from 'uuid';
import { insert, query } from '../../db/clickhouse.js';
import {
  CreateFolderInput,
  UpdateFolderInput,
  Folder,
  FolderTree,
} from '../../domain/folder.js';
import { logger } from '../../lib/logger.js';
import { toClickHouseDateTime } from '../../lib/datetime.js';

/**
 * Build folder path from parent
 */
function buildPath(parentPath: string | null, name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return parentPath ? `${parentPath}/${slug}` : `/${slug}`;
}

/**
 * Folder Service - handles folder CRUD operations and tree building
 */
export class FolderService {
  private projectId: string;

  constructor(projectId: string) {
    this.projectId = projectId;
  }

  /**
   * Create a new folder
   */
  async create(input: CreateFolderInput): Promise<Folder> {
    const now = new Date();
    const folderId = uuidv4();

    // Get parent folder path if specified
    let parentPath: string | null = null;
    if (input.parent_folder_id) {
      const parent = await this.getById(input.parent_folder_id);
      if (!parent) {
        throw new Error(`Parent folder ${input.parent_folder_id} not found`);
      }
      parentPath = parent.path;
    }

    const path = buildPath(parentPath, input.name);

    // Check if folder with same path already exists
    const existing = await this.getByPath(path);
    if (existing) {
      throw new Error(`Folder with path ${path} already exists`);
    }

    const folder: Record<string, unknown> = {
      folder_id: folderId,
      project_id: this.projectId,
      parent_folder_id: input.parent_folder_id ?? null,
      name: input.name,
      path,
      color: input.color ?? null,
      icon: input.icon ?? null,
      created_at: toClickHouseDateTime(now),
      updated_at: toClickHouseDateTime(now),
    };

    await insert('folders', [folder]);

    logger.debug({ folderId, path }, 'Folder created');

    return this.mapToFolder(folder);
  }

  /**
   * Get folder by ID
   */
  async getById(folderId: string): Promise<Folder | null> {
    const sql = `
      SELECT *
      FROM folders
      FINAL
      WHERE folder_id = {folder_id:UUID} AND project_id = {project_id:UUID}
      LIMIT 1
    `;

    const results = await query<Record<string, unknown>>(sql, {
      folder_id: folderId,
      project_id: this.projectId,
    });

    if (results.length === 0) return null;
    return this.mapToFolder(results[0]!);
  }

  /**
   * Get folder by path
   */
  async getByPath(path: string): Promise<Folder | null> {
    const sql = `
      SELECT *
      FROM folders
      FINAL
      WHERE path = {path:String} AND project_id = {project_id:UUID}
      LIMIT 1
    `;

    const results = await query<Record<string, unknown>>(sql, {
      path,
      project_id: this.projectId,
    });

    if (results.length === 0) return null;
    return this.mapToFolder(results[0]!);
  }

  /**
   * List all folders as a flat list
   */
  async listAll(): Promise<Folder[]> {
    const sql = `
      SELECT *
      FROM folders
      FINAL
      WHERE project_id = {project_id:UUID}
      ORDER BY path
    `;

    const results = await query<Record<string, unknown>>(sql, {
      project_id: this.projectId,
    });

    return results.map((r) => this.mapToFolder(r));
  }

  /**
   * Get folder tree (hierarchical structure)
   */
  async getTree(): Promise<FolderTree[]> {
    const folders = await this.listAll();
    
    // Get prompt counts per folder
    const countSql = `
      SELECT folder_id, count() as count
      FROM prompts
      FINAL
      WHERE project_id = {project_id:UUID} AND folder_id IS NOT NULL AND is_archived = false
      GROUP BY folder_id
    `;

    const countResults = await query<{ folder_id: string; count: number }>(countSql, {
      project_id: this.projectId,
    });

    const countMap = new Map<string, number>();
    for (const row of countResults) {
      countMap.set(row.folder_id, row.count);
    }

    // Build tree structure
    const folderMap = new Map<string, FolderTree>();
    const roots: FolderTree[] = [];

    // First pass: create all nodes
    for (const folder of folders) {
      folderMap.set(folder.folder_id, {
        ...folder,
        children: [],
        prompt_count: countMap.get(folder.folder_id) ?? 0,
      });
    }

    // Second pass: build tree
    for (const folder of folders) {
      const node = folderMap.get(folder.folder_id)!;
      if (folder.parent_folder_id) {
        const parent = folderMap.get(folder.parent_folder_id);
        if (parent) {
          parent.children.push(node);
        } else {
          // Orphaned folder (parent not found), add to roots
          roots.push(node);
        }
      } else {
        roots.push(node);
      }
    }

    return roots;
  }

  /**
   * Update a folder
   */
  async update(folderId: string, input: UpdateFolderInput): Promise<void> {
    const folder = await this.getById(folderId);
    if (!folder) {
      throw new Error(`Folder ${folderId} not found`);
    }

    const setClauses: string[] = ['updated_at = now64(3)'];
    const params: Record<string, unknown> = { folder_id: folderId, project_id: this.projectId };

    if (input.name !== undefined) {
      // Rebuild path with new name
      let parentPath: string | null = null;
      if (folder.parent_folder_id) {
        const parent = await this.getById(folder.parent_folder_id);
        parentPath = parent?.path ?? null;
      }
      const newPath = buildPath(parentPath, input.name);

      // Check if new path conflicts
      const existing = await this.getByPath(newPath);
      if (existing && existing.folder_id !== folderId) {
        throw new Error(`Folder with path ${newPath} already exists`);
      }

      setClauses.push('name = {name:String}');
      setClauses.push('path = {path:String}');
      params['name'] = input.name;
      params['path'] = newPath;

      // Also need to update all child folder paths
      await this.updateChildPaths(folder.path, newPath);
    }

    if (input.color !== undefined) {
      setClauses.push('color = {color:Nullable(String)}');
      params['color'] = input.color;
    }

    if (input.icon !== undefined) {
      setClauses.push('icon = {icon:Nullable(String)}');
      params['icon'] = input.icon;
    }

    const sql = `
      ALTER TABLE folders
      UPDATE ${setClauses.join(', ')}
      WHERE folder_id = {folder_id:UUID} AND project_id = {project_id:UUID}
    `;

    await query(sql, params);
    logger.debug({ folderId }, 'Folder updated');
  }

  /**
   * Update child folder paths when parent path changes
   */
  private async updateChildPaths(oldPath: string, newPath: string): Promise<void> {
    const sql = `
      ALTER TABLE folders
      UPDATE path = concat({new_path:String}, substring(path, length({old_path:String}) + 1))
      WHERE project_id = {project_id:UUID} AND startsWith(path, {old_path_prefix:String})
    `;

    await query(sql, {
      project_id: this.projectId,
      old_path: oldPath,
      new_path: newPath,
      old_path_prefix: oldPath + '/',
    });
  }

  /**
   * Delete a folder (and optionally move contents)
   */
  async delete(folderId: string, movePromptsTo?: string | null): Promise<void> {
    const folder = await this.getById(folderId);
    if (!folder) {
      throw new Error(`Folder ${folderId} not found`);
    }

    // Check for child folders
    const childrenSql = `
      SELECT count() as count
      FROM folders
      FINAL
      WHERE parent_folder_id = {folder_id:UUID} AND project_id = {project_id:UUID}
    `;
    const childrenResult = await query<{ count: number }>(childrenSql, {
      folder_id: folderId,
      project_id: this.projectId,
    });

    if (childrenResult[0]!.count > 0) {
      throw new Error('Cannot delete folder with child folders. Delete children first.');
    }

    // Move prompts if destination specified, otherwise they become orphaned (folder_id = null)
    const movePromptsSql = `
      ALTER TABLE prompts
      UPDATE folder_id = {target_folder:Nullable(UUID)}, updated_at = now64(3)
      WHERE folder_id = {folder_id:UUID} AND project_id = {project_id:UUID}
    `;

    await query(movePromptsSql, {
      folder_id: folderId,
      project_id: this.projectId,
      target_folder: movePromptsTo ?? null,
    });

    // Delete the folder (insert with same key to trigger ReplacingMergeTree)
    // Actually, ClickHouse doesn't support true deletes easily with ReplacingMergeTree
    // We'll use lightweight delete
    const deleteSql = `
      DELETE FROM folders
      WHERE folder_id = {folder_id:UUID} AND project_id = {project_id:UUID}
    `;

    await query(deleteSql, {
      folder_id: folderId,
      project_id: this.projectId,
    });

    logger.debug({ folderId }, 'Folder deleted');
  }

  /**
   * Move a prompt to a folder
   * Uses INSERT for ReplacingMergeTree - newer row replaces older
   */
  async movePrompt(promptId: string, folderId: string | null): Promise<void> {
    // Verify folder exists if specified
    if (folderId) {
      const folder = await this.getById(folderId);
      if (!folder) {
        throw new Error(`Folder ${folderId} not found`);
      }
    }

    // Get current prompt data
    const promptSql = `
      SELECT *
      FROM prompts
      FINAL
      WHERE prompt_id = {prompt_id:UUID} AND project_id = {project_id:UUID}
      LIMIT 1
    `;

    const prompts = await query<Record<string, unknown>>(promptSql, {
      prompt_id: promptId,
      project_id: this.projectId,
    });

    if (prompts.length === 0) {
      throw new Error(`Prompt ${promptId} not found`);
    }

    const current = prompts[0]!;
    const now = new Date();

    // Insert updated prompt with new folder_id
    const updatedPrompt: Record<string, unknown> = {
      prompt_id: current['prompt_id'],
      project_id: current['project_id'],
      folder_id: folderId,
      name: current['name'],
      display_name: current['display_name'],
      description: current['description'],
      current_version: current['current_version'],
      production_version: current['production_version'],
      staging_version: current['staging_version'],
      expected_model: current['expected_model'],
      expected_tokens: current['expected_tokens'],
      tags: current['tags'],
      is_archived: current['is_archived'],
      created_by: current['created_by'],
      created_at: current['created_at'],
      updated_at: toClickHouseDateTime(now),
    };

    await insert('prompts', [updatedPrompt]);
    logger.debug({ promptId, folderId }, 'Prompt moved to folder');
  }

  /**
   * Map database row to Folder object
   */
  private mapToFolder(row: Record<string, unknown>): Folder {
    return {
      folder_id: String(row['folder_id']),
      project_id: String(row['project_id']),
      parent_folder_id: row['parent_folder_id'] ? String(row['parent_folder_id']) : null,
      name: String(row['name']),
      path: String(row['path']),
      color: row['color'] ? String(row['color']) : null,
      icon: row['icon'] ? String(row['icon']) : null,
      created_at: new Date(String(row['created_at'])),
      updated_at: new Date(String(row['updated_at'])),
    };
  }
}

