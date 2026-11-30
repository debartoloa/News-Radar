# News Radar — Zero-Config & Cloud Multi-Utente (PWA + SSR) (`v0.4.0`)

**News Radar** è una piattaforma open-source per **Cloudflare Pages** con architettura **Dual-Storage Automatica**:
- **Modalità Zero-Config (immediata):** fai il deploy su Cloudflare Pages e funziona subito senza database né file di configurazione! I siti vengono salvati nel browser (`localStorage`) e l'endpoint SSR `/riepilogo?cfg=<base64url>` funziona immediatamente per **Gemini** e crawler esterni.
- **Modalità Cloud Multi-Utente (opzionale):** se colleghi un namespace Cloudflare KV (`NEWS_RADAR_KV`) dalla dashboard web di Cloudflare Pages (`Settings -> Bindings -> + Add`), l'app attiva automaticamente login/registrazione, salvataggio cloud tra dispositivi e link privato `/riepilogo?token=<ssrToken>`.

---

## Struttura del Progetto

```text
News-Radar/
├── functions/
│   ├── _lib/
│   │   ├── feedEngine.js            # Motore condiviso RSS/Scrape/SSR
│   │   └── kvStore.js               # Helper KV + fallback + Web Crypto + Base64URL
│   ├── api/
│   │   ├── status.js                # GET /api/status (rileva kvEnabled)
│   │   ├── auth.js                  # POST /api/auth (register, login, logout)
│   │   ├── feed.js                  # GET/POST /api/feed (KV, cfg o default)
│   │   ├── projects.js              # GET/PUT /api/projects (sync KV)
│   │   └── projects/
│   │       └── rotate-token.js      # POST /api/projects/rotate-token
│   └── riepilogo.js                 # GET /riepilogo (?token=... oppure ?cfg=...)
├── public/
│   ├── index.html                   # Entry point PWA
│   ├── app.js                       # Logica client-side Dual-Storage + FSM
│   ├── style.css                    # UI Touch Design System
│   ├── projects.config.json         # Template neutro di esempio
│   ├── manifest.json
│   ├── sw.js
│   ├── icon-192.png
│   └── icon-512.png
├── index.html                       # Redirect GitHub Pages -> ./public/
├── wrangler.example.toml            # Esempio opzionale per test CLI
├── CHANGELOG.md
└── README.md
```

---

## Deploy Immediato su Cloudflare Pages (Zero-Config)

1. Fai il fork/clone di questo repository su GitHub.
2. Vai su **Cloudflare Dashboard** → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Imposta:
   - **Framework preset:** `None`
   - **Build command:** *(lascia vuoto)*
   - **Build output directory:** `public`
4. Clicca **Save and Deploy**.

L'app è **subito operativa**: apri la PWA, aggiungi i tuoi siti in **Gestione Siti** e copia il link `/riepilogo?cfg=...` da fornire a Gemini.

---

## Attivare la Modalità Cloud Multi-Utente (Opzionale)

Se desideri sincronizzare i progetti tra iPhone, PC e avere un link corto `/riepilogo?token=...`:
1. In Cloudflare Dashboard crea un KV Namespace (**Storage & Databases → KV → Create**) chiamato `NEWS_RADAR_KV`.
2. Nel tuo progetto Pages vai su **Settings → Bindings → + Add → KV namespace**:
   - **Variable name:** `NEWS_RADAR_KV`
   - **KV namespace:** seleziona `NEWS_RADAR_KV` (Production e Preview).
3. Esegui un redeploy: al riavvio l'app mostrerà automaticamente la schermata **Accedi / Crea Account**.
4. *(Opzionale — Riepiloghi Email Automatici)*: nella scheda **Email** della PWA apri **Configurazione Motore Invio (Una Tantum)**, inserisci la tua chiave gratuita di [Resend](https://resend.com) e, se vuoi l'auto-installazione del timer, anche **Cloudflare Account ID** e **API Token** (*Workers Scripts: Edit*).

*(Nota: `wrangler.toml` è intenzionalmente escluso dal repository per non bloccare il pulsante `+ Add` nella dashboard web di Cloudflare Pages.)*

---

## Test in Locale

```bash
# Modalità Zero-Config
npx wrangler pages dev public

# Modalità Cloud Multi-Utente con KV locale emulato
npx wrangler pages dev public --kv NEWS_RADAR_KV
```
