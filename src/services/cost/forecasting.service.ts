import { getClickHouseClient } from '../../db/clickhouse.js';
import { logger } from '../../lib/logger.js';

const clickhouse = getClickHouseClient();

export interface ForecastResult {
  predicted_cost: number;
  confidence_interval: [number, number];
  trend: 'up' | 'down' | 'stable';
  seasonality_detected: boolean;
  daily_predictions: Array<{
    date: Date;
    predicted_cost: number;
  }>;
}

export interface Anomaly {
  timestamp: Date;
  metric: 'cost' | 'latency' | 'throughput';
  expected_value: number;
  actual_value: number;
  deviation_percentage: number;
  severity: 'low' | 'medium' | 'high';
}

/**
 * Forecast cost for next 30 days using linear regression
 */
export async function forecastCost(
  projectId: string,
  days: number = 30
): Promise<ForecastResult> {
  // Get historical daily costs (last 90 days)
  const historicalData = await getHistoricalDailyCosts(projectId, 90);
  
  if (historicalData.length < 7) {
    throw new Error('Insufficient historical data for forecasting (minimum 7 days required)');
  }

  // Calculate trend using linear regression
  const { slope, intercept } = linearRegression(historicalData);
  
  // Detect weekly seasonality
  const seasonality = detectWeeklySeasonality(historicalData);
  
  // Generate predictions for next N days
  const predictions: Array<{ date: Date; predicted_cost: number }> = [];
  let totalPredictedCost = 0;
  
  for (let day = 1; day <= days; day++) {
    const basePrediction = slope * (historicalData.length + day) + intercept;
    const dayOfWeek = (new Date().getDay() + day) % 7;
    const seasonalAdjustment = seasonality[dayOfWeek] || 1.0;
    const predictedCost = Math.max(0, basePrediction * seasonalAdjustment);
    
    const predictionDate = new Date();
    predictionDate.setDate(predictionDate.getDate() + day);
    
    predictions.push({
      date: predictionDate,
      predicted_cost: predictedCost,
    });
    
    totalPredictedCost += predictedCost;
  }
  
  // Calculate confidence interval (±20% default)
  const confidenceMargin = 0.20;
  const confidence_interval: [number, number] = [
    totalPredictedCost * (1 - confidenceMargin),
    totalPredictedCost * (1 + confidenceMargin),
  ];
  
  // Determine trend
  let trend: ForecastResult['trend'];
  if (slope > 0.05) {
    trend = 'up';
  } else if (slope < -0.05) {
    trend = 'down';
  } else {
    trend = 'stable';
  }
  
  // Check if seasonality was detected
  const seasonality_detected = seasonality.some(val => Math.abs(val - 1.0) > 0.1);
  
  logger.info({ 
    projectId, 
    predicted_cost: totalPredictedCost, 
    trend, 
    seasonality_detected 
  }, 'Cost forecast generated');
  
  return {
    predicted_cost: totalPredictedCost,
    confidence_interval,
    trend,
    seasonality_detected,
    daily_predictions: predictions,
  };
}

/**
 * Get historical daily costs
 */
async function getHistoricalDailyCosts(
  projectId: string,
  days: number
): Promise<number[]> {
  const query = `
    SELECT 
      toDate(time_bucket) as date,
      sum(total_cost) as cost
    FROM cost_rollups
    WHERE project_id = {project_id: UUID}
      AND granularity = 'daily'
      AND time_bucket >= now() - INTERVAL {days: UInt32} DAY
    GROUP BY date
    ORDER BY date ASC
  `;
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: { project_id: projectId, days },
    });
    
    const data = await result.json<{ date: string; cost: number }>();
    return data.data.map((row: { date: string; cost: number }) => row.cost);
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to get historical costs');
    return [];
  }
}

/**
 * Linear regression for trend calculation
 */
function linearRegression(data: number[]): { slope: number; intercept: number } {
  const n = data.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumX2 = 0;
  
  for (let i = 0; i < n; i++) {
    const x = i;
    const y = data[i] || 0;
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumX2 += x * x;
  }
  
  const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
  const intercept = (sumY - slope * sumX) / n;
  
  return { slope, intercept };
}

/**
 * Detect weekly seasonality pattern
 */
function detectWeeklySeasonality(data: number[]): number[] {
  const dayAverages = new Array(7).fill(0);
  const dayCounts = new Array(7).fill(0);
  
  // Calculate average cost for each day of week
  for (let i = 0; i < data.length; i++) {
    const dayOfWeek = i % 7;
    dayAverages[dayOfWeek] += data[i];
    dayCounts[dayOfWeek]++;
  }
  
  for (let i = 0; i < 7; i++) {
    if (dayCounts[i] > 0) {
      dayAverages[i] /= dayCounts[i];
    }
  }
  
  // Calculate overall average
  const overallAverage = data.reduce((sum, val) => sum + val, 0) / data.length;
  
  // Calculate seasonality factors (ratio to overall average)
  const seasonality = dayAverages.map(avg => 
    overallAverage > 0 ? avg / overallAverage : 1.0
  );
  
  return seasonality;
}

/**
 * Detect cost anomalies
 */
export async function detectCostAnomalies(
  projectId: string,
  hours: number = 24
): Promise<Anomaly[]> {
  // Get recent hourly costs
  const recentCosts = await getRecentHourlyCosts(projectId, hours);
  
  // Get historical average and standard deviation (last 30 days, same hours)
  const historicalStats = await getHistoricalCostStats(projectId);
  
  const anomalies: Anomaly[] = [];
  
  for (const current of recentCosts) {
    const deviation = Math.abs(current.cost - historicalStats.mean) / historicalStats.stdDev;
    
    // Anomaly detected if deviation > 3 standard deviations
    if (deviation > 3) {
      const deviationPercentage = ((current.cost - historicalStats.mean) / historicalStats.mean) * 100;
      
      let severity: Anomaly['severity'];
      if (deviation > 5) {
        severity = 'high';
      } else if (deviation > 4) {
        severity = 'medium';
      } else {
        severity = 'low';
      }
      
      anomalies.push({
        timestamp: current.timestamp,
        metric: 'cost',
        expected_value: historicalStats.mean,
        actual_value: current.cost,
        deviation_percentage: deviationPercentage,
        severity,
      });
    }
  }
  
  if (anomalies.length > 0) {
    logger.warn({ 
      projectId, 
      anomalyCount: anomalies.length 
    }, 'Cost anomalies detected');
  }
  
  return anomalies;
}

/**
 * Get recent hourly costs
 */
async function getRecentHourlyCosts(
  projectId: string,
  hours: number
): Promise<Array<{ timestamp: Date; cost: number }>> {
  const query = `
    SELECT 
      time_bucket as timestamp,
      sum(total_cost) as cost
    FROM cost_rollups
    WHERE project_id = {project_id: UUID}
      AND granularity = 'hourly'
      AND time_bucket >= now() - INTERVAL {hours: UInt32} HOUR
    GROUP BY timestamp
    ORDER BY timestamp ASC
  `;
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: { project_id: projectId, hours },
    });
    
    const data = await result.json<{ timestamp: string; cost: number }>();
    return data.data.map((row: { timestamp: string; cost: number }) => ({
      timestamp: new Date(row.timestamp),
      cost: row.cost,
    }));
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to get recent costs');
    return [];
  }
}

/**
 * Get historical cost statistics
 */
async function getHistoricalCostStats(
  projectId: string
): Promise<{ mean: number; stdDev: number }> {
  const query = `
    SELECT 
      avg(total_cost) as mean,
      stddevPop(total_cost) as stddev
    FROM cost_rollups
    WHERE project_id = {project_id: UUID}
      AND granularity = 'hourly'
      AND time_bucket >= now() - INTERVAL 30 DAY
      AND time_bucket < now() - INTERVAL 24 HOUR
  `;
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: { project_id: projectId },
    });
    
    const data = await result.json<{ mean: number; stddev: number }>();
    const row = data.data[0];
    
    return {
      mean: row?.mean || 0,
      stdDev: row?.stddev || 1,
    };
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to get historical cost stats');
    return { mean: 0, stdDev: 1 };
  }
}

/**
 * Calculate cost projection for end of period
 */
export async function projectEndOfPeriodCost(
  projectId: string,
  period: 'daily' | 'weekly' | 'monthly'
): Promise<{
  current_spend: number;
  projected_spend: number;
  days_remaining: number;
  average_daily_spend: number;
}> {
  const now = new Date();
  let startTime: Date;
  let endTime: Date;
  let daysRemaining: number;
  
  switch (period) {
    case 'daily':
      startTime = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      endTime = new Date(startTime);
      endTime.setDate(endTime.getDate() + 1);
      daysRemaining = 1 - (now.getHours() / 24);
      break;
    case 'weekly':
      const dayOfWeek = now.getDay();
      startTime = new Date(now);
      startTime.setDate(now.getDate() - dayOfWeek);
      startTime.setHours(0, 0, 0, 0);
      endTime = new Date(startTime);
      endTime.setDate(endTime.getDate() + 7);
      daysRemaining = 7 - dayOfWeek - (now.getHours() / 24);
      break;
    case 'monthly':
      startTime = new Date(now.getFullYear(), now.getMonth(), 1);
      endTime = new Date(now.getFullYear(), now.getMonth() + 1, 1);
      const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      daysRemaining = daysInMonth - now.getDate() + 1 - (now.getHours() / 24);
      break;
  }
  
  // Get current spend
  const currentSpend = await getCurrentSpendForPeriod(projectId, startTime);
  
  // Calculate days elapsed
  const msElapsed = now.getTime() - startTime.getTime();
  const daysElapsed = msElapsed / (1000 * 60 * 60 * 24);
  
  // Calculate average daily spend
  const averageDailySpend = daysElapsed > 0 ? currentSpend / daysElapsed : 0;
  
  // Project to end of period
  const projectedSpend = currentSpend + (averageDailySpend * daysRemaining);
  
  return {
    current_spend: currentSpend,
    projected_spend: projectedSpend,
    days_remaining: Math.ceil(daysRemaining),
    average_daily_spend: averageDailySpend,
  };
}

/**
 * Get current spend for a period
 */
async function getCurrentSpendForPeriod(
  projectId: string,
  startTime: Date
): Promise<number> {
  const query = `
    SELECT sum(total_cost) as total
    FROM cost_rollups
    WHERE project_id = {project_id: UUID}
      AND time_bucket >= parseDateTimeBestEffort({start_time: String})
  `;
  
  try {
    const result = await clickhouse.query({
      query,
      query_params: { 
        project_id: projectId, 
        start_time: startTime.toISOString() 
      },
    });
    
    const data = await result.json<{ total: number }>();
    return data.data[0]?.total || 0;
  } catch (error) {
    logger.error({ error, projectId }, 'Failed to get current spend');
    return 0;
  }
}

