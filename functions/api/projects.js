/**
 * Cloudflare Pages Function: GET & PUT /api/projects
 * Sincronizzazione progetti privati dell'utente su NEWS_RADAR_KV.
 */

import { getKvClient, getAuthenticatedUsername, jsonResponse } from '../_lib/kvStore.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const kv = getKvClient(env);
  const username = await getAuthenticatedUsername(request, kv);

  if (!username) {
    return jsonResponse({ error: 'Non autenticato. Effettua il login.' }, 401);
  }

  const projects = await kv.getJson(`projects:${username}`, []);
  const user = await kv.getJson(`user:${username}`);

  return jsonResponse({
    username,
    ssrToken: user?.ssrToken || '',
    projects: Array.isArray(projects) ? projects : [],
    kvAvailable: kv.available,
  });
}

export async function onRequestPut(context) {
  const { request, env } = context;
  const kv = getKvClient(env);
  const username = await getAuthenticatedUsername(request, kv);

  if (!username) {
    return jsonResponse({ error: 'Non autenticato. Effettua il login.' }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Body JSON non valido.' }, 400);
  }

  const projects = Array.isArray(body?.projects) ? body.projects : Array.isArray(body) ? body : null;
  if (!projects) {
    return jsonResponse({ error: 'Formato progetti non valido (atteso array).' }, 400);
  }

  await kv.put(`projects:${username}`, projects);

  return jsonResponse({
    ok: true,
    count: projects.length,
    kvAvailable: kv.available,
  });
}
