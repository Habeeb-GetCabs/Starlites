import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, googleProvider } from '../firebase';
import type { UserProfile } from '../types/store';

export interface AuthSessionState {
  ready: boolean;
  user: User | null;
  isAdmin: boolean;
  profile: UserProfile | null;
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
  return fetch(input, { ...init, headers });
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
  return fetch(input, { ...init, headers });
}

export async function syncSessionWithServer(
  user: User
): Promise<{ isAdmin: boolean; profile: UserProfile | null }> {
  try {
    const token = await user.getIdToken();
    const res = await fetch('/api/auth/me', {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) {
      const fallbackAdmin =
        Boolean(user.emailVerified) &&
        user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
      return { isAdmin: fallbackAdmin, profile: null };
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

    return { isAdmin: Boolean(data.isAdmin), profile };
  } catch {
    return { isAdmin: false, profile: null };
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
    throw new Error('Failed to save delivery defaults.');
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
      });
      return;
    }
    const { isAdmin, profile } = await syncSessionWithServer(user);
    callback({
      ready: true,
      user,
      isAdmin,
      profile,
    });
  });
}
