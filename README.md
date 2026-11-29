# News Radar — Piattaforma Open-Source Multi-Utente (PWA + SSR) (`v0.3.0`)

**News Radar** è una piattaforma open-source per **Cloudflare Pages + Cloudflare KV** che permette a ogni utente di registrarsi, salvare i propri siti/feed RSS/regole di scraping nel cloud e consultare le novità sia dalla **PWA mobile-first** sia tramite un endpoint **HTML5 SSR privato** (`/riepilogo?token=...`) leggibile direttamente da **Gemini** e crawler esterni senza JavaScript.

---

## Struttura del Progetto

```text
News-Radar/
├── functions/
│   ├── _lib/
│   │   ├── feedEngine.js            # Motore condiviso RSS/Scrape/SSR
│   │   └── kvStore.js               # Helper Cloudflare KV + fallback locale + Web Crypto
│   ├── api/
│   │   ├── auth.js                  # POST /api/auth (register, login, logout)
│   │   ├── feed.js                  # GET /api/feed (JSON/HTML autenticato o pubblico)
│   │   ├── projects.js              # GET & PUT /api/projects (sync KV utente)
│   │   └── projects/
│   │       └── rotate-token.js      # POST /api/projects/rotate-token
│   └── riepilogo.js                 # GET /riepilogo?token=<ssrToken> (SSR per Gemini)
├── public/
│   ├── .well-known/
│   │   └── assetlinks.json          # Predisposizione Android TWA
│   ├── index.html                   # Entry point PWA (Auth + Dashboard)
│   ├── app.js                       # Logica client-side + FSM + Sync KV
│   ├── style.css                    # UI Touch Design System
│   ├── projects.config.json         # Template neutro pubblico (esempio disattivato)
│   ├── manifest.json                # Manifest PWA
│   ├── sw.js                        # Service Worker (Network-First)
│   ├── icon-192.png
│   └── icon-512.png
├── index.html                       # Redirect GitHub Pages -> ./public/
├── wrangler.toml                    # Configurazione Cloudflare Pages + KV binding
├── CHANGELOG.md
├── README.md
└── .gitignore
```

---

## Guida al Deploy su Cloudflare Pages + KV (Step-by-Step)

Chiunque cloni o forki questo repository può attivarlo gratuitamente in 3 passaggi:

### 1. Crea un Namespace KV su Cloudflare
1. Accedi alla **Cloudflare Dashboard** → **Storage & Databases** → **KV**.
2. Clicca **Create a namespace** e chiamalo `NEWS_RADAR_KV`.

### 2. Collega il Repository e il Binding KV su Cloudflare Pages
1. Vai su **Workers & Pages** → **Create** → **Pages** → **Connect to Git** e seleziona il tuo repository `News-Radar`.
2. Imposta:
   - **Framework preset:** `None`
   - **Build command:** *(lascia vuoto)*
   - **Build output directory:** `public`
3. Dopo il primo deploy, vai in **Settings** → **Functions** → **KV namespace bindings**:
   - **Variable name:** `NEWS_RADAR_KV`
   - **KV namespace:** seleziona `NEWS_RADAR_KV` (per Production e Preview).
4. Esegui un nuovo deploy (o un commit) affinché il binding diventi attivo.

### 3. Crea il Tuo Account e Configura i Siti
1. Apri l'app pubblicata su `https://<tuo-progetto>.pages.dev/`.
2. Clicca **Crea Account**, scegli `username` e `password/PIN`.
3. Vai nella scheda **Gestione Siti**, aggiungi i tuoi progetti e sorgenti (`rss` o `scrape`): verranno salvati istantaneamente nel tuo spazio privato su Cloudflare KV.
4. Copia il tuo **Link Privato per Assistenti AI (Gemini)**:
   ```text
   https://<tuo-progetto>.pages.dev/riepilogo?token=<il-tuo-ssrToken>
   ```

---

## Test in Locale

Puoi avviare l'intero stack (PWA + Functions + emulazione KV locale) con:

```bash
npx wrangler pages dev public --kv NEWS_RADAR_KV
```

Se avviato senza `--kv NEWS_RADAR_KV`, l'app utilizza automaticamente una memoria temporanea locale mostrando un avviso diagnostico in UI.
