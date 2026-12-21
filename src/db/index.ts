import fs from 'node:fs';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const INSTANCE_NAME_PATTERN = /^[a-z0-9-]+:[a-z0-9-]+:[a-z0-9-]+$/i;

function resolveSqlHost(rawHost?: string): string | undefined {
  const host = (rawHost ?? '').trim();
  if (!host) return undefined;

  if (host.startsWith('/app/cloudsql/')) {
    if (fs.existsSync(host)) return host;
    const cloudRunPath = host.replace(/^\/app\/cloudsql\//, '/cloudsql/');
    if (fs.existsSync(cloudRunPath)) return cloudRunPath;
    return host;
  }

  if (host.startsWith('/cloudsql/')) {
    if (fs.existsSync(host)) return host;
    const localProxyPath = host.replace(/^\/cloudsql\//, '/app/cloudsql/');
    if (fs.existsSync(localProxyPath)) return localProxyPath;
    return host;
  }

  if (INSTANCE_NAME_PATTERN.test(host)) {
    const cloudRunPath = `/cloudsql/${host}`;
    if (fs.existsSync(cloudRunPath)) return cloudRunPath;
    const localProxyPath = `/app/cloudsql/${host}`;
    if (fs.existsSync(localProxyPath)) return localProxyPath;
    return cloudRunPath;
  }

  return host;
}

function buildPoolConfig(): PoolConfig {
  const databaseUrl = (process.env['DATABASE_URL'] ?? '').trim();
  const rawHost = (process.env['SQL_HOST'] ?? '').trim();
  const instanceName = (process.env['INSTANCE_CONNECTION_NAME'] ?? '').trim();

  if (databaseUrl && !rawHost) {
    return {
      connectionString: databaseUrl,
      max: 10,
      connectionTimeoutMillis: 15000,
    };
  }

  const host = resolveSqlHost(rawHost || instanceName);
  const user = (process.env['SQL_USER'] ?? '').trim() || undefined;
  const password = process.env['SQL_PASSWORD'];
  const database = (process.env['SQL_DB_NAME'] ?? '').trim() || undefined;

  const missingKeys = [
    !host ? 'SQL_HOST' : null,
    !user ? 'SQL_USER' : null,
    !password ? 'SQL_PASSWORD' : null,
    !database ? 'SQL_DB_NAME' : null,
  ].filter(Boolean);

  if (missingKeys.length > 0) {
    console.warn(
      `[db] Missing database environment variables: ${missingKeys.join(', ')}`
    );
  }

  return {
    host,
    user,
    password,
    database,
    max: 10,
    connectionTimeoutMillis: 15000,
  };
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool(buildPoolConfig());

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });
