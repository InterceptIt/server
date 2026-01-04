import { v4 as uuidv4 } from 'uuid';
import { ClickHouseClient } from '@clickhouse/client';
import { getClickHouseClient } from '../../db/clickhouse.js';
import { logger } from '../../lib/logger.js';
import { toClickHouseDateTime } from '../../lib/datetime.js';
import {
  Deployment,
  DeploymentEnvironment,
  DeploymentStatus,
  DeployPromptInput,
  UpdateCanaryInput,
} from '../../domain/prompt.js';

export class DeploymentService {
  private client: ClickHouseClient;
  private projectId: string;
  private userId: string;

  constructor(projectId: string, userId: string = 'system') {
    this.client = getClickHouseClient();
    this.projectId = projectId;
    this.userId = userId;
  }

  /**
   * Deploy a prompt version to an environment
   */
  async deploy(promptId: string, input: DeployPromptInput): Promise<Deployment> {
    const deploymentId = uuidv4();
    const now = new Date();

    // Check if there's an active deployment for this environment
    const existing = await this.getActiveDeployment(promptId, input.environment);
    
    // If canary deployment (traffic < 100%), mark as rolling out
    const status: DeploymentStatus = 
      input.traffic_percentage && input.traffic_percentage < 100 
        ? 'rolling_out' 
        : 'active';

    const deployment: Deployment = {
      deployment_id: deploymentId,
      prompt_id: promptId,
      project_id: this.projectId,
      version: input.version,
      environment: input.environment,
      traffic_percentage: input.traffic_percentage ?? 100,
      deployed_by: this.userId,
      deployed_at: toClickHouseDateTime(now) as any,
      rollback_from: null,
      status,
    };

    // Insert new deployment
    await this.client.insert({
      table: 'prompt_deployments',
      values: [deployment],
      format: 'JSONEachRow',
    });

    // If replacing existing deployment, mark it as rolled back
    if (existing && existing.deployment_id !== deploymentId) {
      await this.updateDeploymentStatus(existing.deployment_id, 'rolled_back');
    }

    // Update prompt's environment version
    await this.updatePromptEnvironmentVersion(promptId, input.environment, input.version);

    logger.info(
      { 
        deploymentId, 
        promptId, 
        version: input.version, 
        environment: input.environment,
        traffic: input.traffic_percentage 
      }, 
      'Prompt deployed'
    );

    return deployment;
  }

  /**
   * Get active deployment for an environment
   */
  async getActiveDeployment(
    promptId: string, 
    environment: DeploymentEnvironment
  ): Promise<Deployment | null> {
    const query = `
      SELECT *
      FROM prompt_deployments
      WHERE prompt_id = {promptId: UUID}
        AND project_id = {projectId: UUID}
        AND environment = {environment: String}
        AND status IN ('active', 'rolling_out')
      ORDER BY deployed_at DESC
      LIMIT 1
    `;

    const result = await this.client.query({
      query,
      query_params: {
        promptId,
        projectId: this.projectId,
        environment,
      },
      format: 'JSONEachRow',
    });

    const rows = await result.json<any>();
    const data = Array.isArray(rows) ? rows : [];
    return data.length > 0 ? data[0] as Deployment : null;
  }

  /**
   * List all deployments for a prompt
   */
  async listDeployments(promptId: string): Promise<Deployment[]> {
    const query = `
      SELECT *
      FROM prompt_deployments
      WHERE prompt_id = {promptId: UUID}
        AND project_id = {projectId: UUID}
      ORDER BY deployed_at DESC
      LIMIT 100
    `;

    const result = await this.client.query({
      query,
      query_params: {
        promptId,
        projectId: this.projectId,
      },
      format: 'JSONEachRow',
    });

    const rows = await result.json<any>();
    return Array.isArray(rows) ? rows as Deployment[] : [];
  }

  /**
   * Get deployment by ID
   */
  async getById(deploymentId: string): Promise<Deployment | null> {
    const query = `
      SELECT *
      FROM prompt_deployments
      WHERE deployment_id = {deploymentId: UUID}
        AND project_id = {projectId: UUID}
      LIMIT 1
    `;

    const result = await this.client.query({
      query,
      query_params: {
        deploymentId,
        projectId: this.projectId,
      },
      format: 'JSONEachRow',
    });

    const rows = await result.json<any>();
    const data = Array.isArray(rows) ? rows : [];
    return data.length > 0 ? data[0] as Deployment : null;
  }

  /**
   * Rollback a deployment (creates new deployment with previous version)
   */
  async rollback(
    promptId: string, 
    environment: DeploymentEnvironment
  ): Promise<Deployment> {
    // Get current deployment
    const current = await this.getActiveDeployment(promptId, environment);
    if (!current) {
      throw new Error(`No active deployment found for ${environment}`);
    }

    // Get previous deployment
    const query = `
      SELECT *
      FROM prompt_deployments
      WHERE prompt_id = {promptId: UUID}
        AND project_id = {projectId: UUID}
        AND environment = {environment: String}
        AND deployed_at < {currentDeployedAt: DateTime64(3)}
        AND status = 'active'
      ORDER BY deployed_at DESC
      LIMIT 1
    `;

    const result = await this.client.query({
      query,
      query_params: {
        promptId,
        projectId: this.projectId,
        environment,
        currentDeployedAt: typeof current.deployed_at === 'string' 
          ? current.deployed_at 
          : toClickHouseDateTime(current.deployed_at),
      },
      format: 'JSONEachRow',
    });

    const rows = await result.json<any>();
    const data = Array.isArray(rows) ? rows : [];
    if (data.length === 0) {
      throw new Error('No previous deployment found to rollback to');
    }

    const previous = data[0] as Deployment;

    // Create new deployment with previous version
    const rollbackDeployment = await this.deploy(promptId, {
      version: previous.version,
      environment,
      traffic_percentage: 100,
    });

    // Update rollback reference
    await this.client.command({
      query: `
        ALTER TABLE prompt_deployments
        UPDATE rollback_from = {rollbackFrom: UInt32}
        WHERE deployment_id = {deploymentId: UUID}
      `,
      query_params: {
        deploymentId: rollbackDeployment.deployment_id,
        rollbackFrom: current.version,
      },
    });

    logger.info(
      { 
        promptId, 
        environment, 
        fromVersion: current.version, 
        toVersion: previous.version 
      }, 
      'Deployment rolled back'
    );

    return rollbackDeployment;
  }

  /**
   * Update canary traffic percentage
   */
  async updateCanaryTraffic(
    promptId: string,
    environment: DeploymentEnvironment,
    input: UpdateCanaryInput
  ): Promise<void> {
    const deployment = await this.getActiveDeployment(promptId, environment);
    if (!deployment) {
      throw new Error(`No active deployment found for ${environment}`);
    }

    const newStatus: DeploymentStatus = 
      input.traffic_percentage === 100 ? 'active' : 'rolling_out';

    await this.client.command({
      query: `
        ALTER TABLE prompt_deployments
        UPDATE 
          traffic_percentage = {trafficPercentage: UInt8},
          status = {status: String}
        WHERE deployment_id = {deploymentId: UUID}
      `,
      query_params: {
        deploymentId: deployment.deployment_id,
        trafficPercentage: input.traffic_percentage,
        status: newStatus,
      },
    });

    logger.info(
      { 
        deploymentId: deployment.deployment_id, 
        traffic: input.traffic_percentage,
        status: newStatus
      }, 
      'Canary traffic updated'
    );
  }

  /**
   * Get deployment statistics
   */
  async getDeploymentStats(promptId: string): Promise<{
    total_deployments: number;
    environments: Record<DeploymentEnvironment, {
      current_version: number | null;
      last_deployed: Date | null;
      deployment_count: number;
    }>;
  }> {
    const deployments = await this.listDeployments(promptId);

    const stats = {
      total_deployments: deployments.length,
      environments: {
        production: { current_version: null, last_deployed: null, deployment_count: 0 },
        staging: { current_version: null, last_deployed: null, deployment_count: 0 },
        development: { current_version: null, last_deployed: null, deployment_count: 0 },
      } as Record<DeploymentEnvironment, any>,
    };

    for (const env of Object.keys(stats.environments) as DeploymentEnvironment[]) {
      const envDeployments = deployments.filter(d => d.environment === env);
      const active = envDeployments.find(d => d.status === 'active' || d.status === 'rolling_out');

      stats.environments[env] = {
        current_version: active?.version ?? null,
        last_deployed: active?.deployed_at ?? null,
        deployment_count: envDeployments.length,
      };
    }

    return stats;
  }

  /**
   * Update deployment status
   */
  private async updateDeploymentStatus(
    deploymentId: string, 
    status: DeploymentStatus
  ): Promise<void> {
    await this.client.command({
      query: `
        ALTER TABLE prompt_deployments
        UPDATE status = {status: String}
        WHERE deployment_id = {deploymentId: UUID}
      `,
      query_params: {
        deploymentId,
        status,
      },
    });
  }

  /**
   * Update prompt's environment version field
   */
  private async updatePromptEnvironmentVersion(
    promptId: string,
    environment: DeploymentEnvironment,
    version: number
  ): Promise<void> {
    const field = environment === 'production' 
      ? 'production_version' 
      : environment === 'staging' 
        ? 'staging_version' 
        : null;

    if (!field) return; // Don't update for development

    await this.client.command({
      query: `
        ALTER TABLE prompts
        UPDATE ${field} = {version: UInt32}
        WHERE prompt_id = {promptId: UUID}
      `,
      query_params: {
        promptId,
        version,
      },
    });
  }
}
