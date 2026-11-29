/**
 * Cloudflare Pages Function: GET /riepilogo
 * Supporta modalità Dual-Storage:
 *  - ?token=<ssrToken>  -> legge i progetti privati da NEWS_RADAR_KV
 *  - ?cfg=<base64url>   -> decodifica la configurazione direttamente dall'URL (Zero-Config)
 */

import { runFeedPipeline, renderHtmlSummary } from './_lib/feedEngine.js';
import { getKvClient, decodeBase64UrlJson } from './_lib/kvStore.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const kv = getKvClient(env);

  const token = (url.searchParams.get('token') || '').trim();
  const cfgParam = (url.searchParams.get('cfg') || '').trim();
  const projectParam = (url.searchParams.get('project') || '').trim();
  const hoursParam = (url.searchParams.get('hours') || '72').toLowerCase();

  let projects = null;
  let username = '';

  if (token) {
    if (!kv.available) {
      return infoHtml(
        503,
        'Cloudflare KV non configurato',
        'Questo server opera in modalità Zero-Config senza NEWS_RADAR_KV. Usa il link ?cfg=... generato nella scheda "Gestione Siti" della PWA.'
      );
    }
    const resolvedUser = await kv.get(`token:${token}`);
    if (!resolvedUser) {
      return infoHtml(
        401,
        '401 — Token non valido',
        'Il token inserito non è valido o è stato rigenerato. Accedi alla PWA per copiare il tuo link personale aggiornato.'
      );
    }
    username = resolvedUser;
    projects = await kv.getJson(`projects:${username}`, []);
  } else if (cfgParam) {
    const decoded = decodeBase64UrlJson(cfgParam);
    const list = Array.isArray(decoded) ? decoded : Array.isArray(decoded?.progetti) ? decoded.progetti : null;
    if (!list) {
      return infoHtml(
        400,
        'Configurazione ?cfg non valida',
        'Il parametro ?cfg nell’URL non è valido o è incompleto. Copia nuovamente il link dalla scheda "Gestione Siti" della PWA.'
      );
    }
    projects = list;
  } else {
    return infoHtml(
      400,
      'Link Riepilogo Incompleto',
      'Per consultare il riepilogo SSR aggiungi ?cfg=... (modalità Zero-Config) oppure ?token=... (modalità Cloud KV). Puoi copiare il tuo link pronto dalla scheda "Gestione Siti" della PWA.'
    );
  }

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

function infoHtml(status, title, message) {
  return new Response(
    `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title} — News Radar</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 620px; margin: 48px auto; padding: 20px; background: #f8fafc; color: #0f172a; }
    .card { background: #fff; border: 1px solid #cbd5e1; border-radius: 12px; padding: 24px; }
    h1 { margin: 0 0 10px; font-size: 1.25rem; color: #1e3a8a; }
    p { margin: 0 0 16px; color: #475569; line-height: 1.55; }
    a { color: #1e3a8a; font-weight: 600; text-decoration: none; }
    a:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    <p>${message}</p>
    <p><a href="/">Apri News Radar PWA →</a></p>
  </div>
</body>
</html>`,
    {
      status,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }
  );
}
