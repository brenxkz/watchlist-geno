const U = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const T = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(cmd) {
  const r = await fetch(U, { method: 'POST', headers: { Authorization: 'Bearer ' + T }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const code = (process.env.APP_CODE || '').trim();
  const sent = req.headers['x-code'] || req.query.c || '';
  if (!code || sent !== code) return res.status(401).json({ error: code ? 'codigo incorreto' : 'APP_CODE ausente' });
  const op = req.query.op;
  try {
    if (op === 'list') {
      const a = (await redis(['HGETALL', 'filmes'])) || [];
      const out = [];
      for (let i = 0; i < a.length; i += 2) out.push(JSON.parse(a[i + 1]));
      return res.json(out);
    }
    if (op === 'put') {
      const m = req.body;
      if (!m || !m.id) return res.status(400).json({ error: 'id' });
      await redis(['HSET', 'filmes', String(m.id).slice(0, 100), JSON.stringify(m)]);
      return res.json({ ok: 1 });
    }
    if (op === 'del') {
      await redis(['HDEL', 'filmes', String((req.body || {}).id || '')]);
      return res.json({ ok: 1 });
    }
    if (op === 'busca') {
      const key = (process.env.TMDB_KEY || '').trim().replace(/^["']|["']$/g, '');
      if (!key) return res.status(500).json({ error: 'TMDB_KEY ausente' });
      const jwt = key.length > 40; // "API Read Access Token" em vez da "API Key" (v3)
      const url = 'https://api.themoviedb.org/3/search/movie?include_adult=false&language=pt-BR&query=' + encodeURIComponent(req.query.q || '') + (jwt ? '' : '&api_key=' + encodeURIComponent(key));
      const r = await fetch(url, jwt ? { headers: { Authorization: 'Bearer ' + key } } : undefined);
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        console.error('TMDB', r.status, d.status_message);
        return res.status(502).json({ error: 'tmdb ' + r.status + (d.status_message ? ': ' + d.status_message : '') });
      }
      const j = await r.json();
      return res.json((j.results || []).slice(0, 8).map(x => ({
        key: 't' + x.id, title: x.title, year: (x.release_date || '').slice(0, 4),
        overview: x.overview || '', poster: x.poster_path ? 'https://image.tmdb.org/t/p/w154' + x.poster_path : null
      })));
    }
    return res.status(400).json({ error: 'op' });
  } catch (e) {
    return res.status(500).json({ error: String(e.message) });
  }
};
