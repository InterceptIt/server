#!/usr/bin/env tsx
/**
 * List all projects in the database
 */

import { query } from '../src/db/clickhouse.js';

interface Project {
  project_id: string;
  name: string;
  display_name: string;
  status: string;
  created_at: string;
}

async function listProjects() {
  try {
    console.log('📋 Fetching all projects...\n');

    const projects = await query<Project>(`
      SELECT 
        project_id,
        name,
        display_name,
        status,
        created_at
      FROM projects
      ORDER BY created_at DESC
    `);

    if (projects.length === 0) {
      console.log('No projects found in database.');
      return;
    }

    console.log(`Found ${projects.length} project(s):\n`);
    
    projects.forEach((project, index) => {
      console.log(`${index + 1}. ${project.display_name}`);
      console.log(`   ID: ${project.project_id}`);
      console.log(`   Name (slug): ${project.name}`);
      console.log(`   Status: ${project.status}`);
      console.log(`   Created: ${project.created_at}`);
      console.log('');
    });

  } catch (error) {
    console.error('❌ Error listing projects:', error);
    process.exit(1);
  }
}

listProjects();
