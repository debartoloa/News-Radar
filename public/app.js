const APP_VERSION = 'v0.1.1';
const LOCAL_STORAGE_KEY = 'news_radar_config_v1';

// Macchina a Stati Finiti (FSM) esplicita per il ciclo di vita dell'app
const APP_STATES = Object.freeze({
  IDLE: 'IDLE',
  LOADING: 'LOADING',
  READY: 'READY',
  ERROR: 'ERROR',
});

const state = {
  fsm: APP_STATES.IDLE,
  activeTab: 'feed',
  config: { version: '0.1.0', progetti: [] },
  items: [],
  diagnostics: [],
  filters: {
    project: 'all',
    hours: '72',
    search: '',
    onlyPriority: false,
  },
};

const dom = {
  versionBadge: document.getElementById('app-version-badge'),
  btnRefresh: document.getElementById('btn-refresh'),
  btnRetry: document.getElementById('btn-retry'),
  tabButtons: document.querySelectorAll('.tab-btn'),
  tabFeed: document.getElementById('tab-feed'),
  tabConfig: document.getElementById('tab-config'),
  selectProject: document.getElementById('select-project'),
  selectHours: document.getElementById('select-hours'),
  inputSearch: document.getElementById('input-search'),
  togglePriorityBtn: document.getElementById('toggle-priority-btn'),
  statsText: document.getElementById('stats-text'),
  lastUpdated: document.getElementById('last-updated'),
  diagnosticsBanner: document.getElementById('diagnostics-banner'),
  loadingState: document.getElementById('loading-state'),
  errorState: document.getElementById('error-state'),
  errorMessage: document.getElementById('error-message'),
  feedList: document.getElementById('feed-list'),
  projectsConfigList: document.getElementById('projects-config-list'),
  btnAddProject: document.getElementById('btn-add-project'),
  btnExportJson: document.getElementById('btn-export-json'),
  btnResetLocal: document.getElementById('btn-reset-local'),
  exportFeedback: document.getElementById('export-feedback'),
};

function transitionTo(nextState, errorMsg = '') {
  console.debug(`[FSM] ${state.fsm} -> ${nextState}`);
  state.fsm = nextState;

  const isLoading = nextState === APP_STATES.LOADING;
  dom.btnRefresh.disabled = isLoading;
  dom.loadingState.classList.toggle('hidden', !isLoading);
  dom.errorState.classList.toggle('hidden', nextState !== APP_STATES.ERROR);
  dom.feedList.classList.toggle('hidden', isLoading || nextState === APP_STATES.ERROR);

  if (nextState === APP_STATES.ERROR) {
    dom.errorMessage.textContent = errorMsg || 'Errore imprevisto durante il recupero dati.';
  }
}

async function init() {
  dom.versionBadge.textContent = APP_VERSION;
  registerServiceWorker();
  bindEvents();
  await loadConfiguration();
  populateProjectSelector();
  renderConfigTab();
  await fetchFeed();
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('Service Worker non registrato:', err);
    });
  }
}

function bindEvents() {
  dom.tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      state.activeTab = target;
      dom.tabButtons.forEach((b) => b.classList.toggle('active', b.dataset.tab === target));
      dom.tabFeed.classList.toggle('active', target === 'feed');
      dom.tabFeed.classList.toggle('hidden', target !== 'feed');
      dom.tabConfig.classList.toggle('active', target === 'config');
      dom.tabConfig.classList.toggle('hidden', target !== 'config');
    });
  });

  dom.btnRefresh.addEventListener('click', () => fetchFeed(true));
  dom.btnRetry.addEventListener('click', () => fetchFeed(true));

  dom.selectProject.addEventListener('change', (e) => {
    state.filters.project = e.target.value;
    fetchFeed();
  });

  dom.selectHours.addEventListener('change', (e) => {
    state.filters.hours = e.target.value;
    fetchFeed();
  });

  dom.inputSearch.addEventListener('input', (e) => {
    state.filters.search = e.target.value.trim().toLowerCase();
    renderFeedList();
  });

  dom.togglePriorityBtn.addEventListener('click', () => {
    state.filters.onlyPriority = !state.filters.onlyPriority;
    dom.togglePriorityBtn.classList.toggle('selected', state.filters.onlyPriority);
    dom.togglePriorityBtn.setAttribute('aria-pressed', String(state.filters.onlyPriority));
    renderFeedList();
  });

  dom.btnAddProject.addEventListener('click', handleAddProject);
  dom.btnExportJson.addEventListener('click', handleExportJson);
  dom.btnResetLocal.addEventListener('click', handleResetLocal);
}

async function loadConfiguration() {
  let remoteConfig = { version: '0.1.0', progetti: [] };
  try {
    const res = await fetch(`./projects.config.json?t=${Date.now()}`);
    if (res.ok) {
      remoteConfig = await res.json();
    }
  } catch (err) {
    console.warn('Impossibile leggere projects.config.json remoto:', err);
  }

  const localRaw = localStorage.getItem(LOCAL_STORAGE_KEY);
  if (localRaw) {
    try {
      const localConfig = JSON.parse(localRaw);
      if (Array.isArray(localConfig.progetti)) {
        state.config = localConfig;
        return;
      }
    } catch {
      localStorage.removeItem(LOCAL_STORAGE_KEY);
    }
  }

  state.config = remoteConfig;
}

function saveLocalConfig() {
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state.config, null, 2));
  populateProjectSelector();
  renderConfigTab();
}

function populateProjectSelector() {
  const current = state.filters.project;
  dom.selectProject.innerHTML = '<option value="all">Tutti i progetti attivi</option>';
  for (const p of state.config.progetti) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.attivo ? p.nome : `${p.nome} (disattivato)`;
    dom.selectProject.appendChild(opt);
  }
  dom.selectProject.value = current;
}

async function fetchFeed(bypassCache = false) {
  transitionTo(APP_STATES.LOADING);
  dom.diagnosticsBanner.classList.add('hidden');

  const params = new URLSearchParams({
    project: state.filters.project,
    hours: state.filters.hours,
    format: 'json',
  });
  if (bypassCache) params.set('_t', String(Date.now()));

  try {
    const res = await fetch(`/api/feed?${params.toString()}`, {
      cache: bypassCache ? 'no-store' : 'default',
    });

    if (!res.ok) {
      if (res.status === 404 && window.location.hostname.endsWith('github.io')) {
        throw new Error(
          'Endpoint /api/feed non disponibile su GitHub Pages (host statico). Per il feed live e il rendering SSR di Gemini usa Cloudflare Pages oppure in locale: npx wrangler pages dev public. La scheda "Gestione Siti" funziona comunque anche qui.'
        );
      }
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || `Errore server HTTP ${res.status}`);
    }

    const data = await res.json();
    state.items = Array.isArray(data.items) ? data.items : [];
    state.diagnostics = Array.isArray(data.diagnostics) ? data.diagnostics : [];
    dom.lastUpdated.textContent = data.generatedAtRome ? `Aggiornato: ${data.generatedAtRome}` : '';

    renderDiagnostics();
    transitionTo(APP_STATES.READY);
    renderFeedList();
  } catch (err) {
    transitionTo(APP_STATES.ERROR, `Impossibile recuperare il feed: ${err.message}`);
  }
}

function renderDiagnostics() {
  const failed = state.diagnostics.filter((d) => !d.ok);
  if (failed.length === 0) {
    dom.diagnosticsBanner.classList.add('hidden');
    return;
  }

  dom.diagnosticsBanner.innerHTML = `
    <strong>⚠️ Alcune sorgenti hanno restituito errore (${failed.length}):</strong>
    <ul>
      ${failed
        .map(
          (d) =>
            `<li><strong>${escapeHtml(d.sourceName || d.url || 'Sorgente')}:</strong> ${escapeHtml(
              d.error || 'Errore sconosciuto'
            )}</li>`
        )
        .join('')}
    </ul>
  `;
  dom.diagnosticsBanner.classList.remove('hidden');
}

function renderFeedList() {
  const q = state.filters.search;
  const onlyPrio = state.filters.onlyPriority;

  const visible = state.items.filter((item) => {
    if (onlyPrio && !item.isPriority) return false;
    if (!q) return true;
    const hay = `${item.title} ${item.excerpt} ${item.projectName} ${(item.categories || []).join(' ')}`.toLowerCase();
    return hay.includes(q);
  });

  const prioCount = visible.filter((i) => i.isPriority).length;
  dom.statsText.textContent = `${visible.length} pubblicazioni (${prioCount} prioritarie)`;

  if (visible.length === 0) {
    dom.feedList.innerHTML = `
      <div class="state-box">
        <p class="muted">Nessuna pubblicazione trovata con i filtri attuali.</p>
      </div>
    `;
    return;
  }

  dom.feedList.innerHTML = visible
    .map((item) => {
      const extraLinks = (item.extraLinks || [])
        .map(
          (l) =>
            `<a class="extra-link-chip" href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(
              l.label
            )}</a>`
        )
        .join('');

      return `
        <article class="news-card ${item.isPriority ? 'is-priority' : ''}">
          <div class="news-meta">
            <time>${escapeHtml(item.dateFormatted)}</time>
            <span class="badge badge-project">${escapeHtml(item.projectName)}</span>
            ${
              item.isPriority
                ? `<span class="badge badge-priority">⭐ ${escapeHtml((item.matchedKeywords || []).join(', '))}</span>`
                : ''
            }
            ${(item.categories || [])
              .slice(0, 2)
              .map((c) => `<span class="badge badge-cat">${escapeHtml(c)}</span>`)
              .join('')}
          </div>
          <h3 class="news-title">
            <a href="${escapeHtml(item.link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title)}</a>
          </h3>
          ${item.excerpt ? `<p class="news-excerpt">${escapeHtml(item.excerpt)}</p>` : ''}
          ${extraLinks ? `<div class="extra-links">${extraLinks}</div>` : ''}
        </article>
      `;
    })
    .join('');
}

/* ============================================================================
 * TAB CONFIGURA (CRUD locale + Export JSON + Link Gemini)
 * ========================================================================== */

function renderConfigTab() {
  const origin = window.location.origin;
  if (state.config.progetti.length === 0) {
    dom.projectsConfigList.innerHTML = '<div class="state-box"><p class="muted">Nessun progetto configurato.</p></div>';
    return;
  }

  dom.projectsConfigList.innerHTML = state.config.progetti
    .map((p, pIdx) => {
      const geminiUrl = `${origin}/api/feed?project=${encodeURIComponent(p.id)}&format=html`;
      const sourcesHtml = (p.sorgenti || [])
        .map(
          (s, sIdx) => `
          <div class="source-item-row">
            <div>
              <strong>${escapeHtml(s.nome)}</strong>
              <span class="badge badge-cat">${escapeHtml(s.mode.toUpperCase())}</span>
              <span class="badge ${s.attivo !== false ? 'badge-project' : 'badge-cat'}">${
                s.attivo !== false ? 'Attiva' : 'Disattiva'
              }</span>
              <div class="muted">${escapeHtml(s.url)}</div>
            </div>
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn-secondary btn-sm" data-action="toggle-source" data-p="${pIdx}" data-s="${sIdx}">
                ${s.attivo !== false ? 'Disattiva' : 'Attiva'}
              </button>
              <button type="button" class="btn-warning-outline btn-sm" data-action="del-source" data-p="${pIdx}" data-s="${sIdx}">
                Elimina
              </button>
            </div>
          </div>
        `
        )
        .join('');

      return `
        <div class="project-config-card">
          <div class="project-config-header">
            <div>
              <h3 style="margin:0;">${escapeHtml(p.nome)} <span class="badge badge-cat">${escapeHtml(p.id)}</span></h3>
              <p class="muted" style="margin:4px 0 0;">
                Keywords: ${escapeHtml((p.keywordsPrioritarie || []).join(', ') || 'Nessuna')}
              </p>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn-secondary btn-sm" data-action="toggle-proj" data-p="${pIdx}">
                ${p.attivo ? 'Disattiva' : 'Attiva'}
              </button>
              <button type="button" class="btn-secondary btn-sm" data-action="add-source" data-p="${pIdx}">
                + Sorgente
              </button>
              <button type="button" class="btn-warning-outline btn-sm" data-action="del-proj" data-p="${pIdx}">
                Elimina
              </button>
            </div>
          </div>

          <div class="gemini-link-box">
            <span><strong>Link Gemini SSR:</strong> <code>${escapeHtml(geminiUrl)}</code></span>
            <button type="button" class="btn-secondary btn-sm" data-action="copy-gemini" data-url="${escapeHtml(
              geminiUrl
            )}">Copia</button>
          </div>

          <div>${sourcesHtml || '<p class="muted">Nessuna sorgente configurata.</p>'}</div>
        </div>
      `;
    })
    .join('');

  dom.projectsConfigList.querySelectorAll('button[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => handleConfigAction(btn));
  });
}

function handleConfigAction(btn) {
  const action = btn.dataset.action;
  const pIdx = Number(btn.dataset.p);
  const sIdx = Number(btn.dataset.s);

  if (action === 'copy-gemini') {
    navigator.clipboard.writeText(btn.dataset.url);
    showFeedback('Link Gemini copiato negli appunti!');
    return;
  }

  if (action === 'toggle-proj') {
    state.config.progetti[pIdx].attivo = !state.config.progetti[pIdx].attivo;
    saveLocalConfig();
  } else if (action === 'del-proj') {
    if (confirm(`Eliminare il progetto "${state.config.progetti[pIdx].nome}"?`)) {
      state.config.progetti.splice(pIdx, 1);
      saveLocalConfig();
    }
  } else if (action === 'toggle-source') {
    const src = state.config.progetti[pIdx].sorgenti[sIdx];
    src.attivo = src.attivo === false;
    saveLocalConfig();
  } else if (action === 'del-source') {
    state.config.progetti[pIdx].sorgenti.splice(sIdx, 1);
    saveLocalConfig();
  } else if (action === 'add-source') {
    const nome = prompt('Nome sorgente (es. Circolari RSS):');
    if (!nome) return;
    const url = prompt('URL sorgente (es. https://.../feed/):');
    if (!url) return;
    const mode = prompt('Modalità ("rss" oppure "scrape"):', 'rss')?.toLowerCase() === 'scrape' ? 'scrape' : 'rss';

    const newSource = {
      id: `src-${Date.now().toString(36)}`,
      nome: nome.trim(),
      mode,
      attivo: true,
      url: url.trim(),
    };

    if (mode === 'scrape') {
      newSource.selectors = {
        item: prompt('Selettore CSS elemento (item):', 'article') || 'article',
        title: prompt('Selettore CSS titolo:', 'h2 a, h3 a') || 'h2 a, h3 a',
        link: prompt('Selettore CSS link:', 'h2 a, h3 a') || 'h2 a, h3 a',
        date: prompt('Selettore CSS data:', 'time') || 'time',
        excerpt: prompt('Selettore CSS estratto:', 'p') || 'p',
      };
    }

    state.config.progetti[pIdx].sorgenti.push(newSource);
    saveLocalConfig();
  }
}

function handleAddProject() {
  const nome = prompt('Nome del nuovo progetto:');
  if (!nome) return;
  const id = nome
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const kwRaw = prompt('Parole chiave prioritarie separate da virgola (es. ATA, Sciopero, Bando):', '');
  const keywordsPrioritarie = kwRaw
    ? kwRaw
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean)
    : [];

  state.config.progetti.push({
    id: id || `proj-${Date.now().toString(36)}`,
    nome: nome.trim(),
    attivo: true,
    keywordsPrioritarie,
    sorgenti: [],
  });
  saveLocalConfig();
}

async function handleExportJson() {
  const json = JSON.stringify(state.config, null, 2);
  await navigator.clipboard.writeText(json);
  showFeedback('JSON configurazione copiato! Incollalo in public/projects.config.json su GitHub.');
}

async function handleResetLocal() {
  if (!confirm('Ripristinare la configurazione predefinita da projects.config.json?')) return;
  localStorage.removeItem(LOCAL_STORAGE_KEY);
  await loadConfiguration();
  populateProjectSelector();
  renderConfigTab();
  showFeedback('Configurazione ripristinata ai valori di default.');
}

function showFeedback(msg) {
  dom.exportFeedback.textContent = msg;
  dom.exportFeedback.classList.remove('hidden');
  setTimeout(() => dom.exportFeedback.classList.add('hidden'), 4000);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

init();
