import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, googleProvider } from '../firebase';
import { API_BASE_URL, buildApiUrl, formatApiHttpError } from './apiConfig';
import type { UserProfile } from '../types/store';

export interface AuthSessionState {
  ready: boolean;
  user: User | null;
  isAdmin: boolean;
  profile: UserProfile | null;
  backendError?: string | null;
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in first.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const url = buildApiUrl(input);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    const refreshedToken = await user.getIdToken(true);
    headers.set('Authorization', `Bearer ${refreshedToken}`);
    return fetch(url, { ...init, headers });
  }
  return res;
}

export async function optionalAuthFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  const headers = new Headers(init.headers);
  if (user) {
    const token = await user.getIdToken();
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(buildApiUrl(input), { ...init, headers });
}

export async function syncSessionWithServer(
  user: User
): Promise<{ isAdmin: boolean; profile: UserProfile | null; backendError: string | null }> {
  const meUrl = buildApiUrl('/api/auth/me');
  try {
    const token = await user.getIdToken();
    const res = await fetch(meUrl, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) {
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      const backendError = formatApiHttpError(res.status, payload.error, meUrl, API_BASE_URL);
      const fallbackAdmin =
        res.status !== 401 &&
        res.status !== 403 &&
        Boolean(user.emailVerified) &&
        user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
      return { isAdmin: fallbackAdmin, profile: null, backendError };
    }
    const data = (await res.json()) as {
      isAdmin: boolean;
      user?: {
        uid: string;
        email: string;
        displayName: string;
        role: string;
        phone: string;
        defaultAddress: string;
        defaultCity: string;
        defaultPincode: string;
        createdAt: string;
        updatedAt: string;
      };
    };

    const profile: UserProfile | null = data.user
      ? {
          uid: data.user.uid,
          email: data.user.email,
          displayName: data.user.displayName,
          role: data.user.role,
          phone: data.user.phone,
          defaultAddress: data.user.defaultAddress,
          defaultCity: data.user.defaultCity,
          defaultPincode: data.user.defaultPincode,
          createdAt: data.user.createdAt ?? new Date().toISOString(),
          updatedAt: data.user.updatedAt ?? new Date().toISOString(),
        }
      : null;

    return { isAdmin: Boolean(data.isAdmin), profile, backendError: null };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to reach the STARLITES backend API.';
    const fallbackAdmin =
      Boolean(user.emailVerified) &&
      user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
    return { isAdmin: fallbackAdmin, profile: null, backendError: message };
  }
}

export async function saveUserDeliveryDefaults(defaults: {
  displayName: string;
  phone: string;
  address: string;
  city: string;
  pincode: string;
}): Promise<void> {
  const res = await authFetch('/api/my/profile', {
    method: 'PUT',
    body: JSON.stringify(defaults),
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      formatApiHttpError(res.status, payload.error, buildApiUrl('/api/my/profile'))
    );
  }
}

export function formatAuthErrorMessage(err: unknown): string | null {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (raw.includes('popup-closed-by-user') || raw.includes('cancelled-popup-request')) {
    return null;
  }
  if (raw.includes('auth/unauthorized-domain')) {
    const host =
      typeof window !== 'undefined' && window.location.hostname
        ? window.location.hostname
        : 'this domain';
    return `Domain "${host}" is not authorized for Google Sign-In yet. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (raw.includes('auth/popup-blocked')) {
    return 'Google Sign-In popup was blocked by your browser. Please allow popups for this site and try again.';
  }
  if (raw.includes('auth/network-request-failed')) {
    return 'Network error while connecting to Google Sign-In. Check your internet connection, disable any VPN, ad-blocker, or Private DNS blocking Google/Firebase domains, and try again.';
  }
  return raw || 'Unable to complete Google Sign-In. Please try again.';
}

export async function signInWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutUser(): Promise<void> {
  await firebaseSignOut(auth);
}

export function subscribeToAuthState(
  callback: (state: AuthSessionState) => void
): () => void {
  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      callback({
        ready: true,
        user: null,
        isAdmin: false,
        profile: null,
        backendError: null,
      });
      return;
    }
    const { isAdmin, profile, backendError } = await syncSessionWithServer(user);
    callback({
      ready: true,
      user,
      isAdmin,
      profile,
      backendError,
    });
  });
}
