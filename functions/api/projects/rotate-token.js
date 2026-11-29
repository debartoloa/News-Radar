/**
 * Cloudflare Pages Function: POST /api/projects/rotate-token
 * Rigenera il token privato ssrToken invalidando il precedente.
 */

import { getKvClient, getAuthenticatedUsername, jsonResponse } from '../../_lib/kvStore.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  const kv = getKvClient(env);
  const username = await getAuthenticatedUsername(request, kv);

  if (!username) {
    return jsonResponse({ error: 'Non autenticato. Effettua il login.' }, 401);
  }

  const userKey = `user:${username}`;
  const user = await kv.getJson(userKey);
  if (!user) {
    return jsonResponse({ error: 'Utente non trovato.' }, 404);
  }

  if (user.ssrToken) {
    await kv.delete(`token:${user.ssrToken}`);
  }

  const newToken = crypto.randomUUID();
  user.ssrToken = newToken;
  await kv.put(userKey, user);
  await kv.put(`token:${newToken}`, username);

  return jsonResponse({
    ok: true,
    ssrToken: newToken,
    kvAvailable: kv.available,
  });
}
