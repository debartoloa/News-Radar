/**
 * Cloudflare Pages Function: POST /api/setup-cron
 * Salva la Resend API Key e auto-genera cronSecret in NEWS_RADAR_KV.
 * Se vengono forniti cfAccountId e cfApiToken, installa e pianifica
 * automaticamente il micro-Worker news-radar-scheduler su Cloudflare (ogni 15 minuti).
 */

import { getKvClient, getAuthenticatedUsername, jsonResponse } from '../_lib/kvStore.js';

const SCHEDULER_SCRIPT_NAME = 'news-radar-scheduler';

export async function onRequestPost(context) {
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

  const existing = (await kv.getJson('system:mail_config', {})) || {};
  const resendApiKey = String(body?.resendApiKey || existing.resendApiKey || '').trim();
  const cfAccountId = String(body?.cfAccountId || '').trim();
  const cfApiToken = String(body?.cfApiToken || '').trim();

  if (!resendApiKey) {
    return jsonResponse({ error: 'Inserisci una Resend API Key valida.' }, 400);
  }

  const cronSecret = existing.cronSecret || crypto.randomUUID();
  let schedulerInstalled = Boolean(existing.schedulerInstalled);

  // Auto-Provisioning opzionale del Cron Worker tramite Cloudflare REST API
  if (cfAccountId && cfApiToken) {
    const origin = new URL(request.url).origin;
    try {
      await provisionCloudflareScheduler({
        accountId: cfAccountId,
        apiToken: cfApiToken,
        dispatchUrl: `${origin}/api/email/dispatch`,
        cronSecret,
      });
      schedulerInstalled = true;
    } catch (err) {
      return jsonResponse({ error: `Provisioning Cloudflare Cron fallito: ${err.message}` }, 502);
    }
  }

  await kv.put('system:mail_config', {
    resendApiKey,
    cronSecret,
    schedulerInstalled,
    updatedBy: username,
    updatedAt: new Date().toISOString(),
  });

  return jsonResponse({
    ok: true,
    mailConfigured: true,
    schedulerInstalled,
    message: schedulerInstalled
      ? 'Motore Email e Pianificatore Automatico Attivi ✓'
      : 'Motore Email Attivo ✓ (per l’invio automatico schedulato aggiungi anche Account ID e API Token Cloudflare)',
  });
}

async function provisionCloudflareScheduler({ accountId, apiToken, dispatchUrl, cronSecret }) {
  const workerCode = `export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      fetch(${JSON.stringify(dispatchUrl)}, {
        method: "POST",
        headers: { "X-Cron-Secret": ${JSON.stringify(cronSecret)} }
      })
    );
  }
};`;

  const metadata = JSON.stringify({
    main_module: 'worker.js',
    compatibility_date: '2024-11-01',
  });

  const form = new FormData();
  form.append('metadata', new Blob([metadata], { type: 'application/json' }), 'metadata.json');
  form.append('worker.js', new Blob([workerCode], { type: 'application/javascript+module' }), 'worker.js');

  const uploadUrl = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
    accountId
  )}/workers/scripts/${SCHEDULER_SCRIPT_NAME}`;

  const uploadRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${apiToken}` },
    body: form,
  });
  const uploadData = await uploadRes.json().catch(() => ({}));
  if (!uploadRes.ok || uploadData.success === false) {
    const msg = uploadData?.errors?.[0]?.message || `HTTP ${uploadRes.status}`;
    throw new Error(`Upload Worker: ${msg}`);
  }

  const schedUrl = `${uploadUrl}/schedules`;
  const schedRes = await fetch(schedUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify([{ cron: '*/15 * * * *' }]),
  });
  const schedData = await schedRes.json().catch(() => ({}));
  if (!schedRes.ok || schedData.success === false) {
    const msg = schedData?.errors?.[0]?.message || `HTTP ${schedRes.status}`;
    throw new Error(`Impostazione Cron: ${msg}`);
  }
}
