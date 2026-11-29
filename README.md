# News Radar — PWA & SSR Aggregator (`v0.1.0`)

Aggregatore multi-sito composto da:
1. **PWA mobile-first** installabile su iOS, Android e Desktop (`public/`).
2. **Cloudflare Pages Function SSR** (`functions/api/feed.js`) che espone un endpoint `/api/feed` sia in **JSON** (per la PWA) sia in **HTML5 semantico server-side** (leggibile direttamente da **Gemini** e crawler senza JavaScript).

---

## Struttura del Progetto

```text
News-Radar/
├── functions/
│   ├── _lib/
│   │   └── feedEngine.js            # Motore condiviso RSS/Scrape/SSR
│   ├── api/
│   │   └── feed.js                  # Endpoint JSON/HTML (/api/feed)
│   └── riepilogo.js                 # Endpoint SSR pulito per AI/Crawler (/riepilogo)
├── public/
│   ├── .well-known/
│   │   └── assetlinks.json          # Predisposizione Android TWA
│   ├── index.html                   # Entry point PWA
│   ├── app.js                       # Logica client-side + FSM + Config UI
│   ├── style.css                    # Stili mobile-first + iOS Safe Area
│   ├── projects.config.json         # Configurazione centralizzata progetti/sorgenti
│   ├── manifest.json                # Manifest PWA
│   ├── sw.js                        # Service Worker (Network-First)
│   ├── icon-192.png                 # Icona PWA 192x192
│   └── icon-512.png                 # Icona PWA 512x512
├── wrangler.toml                    # Configurazione Cloudflare Pages
├── CHANGELOG.md
├── README.md
└── .gitignore
```

---

## Test in Locale

Assicurati di avere Node.js installato, quindi avvia il server locale Cloudflare Pages (che serve sia i file statici in `public/` sia la Function `/api/feed`):

```bash
npx wrangler pages dev public
```

Una volta avviato:
- **PWA:** `http://localhost:8788/`
- **Riepilogo SSR Ufficiale per Gemini / Crawler AI (consigliato):** `http://localhost:8788/riepilogo`
  - Aggrega automaticamente tutti i progetti con `attivo: true` nelle ultime **72 ore** (senza prefisso `/api/` né parametri obbligatori).
  - Supporta comunque parametri opzionali: `?project=<id>&hours=<24|48|72|all>`.
- **Endpoint JSON (usato dalla PWA):** `http://localhost:8788/api/feed?project=polo-liceale-cv&hours=72&format=json`

---

## Endpoint Ufficiale per Gemini / Assistenti AI

Quando configuri un Gem, un'azione o chiedi a Gemini di leggere le novità del giorno/weekend, usa l'URL pulito senza `/api/`:

```text
https://<tuo-dominio>.pages.dev/riepilogo
```

---

## Deploy Automatico su Cloudflare Pages (da GitHub)

1. Crea un repository su GitHub e fai il push di questa cartella.
2. Accedi a **Cloudflare Dashboard** → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Seleziona il repository e imposta:
   - **Framework preset:** `None`
   - **Build command:** *(lascia vuoto)*
   - **Build output directory:** `public`
4. Clicca **Save and Deploy**.

Ogni push su `main` aggiornerà automaticamente sia la PWA sia la Function `/api/feed`.
