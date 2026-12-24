# News Radar

| Versione | Descrizione | Link Diretto |
| :--- | :--- | :--- |
| **Cloud (Consigliata)** | Login su Cloudflare KV, sincronizzazione multi-dispositivo, Email automatiche e `/riepilogo` | [https://news-radar-dhc.pages.dev/](https://news-radar-dhc.pages.dev/) |
| **Statica (Solo locale / Zero-Config)** | Anteprima statica su GitHub Pages senza backend server-side | [https://debartoloa.github.io/News-Radar/](https://debartoloa.github.io/News-Radar/) |

![Versione](https://img.shields.io/badge/versione-v0.6.2-1e3a8a?style=flat-square)
![Stack](https://img.shields.io/badge/stack-Vanilla%20JS%20%7C%20PWA%20%7C%20Cloudflare%20Pages-2563eb?style=flat-square)
![Storage](https://img.shields.io/badge/storage-Cloudflare%20KV%20%7C%20Zero--Config-16a34a?style=flat-square)
![Email](https://img.shields.io/badge/email-Resend%20API%20%2B%20Cron%20Worker-d97706?style=flat-square)

**News Radar** è una piattaforma open-source **PWA mobile-first** e **Renderer HTML5 Server-Side (SSR)** su **Cloudflare Pages**, progettata per monitorare automaticamente più siti web, circolari e portali pubblici, evidenziare le notizie prioritarie, inviare **riepiloghi email pianificati** ed esporre un endpoint pulito (`/riepilogo`) leggibile direttamente da **Gemini** e assistenti AI senza JavaScript.

---

## 1. Panoramica & Funzionalità Principali

- **Auto-Discovery ad 1 solo clic (`POST /api/discover`):** incolla l'indirizzo di un sito web e News Radar ne estrae automaticamente nome, feed RSS/Atom dichiarati o comuni (`/feed/`, `/circolare/feed/`, `/rss.xml`), passando automaticamente a **Smart Scrape** (estrazione HTML intelligente senza selettori CSS) se il sito non offre un feed RSS.
- **Evidenziazione Parole Chiave Prioritarie:** evidenzia automaticamente in cima al feed e nelle email le pubblicazioni che contengono termini chiave configurabili (es. `ATA`, `Circolari`, `Sciopero`, `Bando`, `Scadenza`).
- **Doppia Modalità di Esecuzione (Dual-Storage):**
  - **Zero-Config (Locale):** funziona subito dopo il deploy senza alcun database, salvando i siti nel `localStorage` del browser e generando un link auto-contenuto `/riepilogo?cfg=...`.
  - **Cloud Multi-Utente (`NEWS_RADAR_KV`):** collegando un namespace Cloudflare KV, attiva registrazione/login privato, sincronizzazione tra tutti i dispositivi (iPhone, Android, PC), link SSR breve `/riepilogo?token=...` e riepiloghi email automatici.
- **Riepiloghi Email HTML Pianificati + Cron Auto-Provisioning:** invia email HTML mobile-friendly via **Resend API** negli orari e nei giorni scelti (finestra 24h da martedì a sabato, **72h il lunedì** per coprire il weekend), con installazione automatica del micro-Worker timer (`news-radar-scheduler`) direttamente dall'app.
- **Endpoint SSR per Assistenti AI (`/riepilogo`):** pagina HTML5 pura renderizzata lato server nel fuso `Europe/Rome`, priva di dipendenze JavaScript e ottimizzata per Gemini.

### Architettura del Flusso

```mermaid
flowchart LR
    A["Sorgenti Web<br/>(RSS / Atom / HTML)"] --> B["Cloudflare Pages Functions<br/>(/api/discover, /api/feed, /riepilogo)"]
    C["Cloudflare KV<br/>(NEWS_RADAR_KV)"] <--> B
    D["Cron Worker<br/>(news-radar-scheduler */15m)"] -->|"POST /api/email/dispatch"| B
    B -->|"JSON"| E["PWA Mobile-First<br/>(Feed, Gestione Siti, Email)"]
    B -->|"HTML5 SSR"| F["Assistenti AI / Gemini<br/>(/riepilogo?token=...)"]
    B -->|"Resend API"| G["Email Riepilogo HTML<br/>(Evidenza + Link Diretti)"]
```

---

## 2. Guida all'Installazione & Deploy su Cloudflare Pages (Step-by-Step)

> [!NOTE]
> Il repository è **100% open-source e privo di dati personali**: non contiene indirizzi email, chiavi API né ID Cloudflare (`wrangler.toml` è intenzionalmente omesso per mantenere attivo il pulsante `+ Aggiungi` nella dashboard web).

### Step 1 — Fork del Repository
1. Fai il **Fork** (o clona) questo repository sul tuo account GitHub.
2. Non devi modificare alcun file di configurazione prima del deploy.

### Step 2 — Creazione del Progetto Cloudflare Pages
1. Accedi alla **Cloudflare Dashboard** → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Seleziona il tuo repository `News-Radar` e imposta:
   - **Framework preset:** `None`
   - **Build command:** *(lascia vuoto)*
   - **Build output directory:** `public`
3. Clicca **Save and Deploy**.

> [!TIP]
> Già al termine di questo passaggio l'app è operativa in modalità **Zero-Config (Locale)**: puoi aprire la PWA, aggiungere siti e copiare il link `/riepilogo?cfg=...` per Gemini.

### Step 3 — Attivazione Database Cloud (`NEWS_RADAR_KV`)
Per abilitare account multi-utente, sincronizzazione tra dispositivi e invio email pianificato:

1. Nella **Cloudflare Dashboard**, vai su **Storage & Databases → KV** → **Create a namespace** e chiamalo `NEWS_RADAR_KV`.
2. Apri il tuo progetto Pages → **Settings** (Impostazioni) → **Bindings** → **+ Add** → **KV namespace**:
   - **Variable name (obbligatorio, tutto maiuscolo):** `NEWS_RADAR_KV`
   - **KV namespace:** seleziona `NEWS_RADAR_KV` (sia per **Production** che per **Preview**).
3. **Passaggio fondamentale:** vai nella scheda **Deployments** (Distribuzioni), clicca sui tre puntini (`...`) dell'ultimo deploy e seleziona **Retry deployment** (Riprova distribuzione). Cloudflare Pages applica i nuovi binding solo dopo un riavvio del deploy.
4. **Verifica finale:** apri nel browser `https://<tuo-dominio>.pages.dev/api/status`. Devi vedere:
   ```json
   { "kvEnabled": true, "mode": "cloud-kv" }
   ```

---

## 3. Configurazione dell'App (Con Schermate)

### A. Primo Accesso e Creazione Account
Con `NEWS_RADAR_KV` attivo, all'apertura dell'app compare la schermata **Benvenuto in News Radar**. Seleziona **Crea Account**, scegli un `username` e una `password` (o PIN) e accedi al tuo spazio privato sul cloud.

![Schermata di accesso e creazione account in modalità Cloud KV](docs/images/01-login-cloud.png)

### B. Aggiunta di un Sito e Impostazioni Avanzate (`⚙️`)
Nella scheda **Gestione Siti**, incolla l'URL di qualsiasi sito web nella barra in alto e clicca **Analizza e Aggiungi**: l'Auto-Discovery rileverà automaticamente i feed RSS o configurerà lo **Smart Scrape**.
Cliccando **Impostazioni** (`⚙️`) su una card puoi personalizzare il nome, aggiungere tag per le **parole chiave prioritarie** o cambiare la strategia delle singole sorgenti.

![Scheda Gestione Siti con barra di aggiunta rapida e modale Impostazioni Avanzate](docs/images/03-gestione-siti.png)

### C. Consultazione Feed Novità & Link Privato Gemini (`/riepilogo`)
Nella scheda **Feed Novità** le notizie che contengono le tue parole chiave vengono evidenziate in cima con badge dedicato (`Priorità: ...`). Puoi filtrare per progetto, finestra temporale (`24h`, `3 giorni`, `1 settimana`, `Tutto`) o cercare istantaneamente per parola chiave.

![Scheda Feed Novità con articoli evidenziati e parole chiave prioritarie](docs/images/02-feed-novita.png)

Per far leggere le novità direttamente a **Gemini** o ad altri assistenti AI, copia il **Link Privato per Assistenti AI** dalla scheda **Gestione Siti**:

```text
https://<tuo-dominio>.pages.dev/riepilogo?token=<il-tuo-ssrToken>
```

### D. Attivazione Riepiloghi Email Automatici
Apri la scheda **Email** e segui questi due passaggi:

1. **Configura il motore di invio (una tantum):** espandi il pannello **Configurazione Motore Invio (Una Tantum)**, crea un account gratuito su [Resend.com](https://resend.com), genera una **Resend API Key** e incollala nel campo dedicato.
   - *(Importante con piano gratuito Resend)*: usando il mittente predefinito `onboarding@resend.dev` senza un dominio verificato, l'indirizzo email destinatario **deve coincidere** con l'email dell'account Resend.
   - *(Timer automatico)*: inserisci opzionalmente **Cloudflare Account ID** e un **Cloudflare API Token** (con permesso *Edit Cloudflare Workers*) e clicca **Salva e Attiva Motore**. News Radar creerà e pianificherà automaticamente il micro-Worker `news-radar-scheduler` (eseguito ogni 15 minuti) senza che tu debba toccare la dashboard Cloudflare.
2. **Imposta la tua pianificazione:** inserisci la tua email, l'orario (`Europe/Rome`), seleziona i giorni desiderati (es. `Lun–Sab`), clicca **Salva Pianificazione** e verifica subito con **Invia Email di Prova Adesso**.

![Scheda Riepiloghi Email con pianificazione e pannello di configurazione motore](docs/images/04-riepilogo-email.png)

---

## 4. Risoluzione dei Problemi Comuni (FAQ / Troubleshooting)

| Sintomo / Errore | Causa Probabile | Soluzione |
| :--- | :--- | :--- |
| `/api/status` mostra `{"kvEnabled": false}` | Binding mancante, nome variabile errato oppure manca il redeploy dopo aver collegato il KV. | Verifica in **Settings → Bindings** che il nome sia esattamente `NEWS_RADAR_KV` su *Production*, poi esegui **Retry deployment** in *Deployments*. |
| L'app mostra ancora il badge `Zero-Config (Locale)` dopo l'attivazione KV | Il Service Worker della PWA ha mantenuto in cache la versione precedente dell'app. | Esegui un hard refresh (`Ctrl + F5` su desktop) oppure chiudi e riapri la PWA su smartphone. |
| **Invia Email di Prova** restituisce errore da Resend | Stai usando il mittente gratuito `onboarding@resend.dev` verso un indirizzo diverso da quello registrato su Resend. | Inserisci come destinatario la stessa email del tuo account Resend, oppure verifica un dominio personalizzato su Resend. |
| Le email pianificate non partono all'orario previsto | Il Cron Worker `news-radar-scheduler` non è ancora stato installato. | Espandi **Configurazione Motore Invio**, inserisci **Cloudflare Account ID** e **API Token** (*Edit Cloudflare Workers*) e clicca **Salva e Attiva Motore**. |
| `404 Not Found` chiamando `/api/status` | Stai aprendo il sito da **GitHub Pages** (`github.io`) invece che da **Cloudflare Pages** (`*.pages.dev`). | GitHub Pages serve solo file statici: usa l'URL del tuo progetto su Cloudflare Pages. |

---

## Sviluppo Locale

```bash
# Modalità Zero-Config
npx wrangler pages dev public

# Modalità Cloud Multi-Utente con KV locale emulato
npx wrangler pages dev public --kv NEWS_RADAR_KV
```
