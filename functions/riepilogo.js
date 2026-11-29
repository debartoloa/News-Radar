/**
 * Cloudflare Pages Function: GET /riepilogo
 * Endpoint SSR pulito (senza prefisso /api/ e senza query string obbligatorie)
 * progettato per essere letto direttamente da Gemini e crawler esterni.
 */

import { runFeedPipeline, renderHtmlSummary, errorResponse } from './_lib/feedEngine.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);

  const projectParam = (url.searchParams.get('project') || '').trim();
  const hoursParam = (url.searchParams.get('hours') || '72').toLowerCase();

  const result = await runFeedPipeline({
    request,
    env,
    projectParam,
    hoursParam,
  });

  if (!result.ok) {
    return errorResponse('html', result.status, result.error);
  }

  const html = renderHtmlSummary(result);
  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=120',
    },
  });
}
