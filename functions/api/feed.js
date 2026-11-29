/**
 * Cloudflare Pages Function: GET & POST /api/feed
 * - GET: usa Bearer <sessionToken> (KV), oppure ?cfg=<base64url>, oppure projects.config.json.
 * - POST: riceve { projects, project, hours, format } dalla PWA in modalità Zero-Config.
 */

import {
  ENGINE_VERSION,
  loadDefaultProjects,
  runFeedPipeline,
  renderHtmlSummary,
  errorResponse,
} from '../_lib/feedEngine.js';
import { getKvClient, getAuthenticatedUsername, decodeBase64UrlJson } from '../_lib/kvStore.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const kv = getKvClient(env);

  const projectParam = (url.searchParams.get('project') || '').trim();
  const formatParam = (url.searchParams.get('format') || 'json').toLowerCase();
  const hoursParam = (url.searchParams.get('hours') || (formatParam === 'html' ? '72' : 'all')).toLowerCase();
  const cfgParam = (url.searchParams.get('cfg') || '').trim();

  let projects = [];
  let username = '';

  const authUsername = await getAuthenticatedUsername(request, kv);
  if (authUsername) {
    username = authUsername;
    projects = await kv.getJson(`projects:${authUsername}`, []);
  } else if (cfgParam) {
    const decoded = decodeBase64UrlJson(cfgParam);
    projects = Array.isArray(decoded) ? decoded : Array.isArray(decoded?.progetti) ? decoded.progetti : [];
  } else {
    try {
      projects = await loadDefaultProjects(request, env);
    } catch (err) {
      return errorResponse(formatParam, 500, err.message);
    }
  }

  return buildFeedResponse({ projects, projectParam, hoursParam, formatParam, username, kvAvailable: kv.available });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const kv = getKvClient(env);

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse('json', 400, 'Body JSON non valido.');
  }

  const projects = Array.isArray(body?.projects) ? body.projects : [];
  const projectParam = String(body?.project || '').trim();
  const formatParam = String(body?.format || 'json').toLowerCase();
  const hoursParam = String(body?.hours || 'all').toLowerCase();

  return buildFeedResponse({ projects, projectParam, hoursParam, formatParam, username: '', kvAvailable: kv.available });
}

async function buildFeedResponse({ projects, projectParam, hoursParam, formatParam, username, kvAvailable }) {
  const result = await runFeedPipeline({
    projects,
    projectParam,
    hoursParam,
    username,
  });

  if (formatParam === 'html') {
    const html = renderHtmlSummary(result);
    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  const payload = {
    version: ENGINE_VERSION,
    kvAvailable,
    username: username || null,
    generatedAt: new Date(result.nowMs).toISOString(),
    generatedAtRome: result.generatedAtRome,
    filter: {
      project: result.projectParam,
      hours: result.hoursParam,
    },
    stats: {
      total: result.items.length,
      priority: result.priorityItems.length,
      sourcesOk: result.diagnostics.filter((d) => d.ok).length,
      sourcesFailed: result.failedDiagnostics.length,
    },
    diagnostics: result.diagnostics,
    items: result.items,
  };

  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
