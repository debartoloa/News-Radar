/**
 * Cloudflare Pages Function: GET /api/feed
 * Aggregatore RSS & HTML Scraper server-side (V8 runtime).
 * Supporta format=json (per PWA) e format=html (SSR).
 */

import {
  ENGINE_VERSION,
  runFeedPipeline,
  renderHtmlSummary,
  errorResponse,
} from '../_lib/feedEngine.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);

  const projectParam = (url.searchParams.get('project') || '').trim();
  const formatParam = (url.searchParams.get('format') || 'json').toLowerCase();
  const hoursParam = (url.searchParams.get('hours') || (formatParam === 'html' ? '72' : 'all')).toLowerCase();

  const result = await runFeedPipeline({
    request,
    env,
    projectParam,
    hoursParam,
  });

  if (!result.ok) {
    return errorResponse(formatParam, result.status, result.error);
  }

  if (formatParam === 'html') {
    const html = renderHtmlSummary(result);
    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=120',
      },
    });
  }

  const payload = {
    version: ENGINE_VERSION,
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
      'Cache-Control': 'public, max-age=120',
    },
  });
}
