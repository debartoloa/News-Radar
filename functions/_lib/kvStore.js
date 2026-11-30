/**
 * Helper centralizzato per Cloudflare KV (NEWS_RADAR_KV) con fallback in-memory
 * per esecuzioni locali prive di binding KV, più Web Crypto API per password/token.
 */

const MEMORY_FALLBACK = new Map();

export function getKvClient(env) {
  const kv = env && env.NEWS_RADAR_KV;
  if (kv && typeof kv.get === 'function' && typeof kv.put === 'function') {
    return {
      available: true,
      async get(key) {
        return kv.get(key);
      },
      async getJson(key, fallback = null) {
        const raw = await kv.get(key);
        if (!raw) return fallback;
        try {
          return JSON.parse(raw);
        } catch {
          return fallback;
        }
      },
      async put(key, value, options = undefined) {
        await kv.put(key, typeof value === 'string' ? value : JSON.stringify(value), options);
      },
      async delete(key) {
        await kv.delete(key);
      },
      async list(prefix = '') {
        const res = await kv.list({ prefix });
        return Array.isArray(res?.keys) ? res.keys.map((k) => k.name) : [];
      },
    };
  }

  return {
    available: false,
    async get(key) {
      return MEMORY_FALLBACK.has(key) ? MEMORY_FALLBACK.get(key) : null;
    },
    async getJson(key, fallback = null) {
      const raw = MEMORY_FALLBACK.get(key);
      if (!raw) return fallback;
      try {
        return JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    async put(key, value) {
      MEMORY_FALLBACK.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    },
    async delete(key) {
      MEMORY_FALLBACK.delete(key);
    },
    async list(prefix = '') {
      return Array.from(MEMORY_FALLBACK.keys()).filter((k) => k.startsWith(prefix));
    },
  };
}

export function normalizeUsername(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
}

export function generateSaltHex(bytes = 16) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPassword(password, saltHex) {
  const data = new TextEncoder().encode(`${saltHex}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function extractBearerToken(request) {
  const auth = request.headers.get('Authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

export async function getAuthenticatedUsername(request, kv) {
  const token = extractBearerToken(request);
  if (!token) return null;
  const username = await kv.get(`session:${token}`);
  return username || null;
}

export function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function decodeBase64UrlJson(b64url) {
  if (!b64url || typeof b64url !== 'string') return null;
  try {
    let base64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4 !== 0) base64 += '=';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const jsonStr = new TextDecoder().decode(bytes);
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}
