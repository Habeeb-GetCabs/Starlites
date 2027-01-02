export function normalizeApiBaseUrl(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return '';
  }
}

function readEnvApiBaseUrl(): string {
  const meta = import.meta as unknown as { env?: Record<string, string | undefined> };
  return normalizeApiBaseUrl(meta?.env?.['VITE_API_BASE_URL']);
}

export const API_BASE_URL = readEnvApiBaseUrl();

export function buildApiUrl(path: string, baseUrl: string = API_BASE_URL): string {
  const trimmedPath = path.trim();
  if (/^https?:\/\//i.test(trimmedPath)) {
    return trimmedPath;
  }
  const normalizedPath = trimmedPath.startsWith('/') ? trimmedPath : `/${trimmedPath}`;
  const normalizedBase = normalizeApiBaseUrl(baseUrl);
  return normalizedBase ? `${normalizedBase}${normalizedPath}` : normalizedPath;
}

export function resolveMediaUrl(
  rawUrl?: string | null,
  baseUrl: string = API_BASE_URL
): string {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:')) {
    return '';
  }
  if (trimmed.startsWith('/api/')) {
    return buildApiUrl(trimmed, baseUrl);
  }
  return trimmed;
}

export function formatApiHttpError(
  status: number,
  serverError: string | null | undefined,
  url: string,
  baseUrl: string = API_BASE_URL
): string {
  const cleaned = typeof serverError === 'string' ? serverError.trim() : '';
  if (cleaned) {
    return cleaned;
  }
  if (status === 404 && !normalizeApiBaseUrl(baseUrl)) {
    const host =
      typeof window !== 'undefined' ? window.location.hostname : '';
    const isExternalVercel = /\.vercel\.app$/i.test(host);
    const isExternalCloudflare =
      /\.pages\.dev$/i.test(host) || /(^|\.)starlites\.in$/i.test(host);
    if (isExternalCloudflare) {
      return `Request failed (404) at ${url}. This Cloudflare Pages deployment serves only the static frontend without an /api backend. Set VITE_API_BASE_URL to your deployed Google Cloud Run backend URL and redeploy.`;
    }
    if (isExternalVercel) {
      return `Request failed (404) at ${url}. This Vercel deployment serves only the static frontend without an /api backend. Set VITE_API_BASE_URL to your deployed Google Cloud Run backend URL (or proxy /api/* to it) and redeploy.`;
    }
    return `Request failed (404) at ${url}.`;
  }
  if (status === 502 || status === 503) {
    return `Request failed (${status}) at ${url}. The backend server is temporarily unavailable or still starting up—please wait a few seconds and tap Refresh.`;
  }
  return `Request failed (${status}) at ${url}.`;
}
