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
    if (['busca', 'tendencias', 'generos', 'descobrir', 'recomendados', 'detalhes'].includes(op)) {
      const key = (process.env.TMDB_KEY || '').trim().replace(/^["']|["']$/g, '');
      if (!key) return res.status(500).json({ error: 'TMDB_KEY ausente' });
      const jwt = key.length > 40; // "API Read Access Token" em vez da "API Key" (v3)
      const tv = req.query.tipo === 'tv', media = tv ? 'tv' : 'movie';
      const id = String(req.query.id || '').replace(/\D/g, '');
      const path = { busca: 'search/' + media, tendencias: 'trending/' + media + '/week', generos: 'genre/' + media + '/list', descobrir: 'discover/' + media, recomendados: media + '/' + id + '/recommendations', detalhes: media + '/' + id }[op];
      const p = new URLSearchParams({ include_adult: 'false', language: 'pt-BR' });
      if (op === 'busca') p.set('query', req.query.q || '');
      if (op === 'descobrir') { p.set('with_genres', String(req.query.genero || '').replace(/\D/g, '')); p.set('sort_by', 'popularity.desc'); }
      if (op === 'detalhes') { if (!id) return res.status(400).json({ error: 'id' }); p.set('append_to_response', 'credits'); }
      if (!jwt) p.set('api_key', key);
      const r = await fetch('https://api.themoviedb.org/3/' + path + '?' + p, jwt ? { headers: { Authorization: 'Bearer ' + key } } : undefined);
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        console.error('TMDB', r.status, d.status_message);
        return res.status(502).json({ error: 'tmdb ' + r.status + (d.status_message ? ': ' + d.status_message : '') });
      }
      const j = await r.json();
      if (op === 'generos') return res.json(j.genres || []);
      if (op === 'detalhes') return res.json({
        nota: j.vote_average ? Math.round(j.vote_average * 10) / 10 : null,
        votos: j.vote_count || 0,
        elenco: ((j.credits && j.credits.cast) || []).slice(0, 6).map(c => c.name)
      });
      const img = (s, f) => f ? 'https://image.tmdb.org/t/p/' + s + f : null;
      return res.json((j.results || []).slice(0, 18).map(x => ({
        key: (tv ? 'tv' : 't') + x.id, media, title: x.title || x.name, year: (x.release_date || x.first_air_date || '').slice(0, 4),
        overview: x.overview || '', poster: img('w342', x.poster_path), backdrop: img('w780', x.backdrop_path),
        nota: x.vote_average ? Math.round(x.vote_average * 10) / 10 : null
      })));
    }
    return res.status(400).json({ error: 'op' });
  } catch (e) {
    return res.status(500).json({ error: String(e.message) });
  }
};
