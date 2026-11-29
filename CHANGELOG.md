# Changelog

Tutte le modifiche rilevanti a questo progetto saranno documentate in questo file.
Il formato segue [Keep a Changelog](https://keepachangelog.com/it/1.0.0/) e il [Semantic Versioning](https://semver.org/lang/it/).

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
