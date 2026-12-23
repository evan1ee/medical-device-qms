import { join } from 'node:path';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { migrateDatabase } from '../packages/kernel/src/index.ts';
import { startPostgres } from '../packages/testing/src/index.ts';

declare module 'vitest' { export interface ProvidedContext { postgresUrl: string } }

export default async function setup(project: TestProject) {
  const server = await startPostgres();
  const client = new pg.Client({ connectionString: server.url });
  await client.connect();
  await client.query('create database qms_template');
  const template = new URL(server.url); template.pathname = '/qms_template';
  const owner = new pg.Pool({ connectionString: template.href });
  await migrateDatabase(owner, join(import.meta.dirname, '../db/migrations'));
  await owner.end();
  await client.query('create role qms_app_login login in role qms_app; create role qms_sealer_login login in role qms_sealer; create role qms_backup_login login in role qms_backup');
  await client.end();
  project.provide('postgresUrl', server.url);
  return () => server.stop();
}
