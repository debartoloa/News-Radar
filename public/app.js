const APP_VERSION = 'v0.4.0';
const SESSION_KEY = 'news_radar_session_v1';
const ZEROCONFIG_STORAGE_KEY = 'news_radar_zeroconfig_projects_v1';

const APP_STATES = Object.freeze({
  IDLE: 'IDLE',
  LOADING: 'LOADING',
  READY: 'READY',
  ERROR: 'ERROR',
});

const state = {
  fsm: APP_STATES.IDLE,
  kvEnabled: false,
  authMode: 'login', // 'login' | 'register'
  session: null, // { username, sessionToken, ssrToken, zeroConfig }
  activeTab: 'feed',
  projects: [],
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
  headerUserBadge: document.getElementById('header-user-badge'),
  headerAuthActions: document.getElementById('header-auth-actions'),
  mainTabs: document.getElementById('main-tabs'),
  authScreen: document.getElementById('auth-screen'),
  dashboardScreen: document.getElementById('dashboard-screen'),
  authTabLogin: document.getElementById('auth-tab-login'),
  authTabRegister: document.getElementById('auth-tab-register'),
  authForm: document.getElementById('auth-form'),
  authUsername: document.getElementById('auth-username'),
  authPassword: document.getElementById('auth-password'),
  authError: document.getElementById('auth-error'),
  authSubmitBtn: document.getElementById('auth-submit-btn'),
  authSubmitLabel: document.getElementById('auth-submit-label'),
  btnGuestMode: document.getElementById('btn-guest-mode'),
  btnLogout: document.getElementById('btn-logout'),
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
  geminiTokenCard: document.getElementById('gemini-token-card'),
  geminiPrivateUrl: document.getElementById('gemini-private-url'),
  btnCopyGeminiUrl: document.getElementById('btn-copy-gemini-url'),
  btnRotateToken: document.getElementById('btn-rotate-token'),
  cloudSyncStatus: document.getElementById('cloud-sync-status'),
  configStorageDesc: document.getElementById('config-storage-desc'),
  projectsConfigList: document.getElementById('projects-config-list'),
  btnAddProject: document.getElementById('btn-add-project'),
  btnExportJson: document.getElementById('btn-export-json'),
  btnImportJson: document.getElementById('btn-import-json'),
  inputImportFile: document.getElementById('input-import-file'),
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

  // Rileva automaticamente se Cloudflare KV è collegato o se operare in Zero-Config
  try {
    const res = await fetch('./api/status', { cache: 'no-store' });
    if (res.ok) {
      const status = await res.json();
      state.kvEnabled = Boolean(status.kvEnabled);
    }
  } catch {
    state.kvEnabled = false;
  }

  if (state.kvEnabled) {
    restoreCloudSession();
  } else {
    // Modalità Zero-Config immediata: nessun login richiesto
    state.session = { username: 'locale', sessionToken: '', ssrToken: '', zeroConfig: true };
    await enterDashboard();
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('Service Worker non registrato:', err);
    });
  }
}

function bindEvents() {
  dom.authTabLogin.addEventListener('click', () => setAuthMode('login'));
  dom.authTabRegister.addEventListener('click', () => setAuthMode('register'));
  dom.authForm.addEventListener('submit', handleAuthSubmit);
  dom.btnGuestMode.addEventListener('click', enterZeroConfigMode);
  dom.btnLogout.addEventListener('click', handleLogout);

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

  dom.btnCopyGeminiUrl.addEventListener('click', () => {
    navigator.clipboard.writeText(dom.geminiPrivateUrl.textContent);
    showFeedback('Link SSR per Gemini copiato negli appunti!');
  });

  dom.btnRotateToken.addEventListener('click', handleRotateToken);
  dom.btnAddProject.addEventListener('click', handleAddProject);
  dom.btnExportJson.addEventListener('click', handleExportJson);
  dom.btnImportJson.addEventListener('click', () => dom.inputImportFile.click());
  dom.inputImportFile.addEventListener('change', handleImportFile);
}

/* ============================================================================
 * AUTENTICAZIONE CLOUD KV & MODALITÀ ZERO-CONFIG
 * ========================================================================== */

function setAuthMode(mode) {
  state.authMode = mode;
  const isLogin = mode === 'login';
  dom.authTabLogin.classList.toggle('selected', isLogin);
  dom.authTabLogin.setAttribute('aria-pressed', String(isLogin));
  dom.authTabRegister.classList.toggle('selected', !isLogin);
  dom.authTabRegister.setAttribute('aria-pressed', String(!isLogin));
  dom.authSubmitLabel.textContent = isLogin ? 'Accedi al Profilo' : 'Crea Nuovo Account';
  dom.authError.classList.add('hidden');
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  dom.authError.classList.add('hidden');
  dom.authSubmitBtn.disabled = true;

  const username = dom.authUsername.value.trim();
  const password = dom.authPassword.value;

  try {
    const res = await fetch('./api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: state.authMode, username, password }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Errore HTTP ${res.status}`);
    }

    state.session = {
      username: data.username,
      sessionToken: data.sessionToken,
      ssrToken: data.ssrToken,
      zeroConfig: false,
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(state.session));
    dom.authPassword.value = '';
    await enterDashboard();
  } catch (err) {
    dom.authError.textContent = err.message;
    dom.authError.classList.remove('hidden');
  } finally {
    dom.authSubmitBtn.disabled = false;
  }
}

async function enterZeroConfigMode() {
  state.session = { username: 'locale', sessionToken: '', ssrToken: '', zeroConfig: true };
  await enterDashboard();
}

function restoreCloudSession() {
  const raw = localStorage.getItem(SESSION_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.sessionToken) {
        state.session = parsed;
        enterDashboard();
        return;
      }
    } catch {
      localStorage.removeItem(SESSION_KEY);
    }
  }
  showAuthScreen();
}

function showAuthScreen() {
  dom.authScreen.classList.remove('hidden');
  dom.dashboardScreen.classList.add('hidden');
  dom.headerAuthActions.classList.add('hidden');
  dom.mainTabs.classList.add('hidden');
  dom.headerUserBadge.classList.add('hidden');
}

async function handleLogout() {
  if (state.session && !state.session.zeroConfig && state.session.sessionToken) {
    fetch('./api/auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.session.sessionToken}`,
      },
      body: JSON.stringify({ action: 'logout' }),
    }).catch(() => {});
  }
  localStorage.removeItem(SESSION_KEY);
  state.session = null;
  state.projects = [];
  state.items = [];
  showAuthScreen();
}

async function enterDashboard() {
  dom.authScreen.classList.add('hidden');
  dom.dashboardScreen.classList.remove('hidden');
  dom.headerAuthActions.classList.remove('hidden');
  dom.mainTabs.classList.remove('hidden');

  const isZeroConfig = Boolean(state.session?.zeroConfig);
  dom.btnLogout.classList.toggle('hidden', !state.kvEnabled);
  dom.headerUserBadge.textContent = isZeroConfig ? 'Zero-Config (Locale)' : `@${state.session.username}`;
  dom.headerUserBadge.classList.remove('hidden');

  await loadUserProjects();
  populateProjectSelector();
  renderGeminiLinkBox();
  renderConfigTab();
  await fetchFeed();
}

/* ============================================================================
 * CARICAMENTO & SALVATAGGIO PROGETTI (CLOUD KV o ZERO-CONFIG LOCALSTORAGE)
 * ========================================================================== */

async function loadUserProjects() {
  if (state.session.zeroConfig) {
    dom.configStorageDesc.textContent =
      'Modalità Zero-Config: i tuoi siti sono salvati nel browser (localStorage) e codificati nel link /riepilogo?cfg=... per Gemini.';
    const raw = localStorage.getItem(ZEROCONFIG_STORAGE_KEY);
    if (raw) {
      try {
        state.projects = JSON.parse(raw);
        return;
      } catch {
        localStorage.removeItem(ZEROCONFIG_STORAGE_KEY);
      }
    }
    try {
      const res = await fetch(`./projects.config.json?t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        state.projects = Array.isArray(data.progetti) ? data.progetti : [];
      }
    } catch {
      state.projects = [];
    }
    return;
  }

  dom.configStorageDesc.textContent = 'Ogni modifica viene sincronizzata automaticamente sul cloud (Cloudflare KV).';
  try {
    const res = await fetch('./api/projects', {
      headers: { Authorization: `Bearer ${state.session.sessionToken}` },
    });
    if (res.status === 401) {
      await handleLogout();
      return;
    }
    const data = await res.json();
    state.projects = Array.isArray(data.projects) ? data.projects : [];
    if (data.ssrToken) {
      state.session.ssrToken = data.ssrToken;
      localStorage.setItem(SESSION_KEY, JSON.stringify(state.session));
    }
  } catch (err) {
    showFeedback(`Errore caricamento progetti dal cloud: ${err.message}`, true);
  }
}

async function saveUserProjects() {
  populateProjectSelector();
  renderGeminiLinkBox();
  renderConfigTab();

  if (state.session.zeroConfig) {
    localStorage.setItem(ZEROCONFIG_STORAGE_KEY, JSON.stringify(state.projects));
    showSyncStatus('Salvato localmente ✓');
    return;
  }

  showSyncStatus('Salvataggio nel cloud...');
  try {
    const res = await fetch('./api/projects', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.session.sessionToken}`,
      },
      body: JSON.stringify({ projects: state.projects }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    showSyncStatus('Salvato nel cloud ✓');
  } catch (err) {
    showFeedback(`Errore salvataggio cloud: ${err.message}`, true);
  }
}

function showSyncStatus(text) {
  dom.cloudSyncStatus.textContent = text;
  dom.cloudSyncStatus.classList.remove('hidden');
}

function encodeBase64UrlJson(obj) {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function renderGeminiLinkBox() {
  if (state.session.zeroConfig) {
    const activeProjects = state.projects.filter((p) => p.attivo);
    const cfg = encodeBase64UrlJson(activeProjects);
    dom.geminiPrivateUrl.textContent = `${window.location.origin}/riepilogo?cfg=${cfg}`;
    dom.btnRotateToken.classList.add('hidden');
    dom.geminiTokenCard.classList.remove('hidden');
    return;
  }

  if (!state.session.ssrToken) {
    dom.geminiTokenCard.classList.add('hidden');
    return;
  }

  dom.geminiPrivateUrl.textContent = `${window.location.origin}/riepilogo?token=${encodeURIComponent(
    state.session.ssrToken
  )}`;
  dom.btnRotateToken.classList.remove('hidden');
  dom.geminiTokenCard.classList.remove('hidden');
}

async function handleRotateToken() {
  if (!confirm('Rigenerare il token privato? Il vecchio link smetterà di funzionare subito.')) return;
  dom.btnRotateToken.disabled = true;
  try {
    const res = await fetch('./api/projects/rotate-token', {
      method: 'POST',
      headers: { Authorization: `Bearer ${state.session.sessionToken}` },
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    state.session.ssrToken = data.ssrToken;
    localStorage.setItem(SESSION_KEY, JSON.stringify(state.session));
    renderGeminiLinkBox();
    showFeedback('Nuovo token privato generato!');
  } catch (err) {
    showFeedback(`Errore rigenerazione token: ${err.message}`, true);
  } finally {
    dom.btnRotateToken.disabled = false;
  }
}

/* ============================================================================
 * FEED & FILTRI
 * ========================================================================== */

function populateProjectSelector() {
  const current = state.filters.project;
  dom.selectProject.innerHTML = '<option value="all">Tutti i progetti attivi</option>';
  for (const p of state.projects) {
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

  try {
    let res;
    if (state.session.zeroConfig) {
      res = await fetch('./api/feed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projects: state.projects,
          project: state.filters.project,
          hours: state.filters.hours,
          format: 'json',
        }),
      });
    } else {
      const params = new URLSearchParams({
        project: state.filters.project,
        hours: state.filters.hours,
        format: 'json',
      });
      if (bypassCache) params.set('_t', String(Date.now()));
      res = await fetch(`./api/feed?${params.toString()}`, {
        headers: { Authorization: `Bearer ${state.session.sessionToken}` },
        cache: bypassCache ? 'no-store' : 'default',
      });
    }

    if (!res.ok) {
      if (res.status === 404 && window.location.hostname.endsWith('github.io')) {
        throw new Error(
          'Backend /api/feed non disponibile su GitHub Pages (host statico). Per il funzionamento completo pubblica su Cloudflare Pages.'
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
    <strong>Alcune sorgenti hanno restituito errore (${failed.length}):</strong>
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
        <p class="muted">${
          state.projects.filter((p) => p.attivo).length === 0
            ? 'Nessun sito attivo. Vai nella scheda "Gestione Siti" per aggiungere o attivare una fonte!'
            : 'Nessuna pubblicazione trovata con i filtri attuali.'
        }</p>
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
                ? `<span class="badge badge-priority">Priorità: ${escapeHtml((item.matchedKeywords || []).join(', '))}</span>`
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
 * GESTIONE SITI (CRUD + EXPORT / IMPORT)
 * ========================================================================== */

function renderConfigTab() {
  if (state.projects.length === 0) {
    dom.projectsConfigList.innerHTML =
      '<div class="state-box"><p class="muted">Nessun progetto configurato. Clicca "Aggiungi Nuovo Sito / Progetto" per iniziare.</p></div>';
    return;
  }

  dom.projectsConfigList.innerHTML = state.projects
    .map((p, pIdx) => {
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
          <div>${sourcesHtml || '<p class="muted">Nessuna sorgente configurata.</p>'}</div>
        </div>
      `;
    })
    .join('');

  dom.projectsConfigList.querySelectorAll('button[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => handleConfigAction(btn));
  });
}

async function handleConfigAction(btn) {
  const action = btn.dataset.action;
  const pIdx = Number(btn.dataset.p);
  const sIdx = Number(btn.dataset.s);

  if (action === 'toggle-proj') {
    state.projects[pIdx].attivo = !state.projects[pIdx].attivo;
    await saveUserProjects();
  } else if (action === 'del-proj') {
    if (confirm(`Eliminare il progetto "${state.projects[pIdx].nome}"?`)) {
      state.projects.splice(pIdx, 1);
      await saveUserProjects();
    }
  } else if (action === 'toggle-source') {
    const src = state.projects[pIdx].sorgenti[sIdx];
    src.attivo = src.attivo === false;
    await saveUserProjects();
  } else if (action === 'del-source') {
    state.projects[pIdx].sorgenti.splice(sIdx, 1);
    await saveUserProjects();
  } else if (action === 'add-source') {
    const nome = prompt('Nome sorgente (es. Feed RSS Principale):');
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

    state.projects[pIdx].sorgenti.push(newSource);
    await saveUserProjects();
  }
}

async function handleAddProject() {
  const nome = prompt('Nome del nuovo sito / progetto:');
  if (!nome) return;
  const id = nome
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const kwRaw = prompt('Parole chiave prioritarie separate da virgola (es. Urgente, Bando, Scadenza):', '');
  const keywordsPrioritarie = kwRaw
    ? kwRaw
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean)
    : [];

  state.projects.push({
    id: id || `proj-${Date.now().toString(36)}`,
    nome: nome.trim(),
    attivo: true,
    keywordsPrioritarie,
    sorgenti: [],
  });
  await saveUserProjects();
}

function handleExportJson() {
  const blob = new Blob([JSON.stringify({ version: '0.4.0', progetti: state.projects }, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `news-radar-backup-${state.session?.username || 'config'}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showFeedback('Backup JSON scaricato!');
}

async function handleImportFile(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed.progetti) ? parsed.progetti : null;
    if (!list) throw new Error('Il file JSON non contiene un array di progetti valido.');
    state.projects = list;
    await saveUserProjects();
    showFeedback(`Importati ${list.length} progetti con successo!`);
  } catch (err) {
    showFeedback(`Errore importazione: ${err.message}`, true);
  } finally {
    dom.inputImportFile.value = '';
  }
}

function showFeedback(msg, isError = false) {
  dom.exportFeedback.textContent = msg;
  dom.exportFeedback.style.background = isError ? 'var(--danger-bg)' : 'var(--success-bg)';
  dom.exportFeedback.style.color = isError ? 'var(--danger-text)' : 'var(--success-text)';
  dom.exportFeedback.classList.remove('hidden');
  setTimeout(() => dom.exportFeedback.classList.add('hidden'), 4500);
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
