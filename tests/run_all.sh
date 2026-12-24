#!/usr/bin/env bash
set -euo pipefail

echo "=== News Radar PWA & Functions CLI Tests (v0.6.2) ==="

for f in public/index.html public/manifest.json public/sw.js public/app.js public/icon-192.png public/icon-512.png; do
  if [ ! -f "$f" ]; then
    echo "FAIL: Missing required file $f"
    exit 1
  fi
done
echo "OK: Required PWA files present"

node -e "
const fs = require('fs');
const manifest = JSON.parse(fs.readFileSync('public/manifest.json', 'utf8'));
if (!manifest.id || !manifest.start_url || !manifest.scope) throw new Error('Missing id/start_url/scope');
const hasSvg = (manifest.icons || []).some(i => i.type === 'image/svg+xml' || i.src.endsWith('.svg'));
if (hasSvg) throw new Error('SVG icons are forbidden in manifest.json');
console.log('OK: manifest.json valid');
"

node --check public/app.js
node --check public/sw.js
node --check functions/_lib/feedEngine.js
node --check functions/_lib/kvStore.js
node --check functions/_lib/mailer.js
node --check functions/api/auth.js
node --check functions/api/discover.js
node --check functions/api/feed.js
node --check functions/api/projects.js
node --check functions/api/status.js
node --check functions/api/setup-cron.js
node --check "functions/api/email/[[action]].js"
node --check functions/api/projects/rotate-token.js
node --check functions/riepilogo.js

echo "OK: All JS syntax checks passed"
