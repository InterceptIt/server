import { getClickHouseClient } from '../../db/clickhouse.js';
import { logger } from '../../lib/logger.js';
import { v4 as uuidv4 } from 'uuid';
import type { BudgetConfig, CreateBudget, BudgetStatus, BudgetAlert } from '../../domain/cost.js';

const clickhouse = getClickHouseClient();

/**
 * Create a new budget
 */
export async function createBudget(data: CreateBudget): Promise<BudgetConfig> {
  const budget: BudgetConfig = {
    budget_id: uuidv4(),
    project_id: data.project_id,
    scope_type: data.scope_type,
    scope_value: data.scope_value,
    budget_amount: data.budget_amount,
    period: data.period,
    alert_thresholds: data.alert_thresholds || [50, 80, 100],
    alert_channels: data.alert_channels || [],
    is_active: true,
    created_at: new Date(),
    updated_at: new Date(),
  };

  await insertBudget(budget);
  
  logger.info({ budget_id: budget.budget_id }, 'Budget created');
  return budget;
}

/**
 * Get all budgets for a project
 */
export async function getBudgets(projectId: string): Promise<BudgetConfig[]> {
  const query = `
    SELECT 
      budget_id,
      project_id,
      scope_type,
      scope_value,
      budget_amount,
      period,
      alert_thresholds,
      alert_channels,
      is_active,
      created_at,
      updated_at
    FROM budget_config
    WHERE project_id = {project_id: UUID}
      AND is_active = true
    ORDER BY created_at DESC
  `;

  try {
    const result = await clickhouse.query({
      query,
      query_params: { project_id: projectId },
    });

    const data = await result.json<{
      budget_id: string;
      project_id: string;
      scope_type: string;
      scope_value: string;
      budget_amount: number;
      period: string;
      alert_thresholds: string;
      alert_channels: string;
      is_active: number;
      created_at: string;
      updated_at: string;
    }>();

    return data.data.map((row: typeof data.data[0]) => ({
      budget_id: row.budget_id,
      project_id: row.project_id,
      scope_type: row.scope_type as BudgetConfig['scope_type'],
      scope_value: row.scope_value,
      budget_amount: row.budget_amount,
      period: row.period as BudgetConfig['period'],
      alert_thresholds: JSON.parse(row.alert_thresholds),
      alert_channels: JSON.parse(row.alert_channels),
      is_active: row.is_active === 1,
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at),
    }));
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to get budgets');
    return [];
  }
}

/**
 * Get budget by ID
 */
export async function getBudgetById(budgetId: string): Promise<BudgetConfig | null> {
  const query = `
    SELECT 
      budget_id,
      project_id,
      scope_type,
      scope_value,
      budget_amount,
      period,
      alert_thresholds,
      alert_channels,
      is_active,
      created_at,
      updated_at
    FROM budget_config
    WHERE budget_id = {budget_id: UUID}
    LIMIT 1
  `;

  try {
    const result = await clickhouse.query({
      query,
      query_params: { budget_id: budgetId },
    });

    const data = await result.json<{
      budget_id: string;
      project_id: string;
      scope_type: string;
      scope_value: string;
      budget_amount: number;
      period: string;
      alert_thresholds: string;
      alert_channels: string;
      is_active: number;
      created_at: string;
      updated_at: string;
    }>();

    if (data.data.length === 0) {
      return null;
    }

    const row = data.data[0];
    if (!row) {
      return null;
    }
    
    return {
      budget_id: row.budget_id,
      project_id: row.project_id,
      scope_type: row.scope_type as BudgetConfig['scope_type'],
      scope_value: row.scope_value,
      budget_amount: row.budget_amount,
      period: row.period as BudgetConfig['period'],
      alert_thresholds: JSON.parse(row.alert_thresholds),
      alert_channels: JSON.parse(row.alert_channels),
      is_active: row.is_active === 1,
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at),
    };
  } catch (error) {
    logger.error({ error, budgetId }, 'Failed to get budget');
    return null;
  }
}

/**
 * Update budget
 */
export async function updateBudget(
  budgetId: string,
  updates: Partial<Omit<BudgetConfig, 'budget_id' | 'project_id' | 'created_at'>>
): Promise<BudgetConfig | null> {
  const existingBudget = await getBudgetById(budgetId);
  if (!existingBudget) {
    return null;
  }

  const updatedBudget: BudgetConfig = {
    ...existingBudget,
    ...updates,
    updated_at: new Date(),
  };

  await insertBudget(updatedBudget);
  
  logger.info({ budget_id: budgetId }, 'Budget updated');
  return updatedBudget;
}

/**
 * Delete budget (soft delete)
 */
export async function deleteBudget(budgetId: string): Promise<void> {
  const query = `
    ALTER TABLE budget_config
    UPDATE is_active = false, updated_at = now64(3)
    WHERE budget_id = {budget_id: UUID}
  `;

  try {
    await clickhouse.command({
      query,
      query_params: { budget_id: budgetId },
    });
    
    logger.info({ budget_id: budgetId }, 'Budget deleted');
  } catch (error) {
    logger.error({ error, budgetId }, 'Failed to delete budget');
    throw new Error('Failed to delete budget');
  }
}

/**
 * Get budget status with current spend
 */
export async function getBudgetStatus(budgetId: string): Promise<BudgetStatus | null> {
  const budget = await getBudgetById(budgetId);
  if (!budget) {
    return null;
  }

  // Calculate time range based on period
  const now = new Date();
  let startTime: Date;
  
  switch (budget.period) {
    case 'daily':
      startTime = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      break;
    case 'weekly':
      const dayOfWeek = now.getDay();
      startTime = new Date(now);
      startTime.setDate(now.getDate() - dayOfWeek);
      startTime.setHours(0, 0, 0, 0);
      break;
    case 'monthly':
      startTime = new Date(now.getFullYear(), now.getMonth(), 1);
      break;
  }

  // Get current spend
  const currentSpend = await getCurrentSpend(
    budget.project_id,
    budget.scope_type,
    budget.scope_value,
    startTime
  );

  const percentageUsed = (currentSpend / budget.budget_amount) * 100;
  const remaining = budget.budget_amount - currentSpend;

  // Determine status
  let status: BudgetStatus['status'];
  if (percentageUsed >= 100) {
    status = 'exceeded';
  } else if (percentageUsed >= 80) {
    status = 'critical';
  } else if (percentageUsed >= 50) {
    status = 'warning';
  } else {
    status = 'safe';
  }

  // Find next alert threshold
  const nextThreshold = budget.alert_thresholds
    .filter((t: number) => t > percentageUsed)
    .sort((a: number, b: number) => a - b)[0] || null;

  return {
    budget_id: budget.budget_id,
    scope_type: budget.scope_type,
    scope_value: budget.scope_value,
    budget_amount: budget.budget_amount,
    current_spend: currentSpend,
    percentage_used: percentageUsed,
    remaining,
    period: budget.period,
    status,
    next_alert_threshold: nextThreshold,
  };
}

/**
 * Get current spend for a budget scope
 */
async function getCurrentSpend(
  projectId: string,
  scopeType: string,
  scopeValue: string,
  startTime: Date
): Promise<number> {
  let query: string;
  const queryParams: Record<string, unknown> = {
    project_id: projectId,
    start_time: startTime.toISOString(),
  };

  if (scopeType === 'project') {
    query = `
      SELECT sum(total_cost) as total
      FROM cost_rollups
      WHERE project_id = {project_id: UUID}
        AND time_bucket >= parseDateTimeBestEffort({start_time: String})
    `;
  } else {
    query = `
      SELECT sum(cr.total_cost) as total
      FROM cost_rollups cr
      INNER JOIN cost_tags ct ON cr.project_id = ct.project_id
      WHERE cr.project_id = {project_id: UUID}
        AND ct.key = {scope_type: String}
        AND ct.value = {scope_value: String}
        AND cr.time_bucket >= parseDateTimeBestEffort({start_time: String})
    `;
    queryParams.scope_type = scopeType;
    queryParams.scope_value = scopeValue;
  }

  try {
    const result = await clickhouse.query({
      query,
      query_params: queryParams,
    });

    const data = await result.json<{ total: number }>();
    return data.data[0]?.total || 0;
  } catch (error) {
    logger.error({ error }, 'Failed to get current spend');
    return 0;
  }
}

/**
 * Check budgets and create alerts
 */
export async function checkBudgets(projectId: string): Promise<BudgetAlert[]> {
  const budgets = await getBudgets(projectId);
  const alerts: BudgetAlert[] = [];

  for (const budget of budgets) {
    const status = await getBudgetStatus(budget.budget_id);
    if (!status) continue;

    // Check if we need to create alerts
    for (const threshold of budget.alert_thresholds) {
      if (status.percentage_used >= threshold) {
        // Check if alert already exists for this threshold
        const existingAlert = await getLatestAlert(budget.budget_id, threshold);
        
        if (!existingAlert) {
          const alert = await createAlert(budget, status, threshold);
          alerts.push(alert);
        }
      }
    }
  }

  return alerts;
}

/**
 * Get latest alert for a budget and threshold
 */
async function getLatestAlert(
  budgetId: string,
  threshold: number
): Promise<BudgetAlert | null> {
  const query = `
    SELECT 
      alert_id,
      budget_id,
      project_id,
      alert_type,
      threshold_percentage,
      current_spend,
      budget_amount,
      message,
      notified,
      created_at
    FROM budget_alerts
    WHERE budget_id = {budget_id: UUID}
      AND threshold_percentage = {threshold: UInt8}
      AND created_at >= now() - INTERVAL 1 DAY
    ORDER BY created_at DESC
    LIMIT 1
  `;

  try {
    const result = await clickhouse.query({
      query,
      query_params: { budget_id: budgetId, threshold },
    });

    const data = await result.json<{
      alert_id: string;
      budget_id: string;
      project_id: string;
      alert_type: string;
      threshold_percentage: number;
      current_spend: number;
      budget_amount: number;
      message: string;
      notified: number;
      created_at: string;
    }>();

    if (data.data.length === 0) {
      return null;
    }

    const row = data.data[0];
    if (!row) {
      return null;
    }
    
    return {
      alert_id: row.alert_id,
      budget_id: row.budget_id,
      project_id: row.project_id,
      alert_type: row.alert_type as BudgetAlert['alert_type'],
      threshold_percentage: row.threshold_percentage,
      current_spend: row.current_spend,
      budget_amount: row.budget_amount,
      message: row.message,
      notified: row.notified === 1,
      created_at: new Date(row.created_at),
    };
  } catch (error) {
    logger.error({ error }, 'Failed to get latest alert');
    return null;
  }
}

/**
 * Create budget alert
 */
async function createAlert(
  budget: BudgetConfig,
  status: BudgetStatus,
  threshold: number
): Promise<BudgetAlert> {
  const alertType: BudgetAlert['alert_type'] = 
    threshold >= 100 ? 'exceeded' : 'threshold';

  const message = threshold >= 100
    ? `Budget exceeded: $${status.current_spend.toFixed(2)} / $${budget.budget_amount.toFixed(2)}`
    : `Budget alert: ${threshold}% threshold reached ($${status.current_spend.toFixed(2)} / $${budget.budget_amount.toFixed(2)})`;

  const alert: BudgetAlert = {
    alert_id: uuidv4(),
    budget_id: budget.budget_id,
    project_id: budget.project_id,
    alert_type: alertType,
    threshold_percentage: threshold,
    current_spend: status.current_spend,
    budget_amount: budget.budget_amount,
    message,
    notified: false,
    created_at: new Date(),
  };

  await insertAlert(alert);
  
  logger.info({ alert_id: alert.alert_id, budget_id: budget.budget_id }, 'Budget alert created');
  return alert;
}

/**
 * Get budget alerts
 */
export async function getBudgetAlerts(
  budgetId: string,
  limit: number = 50
): Promise<BudgetAlert[]> {
  const query = `
    SELECT 
      alert_id,
      budget_id,
      project_id,
      alert_type,
      threshold_percentage,
      current_spend,
      budget_amount,
      message,
      notified,
      created_at
    FROM budget_alerts
    WHERE budget_id = {budget_id: UUID}
    ORDER BY created_at DESC
    LIMIT {limit: UInt32}
  `;

  try {
    const result = await clickhouse.query({
      query,
      query_params: { budget_id: budgetId, limit },
    });

    const data = await result.json<{
      alert_id: string;
      budget_id: string;
      project_id: string;
      alert_type: string;
      threshold_percentage: number;
      current_spend: number;
      budget_amount: number;
      message: string;
      notified: number;
      created_at: string;
    }>();

    return data.data.map((row: typeof data.data[0]) => ({
      alert_id: row.alert_id,
      budget_id: row.budget_id,
      project_id: row.project_id,
      alert_type: row.alert_type as BudgetAlert['alert_type'],
      threshold_percentage: row.threshold_percentage,
      current_spend: row.current_spend,
      budget_amount: row.budget_amount,
      message: row.message,
      notified: row.notified === 1,
      created_at: new Date(row.created_at),
    }));
  } catch (error) {
    logger.error({ error, budgetId }, 'Failed to get budget alerts');
    return [];
  }
}

/**
 * Helper: Insert budget
 */
async function insertBudget(budget: BudgetConfig): Promise<void> {
  try {
    await clickhouse.insert({
      table: 'budget_config',
      values: [{
        budget_id: budget.budget_id,
        project_id: budget.project_id,
        scope_type: budget.scope_type,
        scope_value: budget.scope_value,
        budget_amount: budget.budget_amount,
        period: budget.period,
        alert_thresholds: JSON.stringify(budget.alert_thresholds),
        alert_channels: JSON.stringify(budget.alert_channels),
        is_active: budget.is_active,
        created_at: budget.created_at.toISOString(),
        updated_at: budget.updated_at.toISOString(),
      }],
      format: 'JSONEachRow',
    });
  } catch (error) {
    logger.error({ error }, 'Failed to insert budget');
    throw new Error('Failed to insert budget');
  }
}

/**
 * Helper: Insert alert
 */
async function insertAlert(alert: BudgetAlert): Promise<void> {
  try {
    await clickhouse.insert({
      table: 'budget_alerts',
      values: [{
        alert_id: alert.alert_id,
        budget_id: alert.budget_id,
        project_id: alert.project_id,
        alert_type: alert.alert_type,
        threshold_percentage: alert.threshold_percentage,
        current_spend: alert.current_spend,
        budget_amount: alert.budget_amount,
        message: alert.message,
        notified: alert.notified,
        created_at: alert.created_at.toISOString(),
      }],
      format: 'JSONEachRow',
    });
  } catch (error) {
    logger.error({ error }, 'Failed to insert alert');
    throw new Error('Failed to insert alert');
  }
}

