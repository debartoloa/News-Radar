const APP_VERSION = 'v0.6.2';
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
  authMode: 'login',
  session: null,
  activeTab: 'feed',
  projects: [],
  items: [],
  diagnostics: [],
  pendingDeleteIdx: null,
  pendingRotateConfirm: false,
  modalDraft: null, // { index, nome, keywordsPrioritarie, sorgenti }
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
  btnInstallApp: document.getElementById('btn-install-app'),
  installHintBanner: document.getElementById('install-hint-banner'),
  githubPagesBanner: document.getElementById('github-pages-banner'),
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
  tabEmail: document.getElementById('tab-email'),
  emailKvNotice: document.getElementById('email-kv-notice'),
  mailStatusDot: document.getElementById('mail-status-dot'),
  mailStatusText: document.getElementById('mail-status-text'),
  emailDestinatario: document.getElementById('email-destinatario'),
  emailOrario: document.getElementById('email-orario'),
  emailToggleAttivo: document.getElementById('email-toggle-attivo'),
  emailToggleNovita: document.getElementById('email-toggle-novita'),
  emailDaysPills: document.getElementById('email-days-pills'),
  btnSaveEmail: document.getElementById('btn-save-email'),
  btnTestEmail: document.getElementById('btn-test-email'),
  emailFeedback: document.getElementById('email-feedback'),
  setupResendKey: document.getElementById('setup-resend-key'),
  setupCfAccount: document.getElementById('setup-cf-account'),
  setupCfToken: document.getElementById('setup-cf-token'),
  btnSetupCron: document.getElementById('btn-setup-cron'),
  setupFeedback: document.getElementById('setup-feedback'),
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
  quickAddForm: document.getElementById('quick-add-form'),
  inputDiscoverUrl: document.getElementById('input-discover-url'),
  btnDiscoverAdd: document.getElementById('btn-discover-add'),
  discoverLoading: document.getElementById('discover-loading'),
  projectsConfigList: document.getElementById('projects-config-list'),
  btnExportJson: document.getElementById('btn-export-json'),
  btnImportJson: document.getElementById('btn-import-json'),
  inputImportFile: document.getElementById('input-import-file'),
  exportFeedback: document.getElementById('export-feedback'),
  settingsModal: document.getElementById('settings-modal'),
  btnCloseModal: document.getElementById('btn-close-modal'),
  btnCancelModal: document.getElementById('btn-cancel-modal'),
  btnSaveModal: document.getElementById('btn-save-modal'),
  modalProjectName: document.getElementById('modal-project-name'),
  modalKeywordInput: document.getElementById('modal-keyword-input'),
  btnAddKeyword: document.getElementById('btn-add-keyword'),
  modalKeywordsList: document.getElementById('modal-keywords-list'),
  modalSourcesList: document.getElementById('modal-sources-list'),
  modalExtraUrl: document.getElementById('modal-extra-url'),
  btnModalDiscover: document.getElementById('btn-modal-discover'),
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
  if (window.location.hostname.endsWith('github.io') && dom.githubPagesBanner) {
    dom.githubPagesBanner.classList.remove('hidden');
  }
  initInstallPrompt();
  registerServiceWorker();
  bindEvents();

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
    state.session = { username: 'locale', sessionToken: '', ssrToken: '', zeroConfig: true };
    await enterDashboard();
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((err) => {
      console.warn('SW registration failed:', err);
    });
  }
}

let deferredInstallPrompt = null;

function isRunningStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function initInstallPrompt() {
  if (!dom.btnInstallApp) return;

  if (isRunningStandalone()) {
    dom.btnInstallApp.classList.add('hidden');
    return;
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    dom.btnInstallApp.classList.remove('hidden');
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    dom.btnInstallApp.classList.add('hidden');
    if (dom.installHintBanner) dom.installHintBanner.classList.add('hidden');
  });

  dom.btnInstallApp.addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      if (choice?.outcome === 'accepted') {
        dom.btnInstallApp.classList.add('hidden');
      }
      return;
    }

    const isIos =
      /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const msg = isIos
      ? 'Apri in Safari, tocca Condividi → Aggiungi alla schermata Home.'
      : 'Apri il menu del browser (⋮) → Installa app (no incognito).';

    if (dom.installHintBanner) {
      dom.installHintBanner.textContent = msg;
      dom.installHintBanner.classList.remove('hidden');
      setTimeout(() => dom.installHintBanner.classList.add('hidden'), 7000);
    }
  });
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
      dom.tabEmail.classList.toggle('active', target === 'email');
      dom.tabEmail.classList.toggle('hidden', target !== 'email');
    });
  });

  // Eventi Tab Email
  dom.emailToggleAttivo.addEventListener('click', () => toggleChoiceCard(dom.emailToggleAttivo));
  dom.emailToggleNovita.addEventListener('click', () => toggleChoiceCard(dom.emailToggleNovita));
  dom.emailDaysPills.querySelectorAll('.day-pill').forEach((pill) => {
    pill.addEventListener('click', () => pill.classList.toggle('selected'));
  });
  dom.btnSaveEmail.addEventListener('click', handleSaveEmailSettings);
  dom.btnTestEmail.addEventListener('click', handleSendTestEmail);
  dom.btnSetupCron.addEventListener('click', handleSetupCron);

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

  dom.btnRotateToken.addEventListener('click', handleRotateTokenClick);
  dom.quickAddForm.addEventListener('submit', handleQuickAddDiscover);
  dom.btnExportJson.addEventListener('click', handleExportJson);
  dom.btnImportJson.addEventListener('click', () => dom.inputImportFile.click());
  dom.inputImportFile.addEventListener('change', handleImportFile);

  // Eventi Modale Impostazioni
  dom.btnCloseModal.addEventListener('click', closeSettingsModal);
  dom.btnCancelModal.addEventListener('click', closeSettingsModal);
  dom.btnSaveModal.addEventListener('click', saveSettingsModal);
  dom.btnAddKeyword.addEventListener('click', addKeywordFromInput);
  dom.modalKeywordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addKeywordFromInput();
    }
  });
  dom.btnModalDiscover.addEventListener('click', handleModalDiscoverExtra);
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

  try {
    const res = await fetch('./api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: state.authMode,
        username: dom.authUsername.value.trim(),
        password: dom.authPassword.value,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Errore HTTP ${res.status}`);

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
  await loadEmailSettings();
  await fetchFeed();
}

/* ============================================================================
 * CARICAMENTO & SALVATAGGIO PROGETTI
 * ========================================================================== */

async function loadUserProjects() {
  if (state.session.zeroConfig) {
    dom.configStorageDesc.textContent =
      'Incolla l’indirizzo del sito: News Radar cercherà automaticamente i feed RSS o configurerà lo Smart Scrape (salvataggio locale).';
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

  dom.configStorageDesc.textContent =
    'Incolla l’indirizzo del sito: News Radar rileverà i feed automaticamente e sincronizzerà su Cloudflare KV.';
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

async function handleRotateTokenClick() {
  if (!state.pendingRotateConfirm) {
    state.pendingRotateConfirm = true;
    dom.btnRotateToken.querySelector('span').textContent = 'Conferma Rigenera';
    setTimeout(() => {
      state.pendingRotateConfirm = false;
      const span = dom.btnRotateToken.querySelector('span');
      if (span) span.textContent = 'Rigenera Token';
    }, 4000);
    return;
  }

  state.pendingRotateConfirm = false;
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
    const span = dom.btnRotateToken.querySelector('span');
    if (span) span.textContent = 'Rigenera Token';
  }
}

/* ============================================================================
 * AUTO-DISCOVERY RAPIDA (1 SOLO INPUT)
 * ========================================================================== */

async function handleQuickAddDiscover(e) {
  e.preventDefault();
  const rawUrl = dom.inputDiscoverUrl.value.trim();
  if (!rawUrl) return;

  dom.btnDiscoverAdd.disabled = true;
  dom.discoverLoading.classList.remove('hidden');

  try {
    const res = await fetch('./api/discover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: rawUrl }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Errore HTTP ${res.status}`);

    const slug = (data.nome || 'sito')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const newProject = {
      id: `${slug || 'sito'}-${Date.now().toString(36).slice(-4)}`,
      nome: data.nome || 'Nuovo Sito',
      attivo: true,
      keywordsPrioritarie: [],
      sorgenti: Array.isArray(data.sorgenti) ? data.sorgenti : [],
    };

    state.projects.push(newProject);
    dom.inputDiscoverUrl.value = '';
    await saveUserProjects();
    showFeedback(
      `Aggiunto "${newProject.nome}" (${data.strategiaRilevata === 'rss' ? 'RSS Auto' : 'Smart Scrape'}, ${
        newProject.sorgenti.length
      } sorgenti).`
    );
    await fetchFeed(true);
  } catch (err) {
    showFeedback(`Errore analisi sito: ${err.message}`, true);
  } finally {
    dom.btnDiscoverAdd.disabled = false;
    dom.discoverLoading.classList.add('hidden');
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
            ? 'Nessun sito attivo. Vai nella scheda "Gestione Siti" e incolla un indirizzo web per iniziare!'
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
 * CARD PROGETTO PULITE + MODALE IMPOSTAZIONI (ZERO PROMPT/CONFIRM)
 * ========================================================================== */

function getStrategyLabel(project) {
  const modes = new Set((project.sorgenti || []).map((s) => s.mode));
  if (modes.has('rss')) return 'RSS Auto';
  if (modes.has('smart-scrape')) return 'Smart Scrape';
  if (modes.has('scrape')) return 'Scrape Avanzato';
  return 'Nessuna fonte';
}

function renderConfigTab() {
  if (state.projects.length === 0) {
    dom.projectsConfigList.innerHTML =
      '<div class="state-box"><p class="muted">Nessun sito configurato. Incolla un URL qui sopra per aggiungerlo automaticamente.</p></div>';
    return;
  }

  dom.projectsConfigList.innerHTML = state.projects
    .map((p, pIdx) => {
      const isConfirmingDel = state.pendingDeleteIdx === pIdx;
      const strategyLabel = getStrategyLabel(p);

      return `
        <div class="project-config-card">
          <div class="project-config-header">
            <div>
              <h3 style="margin:0 0 6px;">${escapeHtml(p.nome)}</h3>
              <div style="display:flex; flex-wrap:wrap; gap:6px;">
                <span class="badge ${p.attivo ? 'badge-project' : 'badge-cat'}">${p.attivo ? 'Attivo' : 'Disattivo'}</span>
                <span class="badge badge-cat">${escapeHtml(strategyLabel)} (${(p.sorgenti || []).length})</span>
              </div>
            </div>

            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn-secondary btn-sm" data-action="open-settings" data-p="${pIdx}">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>
                  <circle cx="12" cy="12" r="3"/>
                </svg>
                <span>Impostazioni</span>
              </button>

              <button type="button" class="btn-secondary btn-sm" data-action="toggle-proj" data-p="${pIdx}">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" x2="12" y1="2" y2="12"/>
                </svg>
                <span>${p.attivo ? 'Pausa' : 'Attiva'}</span>
              </button>

              ${
                isConfirmingDel
                  ? `<button type="button" class="btn-warning-outline btn-sm" data-action="confirm-del" data-p="${pIdx}">Conferma Elimina</button>
                     <button type="button" class="btn-secondary btn-sm" data-action="cancel-del" data-p="${pIdx}">Annulla</button>`
                  : `<button type="button" class="btn-warning-outline btn-sm" data-action="ask-del" data-p="${pIdx}">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>
                      </svg>
                      <span>Elimina</span>
                    </button>`
              }
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  dom.projectsConfigList.querySelectorAll('button[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => handleCardAction(btn));
  });
}

async function handleCardAction(btn) {
  const action = btn.dataset.action;
  const pIdx = Number(btn.dataset.p);

  if (action === 'open-settings') {
    openSettingsModal(pIdx);
  } else if (action === 'toggle-proj') {
    state.projects[pIdx].attivo = !state.projects[pIdx].attivo;
    await saveUserProjects();
  } else if (action === 'ask-del') {
    state.pendingDeleteIdx = pIdx;
    renderConfigTab();
  } else if (action === 'cancel-del') {
    state.pendingDeleteIdx = null;
    renderConfigTab();
  } else if (action === 'confirm-del') {
    state.pendingDeleteIdx = null;
    state.projects.splice(pIdx, 1);
    await saveUserProjects();
  }
}

/* ============================================================================
 * MODALE IMPOSTAZIONI AVANZATE (⚙️)
 * ========================================================================== */

function openSettingsModal(pIdx) {
  const proj = state.projects[pIdx];
  state.modalDraft = {
    index: pIdx,
    nome: proj.nome,
    keywordsPrioritarie: [...(proj.keywordsPrioritarie || [])],
    sorgenti: JSON.parse(JSON.stringify(proj.sorgenti || [])),
  };

  dom.modalProjectName.value = state.modalDraft.nome;
  dom.modalKeywordInput.value = '';
  dom.modalExtraUrl.value = '';
  renderModalKeywords();
  renderModalSources();
  dom.settingsModal.classList.remove('hidden');
}

function closeSettingsModal() {
  state.modalDraft = null;
  dom.settingsModal.classList.add('hidden');
}

function renderModalKeywords() {
  const kws = state.modalDraft.keywordsPrioritarie;
  if (kws.length === 0) {
    dom.modalKeywordsList.innerHTML = '<span class="muted">Nessuna parola chiave configurata.</span>';
    return;
  }

  dom.modalKeywordsList.innerHTML = kws
    .map(
      (kw, idx) => `
      <span class="kw-tag">
        ${escapeHtml(kw)}
        <button type="button" data-kw-del="${idx}" aria-label="Rimuovi ${escapeHtml(kw)}">×</button>
      </span>
    `
    )
    .join('');

  dom.modalKeywordsList.querySelectorAll('button[data-kw-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.modalDraft.keywordsPrioritarie.splice(Number(btn.dataset.kwDel), 1);
      renderModalKeywords();
    });
  });
}

function addKeywordFromInput() {
  const raw = dom.modalKeywordInput.value.trim();
  if (!raw) return;
  const parts = raw
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  for (const k of parts) {
    if (!state.modalDraft.keywordsPrioritarie.includes(k)) {
      state.modalDraft.keywordsPrioritarie.push(k);
    }
  }
  dom.modalKeywordInput.value = '';
  renderModalKeywords();
}

function renderModalSources() {
  const sources = state.modalDraft.sorgenti;
  if (sources.length === 0) {
    dom.modalSourcesList.innerHTML = '<p class="muted">Nessuna sorgente in questo progetto.</p>';
    return;
  }

  dom.modalSourcesList.innerHTML = sources
    .map((s, idx) => {
      const sel = s.selectors || { item: 'article', title: 'h2 a', link: 'h2 a', date: 'time', excerpt: 'p' };
      return `
        <div class="modal-source-card" data-s-idx="${idx}">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <strong>${escapeHtml(s.nome || 'Sorgente')}</strong>
            <button type="button" class="btn-warning-outline btn-sm" data-src-del="${idx}">Rimuovi</button>
          </div>
          <input type="text" class="control-input" data-src-url="${idx}" value="${escapeHtml(s.url)}" placeholder="URL sorgente">
          <select class="control-select" data-src-mode="${idx}">
            <option value="rss" ${s.mode === 'rss' ? 'selected' : ''}>Auto RSS / Atom</option>
            <option value="smart-scrape" ${s.mode === 'smart-scrape' ? 'selected' : ''}>Smart Scrape (Automatico)</option>
            <option value="scrape" ${s.mode === 'scrape' ? 'selected' : ''}>Scrape Avanzato (Selettori CSS)</option>
          </select>

          <div class="css-selectors-box ${s.mode === 'scrape' ? '' : 'hidden'}" data-css-box="${idx}">
            <input type="text" class="control-input" data-sel-item="${idx}" value="${escapeHtml(sel.item)}" placeholder="item (es. article)">
            <input type="text" class="control-input" data-sel-title="${idx}" value="${escapeHtml(sel.title)}" placeholder="title (es. h2 a)">
            <input type="text" class="control-input" data-sel-link="${idx}" value="${escapeHtml(sel.link)}" placeholder="link (es. h2 a)">
            <input type="text" class="control-input" data-sel-date="${idx}" value="${escapeHtml(sel.date)}" placeholder="date (es. time)">
          </div>
        </div>
      `;
    })
    .join('');

  dom.modalSourcesList.querySelectorAll('[data-src-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      syncModalSourcesFromDom();
      state.modalDraft.sorgenti.splice(Number(btn.dataset.srcDel), 1);
      renderModalSources();
    });
  });

  dom.modalSourcesList.querySelectorAll('[data-src-mode]').forEach((selEl) => {
    selEl.addEventListener('change', (e) => {
      const idx = Number(selEl.dataset.srcMode);
      const box = dom.modalSourcesList.querySelector(`[data-css-box="${idx}"]`);
      if (box) box.classList.toggle('hidden', e.target.value !== 'scrape');
    });
  });
}

function syncModalSourcesFromDom() {
  state.modalDraft.sorgenti.forEach((s, idx) => {
    const urlEl = dom.modalSourcesList.querySelector(`[data-src-url="${idx}"]`);
    const modeEl = dom.modalSourcesList.querySelector(`[data-src-mode="${idx}"]`);
    if (urlEl) s.url = urlEl.value.trim();
    if (modeEl) s.mode = modeEl.value;
    if (s.mode === 'scrape') {
      s.selectors = {
        item: dom.modalSourcesList.querySelector(`[data-sel-item="${idx}"]`)?.value.trim() || 'article',
        title: dom.modalSourcesList.querySelector(`[data-sel-title="${idx}"]`)?.value.trim() || 'h2 a',
        link: dom.modalSourcesList.querySelector(`[data-sel-link="${idx}"]`)?.value.trim() || 'h2 a',
        date: dom.modalSourcesList.querySelector(`[data-sel-date="${idx}"]`)?.value.trim() || 'time',
        excerpt: 'p',
      };
    }
  });
}

async function handleModalDiscoverExtra() {
  const url = dom.modalExtraUrl.value.trim();
  if (!url) return;
  dom.btnModalDiscover.disabled = true;
  try {
    const res = await fetch('./api/discover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    syncModalSourcesFromDom();
    for (const s of data.sorgenti || []) {
      if (!state.modalDraft.sorgenti.some((ex) => ex.url === s.url)) {
        state.modalDraft.sorgenti.push(s);
      }
    }
    dom.modalExtraUrl.value = '';
    renderModalSources();
  } catch (err) {
    showFeedback(`Errore rilevamento pagina: ${err.message}`, true);
  } finally {
    dom.btnModalDiscover.disabled = false;
  }
}

async function saveSettingsModal() {
  syncModalSourcesFromDom();
  const idx = state.modalDraft.index;
  const target = state.projects[idx];
  target.nome = dom.modalProjectName.value.trim() || target.nome;
  target.keywordsPrioritarie = state.modalDraft.keywordsPrioritarie;
  target.sorgenti = state.modalDraft.sorgenti;

  closeSettingsModal();
  await saveUserProjects();
  await fetchFeed(true);
}

/* ============================================================================
 * EXPORT / IMPORT JSON
 * ========================================================================== */

function handleExportJson() {
  const blob = new Blob([JSON.stringify({ version: '0.5.0', progetti: state.projects }, null, 2)], {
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

/* ============================================================================
 * RIEPILOGHI EMAIL & AUTO-PROVISIONING CRON
 * ========================================================================== */

function toggleChoiceCard(btn, forceState = null) {
  const next = forceState !== null ? Boolean(forceState) : !btn.classList.contains('selected');
  btn.classList.toggle('selected', next);
  btn.setAttribute('aria-pressed', String(next));
}

function showInlineFeedback(el, msg, isError = false) {
  el.textContent = msg;
  el.style.background = isError ? 'var(--danger-bg)' : 'var(--success-bg)';
  el.style.color = isError ? 'var(--danger-text)' : 'var(--success-text)';
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 5500);
}

function updateMailStatusBadge(mailConfigured, schedulerInstalled) {
  dom.mailStatusDot.classList.toggle('dot-ok', Boolean(mailConfigured));
  dom.mailStatusDot.classList.toggle('dot-warn', !mailConfigured);
  if (mailConfigured && schedulerInstalled) {
    dom.mailStatusText.textContent = 'Motore Email & Cron: Attivi';
  } else if (mailConfigured) {
    dom.mailStatusText.textContent = 'Motore Email: Attivo';
  } else {
    dom.mailStatusText.textContent = 'Motore Email: Da inizializzare';
  }
}

async function loadEmailSettings() {
  const isZero = Boolean(state.session?.zeroConfig);
  dom.emailKvNotice.classList.toggle('hidden', !isZero);
  dom.btnSaveEmail.disabled = isZero;
  dom.btnTestEmail.disabled = isZero;
  dom.btnSetupCron.disabled = isZero;
  if (isZero) {
    updateMailStatusBadge(false, false);
    return;
  }

  try {
    const res = await fetch('./api/email/settings', {
      headers: { Authorization: `Bearer ${state.session.sessionToken}` },
    });
    if (!res.ok) return;
    const data = await res.json();

    dom.emailDestinatario.value = data.emailDestinatario || '';
    dom.emailOrario.value = data.orarioInvio || '16:30';
    toggleChoiceCard(dom.emailToggleAttivo, Boolean(data.attivo));
    toggleChoiceCard(dom.emailToggleNovita, data.soloSeNovita !== false);

    const days = Array.isArray(data.giorniAttivi) ? data.giorniAttivi : [1, 2, 3, 4, 5, 6];
    dom.emailDaysPills.querySelectorAll('.day-pill').forEach((pill) => {
      pill.classList.toggle('selected', days.includes(Number(pill.dataset.day)));
    });

    updateMailStatusBadge(data.mailConfigured, data.schedulerInstalled);
  } catch (err) {
    console.warn('Errore caricamento impostazioni email:', err);
  }
}

async function handleSaveEmailSettings() {
  const giorniAttivi = Array.from(dom.emailDaysPills.querySelectorAll('.day-pill.selected')).map((p) =>
    Number(p.dataset.day)
  );
  const payload = {
    emailDestinatario: dom.emailDestinatario.value.trim(),
    orarioInvio: dom.emailOrario.value || '16:30',
    giorniAttivi,
    soloSeNovita: dom.emailToggleNovita.classList.contains('selected'),
    attivo: dom.emailToggleAttivo.classList.contains('selected'),
  };

  dom.btnSaveEmail.disabled = true;
  try {
    const res = await fetch('./api/email/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.session.sessionToken}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    showInlineFeedback(dom.emailFeedback, 'Pianificazione email salvata nel cloud ✓');
  } catch (err) {
    showInlineFeedback(dom.emailFeedback, `Errore salvataggio: ${err.message}`, true);
  } finally {
    dom.btnSaveEmail.disabled = false;
  }
}

async function handleSendTestEmail() {
  dom.btnTestEmail.disabled = true;
  showInlineFeedback(dom.emailFeedback, 'Raccolta feed e invio email di prova in corso...');
  try {
    const res = await fetch('./api/email/test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.session.sessionToken}`,
      },
      body: JSON.stringify({ emailDestinatario: dom.emailDestinatario.value.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    showInlineFeedback(dom.emailFeedback, data.message || 'Email di prova inviata ✓');
  } catch (err) {
    showInlineFeedback(dom.emailFeedback, `Errore invio prova: ${err.message}`, true);
  } finally {
    dom.btnTestEmail.disabled = false;
  }
}

async function handleSetupCron() {
  dom.btnSetupCron.disabled = true;
  try {
    const res = await fetch('./api/setup-cron', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.session.sessionToken}`,
      },
      body: JSON.stringify({
        resendApiKey: dom.setupResendKey.value.trim(),
        cfAccountId: dom.setupCfAccount.value.trim(),
        cfApiToken: dom.setupCfToken.value.trim(),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    dom.setupResendKey.value = '';
    dom.setupCfToken.value = '';
    updateMailStatusBadge(data.mailConfigured, data.schedulerInstalled);
    showInlineFeedback(dom.setupFeedback, data.message || 'Motore configurato ✓');
  } catch (err) {
    showInlineFeedback(dom.setupFeedback, `Errore configurazione: ${err.message}`, true);
  } finally {
    dom.btnSetupCron.disabled = false;
  }
}

init();
