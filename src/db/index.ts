import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { buildPoolConfig, extractSafeDbErrorInfo, isTransientDbError } from './dbConfig.ts';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export interface PoolStats {
  totalCount: number;
  idleCount: number;
  waitingCount: number;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const resolved = buildPoolConfig();

    console.info('[db] Initializing PostgreSQL pool', {
      mode: resolved.mode,
      ...(resolved.socketPathPrefix ? { socketPathPrefix: resolved.socketPathPrefix } : {}),
      ...(resolved.socketDirExists !== undefined
        ? { socketDirExists: resolved.socketDirExists }
        : {}),
      ...(resolved.socketFileExists !== undefined
        ? { socketFileExists: resolved.socketFileExists }
        : {}),
      hasPgSslMode: resolved.hasPgSslMode,
      max: resolved.config.max,
      idleTimeoutMillis: resolved.config.idleTimeoutMillis,
      connectionTimeoutMillis: resolved.config.connectionTimeoutMillis,
      keepAlive: resolved.config.keepAlive,
      sslDisabled: resolved.config.ssl === false,
      missingEnvKeys: resolved.missingKeys,
    });

    global._postgresPool = new Pool(resolved.config);

    global._postgresPool.on('error', (err) => {
      console.error('[db] Idle SQL pool client error:', {
        ...extractSafeDbErrorInfo(err),
        pool: getPoolStats(),
      });
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });

export function getPoolStats(): PoolStats {
  return {
    totalCount: pool.totalCount,
    idleCount: pool.idleCount,
    waitingCount: pool.waitingCount,
  };
}

export async function withDbRetry<T>(
  operationLabel: string,
  fn: () => Promise<T>,
  maxAttempts = 2
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const transient = isTransientDbError(err);
      if (!transient || attempt >= maxAttempts) {
        throw err;
      }
      console.warn(`[db] Transient DB error during ${operationLabel}; retrying (${attempt}/${maxAttempts})`, {
        ...extractSafeDbErrorInfo(err),
        pool: getPoolStats(),
      });
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }
  }
  throw lastError;
}

export async function checkDatabaseHealth(): Promise<void> {
  await withDbRetry('health_check', async () => {
    await db.execute(sql`SELECT 1`);
  });
}

export async function closePool(): Promise<void> {
  if (global._postgresPool) {
    const activePool = global._postgresPool;
    global._postgresPool = undefined;
    await activePool.end();
  }
}
