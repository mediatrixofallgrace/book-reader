/*
 * Example translation proxy for Cloudflare Workers (free plan is plenty).
 * Keeps your Google Cloud Translation API key secret and only answers your own website.
 *
 * Setup (see README): create a Worker, paste this file, then add:
 *   Secret   GOOGLE_API_KEY   = your Google Cloud Translation (Basic, v2) API key
 *   Variable ALLOWED_ORIGINS  = https://www.mediatrixofallgrace.com,https://YOURNAME.github.io
 * Then in js/config.js set  providers: ["proxy"],  proxyUrl: "https://<your-worker>.workers.dev"
 *
 * Request : POST  {"q":["para 1","para 2"],"source":"en","target":"es"}
 * Response: 200   {"translations":["párrafo 1","párrafo 2"]}
 */
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    const okOrigin = allowed.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': okOrigin ? origin : (allowed[0] || ''),
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin'
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST' || !okOrigin) return new Response('Forbidden', { status: 403, headers: cors });

    let body;
    try { body = await request.json(); } catch (e) { return new Response('Bad request', { status: 400, headers: cors }); }
    const q = Array.isArray(body.q) ? body.q.map(String) : [];
    if (!q.length || q.length > 50 || q.join('').length > 12000) return new Response('Too much text', { status: 413, headers: cors });
    const source = String(body.source || 'en').slice(0, 8), target = String(body.target || '').slice(0, 8);

    const url = 'https://translation.googleapis.com/language/translate/v2?key=' + encodeURIComponent(env.GOOGLE_API_KEY);
    const res = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q, source, target, format: 'text' })
    });
    if (!res.ok) return new Response('Upstream error ' + res.status, { status: 502, headers: cors });
    const data = await res.json();
    const translations = (data.data && data.data.translations || []).map(t => t.translatedText);
    return new Response(JSON.stringify({ translations }), { headers: { ...cors, 'Content-Type': 'application/json' } });
  }
};
// For DeepL instead: POST https://api-free.deepl.com/v2/translate with header "Authorization: DeepL-Auth-Key <key>"
// and JSON {"text":q,"source_lang":"EN","target_lang":"ES"}; map data.translations[i].text. (DeepL does not support Konkani/Hindi.)
