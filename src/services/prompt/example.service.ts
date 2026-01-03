import { v4 as uuidv4 } from 'uuid';
import { insert, query } from '../../db/clickhouse.js';
import {
  CreateExampleInput,
  UpdateExampleInput,
  ReorderExamplesInput,
  PromptExample,
} from '../../domain/prompt.js';
import { logger } from '../../lib/logger.js';
import { toClickHouseDateTime } from '../../lib/datetime.js';

/**
 * ExampleService - Manages few-shot examples for prompts
 */
export class ExampleService {
  private projectId: string;

  constructor(projectId: string) {
    this.projectId = projectId;
  }

  /**
   * Create a new few-shot example
   */
  async create(promptId: string, input: CreateExampleInput): Promise<PromptExample> {
    const now = new Date();
    const exampleId = uuidv4();

    // Get max order if not specified
    let orderNum = input.order_num;
    if (orderNum === undefined) {
      const maxOrderSql = `
        SELECT max(order_num) as max_order
        FROM prompt_examples FINAL
        WHERE prompt_id = {prompt_id:UUID} AND project_id = {project_id:UUID}
      `;
      const maxOrderResult = await query<{ max_order: number }>(maxOrderSql, {
        prompt_id: promptId,
        project_id: this.projectId,
      });
      orderNum = (maxOrderResult[0]?.max_order ?? -1) + 1;
    }

    const example: Record<string, unknown> = {
      example_id: exampleId,
      prompt_id: promptId,
      project_id: this.projectId,
      name: input.name,
      input: JSON.stringify(input.input ?? {}),
      output: input.output,
      order_num: orderNum,
      is_active: input.is_active ?? true,
      created_at: toClickHouseDateTime(now),
      updated_at: toClickHouseDateTime(now),
    };

    await insert('prompt_examples', [example]);

    logger.debug({ exampleId, promptId }, 'Example created');

    return this.mapToExample(example);
  }

  /**
   * Get example by ID
   */
  async getById(exampleId: string): Promise<PromptExample | null> {
    const sql = `
      SELECT *
      FROM prompt_examples FINAL
      WHERE example_id = {example_id:UUID} AND project_id = {project_id:UUID}
      LIMIT 1
    `;

    const results = await query<Record<string, unknown>>(sql, {
      example_id: exampleId,
      project_id: this.projectId,
    });

    if (results.length === 0) return null;
    return this.mapToExample(results[0]!);
  }

  /**
   * List examples for a prompt
   */
  async listByPromptId(promptId: string, activeOnly: boolean = false): Promise<PromptExample[]> {
    const conditions = ['prompt_id = {prompt_id:UUID}', 'project_id = {project_id:UUID}'];
    if (activeOnly) {
      conditions.push('is_active = true');
    }

    const sql = `
      SELECT *
      FROM prompt_examples FINAL
      WHERE ${conditions.join(' AND ')}
      ORDER BY order_num ASC
    `;

    const results = await query<Record<string, unknown>>(sql, {
      prompt_id: promptId,
      project_id: this.projectId,
    });

    return results.map(r => this.mapToExample(r));
  }

  /**
   * Update an example
   */
  async update(exampleId: string, input: UpdateExampleInput): Promise<void> {
    const current = await this.getById(exampleId);
    if (!current) {
      throw new Error(`Example ${exampleId} not found`);
    }

    const now = new Date();

    const updated: Record<string, unknown> = {
      example_id: current.example_id,
      prompt_id: current.prompt_id,
      project_id: current.project_id,
      name: input.name ?? current.name,
      input: input.input !== undefined ? JSON.stringify(input.input) : JSON.stringify(current.input),
      output: input.output ?? current.output,
      order_num: input.order_num ?? current.order_num,
      is_active: input.is_active ?? current.is_active,
      created_at: toClickHouseDateTime(current.created_at),
      updated_at: toClickHouseDateTime(now),
    };

    await insert('prompt_examples', [updated]);

    logger.debug({ exampleId }, 'Example updated');
  }

  /**
   * Delete an example
   */
  async delete(exampleId: string): Promise<void> {
    const sql = `
      DELETE FROM prompt_examples
      WHERE example_id = {example_id:UUID} AND project_id = {project_id:UUID}
    `;

    await query(sql, {
      example_id: exampleId,
      project_id: this.projectId,
    });

    logger.debug({ exampleId }, 'Example deleted');
  }

  /**
   * Reorder examples
   */
  async reorder(promptId: string, input: ReorderExamplesInput): Promise<void> {
    const examples = await this.listByPromptId(promptId);
    const now = new Date();

    // Create a map of current examples
    const exampleMap = new Map(examples.map(e => [e.example_id, e]));

    // Update order for each example in the new order
    for (let i = 0; i < input.example_ids.length; i++) {
      const exampleId = input.example_ids[i]!;
      const example = exampleMap.get(exampleId);
      
      if (!example) {
        throw new Error(`Example ${exampleId} not found in prompt ${promptId}`);
      }

      const updated: Record<string, unknown> = {
        example_id: example.example_id,
        prompt_id: example.prompt_id,
        project_id: example.project_id,
        name: example.name,
        input: JSON.stringify(example.input),
        output: example.output,
        order_num: i,
        is_active: example.is_active,
        created_at: toClickHouseDateTime(example.created_at),
        updated_at: toClickHouseDateTime(now),
      };

      await insert('prompt_examples', [updated]);
    }

    logger.debug({ promptId, count: input.example_ids.length }, 'Examples reordered');
  }

  /**
   * Format examples for injection into a prompt
   */
  formatExamples(
    examples: PromptExample[],
    format: 'chat' | 'completion' | 'xml' | 'json' = 'chat'
  ): string {
    const activeExamples = examples.filter(e => e.is_active);

    switch (format) {
      case 'chat':
        return activeExamples
          .map(e => `User: ${this.formatInput(e.input)}\nAssistant: ${e.output}`)
          .join('\n\n');
      
      case 'completion':
        return activeExamples
          .map(e => `Input: ${this.formatInput(e.input)}\nOutput: ${e.output}`)
          .join('\n\n');
      
      case 'xml':
        return activeExamples
          .map(e => `<example>\n  <input>${this.formatInput(e.input)}</input>\n  <output>${e.output}</output>\n</example>`)
          .join('\n');
      
      case 'json':
        return JSON.stringify(
          activeExamples.map(e => ({ input: e.input, output: e.output })),
          null,
          2
        );
      
      default:
        return activeExamples
          .map(e => `${this.formatInput(e.input)} → ${e.output}`)
          .join('\n');
    }
  }

  /**
   * Format input object as string
   */
  private formatInput(input: Record<string, unknown>): string {
    const keys = Object.keys(input);
    if (keys.length === 0) return '';
    if (keys.length === 1 && typeof input[keys[0]!] === 'string') {
      return input[keys[0]!] as string;
    }
    return JSON.stringify(input);
  }

  /**
   * Generate few-shot section for a prompt
   */
  async generateFewShotSection(
    promptId: string,
    format: 'chat' | 'completion' | 'xml' | 'json' = 'chat',
    maxExamples?: number
  ): Promise<string> {
    let examples = await this.listByPromptId(promptId, true);
    
    if (maxExamples && examples.length > maxExamples) {
      examples = examples.slice(0, maxExamples);
    }

    if (examples.length === 0) {
      return '';
    }

    const header = format === 'xml' 
      ? '<examples>\n' 
      : format === 'json'
        ? 'Examples:\n'
        : 'Here are some examples:\n\n';
    
    const footer = format === 'xml' ? '\n</examples>' : '';
    
    return header + this.formatExamples(examples, format) + footer;
  }

  /**
   * Copy examples from one prompt to another
   */
  async copyExamples(sourcePromptId: string, targetPromptId: string): Promise<number> {
    const examples = await this.listByPromptId(sourcePromptId);
    let copied = 0;

    for (const example of examples) {
      await this.create(targetPromptId, {
        name: example.name,
        input: example.input,
        output: example.output,
        order_num: example.order_num,
        is_active: example.is_active,
      });
      copied++;
    }

    logger.debug({ sourcePromptId, targetPromptId, copied }, 'Examples copied');
    return copied;
  }

  /**
   * Map database row to PromptExample
   */
  private mapToExample(row: Record<string, unknown>): PromptExample {
    let input: Record<string, unknown> = {};
    
    if (row['input']) {
      try {
        input = typeof row['input'] === 'string'
          ? JSON.parse(row['input'])
          : row['input'] as Record<string, unknown>;
      } catch {
        input = {};
      }
    }

    return {
      example_id: String(row['example_id']),
      prompt_id: String(row['prompt_id']),
      project_id: String(row['project_id']),
      name: String(row['name']),
      input,
      output: String(row['output']),
      order_num: Number(row['order_num']),
      is_active: Boolean(row['is_active']),
      created_at: new Date(String(row['created_at'])),
      updated_at: new Date(String(row['updated_at'])),
    };
  }
}

