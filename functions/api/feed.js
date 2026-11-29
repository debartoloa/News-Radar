/**
 * Cloudflare Pages Function: GET /api/feed
 * Se autenticato (Bearer <sessionToken>), carica i progetti privati da NEWS_RADAR_KV.
 * Altrimenti usa il template pubblico da projects.config.json.
 */

import {
  ENGINE_VERSION,
  loadDefaultProjects,
  runFeedPipeline,
  renderHtmlSummary,
  errorResponse,
} from '../_lib/feedEngine.js';
import { getKvClient, getAuthenticatedUsername } from '../_lib/kvStore.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const kv = getKvClient(env);

  const projectParam = (url.searchParams.get('project') || '').trim();
  const formatParam = (url.searchParams.get('format') || 'json').toLowerCase();
  const hoursParam = (url.searchParams.get('hours') || (formatParam === 'html' ? '72' : 'all')).toLowerCase();

  let projects = [];
  let username = '';

  const authUsername = await getAuthenticatedUsername(request, kv);
  if (authUsername) {
    username = authUsername;
    projects = await kv.getJson(`projects:${authUsername}`, []);
  } else {
    try {
      projects = await loadDefaultProjects(request, env);
    } catch (err) {
      return errorResponse(formatParam, 500, err.message);
    }
  }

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
    kvAvailable: kv.available,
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
