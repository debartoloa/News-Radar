/**
 * Cloudflare Pages Function: GET /api/feed
 * Aggregatore RSS & HTML Scraper server-side (V8 runtime, zero dipendenze Node.js).
 * Supporta format=json (per PWA) e format=html (SSR pulito per Gemini e crawler).
 */

const APP_VERSION = '0.1.0';
const FETCH_TIMEOUT_MS = 12000;

const DESKTOP_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'it-IT,it;q=0.9,en-US;q=0.8,en;q=0.7',
  'Cache-Control': 'no-cache',
};

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);

  const projectParam = (url.searchParams.get('project') || '').trim();
  const formatParam = (url.searchParams.get('format') || 'json').toLowerCase();
  const hoursParam = (url.searchParams.get('hours') || (formatParam === 'html' ? '72' : 'all')).toLowerCase();

  let config;
  try {
    const configRes = await env.ASSETS.fetch(new URL('/projects.config.json', request.url));
    if (!configRes.ok) {
      return errorResponse(formatParam, 500, `Impossibile leggere projects.config.json (HTTP ${configRes.status})`);
    }
    config = await configRes.json();
  } catch (err) {
    return errorResponse(formatParam, 500, `Errore parsing projects.config.json: ${err.message}`);
  }

  const allProjects = Array.isArray(config.progetti) ? config.progetti : [];
  const targetProjects =
    projectParam && projectParam !== 'all'
      ? allProjects.filter((p) => p.id === projectParam)
      : allProjects.filter((p) => p.attivo === true);

  if (targetProjects.length === 0) {
    return errorResponse(
      formatParam,
      404,
      projectParam ? `Progetto "${projectParam}" non trovato o non configurato.` : 'Nessun progetto attivo trovato.'
    );
  }

  // Costruisce lista task di fetch in parallelo per tutte le sorgenti attive
  const tasks = [];
  for (const project of targetProjects) {
    const sources = Array.isArray(project.sorgenti) ? project.sorgenti.filter((s) => s.attivo !== false) : [];
    for (const source of sources) {
      tasks.push(fetchSource(project, source));
    }
  }

  const settled = await Promise.allSettled(tasks);
  const allItems = [];
  const diagnostics = [];

  for (const result of settled) {
    if (result.status === 'fulfilled') {
      const { items, diagnostic } = result.value;
      allItems.push(...items);
      diagnostics.push(diagnostic);
    } else {
      diagnostics.push({
        ok: false,
        error: result.reason?.message || 'Errore imprevisto durante il fetch',
      });
    }
  }

  // Filtro temporale
  const nowMs = Date.now();
  const hoursNum = hoursParam === 'all' ? null : Number.parseInt(hoursParam, 10);
  const cutoffMs = Number.isFinite(hoursNum) && hoursNum > 0 ? nowMs - hoursNum * 3600 * 1000 : null;

  const filteredItems = allItems
    .filter((item) => {
      if (!cutoffMs) return true;
      if (!item.timestamp) return true; // Mantiene voci senza data parsabile
      return item.timestamp >= cutoffMs;
    })
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  const priorityItems = filteredItems.filter((i) => i.isPriority);
  const failedDiagnostics = diagnostics.filter((d) => !d.ok);

  if (formatParam === 'html') {
    const html = renderHtmlPage({
      projects: targetProjects,
      projectParam: projectParam || 'all',
      hoursParam,
      items: filteredItems,
      priorityItems,
      diagnostics,
      failedDiagnostics,
    });
    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=120',
      },
    });
  }

  const payload = {
    version: APP_VERSION,
    generatedAt: new Date(nowMs).toISOString(),
    generatedAtRome: formatRomeDate(nowMs),
    filter: {
      project: projectParam || 'all',
      hours: hoursParam,
    },
    stats: {
      total: filteredItems.length,
      priority: priorityItems.length,
      sourcesOk: diagnostics.filter((d) => d.ok).length,
      sourcesFailed: failedDiagnostics.length,
    },
    diagnostics,
    items: filteredItems,
  };

  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=120',
    },
  });
}

async function fetchSource(project, source) {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(source.url, {
      method: 'GET',
      headers: DESKTOP_HEADERS,
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        items: [],
        diagnostic: {
          ok: false,
          projectId: project.id,
          projectName: project.nome,
          sourceId: source.id,
          sourceName: source.nome,
          mode: source.mode,
          url: source.url,
          status: res.status,
          error: `HTTP ${res.status} ${res.statusText || ''}`.trim(),
          durationMs: Date.now() - startedAt,
        },
      };
    }

    let rawItems = [];
    if (source.mode === 'scrape') {
      rawItems = await parseHtmlWithRewriter(res, source);
    } else {
      const xmlText = await res.text();
      rawItems = parseRssOrAtom(xmlText, source.url);
    }

    const keywords = Array.isArray(project.keywordsPrioritarie) ? project.keywordsPrioritarie : [];
    const enriched = rawItems.map((item) => {
      const matchedKeywords = findMatchedKeywords(`${item.title} ${item.excerpt}`, keywords);
      return {
        id: `${source.id}-${hashString(item.link || item.title)}`,
        projectId: project.id,
        projectName: project.nome,
        sourceId: source.id,
        sourceName: source.nome,
        title: item.title,
        link: item.link,
        dateFormatted: item.timestamp ? formatRomeDate(item.timestamp) : item.rawDate || 'Data n.d.',
        timestamp: item.timestamp || 0,
        categories: item.categories || [],
        excerpt: item.excerpt || '',
        extraLinks: item.extraLinks || [],
        isPriority: matchedKeywords.length > 0,
        matchedKeywords,
      };
    });

    return {
      items: enriched,
      diagnostic: {
        ok: true,
        projectId: project.id,
        projectName: project.nome,
        sourceId: source.id,
        sourceName: source.nome,
        mode: source.mode,
        url: source.url,
        status: res.status,
        count: enriched.length,
        durationMs: Date.now() - startedAt,
      },
    };
  } catch (err) {
    const isTimeout = err?.name === 'AbortError';
    return {
      items: [],
      diagnostic: {
        ok: false,
        projectId: project.id,
        projectName: project.nome,
        sourceId: source.id,
        sourceName: source.nome,
        mode: source.mode,
        url: source.url,
        status: 0,
        error: isTimeout ? `Timeout dopo ${FETCH_TIMEOUT_MS / 1000}s` : err?.message || 'Errore di rete',
        durationMs: Date.now() - startedAt,
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

/* ============================================================================
 * PARSER RSS 2.0 / ATOM (Pure JS V8)
 * ========================================================================== */

function parseRssOrAtom(xml, baseUrl) {
  const items = [];
  const itemBlocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];

  for (const block of itemBlocks) {
    const title = cleanText(extractTag(block, 'title'));
    let link = cleanText(extractTag(block, 'link'));
    if (!link) {
      const atomLinkMatch = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*>/i);
      if (atomLinkMatch) link = atomLinkMatch[1];
    }
    link = resolveUrl(link, baseUrl);

    const rawDate =
      cleanText(extractTag(block, 'pubDate')) ||
      cleanText(extractTag(block, 'published')) ||
      cleanText(extractTag(block, 'updated')) ||
      cleanText(extractTag(block, 'dc:date'));

    const timestamp = parseDateToMs(rawDate);

    const categories = [];
    const catMatches = block.matchAll(/<category[^>]*>([\s\S]*?)<\/category>/gi);
    for (const m of catMatches) {
      const c = cleanText(m[1]);
      if (c && !categories.includes(c)) categories.push(c);
    }

    const contentRaw =
      extractTag(block, 'content:encoded') ||
      extractTag(block, 'description') ||
      extractTag(block, 'summary') ||
      extractTag(block, 'content') ||
      '';

    const extraLinks = extractRelevantLinks(contentRaw, baseUrl, link);
    const excerpt = truncateText(cleanText(contentRaw), 280);

    if (title || link) {
      items.push({
        title: title || '(Senza titolo)',
        link,
        rawDate,
        timestamp,
        categories,
        excerpt,
        extraLinks,
      });
    }
  }

  return items;
}

function extractTag(xml, tagName) {
  const escaped = tagName.replace(':', '\\:');
  const regex = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const match = xml.match(regex);
  if (!match) return '';
  let content = match[1].trim();
  const cdata = content.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i);
  if (cdata) content = cdata[1];
  return content;
}

function extractRelevantLinks(htmlSnippet, baseUrl, mainLink) {
  const links = [];
  const seen = new Set([mainLink]);
  const regex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = regex.exec(htmlSnippet)) !== null) {
    const abs = resolveUrl(decodeEntities(match[1]), baseUrl);
    if (!abs || seen.has(abs)) continue;
    seen.add(abs);
    const label = cleanText(match[2]) || 'Allegato / Link';
    const isArgo = /argo|albo|portaleargo/i.test(abs) || /argo|albo/i.test(label);
    links.push({ url: abs, label: isArgo ? `Albo/Argo: ${label}` : label, isArgo });
  }
  return links.slice(0, 5);
}

/* ============================================================================
 * SCRAPER HTML VIA CLOUDFLARE HTMLRewriter
 * ========================================================================== */

async function parseHtmlWithRewriter(response, source) {
  const sel = source.selectors || {};
  const itemSel = sel.item || 'article';
  const titleSel = sel.title || 'h2 a, h3 a, a';
  const linkSel = sel.link || titleSel;
  const dateSel = sel.date || 'time';
  const excerptSel = sel.excerpt || 'p';

  const items = [];
  let current = null;

  const rewriter = new HTMLRewriter()
    .on(itemSel, {
      element() {
        current = { title: '', link: '', rawDate: '', excerpt: '' };
        items.push(current);
      },
    })
    .on(`${itemSel} ${titleSel}`, {
      text(text) {
        if (current) current.title += text.text;
      },
    })
    .on(`${itemSel} ${linkSel}`, {
      element(el) {
        if (current && !current.link) {
          const href = el.getAttribute('href');
          if (href) current.link = resolveUrl(href, source.url);
        }
      },
    })
    .on(`${itemSel} ${dateSel}`, {
      element(el) {
        if (current && !current.rawDate) {
          const dt = el.getAttribute('datetime');
          if (dt) current.rawDate = dt;
        }
      },
      text(text) {
        if (current) current.rawDate += text.text;
      },
    })
    .on(`${itemSel} ${excerptSel}`, {
      text(text) {
        if (current && current.excerpt.length < 320) current.excerpt += text.text;
      },
    });

  await rewriter.transform(response).text();

  return items
    .map((it) => {
      const title = cleanText(it.title);
      const rawDate = cleanText(it.rawDate);
      return {
        title,
        link: it.link || source.url,
        rawDate,
        timestamp: parseDateToMs(rawDate),
        categories: [],
        excerpt: truncateText(cleanText(it.excerpt), 260),
        extraLinks: [],
      };
    })
    .filter((it) => it.title.length > 0);
}

/* ============================================================================
 * RENDERER HTML SERVER-SIDE (SSR per Gemini & Crawler)
 * ========================================================================== */

function renderHtmlPage({
  projects,
  projectParam,
  hoursParam,
  items,
  priorityItems,
  diagnostics,
  failedDiagnostics,
}) {
  const projectNames = projects.map((p) => escapeHtml(p.nome)).join(' · ');
  const hoursLabel = hoursParam === 'all' ? 'Tutte le date' : `Ultime ${escapeHtml(hoursParam)} ore`;

  const renderItem = (item) => {
    const badges = [
      `<span class="badge badge-project">${escapeHtml(item.projectName)}</span>`,
      item.isPriority
        ? `<span class="badge badge-priority">⭐ ${escapeHtml(item.matchedKeywords.join(', '))}</span>`
        : '',
      ...item.categories.slice(0, 2).map((c) => `<span class="badge badge-cat">${escapeHtml(c)}</span>`),
    ]
      .filter(Boolean)
      .join(' ');

    const extraLinksHtml =
      item.extraLinks && item.extraLinks.length > 0
        ? `<p class="extra-links"><strong>Link interni / Albo:</strong> ${item.extraLinks
            .map((l) => `<a href="${escapeHtml(l.url)}" rel="noopener noreferrer">${escapeHtml(l.label)}</a>`)
            .join(' | ')}</p>`
        : '';

    return `
      <article class="news-item ${item.isPriority ? 'is-priority' : ''}">
        <div class="meta">
          <time>${escapeHtml(item.dateFormatted)}</time>
          ${badges}
        </div>
        <h3><a href="${escapeHtml(item.link)}" rel="noopener noreferrer">${escapeHtml(item.title)}</a></h3>
        ${item.excerpt ? `<p class="excerpt">${escapeHtml(item.excerpt)}</p>` : ''}
        ${extraLinksHtml}
        <p class="direct-link"><a href="${escapeHtml(item.link)}" rel="noopener noreferrer">Apri pubblicazione originale →</a></p>
      </article>`;
  };

  const diagnosticsHtml =
    failedDiagnostics.length > 0
      ? `
      <section class="diagnostics-box" aria-label="Diagnostica Sorgenti">
        <h2>⚠️ Diagnostica Sorgenti (${failedDiagnostics.length} errori)</h2>
        <ul>
          ${failedDiagnostics
            .map(
              (d) =>
                `<li><strong>${escapeHtml(d.projectName || '')} — ${escapeHtml(d.sourceName || d.url || '')}:</strong> ${escapeHtml(
                  d.error
                )} (<a href="${escapeHtml(d.url || '#')}">${escapeHtml(d.url || '')}</a>)</li>`
            )
            .join('')}
        </ul>
      </section>`
      : '';

  return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Feed Novità — ${projectNames}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; line-height: 1.55; color: #111827; max-width: 900px; margin: 0 auto; padding: 20px 16px; background: #f9fafb; }
    header { border-bottom: 2px solid #e5e7eb; padding-bottom: 12px; margin-bottom: 24px; }
    h1 { font-size: 1.4rem; margin: 0 0 6px; }
    .subtitle { color: #4b5563; font-size: 0.92rem; margin: 0; }
    h2 { font-size: 1.15rem; margin: 24px 0 12px; padding-bottom: 6px; border-bottom: 1px solid #d1d5db; }
    .news-item { background: #ffffff; border: 1px solid #e5e7eb; border-radius: 8px; padding: 14px 16px; margin-bottom: 12px; }
    .news-item.is-priority { border-left: 4px solid #d97706; background: #fffbeb; }
    .meta { font-size: 0.82rem; color: #4b5563; margin-bottom: 6px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.75rem; font-weight: 600; }
    .badge-project { background: #e0e7ff; color: #1e40af; }
    .badge-priority { background: #fef3c7; color: #92400e; }
    .badge-cat { background: #f3f4f6; color: #374151; }
    h3 { font-size: 1.05rem; margin: 0 0 8px; }
    h3 a { color: #1d4ed8; text-decoration: none; }
    h3 a:hover { text-decoration: underline; }
    .excerpt { margin: 0 0 8px; color: #374151; font-size: 0.94rem; }
    .extra-links, .direct-link { margin: 4px 0 0; font-size: 0.85rem; }
    .diagnostics-box { background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 14px 16px; margin-top: 24px; color: #991b1b; }
    .empty { color: #6b7280; font-style: italic; }
  </style>
</head>
<body>
  <header>
    <h1>Aggregatore Novità & Circolari</h1>
    <p class="subtitle">
      <strong>Progetti:</strong> ${projectNames} |
      <strong>Finestra:</strong> ${hoursLabel} |
      <strong>Aggiornato (Europe/Rome):</strong> ${escapeHtml(formatRomeDate(Date.now()))} |
      <strong>Sorgenti OK:</strong> ${diagnostics.filter((d) => d.ok).length}/${diagnostics.length}
    </p>
  </header>

  <main>
    <section aria-label="In Evidenza">
      <h2>⭐ IN EVIDENZA (Priorità / Parole Chiave) — ${priorityItems.length}</h2>
      ${
        priorityItems.length > 0
          ? priorityItems.map(renderItem).join('')
          : '<p class="empty">Nessuna pubblicazione prioritaria trovata nella finestra selezionata.</p>'
      }
    </section>

    <section aria-label="Tutte le Pubblicazioni Recenti">
      <h2>📋 Tutte le Pubblicazioni Recenti — ${items.length}</h2>
      ${
        items.length > 0
          ? items.map(renderItem).join('')
          : '<p class="empty">Nessuna pubblicazione trovata nella finestra selezionata.</p>'
      }
    </section>

    ${diagnosticsHtml}
  </main>
</body>
</html>`;
}

/* ============================================================================
 * UTILITY
 * ========================================================================== */

function errorResponse(format, status, message) {
  if (format === 'html') {
    return new Response(
      `<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"><title>Errore</title></head><body><h1>Errore ${status}</h1><p>${escapeHtml(
        message
      )}</p></body></html>`,
      { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
  return new Response(JSON.stringify({ error: message, status }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function parseDateToMs(raw) {
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  if (!Number.isNaN(parsed)) return parsed;
  // Supporto base formato italiano DD/MM/YYYY
  const itMatch = raw.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (itMatch) {
    const [, d, m, y] = itMatch;
    return Date.UTC(Number(y), Number(m) - 1, Number(d), 12, 0, 0);
  }
  return 0;
}

function formatRomeDate(ms) {
  try {
    const parts = new Intl.DateTimeFormat('it-IT', {
      timeZone: 'Europe/Rome',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date(ms));
    const get = (type) => parts.find((p) => p.type === type)?.value || '00';
    return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
  } catch {
    return new Date(ms).toISOString();
  }
}

function findMatchedKeywords(text, keywords) {
  if (!text || !Array.isArray(keywords) || keywords.length === 0) return [];
  const lower = text.toLowerCase();
  return keywords.filter((kw) => kw && lower.includes(String(kw).toLowerCase()));
}

function resolveUrl(href, baseUrl) {
  if (!href) return '';
  try {
    return new URL(href.trim(), baseUrl).toString();
  } catch {
    return '';
  }
}

function cleanText(str) {
  if (!str) return '';
  return decodeEntities(str.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(Number.parseInt(h, 16)));
}

function truncateText(str, maxLen) {
  if (!str || str.length <= maxLen) return str;
  return `${str.slice(0, maxLen - 1).trimEnd()}…`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function hashString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h).toString(36);
}
