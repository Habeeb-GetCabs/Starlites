import fs from 'node:fs';
import path from 'node:path';
import type { PoolConfig } from 'pg';

const INSTANCE_NAME_PATTERN = /^[a-z0-9-]+:[a-z0-9-]+:[a-z0-9-]+$/i;

const TRANSIENT_PG_CODES = new Set([
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'ECONNABORTED',
  'EAI_AGAIN',
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '08000', // connection_exception
  '08003', // connection_does_not_exist
  '08006', // connection_failure
  '08001', // sqlclient_unable_to_establish_sqlconnection
  '08004', // sqlserver_rejected_establishment_of_sqlconnection
]);

const TRANSIENT_MESSAGE_PATTERNS = [
  /connection terminated unexpectedly/i,
  /connection terminated due to connection timeout/i,
  /server closed the connection unexpectedly/i,
  /terminating connection due to administrator command/i,
  /client has encountered a connection error and is not queryable/i,
  /read econnreset/i,
  /write epipe/i,
];

export type DbConnectionMode = 'database_url' | 'unix_socket' | 'tcp' | 'unconfigured';

export interface ResolvedPoolConfig {
  config: PoolConfig;
  mode: DbConnectionMode;
  socketDirExists?: boolean;
  socketFileExists?: boolean;
  socketPathPrefix?: '/cloudsql/' | '/app/cloudsql/' | 'custom_unix';
  hasPgSslMode: boolean;
  missingKeys: string[];
}

export interface SafeDbErrorInfo {
  code: string;
  message: string;
  syscall?: string;
  causeName?: string;
  causeMessage?: string;
  transient: boolean;
}

function parsePoolMax(raw?: string): number {
  const parsed = Number.parseInt((raw ?? '').trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 5;
  return Math.min(parsed, 20);
}

export function resolveSqlHost(
  rawHost?: string,
  existsFn: (p: string) => boolean = fs.existsSync
): string | undefined {
  let host = (rawHost ?? '').trim();
  if (!host) return undefined;

  // node-postgres expects the Unix socket directory, not the .s.PGSQL.5432 socket file itself.
  host = host.replace(/\/\.s\.PGSQL\.\d+$/i, '');
  host = host.replace(/\/+$/, '');
  if (!host) return undefined;

  if (host.startsWith('/app/cloudsql/')) {
    if (existsFn(host)) return host;
    const cloudRunPath = host.replace(/^\/app\/cloudsql\//, '/cloudsql/');
    if (existsFn(cloudRunPath)) return cloudRunPath;
    return host;
  }

  if (host.startsWith('/cloudsql/')) {
    if (existsFn(host)) return host;
    const localProxyPath = host.replace(/^\/cloudsql\//, '/app/cloudsql/');
    if (existsFn(localProxyPath)) return localProxyPath;
    return host;
  }

  if (INSTANCE_NAME_PATTERN.test(host)) {
    const cloudRunPath = `/cloudsql/${host}`;
    if (existsFn(cloudRunPath)) return cloudRunPath;
    const localProxyPath = `/app/cloudsql/${host}`;
    if (existsFn(localProxyPath)) return localProxyPath;
    return cloudRunPath;
  }

  return host;
}

function normalizeDatabaseUrlSocketHost(
  rawUrl: string,
  existsFn: (p: string) => boolean
): string {
  try {
    const parsed = new URL(rawUrl);
    const queryHost = parsed.searchParams.get('host');
    if (queryHost) {
      const resolved = resolveSqlHost(queryHost, existsFn);
      if (resolved && resolved !== queryHost) {
        parsed.searchParams.set('host', resolved);
        return parsed.toString();
      }
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

export function buildPoolConfig(
  env: Record<string, string | undefined> = process.env,
  existsFn: (p: string) => boolean = fs.existsSync
): ResolvedPoolConfig {
  const max = parsePoolMax(env['PG_POOL_MAX']);
  const commonPoolOptions: Pick<
    PoolConfig,
    'max' | 'idleTimeoutMillis' | 'connectionTimeoutMillis' | 'keepAlive' | 'keepAliveInitialDelayMillis'
  > = {
    max,
    // Keep pools modest and recycle idle sockets quickly for Cloud Run + Cloud SQL proxy.
    idleTimeoutMillis: 15000,
    connectionTimeoutMillis: 20000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
  };

  const hasPgSslMode = Boolean((env['PGSSLMODE'] ?? '').trim());
  const databaseUrl = (env['DATABASE_URL'] ?? '').trim();
  const rawHost = (
    env['SQL_HOST'] ??
    env['INSTANCE_CONNECTION_NAME'] ??
    env['PGHOST'] ??
    ''
  ).trim();

  if (databaseUrl && !rawHost) {
    return {
      config: {
        connectionString: normalizeDatabaseUrlSocketHost(databaseUrl, existsFn),
        ...commonPoolOptions,
      },
      mode: 'database_url',
      hasPgSslMode,
      missingKeys: [],
    };
  }

  const host = resolveSqlHost(rawHost, existsFn);
  const user = (env['SQL_USER'] ?? env['PGUSER'] ?? '').trim() || undefined;
  // Preserve intentional whitespace in passwords.
  const password = env['SQL_PASSWORD'] ?? env['PGPASSWORD'];
  const database = (env['SQL_DB_NAME'] ?? env['PGDATABASE'] ?? '').trim() || undefined;
  const rawPort = (env['SQL_PORT'] ?? env['PGPORT'] ?? '').trim();
  const parsedPort = rawPort ? Number.parseInt(rawPort, 10) : undefined;
  const port = parsedPort && Number.isFinite(parsedPort) ? parsedPort : 5432;

  const missingKeys = [
    !host ? 'SQL_HOST' : null,
    !user ? 'SQL_USER' : null,
    !password ? 'SQL_PASSWORD' : null,
    !database ? 'SQL_DB_NAME' : null,
  ].filter((k): k is string => Boolean(k));

  const isUnixSocket = Boolean(host && host.startsWith('/'));
  const mode: DbConnectionMode = !host
    ? 'unconfigured'
    : isUnixSocket
      ? 'unix_socket'
      : 'tcp';

  const socketDirExists = isUnixSocket && host ? existsFn(host) : undefined;
  const socketFileExists =
    isUnixSocket && host ? existsFn(path.join(host, `.s.PGSQL.${port}`)) : undefined;
  const socketPathPrefix: ResolvedPoolConfig['socketPathPrefix'] = !isUnixSocket || !host
    ? undefined
    : host.startsWith('/cloudsql/')
      ? '/cloudsql/'
      : host.startsWith('/app/cloudsql/')
        ? '/app/cloudsql/'
        : 'custom_unix';

  return {
    config: {
      host,
      port,
      user,
      password,
      database,
      ...commonPoolOptions,
      // Unix socket connections to Cloud SQL Auth Proxy do not use pg-level TLS.
      ...(isUnixSocket ? { ssl: false } : {}),
    },
    mode,
    ...(socketDirExists !== undefined ? { socketDirExists } : {}),
    ...(socketFileExists !== undefined ? { socketFileExists } : {}),
    ...(socketPathPrefix ? { socketPathPrefix } : {}),
    hasPgSslMode,
    missingKeys,
  };
}

function redactCredentials(text: string): string {
  return text.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[redacted]');
}

export function isTransientDbError(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 6; depth++) {
    if (!current || typeof current !== 'object') break;
    const obj = current as {
      code?: unknown;
      message?: unknown;
      cause?: unknown;
      errors?: unknown[];
    };

    if (typeof obj.code === 'string' && TRANSIENT_PG_CODES.has(obj.code.toUpperCase())) {
      return true;
    }

    if (
      typeof obj.message === 'string' &&
      TRANSIENT_MESSAGE_PATTERNS.some((pattern) => pattern.test(obj.message as string))
    ) {
      return true;
    }

    if (Array.isArray(obj.errors) && obj.errors.length > 0) {
      current = obj.errors[0];
      continue;
    }
    if (obj.cause) {
      current = obj.cause;
      continue;
    }
    break;
  }
  return false;
}

export function extractSafeDbErrorInfo(err: unknown): SafeDbErrorInfo {
  let current: unknown = err;
  let foundCode: string | undefined;
  let foundSyscall: string | undefined;
  let foundMessage: string | undefined;
  let deepestName: string | undefined;
  let deepestMessage: string | undefined;

  for (let depth = 0; depth < 6; depth++) {
    if (!current || typeof current !== 'object') break;
    const obj = current as {
      name?: unknown;
      code?: unknown;
      syscall?: unknown;
      message?: unknown;
      cause?: unknown;
      errors?: unknown[];
    };

    if (typeof obj.name === 'string' && obj.name.trim()) {
      deepestName = obj.name.trim();
    }
    if (typeof obj.message === 'string' && obj.message.trim()) {
      deepestMessage = obj.message.trim();
    }
    if (!foundCode && typeof obj.code === 'string' && obj.code.trim()) {
      foundCode = obj.code.trim();
      foundMessage = typeof obj.message === 'string' ? obj.message.trim() : undefined;
      foundSyscall = typeof obj.syscall === 'string' ? obj.syscall.trim() : undefined;
      break;
    }

    if (Array.isArray(obj.errors) && obj.errors.length > 0) {
      current = obj.errors[0];
      continue;
    }
    if (obj.cause) {
      current = obj.cause;
      continue;
    }
    break;
  }

  const outerMessage =
    err instanceof Error ? err.message : typeof err === 'string' ? err : 'Database query failed';
  const chosenMessage = foundMessage || deepestMessage || outerMessage;
  const includeCause = Boolean(
    !foundCode &&
      deepestMessage &&
      deepestMessage !== outerMessage
  );

  return {
    code: foundCode ?? 'UNKNOWN',
    message: redactCredentials(foundCode ? chosenMessage : outerMessage),
    ...(foundSyscall ? { syscall: foundSyscall } : {}),
    ...(includeCause && deepestName ? { causeName: deepestName } : {}),
    ...(includeCause && deepestMessage
      ? { causeMessage: redactCredentials(deepestMessage) }
      : {}),
    transient: isTransientDbError(err),
  };
}
