/**
 * Cloudflare Pages Function: /api/email/*
 *  - GET  /api/email/settings
 *  - PUT  /api/email/settings
 *  - POST /api/email/test
 *  - POST /api/email/dispatch (protetto da X-Cron-Secret)
 */

import { getKvClient, getAuthenticatedUsername, constantTimeEqual, jsonResponse } from '../../_lib/kvStore.js';
import { getMailConfig, getRomeClock, buildAndSendUserDigest } from '../../_lib/mailer.js';

const DEFAULT_SETTINGS = {
  emailDestinatario: '',
  orarioInvio: '16:30',
  giorniAttivi: [1, 2, 3, 4, 5, 6], // Lun-Sab
  soloSeNovita: true,
  attivo: false,
};

export async function onRequest(context) {
  const { request, env, params } = context;
  const segments = Array.isArray(params.action) ? params.action : [];
  const action = (segments[0] || '').toLowerCase();
  const method = request.method.toUpperCase();

  if (action === 'settings' && method === 'GET') {
    return handleGetSettings(request, env);
  }
  if (action === 'settings' && method === 'PUT') {
    return handlePutSettings(request, env);
  }
  if (action === 'test' && method === 'POST') {
    return handleTestEmail(request, env);
  }
  if (action === 'dispatch' && method === 'POST') {
    return handleDispatch(request, env);
  }

  return jsonResponse({ error: 'Endpoint /api/email non trovato.' }, 404);
}

async function handleGetSettings(request, env) {
  const kv = getKvClient(env);
  const username = await getAuthenticatedUsername(request, kv);
  if (!username) {
    return jsonResponse({ error: 'Non autenticato. Effettua il login.' }, 401);
  }

  const saved = (await kv.getJson(`email_cfg:${username}`, null)) || {};
  const mailCfg = await getMailConfig(env, kv);

  return jsonResponse({
    ...DEFAULT_SETTINGS,
    ...saved,
    mailConfigured: mailCfg.mailConfigured,
    schedulerInstalled: mailCfg.schedulerInstalled,
    kvAvailable: kv.available,
  });
}

async function handlePutSettings(request, env) {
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

  const emailDestinatario = String(body?.emailDestinatario || '').trim();
  const orarioInvio = /^\d{2}:\d{2}$/.test(String(body?.orarioInvio || '')) ? String(body.orarioInvio) : '16:30';
  const giorniAttivi = Array.isArray(body?.giorniAttivi)
    ? body.giorniAttivi.map(Number).filter((d) => d >= 1 && d <= 7)
    : DEFAULT_SETTINGS.giorniAttivi;
  const soloSeNovita = body?.soloSeNovita !== false;
  const attivo = Boolean(body?.attivo);

  if (attivo && !emailDestinatario.includes('@')) {
    return jsonResponse({ error: 'Inserisci un indirizzo email valido per attivare la pianificazione.' }, 400);
  }

  const settings = {
    emailDestinatario,
    orarioInvio,
    giorniAttivi,
    soloSeNovita,
    attivo,
    updatedAt: new Date().toISOString(),
  };

  await kv.put(`email_cfg:${username}`, settings);
  return jsonResponse({ ok: true, ...settings });
}

async function handleTestEmail(request, env) {
  const kv = getKvClient(env);
  const username = await getAuthenticatedUsername(request, kv);
  if (!username) {
    return jsonResponse({ error: 'Non autenticato. Effettua il login.' }, 401);
  }

  const mailCfg = await getMailConfig(env, kv);
  if (!mailCfg.mailConfigured) {
    return jsonResponse(
      { error: 'Motore email non configurato. Inserisci la Resend API Key nella sezione "Configurazione Motore Invio".' },
      400
    );
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    // opzionale
  }

  const saved = (await kv.getJson(`email_cfg:${username}`, null)) || {};
  const emailDestinatario = String(body?.emailDestinatario || saved.emailDestinatario || '').trim();
  if (!emailDestinatario || !emailDestinatario.includes('@')) {
    return jsonResponse({ error: 'Inserisci un indirizzo email destinatario valido.' }, 400);
  }

  const projects = await kv.getJson(`projects:${username}`, []);
  try {
    const result = await buildAndSendUserDigest({
      username,
      projects: Array.isArray(projects) ? projects : [],
      emailDestinatario,
      soloSeNovita: false, // In modalità test invia sempre anche se 0 novità
      resendApiKey: mailCfg.resendApiKey,
      hoursOverride: '72',
    });

    return jsonResponse({
      ok: true,
      message: `Email di prova inviata a ${emailDestinatario} (${result.total} voci, ${result.priority} in evidenza).`,
      ...result,
    });
  } catch (err) {
    return jsonResponse({ error: `Invio email fallito: ${err.message}` }, 502);
  }
}

async function handleDispatch(request, env) {
  const kv = getKvClient(env);
  const mailCfg = await getMailConfig(env, kv);

  const providedSecret = (request.headers.get('X-Cron-Secret') || '').trim();
  if (!mailCfg.cronSecret || !providedSecret || !constantTimeEqual(providedSecret, mailCfg.cronSecret)) {
    return jsonResponse({ error: 'X-Cron-Secret mancante o non valido.' }, 401);
  }

  if (!mailCfg.mailConfigured) {
    return jsonResponse({ error: 'Resend API Key non configurata.' }, 400);
  }

  const clock = getRomeClock();
  const keys = await kv.list('email_cfg:');
  const tasks = [];

  for (const key of keys) {
    const username = key.replace(/^email_cfg:/, '');
    const cfg = await kv.getJson(key, null);
    if (!cfg || !cfg.attivo || !cfg.emailDestinatario) continue;

    // Verifica giorno attivo
    const giorni = Array.isArray(cfg.giorniAttivi) ? cfg.giorniAttivi : [];
    if (!giorni.includes(clock.weekday)) continue;

    // Verifica orario pianificato (Europe/Rome)
    const [hh, mm] = String(cfg.orarioInvio || '16:30').split(':').map(Number);
    const targetMinutes = (hh || 0) * 60 + (mm || 0);
    if (clock.minutesOfDay < targetMinutes) continue;

    // Evita doppi invii nello stesso giorno
    const sentKey = `sent:${username}:${clock.dateStr}`;
    const alreadySent = await kv.get(sentKey);
    if (alreadySent) continue;

    tasks.push(
      (async () => {
        const projects = await kv.getJson(`projects:${username}`, []);
        const res = await buildAndSendUserDigest({
          username,
          projects: Array.isArray(projects) ? projects : [],
          emailDestinatario: cfg.emailDestinatario,
          soloSeNovita: cfg.soloSeNovita !== false,
          resendApiKey: mailCfg.resendApiKey,
        });
        await kv.put(sentKey, new Date().toISOString(), { expirationTtl: 129600 }); // 36h
        return { username, ...res };
      })()
    );
  }

  const settled = await Promise.allSettled(tasks);
  const report = settled.map((s) =>
    s.status === 'fulfilled' ? s.value : { ok: false, error: s.reason?.message || 'Errore dispatch' }
  );

  return jsonResponse({
    ok: true,
    romeTime: `${clock.dateStr} ${String(clock.hour).padStart(2, '0')}:${String(clock.minute).padStart(2, '0')}`,
    processed: report.length,
    report,
  });
}
