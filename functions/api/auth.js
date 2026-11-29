/**
 * Cloudflare Pages Function: POST /api/auth
 * Gestisce register, login e logout su NEWS_RADAR_KV.
 */

import {
  getKvClient,
  normalizeUsername,
  generateSaltHex,
  hashPassword,
  constantTimeEqual,
  extractBearerToken,
  jsonResponse,
} from '../_lib/kvStore.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  const kv = getKvClient(env);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Body JSON non valido.' }, 400);
  }

  const action = String(body?.action || '').toLowerCase();

  if (action === 'logout') {
    const token = extractBearerToken(request) || body?.sessionToken;
    if (token) await kv.delete(`session:${token}`);
    return jsonResponse({ ok: true, kvAvailable: kv.available });
  }

  const username = normalizeUsername(body?.username);
  const password = String(body?.password || '');

  if (username.length < 3 || username.length > 32) {
    return jsonResponse({ error: 'Username deve avere tra 3 e 32 caratteri alfanumerici (a-z, 0-9, -, _).' }, 400);
  }
  if (password.length < 4) {
    return jsonResponse({ error: 'La password/PIN deve avere almeno 4 caratteri.' }, 400);
  }

  const userKey = `user:${username}`;

  if (action === 'register') {
    const existing = await kv.getJson(userKey);
    if (existing) {
      return jsonResponse({ error: `Username "${username}" già registrato.` }, 409);
    }

    const salt = generateSaltHex(16);
    const passwordHash = await hashPassword(password, salt);
    const ssrToken = crypto.randomUUID();
    const sessionToken = crypto.randomUUID();

    await kv.put(userKey, {
      username,
      salt,
      passwordHash,
      ssrToken,
      createdAt: new Date().toISOString(),
    });
    await kv.put(`projects:${username}`, []);
    await kv.put(`token:${ssrToken}`, username);
    await kv.put(`session:${sessionToken}`, username);

    return jsonResponse({
      username,
      sessionToken,
      ssrToken,
      kvAvailable: kv.available,
    }, 201);
  }

  if (action === 'login') {
    const user = await kv.getJson(userKey);
    if (!user) {
      return jsonResponse({ error: 'Credenziali non valide.' }, 401);
    }

    const candidateHash = await hashPassword(password, user.salt);
    if (!constantTimeEqual(candidateHash, user.passwordHash)) {
      return jsonResponse({ error: 'Credenziali non valide.' }, 401);
    }

    const sessionToken = crypto.randomUUID();
    await kv.put(`session:${sessionToken}`, username);

    return jsonResponse({
      username,
      sessionToken,
      ssrToken: user.ssrToken,
      kvAvailable: kv.available,
    });
  }

  return jsonResponse({ error: 'Azione non supportata. Usa "register", "login" o "logout".' }, 400);
}
