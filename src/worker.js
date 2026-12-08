// Joulupelit leaderboard API (Cloudflare Worker + D1). Static files in /public are served by Workers Assets;
// this script only answers /api/*.
//
//   POST /api/start        {game}                        -> {token}          start a run (server clock)
//   POST /api/score        {game, name, score, extra, token} -> {id, name, index, top}
//   GET  /api/top?game=x                                 -> {top: [{id, n, s, f, t}]}
//   GET  /api/records                                    -> {records: {game: {n, s}}}
//   POST /api/admin/check                                (Authorization: Bearer <ADMIN_KEY>) -> {ok}
//   POST /api/admin/delete {id}                          remove one entry
//   POST /api/admin/clear  {game}                        remove a whole board
import { GAMES, SUBMIT_LIMIT, ADMIN_LOCK, makeToken, readToken, checkScore, cleanName, sha, sameSecret } from './lib.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
});
const fail = (error, status = 400) => json({ error }, status);

async function body(req) {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > 2048) return null;
  const text = await req.text();
  if (text.length > 2048) return null;
  try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : null; } catch { return null; }
}
async function top(env, game) {
  const { results } = await env.DB.prepare(
    'SELECT id, name AS n, score AS s, extra AS f, created AS t FROM scores WHERE game = ? ORDER BY score DESC, created ASC LIMIT 10',
  ).bind(game).all();
  return results;
}
const ipOf = (req, env) => sha(`${env.SECRET}|${req.headers.get('cf-connecting-ip') || 'local'}`);

async function admin(req, env, ip, now) {
  if (!env.ADMIN_KEY) return fail('admin_disabled', 503);
  const since = now - ADMIN_LOCK.windowMs;
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM admin_fails WHERE ip = ? AND at > ?').bind(ip, since).first();
  if (n >= ADMIN_LOCK.fails) return fail('locked', 429);
  const key = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!sameSecret(key, env.ADMIN_KEY)) {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO admin_fails (ip, at) VALUES (?, ?)').bind(ip, now),
      env.DB.prepare('DELETE FROM admin_fails WHERE at < ?').bind(since),
    ]);
    return fail('wrong_key', 401);
  }
  return null;
}

async function api(req, env, url) {
  const now = Date.now();
  const path = url.pathname.replace(/\/+$/, '');
  if (!env.SECRET) return fail('not_configured', 503);

  if (path === '/api/top' && req.method === 'GET') {
    const game = url.searchParams.get('game');
    if (!GAMES[game]) return fail('game');
    return json({ top: await top(env, game) });
  }
  if (path === '/api/records' && req.method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT game, name AS n, MAX(score) AS s FROM scores GROUP BY game`,
    ).all();
    const records = {};
    for (const r of results) records[r.game] = { n: r.n, s: r.s };
    return json({ records });
  }
  if (req.method !== 'POST') return fail('not_found', 404);
  // Browsers send Origin on POST: only accept our own pages (blocks other sites posting scores from a visitor's browser).
  const origin = req.headers.get('origin');
  if (origin && origin !== url.origin) return fail('origin', 403);
  const ip = await ipOf(req, env);

  if (path === '/api/start') {
    const b = await body(req);
    if (!b || !GAMES[b.game]) return fail('game');
    return json({ token: await makeToken(env.SECRET, b.game, now) });
  }

  if (path === '/api/score') {
    const b = await body(req);
    if (!b || !GAMES[b.game]) return fail('game');
    const run = await readToken(env.SECRET, b.token, now);
    if (run.error) return fail(run.error, 403);
    if (run.game !== b.game) return fail('token', 403);
    const why = checkScore(b.game, b.score, b.extra ?? 0, now - run.started);
    if (why) return fail(why, 422);
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE ip = ? AND created > ?')
      .bind(ip, now - SUBMIT_LIMIT.windowMs).first();
    if (n >= SUBMIT_LIMIT.count) return fail('slow_down', 429);
    const { name } = cleanName(b.name);
    let id;
    try {
      const r = await env.DB.prepare('INSERT INTO scores (game, name, score, extra, session, ip, created) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(b.game, name, b.score, b.extra ?? 0, run.nonce, ip, now).run();
      id = r.meta.last_row_id;
    } catch (e) {
      if (String(e).includes('UNIQUE')) return fail('used', 409);
      throw e;
    }
    const list = await top(env, b.game);
    return json({ id, name, index: list.findIndex(e => e.id === id), top: list });
  }

  if (path.startsWith('/api/admin/')) {
    const denied = await admin(req, env, ip, now);
    if (denied) return denied;
    if (path === '/api/admin/check') return json({ ok: true });
    const b = await body(req);
    if (!b) return fail('body');
    if (path === '/api/admin/delete') {
      if (!Number.isSafeInteger(b.id)) return fail('id');
      await env.DB.prepare('DELETE FROM scores WHERE id = ?').bind(b.id).run();
      return json({ ok: true });
    }
    if (path === '/api/admin/clear') {
      if (!GAMES[b.game]) return fail('game');
      await env.DB.prepare('DELETE FROM scores WHERE game = ?').bind(b.game).run();
      return json({ ok: true });
    }
  }
  return fail('not_found', 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req, env, url); } catch (e) { console.error(e); return fail('server', 500); }
    }
    return env.ASSETS.fetch(req);
  },
};
