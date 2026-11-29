/**
 * Cloudflare Pages Function: GET /riepilogo?token=<ssrToken>
 * Endpoint SSR privato e pulito (senza /api/) progettato per Gemini e crawler AI.
 */

import { runFeedPipeline, renderHtmlSummary } from './_lib/feedEngine.js';
import { getKvClient } from './_lib/kvStore.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const kv = getKvClient(env);

  const token = (url.searchParams.get('token') || '').trim();
  const projectParam = (url.searchParams.get('project') || '').trim();
  const hoursParam = (url.searchParams.get('hours') || '72').toLowerCase();

  if (!token) {
    return unauthorizedHtml('Token non valido o mancante. Accedi alla PWA per generare il tuo link personale /riepilogo.');
  }

  const username = await kv.get(`token:${token}`);
  if (!username) {
    return unauthorizedHtml('Token non valido o mancante. Accedi alla PWA per generare il tuo link personale /riepilogo.');
  }

  const projects = await kv.getJson(`projects:${username}`, []);
  const result = await runFeedPipeline({
    projects,
    projectParam,
    hoursParam,
    username,
  });

  const html = renderHtmlSummary(result);
  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function unauthorizedHtml(message) {
  return new Response(
    `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Accesso Richiesto — News Radar</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 600px; margin: 48px auto; padding: 20px; background: #f8fafc; color: #0f172a; }
    .card { background: #fff; border: 1px solid #fecaca; border-radius: 12px; padding: 24px; }
    h1 { margin: 0 0 10px; font-size: 1.25rem; color: #b91c1c; }
    p { margin: 0 0 16px; color: #475569; }
    a { color: #1e3a8a; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">
    <h1>401 — Accesso non autorizzato</h1>
    <p>${message}</p>
    <p><a href="/">Vai alla PWA News Radar →</a></p>
  </div>
</body>
</html>`,
    {
      status: 401,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }
  );
}
