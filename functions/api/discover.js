/**
 * Cloudflare Pages Function: POST /api/discover
 * Analizza automaticamente un URL, estrae nome sito, feed RSS/Atom dichiarati o comuni,
 * e decide la strategia migliore ("rss" oppure "smart-scrape").
 */

import { jsonResponse } from '../_lib/kvStore.js';

const DISCOVER_TIMEOUT_MS = 10000;

const DESKTOP_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'it-IT,it;q=0.9,en-US;q=0.8,en;q=0.7',
};

export async function onRequestPost(context) {
  let body;
  try {
    body = await context.request.json();
  } catch {
    return jsonResponse({ error: 'Body JSON non valido.' }, 400);
  }

  const normalizedUrl = normalizeInputUrl(body?.url);
  if (!normalizedUrl) {
    return jsonResponse({ error: 'Inserisci un indirizzo web valido (es. https://www.esempio.it).' }, 400);
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(normalizedUrl);
  } catch {
    return jsonResponse({ error: 'URL non valido.' }, 400);
  }

  // 1. Scarica HTML della pagina target
  let htmlText = '';
  let finalUrl = normalizedUrl;
  try {
    const res = await fetchWithTimeout(normalizedUrl, DISCOVER_TIMEOUT_MS);
    if (res.ok) {
      finalUrl = res.url || normalizedUrl;
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const text = await res.text();

      // Se l'utente ha incollato direttamente un feed RSS/Atom
      if (contentType.includes('xml') || /<rss\b|<feed\b/i.test(text.slice(0, 500))) {
        const feedTitle = extractXmlTitle(text) || cleanHostName(parsedUrl.hostname);
        return jsonResponse({
          nome: feedTitle,
          url: finalUrl,
          strategiaRilevata: 'rss',
          sorgenti: [
            {
              id: `rss-${hashStr(finalUrl)}`,
              nome: `${feedTitle} (RSS)`,
              mode: 'rss',
              attivo: true,
              url: finalUrl,
            },
          ],
        });
      }
      htmlText = text;
    }
  } catch {
    // Continua comunque con il probe dei feed comuni sul dominio
  }

  // 2. Estrai nome leggibile del sito
  const siteName = extractSiteName(htmlText, parsedUrl.hostname);

  // 3. Estrai feed dichiarati in <link rel="alternate" ...>
  const declaredFeeds = extractAlternateFeeds(htmlText, finalUrl);

  // 4. Probe parallelo su percorsi WordPress/istituzionali comuni
  const origin = new URL(finalUrl).origin;
  const commonPaths = ['/feed/', '/circolare/feed/', '/rss.xml', '/atom.xml'];
  const probeUrls = commonPaths
    .map((p) => `${origin}${p}`)
    .filter((u) => !declaredFeeds.some((d) => d.url === u));

  const probeResults = await Promise.allSettled(probeUrls.map((u) => probeRssFeed(u)));
  const validProbedFeeds = [];
  for (const r of probeResults) {
    if (r.status === 'fulfilled' && r.value) {
      validProbedFeeds.push(r.value);
    }
  }

  // Unisci e deduplica tutti i feed validi trovati
  const allFeedsMap = new Map();
  for (const f of [...declaredFeeds, ...validProbedFeeds]) {
    if (!allFeedsMap.has(f.url)) {
      allFeedsMap.set(f.url, f);
    }
  }
  const uniqueFeeds = Array.from(allFeedsMap.values());

  // Verifica se l'URL inserito punta a una sotto-pagina specifica senza feed dedicato
  const isRootOrHome = new URL(finalUrl).pathname.replace(/\//g, '') === '';

  if (uniqueFeeds.length > 0 && (isRootOrHome || declaredFeeds.length > 0)) {
    const sorgenti = uniqueFeeds.slice(0, 5).map((f, idx) => ({
      id: `rss-${hashStr(f.url)}`,
      nome: f.title || (idx === 0 ? 'Feed RSS Principale' : `Feed RSS ${idx + 1}`),
      mode: 'rss',
      attivo: true,
      url: f.url,
    }));

    return jsonResponse({
      nome: siteName,
      url: finalUrl,
      strategiaRilevata: 'rss',
      sorgenti,
    });
  }

  // Fallback automatico: Smart Scrape sulla pagina inserita
  return jsonResponse({
    nome: siteName,
    url: finalUrl,
    strategiaRilevata: 'smart-scrape',
    sorgenti: [
      {
        id: `smart-${hashStr(finalUrl)}`,
        nome: `${siteName} (Smart Scrape)`,
        mode: 'smart-scrape',
        attivo: true,
        url: finalUrl,
      },
    ],
  });
}

async function probeRssFeed(feedUrl) {
  try {
    const res = await fetchWithTimeout(feedUrl, 5000);
    if (!res.ok) return null;
    const text = await res.text();
    const head = text.slice(0, 800);
    if (!/<rss\b|<feed\b|<rdf:RDF\b/i.test(head)) return null;
    const title = extractXmlTitle(text);
    return { url: res.url || feedUrl, title };
  } catch {
    return null;
  }
}

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: 'GET',
      headers: DESKTOP_HEADERS,
      redirect: 'follow',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function normalizeInputUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function extractSiteName(html, hostname) {
  if (html) {
    const ogMatch =
      html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i);
    if (ogMatch && ogMatch[1].trim()) {
      return decodeEntities(ogMatch[1].trim());
    }

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch && titleMatch[1].trim()) {
      const cleaned = decodeEntities(titleMatch[1].replace(/\s+/g, ' ').trim())
        .split(/\s+[-|–—]\s+/)[0]
        .trim();
      if (cleaned.length >= 3) return cleaned.slice(0, 60);
    }
  }
  return cleanHostName(hostname);
}

function extractXmlTitle(xml) {
  const m = xml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!m) return '';
  return decodeEntities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/i, '$1').replace(/<[^>]+>/g, '').trim()).slice(0, 60);
}

function extractAlternateFeeds(html, baseUrl) {
  const feeds = [];
  if (!html) return feeds;
  const linkTags = html.match(/<link\b[^>]*rel=["'][^"']*alternate[^"']*["'][^>]*>/gi) || [];
  for (const tag of linkTags) {
    if (!/application\/(rss|atom)\+xml/i.test(tag)) continue;
    const hrefMatch = tag.match(/href=["']([^"']+)["']/i);
    if (!hrefMatch) continue;
    try {
      const absUrl = new URL(decodeEntities(hrefMatch[1].trim()), baseUrl).toString();
      const titleMatch = tag.match(/title=["']([^"']+)["']/i);
      const title = titleMatch ? decodeEntities(titleMatch[1].trim()) : '';
      feeds.push({ url: absUrl, title });
    } catch {
      // ignora URL malformati
    }
  }
  return feeds;
}

function cleanHostName(hostname) {
  return String(hostname || 'Sito Web').replace(/^www\./i, '');
}

function decodeEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'");
}

function hashStr(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h).toString(36);
}
