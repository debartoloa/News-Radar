/**
 * Cloudflare Pages Function: GET /api/status
 * Indica alla PWA se il binding NEWS_RADAR_KV è attivo (Cloud Multi-Utente)
 * oppure se l'app opera in modalità Zero-Config immediata.
 */

export async function onRequestGet(context) {
  const { env } = context;
  const kvEnabled = Boolean(env && env.NEWS_RADAR_KV && typeof env.NEWS_RADAR_KV.get === 'function');

  return new Response(
    JSON.stringify({
      kvEnabled,
      mode: kvEnabled ? 'cloud-kv' : 'zero-config',
      version: '0.4.0',
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    }
  );
}
