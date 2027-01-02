import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { extractSafeDbErrorInfo } from '../db/dbConfig.ts';
import { db, getPoolStats, withDbRetry } from '../db/index.ts';
import { users } from '../db/schema.ts';

const BOOTSTRAPPED_ADMIN_EMAILS = new Set(
  [
    'basheer222@gmail.com',
    ...(process.env['ADMIN_EMAILS'] ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  ].map((s) => s.toLowerCase())
);

export function isAllowlistedAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return BOOTSTRAPPED_ADMIN_EMAILS.has(email.trim().toLowerCase());
}

export interface AuthUserRecord {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  role: string;
  phone: string;
  defaultAddress: string;
  defaultCity: string;
  defaultPincode: string;
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: AuthUserRecord;
}

export async function syncFirebaseUser(decoded: DecodedIdToken): Promise<AuthUserRecord> {
  const email = (decoded.email ?? '').trim();
  const displayName =
    typeof decoded.name === 'string' && decoded.name.trim()
      ? decoded.name.trim().slice(0, 120)
      : email.split('@')[0] || 'STARLITES Customer';

  const shouldBootstrapAdmin =
    Boolean(decoded.email_verified) && isAllowlistedAdminEmail(email);

  const [existing] = await withDbRetry('auth_lookup_user', () =>
    db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1)
  );

  if (existing) {
    const nextRole =
      existing.role === 'admin' || shouldBootstrapAdmin ? 'admin' : existing.role;
    if (existing.email !== email || existing.role !== nextRole) {
      const [updated] = await db
        .update(users)
        .set({
          email,
          role: nextRole,
          displayName: existing.displayName || displayName,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.id))
        .returning();
      return updated;
    }
    return existing;
  }

  const [inserted] = await db
    .insert(users)
    .values({
      uid: decoded.uid,
      email,
      displayName,
      role: shouldBootstrapAdmin ? 'admin' : 'customer',
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email,
        role: shouldBootstrapAdmin ? 'admin' : 'customer',
        updatedAt: new Date(),
      },
    })
    .returning();

  return inserted;
}

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next();
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    req.dbUser = await syncFirebaseUser(decoded);
  } catch (err) {
    console.warn('Optional auth token ignored:', err instanceof Error ? err.message : err);
  }
  next();
};

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is empty.' });
    return;
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  req.user = decoded;
  try {
    req.dbUser = await syncFirebaseUser(decoded);
  } catch (error) {
    console.error('Database error while syncing signed-in user:', {
      ...extractSafeDbErrorInfo(error),
      pool: getPoolStats(),
    });
    res.status(503).json({
      error:
        'Database connection is currently unavailable on the server. Verify Cloud SQL is attached and SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME are configured.',
    });
    return;
  }
  next();
};

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  await requireAuth(req, res, async () => {
    const isAdmin =
      req.dbUser?.role === 'admin' ||
      (Boolean(req.user?.email_verified) && isAllowlistedAdminEmail(req.user?.email));

    if (!isAdmin) {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    next();
  });
};
