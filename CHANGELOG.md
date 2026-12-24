# Changelog

Tutte le modifiche rilevanti a questo progetto saranno documentate in questo file.
Il formato segue [Keep a Changelog](https://keepachangelog.com/it/1.0.0/) e il [Semantic Versioning](https://semver.org/lang/it/).

## [0.6.2] - 2026-12-24
### Added
- Pulsante in-app **"Installa App"** nell'header con gestione `beforeinstallprompt`, `appinstalled`, rilevamento `standalone` e istruzioni fallback iOS/Safari e browser desktop.
- Meta tag `<meta name="mobile-web-app-capable" content="yes">` in `public/index.html`.
- Registrazione Service Worker esplicita con `{ scope: './' }` e logging `console.warn('SW registration failed:', err)`.
- Suite di verifica CLI `tests/run_all.sh` e `tests/README.md`.

## [0.6.1] - 2026-12-22
### Added
- Tabella comparativa in `README.md` con i link diretti alla versione **Cloud** (`https://news-radar-dhc.pages.dev/`) e alla versione **Statica** (`https://debartoloa.github.io/News-Radar/`).
- Banner informativo su GitHub Pages (`github.io`) in `public/index.html` e `public/app.js` con pulsante diretto **"Apri versione Cloud (Login & Email)"**.

## [0.6.0] - 2026-11-30
### Added
- Sistema autonomo di raccolta e invio riepiloghi **Email** pianificati via **Resend API** (`functions/_lib/mailer.js`, `functions/api/email/[[action]].js`):
  - `GET / PUT /api/email/settings` per gestire destinatario, orario (`Europe/Rome`), giorni attivi (`Lun–Sab` default) e filtro *Solo se novità*.
  - `POST /api/email/test` per invio immediato di prova.
  - `POST /api/email/dispatch` (protetto da `X-Cron-Secret`) con finestra automatica 24h (Mar–Sab) / 72h (Lunedì) e prevenzione doppi invii giornalieri (`sent:<username>:<YYYY-MM-DD>`).
- Auto-provisioning del Cron Scheduler (`POST /api/setup-cron` in `functions/api/setup-cron.js`): salva `RESEND_API_KEY` + `cronSecret` in `NEWS_RADAR_KV` e, con `cfAccountId` + `cfApiToken`, installa e programma automaticamente il micro-Worker `news-radar-scheduler` (`*/15 * * * *`) tramite Cloudflare REST API.
- Nuova scheda **Email** nella PWA con selettore orario, pillole giorni, test immediato e pannello collassabile *Configurazione Motore Invio (Una Tantum)*.

## [0.5.0] - 2026-11-29
### Added
- Nuovo endpoint `POST /api/discover` (`functions/api/discover.js`) per l'Auto-Discovery di nome sito, feed RSS/Atom dichiarati o comuni (`/feed/`, `/circolare/feed/`, `/rss.xml`, `/atom.xml`) e fallback automatico in `smart-scrape`.
- Nuova modalità `mode: "smart-scrape"` in `functions/_lib/feedEngine.js` senza necessità di selettori CSS manuali.
- Aggiunta Rapida con 1 solo input ("Analizza e Aggiungi") e Modale Impostazioni Avanzate (`⚙️`) con editor tag parole chiave, selezione modalità sorgente e rilevamento pagine extra.

### Removed
- Eliminati completamente tutti i `window.prompt()` e `window.confirm()` nativi del browser dalla UI.

## [0.4.0] - 2026-11-29
### Added
- Modalità **Dual-Storage Automatica**: rilevamento dinamico tramite `GET /api/status` (`kvEnabled`).
- Supporto **Zero-Config** immediato senza database: salvataggio in `localStorage`, fetch tramite `POST /api/feed` e generazione automatica del link SSR auto-contenuto `/riepilogo?cfg=<base64url>` per Gemini.
- `wrangler.example.toml` al posto di `wrangler.toml` per mantenere abilitato il pulsante `+ Add` in Cloudflare Pages (`Settings -> Bindings`) senza esporre ID privati nel repository.

## [0.3.0] - 2026-11-29
### Added
- Architettura multi-utente open-source con storage privato su **Cloudflare KV** (`NEWS_RADAR_KV`) e fallback automatico in-memory per test locali senza binding KV.
- Autenticazione utente (`POST /api/auth`: `register`, `login`, `logout`) con hash SHA-256 + salt casuale via Web Crypto API (`functions/_lib/kvStore.js`, `functions/api/auth.js`).
- Sincronizzazione cloud progetti privati (`GET` / `PUT /api/projects`) e rotazione token SSR (`POST /api/projects/rotate-token`).
- Endpoint `/riepilogo?token=<ssrToken>` protetto da token personale con risposta HTML `401 Unauthorized` se mancante/non valido.
- Schermata Welcome / Login / Registrazione + Modalità Ospite locale nella PWA, con box dedicato al link privato per Gemini, export e import JSON.

### Changed
- Ripulito `public/projects.config.json` con un template neutro di esempio disattivato, rimuovendo qualsiasi dato personale o sito specifico dal repository.

## [0.2.0] - 2026-11-29
### Added
- Nuovo endpoint SSR pulito `/riepilogo` (`functions/riepilogo.js`) privo di prefisso `/api/` e parametri obbligatori, ottimizzato per Gemini e crawler AI (default: tutti i progetti attivi, ultime 72 ore).
- Modulo condiviso `functions/_lib/feedEngine.js` per eliminare duplicazioni tra `/riepilogo` e `/api/feed`.

## [0.1.1] - 2026-11-29
### Changed
- Riprogettata la UI secondo il `ui-touch-design-system`: gerarchia cromatica a 3 livelli (Primary CTA, Warning Ambra, Neutri Slate), icone SVG vettoriali coerenti, griglie simmetriche touch-friendly e card selezionabili con spunta.
- Convertiti tutti i percorsi asset (`style.css`, `app.js`, `manifest.json`, `sw.js`, `projects.config.json`, icone) in percorsi relativi (`./`) per compatibilità completa sia con GitHub Pages sia con Cloudflare Pages.
- Aggiunta diagnostica esplicita su GitHub Pages quando l'endpoint server-side `/api/feed` non è presente.

## [0.1.0] - 2026-11-29
### Added
- Struttura iniziale Cloudflare Pages + Pages Functions (`functions/api/feed.js`).
- Configurazione centralizzata multi-progetto (`public/projects.config.json`) con progetto `polo-liceale-cv` preconfigurato (RSS + Scrape fallback) e template di esempio.
- Endpoint SSR `/api/feed` con supporto `format=html` (ottimizzato per Gemini e crawler) e `format=json` (per PWA), fetch parallelo con `Promise.allSettled`, formattazione date `Europe/Rome`, estrazione link interni/Albo Argo e diagnostica esplicita degli errori.
- PWA mobile-first (`public/index.html`, `public/app.js`, `public/style.css`, `public/manifest.json`, `public/sw.js`) con supporto iOS Standalone, ricerca istantanea, filtri temporali/priorità, gestione configurazione in `localStorage` ed export JSON.
- Predisposizione Android TWA (`public/.well-known/assetlinks.json`) e icone PNG (`icon-192.png`, `icon-512.png`).
