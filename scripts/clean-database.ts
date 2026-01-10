#!/usr/bin/env tsx

/**
 * Database Cleaning Script
 * Cleans all data from ClickHouse tables for fresh start
 */

import { createClient } from '@clickhouse/client';
import { config } from 'dotenv';

// Load environment variables
config();

const clickhouse = createClient({
  url: `http://${process.env.CLICKHOUSE_HOST || 'localhost'}:${process.env.CLICKHOUSE_PORT || '18123'}`,
  database: process.env.CLICKHOUSE_DATABASE || 'intercept',
  username: process.env.CLICKHOUSE_USERNAME || 'default',
  password: process.env.CLICKHOUSE_PASSWORD || 'clickhouse123'
});

async function cleanDatabase() {
  console.log('🧹 Starting database cleanup...');

  try {
    // List of tables to clean (in dependency order)
    const tablesToClean = [
      'spans',
      'traces', 
      'sessions',
      'mcp_tools',
      'mcp_resources',
      'mcp_prompts',
      'mcp_servers',
      'projects',
      'budgets'
    ];

    // List of materialized views to drop and recreate
    const materializedViews = [
      'mv_session_summary_daily',
      'mv_project_activity_daily', 
      'mv_user_activity_by_project',
      'mv_mcp_tool_usage_daily',
      'mv_mcp_server_health_hourly',
      'mv_mcp_resource_access_daily',
      'mv_mcp_operations_daily',
      'mv_mcp_prompt_usage_daily',
      'mv_cost_daily',
      'mv_model_usage_daily',
      'mv_user_activity_daily',
      'mv_trace_summary_hourly'
    ];

    // Drop materialized views first
    console.log('📊 Dropping materialized views...');
    for (const view of materializedViews) {
      try {
        await clickhouse.command({
          query: `DROP VIEW IF EXISTS ${view}`,
        });
        console.log(`   ✓ Dropped view: ${view}`);
      } catch (error) {
        console.log(`   ⚠️  Could not drop view ${view}: ${error}`);
      }
    }

    // Clean tables
    console.log('🗑️  Cleaning tables...');
    for (const table of tablesToClean) {
      try {
        await clickhouse.command({
          query: `TRUNCATE TABLE IF EXISTS ${table}`,
        });
        console.log(`   ✓ Cleaned table: ${table}`);
      } catch (error) {
        console.log(`   ⚠️  Could not clean table ${table}: ${error}`);
      }
    }

    // Re-run the schema initialization files to recreate views
    console.log('🔄 Recreating materialized views...');
    
    // Re-run the schema initialization files to recreate views
    const schemaFiles = [
      '002_add_rag_fields.sql',
      '003_create_prompt_tables.sql', 
      '004_add_mcp_support.sql',
      '005_multi_project_support.sql'
    ];

    for (const file of schemaFiles) {
      try {
        const fs = await import('fs');
        const path = await import('path');
        const { fileURLToPath } = await import('url');
        
        const __filename = fileURLToPath(import.meta.url);
        const __dirname = path.dirname(__filename);
        
        const schemaPath = path.join(__dirname, 'clickhouse', 'init', file);
        if (fs.existsSync(schemaPath)) {
          const schema = fs.readFileSync(schemaPath, 'utf8');
          
          // Split by semicolon and execute each statement
          const statements = schema
            .split(';')
            .map(s => s.trim())
            .filter(s => s.length > 0 && !s.startsWith('--'));

          for (const statement of statements) {
            if (statement.includes('CREATE MATERIALIZED VIEW')) {
              try {
                await clickhouse.command({ query: statement });
              } catch (error) {
                // Ignore errors for views that already exist
                if (!error.toString().includes('already exists')) {
                  console.log(`   ⚠️  Error in ${file}: ${error}`);
                }
              }
            }
          }
          console.log(`   ✓ Processed schema: ${file}`);
        }
      } catch (error) {
        console.log(`   ⚠️  Could not process schema ${file}: ${error}`);
      }
    }

    console.log('');
    console.log('✅ Database cleanup completed successfully!');
    console.log('');
    console.log('📝 Next steps:');
    console.log('   1. Run: npm run seed:multi-project');
    console.log('   2. Start the development server: npm run dev');
    console.log('');

  } catch (error) {
    console.error('❌ Database cleanup failed:', error);
    process.exit(1);
  }
}

// Handle command line arguments
const args = process.argv.slice(2);
const force = args.includes('--force') || args.includes('-f');

if (!force) {
  console.log('⚠️  This will delete ALL data from the database!');
  console.log('   Run with --force flag to confirm: npm run db:clean -- --force');
  process.exit(0);
}

cleanDatabase();