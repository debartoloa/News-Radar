/**
 * Modulo condiviso per la generazione e l'invio di riepiloghi email HTML/Text
 * tramite Resend API, riutilizzando feedEngine.js.
 */

import { runFeedPipeline } from './feedEngine.js';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const DEFAULT_FROM = 'News Radar <onboarding@resend.dev>';

/**
 * Risolve la API key di Resend da env oppure da system:mail_config in KV.
 */
export async function getMailConfig(env, kv) {
  const sysCfg = (await kv.getJson('system:mail_config', {})) || {};
  const resendApiKey = (env && env.RESEND_API_KEY) || sysCfg.resendApiKey || '';
  const cronSecret = (env && env.CRON_SECRET) || sysCfg.cronSecret || '';
  return {
    resendApiKey,
    cronSecret,
    schedulerInstalled: Boolean(sysCfg.schedulerInstalled),
    mailConfigured: Boolean(resendApiKey),
  };
}

/**
 * Restituisce data, ora e giorno settimana (1=Lun..7=Dom) nel fuso Europe/Rome.
 */
export function getRomeClock(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Rome',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  });
  const parts = fmt.formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  const dateStr = `${get('year')}-${get('month')}-${get('day')}`;
  const hour = Number.parseInt(get('hour'), 10) || 0;
  const minute = Number.parseInt(get('minute'), 10) || 0;
  const wdMap = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  const weekday = wdMap[get('weekday')] || 1;
  return {
    dateStr,
    dateFormattedIt: `${get('day')}/${get('month')}/${get('year')}`,
    hour,
    minute,
    minutesOfDay: hour * 60 + minute,
    weekday,
  };
}

/**
 * Raccoglie i feed dell'utente e invia l'email riepilogativa.
 */
export async function buildAndSendUserDigest({
  username,
  projects,
  emailDestinatario,
  soloSeNovita = true,
  resendApiKey,
  hoursOverride = null,
}) {
  const clock = getRomeClock();
  // Il lunedì (weekday === 1) copre 72h (sabato-lunedì), gli altri giorni 24h
  const hours = hoursOverride || (clock.weekday === 1 ? '72' : '24');

  const result = await runFeedPipeline({
    projects,
    projectParam: 'all',
    hoursParam: String(hours),
    username,
  });

  if (soloSeNovita && result.items.length === 0) {
    return {
      ok: true,
      skipped: true,
      reason: `Nessuna nuova pubblicazione nelle ultime ${hours} ore.`,
      total: 0,
      priority: 0,
    };
  }

  const projectLabel =
    result.projects.length > 0 ? result.projects.map((p) => p.nome).join(', ') : 'I tuoi siti';
  const subject =
    result.priorityItems.length > 0
      ? `⭐ News Radar (${clock.dateFormattedIt}): ${result.priorityItems.length} in evidenza, ${result.items.length} novità`
      : `📋 News Radar (${clock.dateFormattedIt}): ${result.items.length} novità`;

  const html = renderEmailHtml({
    dateIt: clock.dateFormattedIt,
    hours,
    projectLabel,
    result,
  });
  const text = renderEmailText({
    dateIt: clock.dateFormattedIt,
    hours,
    projectLabel,
    result,
  });

  const res = await fetch(RESEND_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: DEFAULT_FROM,
      to: [emailDestinatario],
      subject,
      html,
      text,
    }),
  });

  const resData = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(resData?.message || `Resend API HTTP ${res.status}`);
  }

  return {
    ok: true,
    skipped: false,
    emailId: resData.id || null,
    total: result.items.length,
    priority: result.priorityItems.length,
    hours,
  };
}

function renderEmailHtml({ dateIt, hours, projectLabel, result }) {
  const { items, priorityItems, failedDiagnostics } = result;

  const renderRow = (item) => {
    const argoLinks = (item.extraLinks || [])
      .map(
        (l) =>
          `<a href="${esc(l.url)}" style="display:inline-block;margin-top:6px;margin-right:8px;padding:4px 10px;background:#eff6ff;color:#1e3a8a;border-radius:6px;font-size:12px;font-weight:600;text-decoration:none;">${esc(
            l.label
          )}</a>`
      )
      .join('');

    return `
      <tr>
        <td style="padding:12px 0;border-bottom:1px solid #e2e8f0;">
          <div style="font-size:12px;color:#475569;margin-bottom:4px;">
            <strong>${esc(item.dateFormatted)}</strong> · <span style="color:#1e3a8a;font-weight:600;">${esc(
      item.projectName
    )}</span>
          </div>
          <a href="${esc(
            item.link
          )}" style="font-size:15px;font-weight:700;color:#1d4ed8;text-decoration:none;line-height:1.35;">${esc(
      item.title
    )}</a>
          ${
            item.excerpt
              ? `<p style="margin:6px 0 0;font-size:13px;color:#334155;line-height:1.45;">${esc(item.excerpt)}</p>`
              : ''
          }
          ${argoLinks ? `<div>${argoLinks}</div>` : ''}
        </td>
      </tr>`;
  };

  const priorityBox =
    priorityItems.length > 0
      ? `
      <div style="background:#fffbeb;border:1px solid #f59e0b;border-left:5px solid #d97706;border-radius:10px;padding:16px;margin-bottom:20px;">
        <h2 style="margin:0 0 10px;font-size:15px;color:#92400e;">⭐ IN EVIDENZA (Personale ATA e Parole Chiave) — ${
          priorityItems.length
        }</h2>
        <table width="100%" cellpadding="0" cellspacing="0" border="0">
          ${priorityItems.map(renderRow).join('')}
        </table>
      </div>`
      : '';

  const normalItems = items.filter((i) => !i.isPriority);
  const diagBox =
    failedDiagnostics.length > 0
      ? `<div style="margin-top:20px;padding:12px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:12px;color:#991b1b;">
           <strong>⚠️ Sorgenti con errori (${failedDiagnostics.length}):</strong>
           ${failedDiagnostics.map((d) => `${esc(d.sourceName || d.url)}: ${esc(d.error)}`).join(' · ')}
         </div>`
      : '';

  return `<!DOCTYPE html>
<html lang="it">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f1f5f9;padding:20px 12px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;background:#ffffff;border-radius:12px;border:1px solid #e2e8f0;padding:20px;">
          <tr>
            <td style="border-bottom:2px solid #1e3a8a;padding-bottom:12px;margin-bottom:16px;">
              <h1 style="margin:0;font-size:20px;color:#1e3a8a;">News Radar — Riepilogo del ${esc(dateIt)}</h1>
              <p style="margin:6px 0 0;font-size:13px;color:#475569;">
                <strong>Progetti:</strong> ${esc(projectLabel)} · <strong>Finestra:</strong> ultime ${esc(hours)} ore
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding-top:16px;">
              ${priorityBox}
              <h2 style="margin:0 0 8px;font-size:15px;color:#0f172a;">📋 Tutte le Pubblicazioni (${normalItems.length})</h2>
              ${
                normalItems.length > 0
                  ? `<table width="100%" cellpadding="0" cellspacing="0" border="0">${normalItems
                      .map(renderRow)
                      .join('')}</table>`
                  : '<p style="font-size:13px;color:#64748b;">Nessun’altra pubblicazione nella finestra selezionata.</p>'
              }
              ${diagBox}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function renderEmailText({ dateIt, hours, projectLabel, result }) {
  const lines = [
    `NEWS RADAR - Riepilogo del ${dateIt} (ultime ${hours}h)`,
    `Progetti: ${projectLabel}`,
    '',
  ];

  if (result.priorityItems.length > 0) {
    lines.push(`=== IN EVIDENZA (${result.priorityItems.length}) ===`);
    for (const i of result.priorityItems) {
      lines.push(`- [${i.dateFormatted}] ${i.title} (${i.projectName})`);
      lines.push(`  Link: ${i.link}`);
    }
    lines.push('');
  }

  lines.push(`=== TUTTE LE PUBBLICAZIONI (${result.items.length}) ===`);
  for (const i of result.items) {
    lines.push(`- [${i.dateFormatted}] ${i.title}`);
    lines.push(`  Link: ${i.link}`);
  }
  return lines.join('\n');
}

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
