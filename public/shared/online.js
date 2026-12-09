// Shared top-10 for every game. Loaded with <script src="/shared/online.js"> before a game's own script.
// Without a server (file://, the claude.ai preview, no network) everything quietly stays local.
//
//   const NET = JoulupelitOnline.connect('duel', { setBoard, lang, touch, board });
//   NET.start()                     when a run begins (asks the server for a run token)
//   NET.submit(name, score, extra)  -> Promise<{index, name} | null>, replaces the board with the server's top
//   NET.refresh()                   reload the server's top
//   NET.admin()                     moderation panel (Ctrl+Shift+K): password, delete rows, clear the board
(() => {
  'use strict';
  // Games opened from the menu run in an iframe srcdoc (location "about:srcdoc"); their base URL is still the
  // menu's, so judge the server by document.baseURI and build API URLs from it.
  const BASE = (() => { try { return new URL(document.baseURI); } catch (e) { return null; } })();
  const can = !!BASE && /^https?:$/.test(BASE.protocol) && typeof fetch === 'function';
  const KEY = 'joulupelit-admin';
  const L = {
    fi: {
      title: 'Ylläpito', pass: 'Ylläpitäjän salasana', open: 'Avaa', wrong: 'Väärä salasana', locked: 'Liian monta yritystä. Odota 15 min.',
      off: 'Palvelin ei ole käytössä', del: 'Poista', sure: 'Varmasti?', clear: 'Tyhjennä koko lista', clearSure: 'Tyhjennetäänkö kaikki?',
      close: 'Sulje', empty: 'Lista on tyhjä.', err: 'Virhe, yritä uudelleen', logout: 'Kirjaudu ulos',
    },
    en: {
      title: 'Admin', pass: 'Admin password', open: 'Open', wrong: 'Wrong password', locked: 'Too many tries. Wait 15 min.',
      off: 'The server is not available', del: 'Delete', sure: 'Sure?', clear: 'Clear the whole board', clearSure: 'Clear everything?',
      close: 'Close', empty: 'The board is empty.', err: 'Error, try again', logout: 'Log out',
    },
  };

  async function call(path, { method = 'GET', body, key } = {}) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 7000);
    try {
      const headers = { accept: 'application/json' };
      if (body) headers['content-type'] = 'application/json';
      if (key) headers.authorization = `Bearer ${key}`;
      const res = await fetch(new URL(`/api${path}`, BASE).href, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal, cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { const e = new Error(data.error || String(res.status)); e.status = res.status; throw e; }
      return data;
    } finally { clearTimeout(timer); }
  }
  const asBoard = (top) => (Array.isArray(top) ? top : []).map(e => ({ id: e.id, n: String(e.n), s: Number(e.s), f: Number(e.f) || 0, t: Number(e.t) || 0 }));

  const CSS = `
  .jo-admin{position:fixed;inset:0;z-index:50;display:grid;place-items:center;background:rgba(8,12,30,.72);font:500 18px Rubik,"Segoe UI",Arial,sans-serif;color:#f4f1ea}
  .jo-admin .box{width:min(92vw,520px);max-height:88vh;overflow:auto;box-sizing:border-box;padding:20px 22px;background:#0e1530;border:3px solid #e9b949;border-radius:16px}
  .jo-admin h2{margin:0 0 14px;font:400 28px "Russo One","Arial Black",sans-serif;color:#e9b949}
  .jo-admin form,.jo-admin .bar{display:flex;gap:10px;margin-top:12px}
  .jo-admin input{flex:1;min-width:0;font:700 20px Rubik,Arial,sans-serif;padding:10px 12px;border-radius:8px;border:2px solid #3a5aa8;background:#1b2d63;color:#f4f1ea}
  .jo-admin button{font:700 17px Rubik,Arial,sans-serif;min-height:44px;padding:8px 14px;border:0;border-radius:8px;background:#1f5e4a;color:#f4f1ea;cursor:pointer}
  .jo-admin button.red{background:#c8102e}.jo-admin button.ghost{background:transparent;border:2px solid rgba(244,241,234,.4)}
  .jo-admin button:focus-visible,.jo-admin input:focus-visible{outline:3px solid #e9b949;outline-offset:2px}
  .jo-admin ol{list-style:none;margin:0;padding:0}
  .jo-admin li{display:grid;grid-template-columns:28px 1fr auto auto;gap:10px;align-items:center;padding:6px 0;border-bottom:1px solid rgba(244,241,234,.12)}
  .jo-admin li.none{display:block}.jo-admin li b{color:#e9b949}.jo-admin .s{color:#c9d3ff}.jo-admin .msg{min-height:24px;margin-top:10px;color:#ffb3b3}
  .jo-admin .bar{justify-content:space-between;flex-wrap:wrap}`;

  function connect(game, hooks) {
    let token = null, online = false, ov = null;
    const lang = () => (hooks.lang && L[hooks.lang()]) ? hooks.lang() : 'fi';
    const t = (k) => L[lang()][k];
    const touch = () => { if (hooks.touch) hooks.touch(); };

    async function refresh() {
      if (!can) return false;
      try { const r = await call(`/top?game=${encodeURIComponent(game)}`); online = true; hooks.setBoard(asBoard(r.top)); return true; } catch (e) { return false; }
    }
    async function start() {
      token = null;
      if (!can) return;
      try { token = (await call('/start', { method: 'POST', body: { game } })).token; online = true; } catch (e) { token = null; }
    }
    async function submit(name, score, extra) {
      const tk = token; token = null;
      if (!tk || !can) return null;
      try {
        const r = await call('/score', { method: 'POST', body: { game, name, score: Math.round(score), extra: Math.round(extra || 0), token: tk } });
        hooks.setBoard(asBoard(r.top));
        return { index: r.index, name: r.name };
      } catch (e) { refresh(); return null; }
    }

    // ---------- moderation panel ----------
    function close() { if (ov) { ov.remove(); ov = null; } }
    function el(tag, props, ...kids) {
      const n = document.createElement(tag);
      Object.assign(n, props || {});
      kids.forEach(k => n.append(k));
      return n;
    }
    function shell() {
      close();
      if (!document.getElementById('jo-admin-css')) document.head.append(el('style', { id: 'jo-admin-css', textContent: CSS }));
      ov = el('div', { className: 'jo-admin' });
      ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
      const box = el('div', { className: 'box' });
      ov.append(box);
      // keys stay inside the panel: the game must not see Esc / Space while it is open
      ov.addEventListener('keydown', (e) => { touch(); e.stopPropagation(); if (e.key === 'Escape') close(); });
      ov.addEventListener('pointerdown', (e) => { touch(); e.stopPropagation(); if (e.target === ov) close(); });
      document.body.append(ov);
      return box;
    }
    function login(msg) {
      const box = shell();
      const input = el('input', { type: 'password', autocomplete: 'off', placeholder: t('pass') });
      input.setAttribute('aria-label', t('pass'));
      const note = el('div', { className: 'msg', textContent: msg || '' });
      const form = el('form', {}, input, el('button', { type: 'submit', textContent: t('open') }));
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const key = input.value;
        if (!key) return;
        try { await call('/admin/check', { method: 'POST', key }); sessionStorage.setItem(KEY, key); list(key); } catch (err) {
          note.textContent = err.status === 429 ? t('locked') : err.status === 401 ? t('wrong') : err.status === 503 ? t('off') : t('err');
          input.select();
        }
      });
      box.append(el('h2', { textContent: t('title') }), form, note, el('div', { className: 'bar' }, closeBtn()));
      setTimeout(() => input.focus(), 30);
    }
    function closeBtn() { const b = el('button', { type: 'button', className: 'ghost', textContent: t('close') }); b.onclick = close; return b; }
    async function list(key) {
      await refresh();
      const box = shell();
      const note = el('div', { className: 'msg' });
      const ol = el('ol');
      const rows = hooks.board ? hooks.board() : [];
      if (!rows.length) ol.append(el('li', { className: 'none', textContent: t('empty') }));
      rows.forEach((r, i) => {
        const b = el('button', { type: 'button', className: 'red', textContent: t('del') });
        b.onclick = async () => {
          if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = t('sure'); return; }
          try { await call('/admin/delete', { method: 'POST', key, body: { id: r.id } }); list(key); } catch (err) { if (err.status === 401) { sessionStorage.removeItem(KEY); login(t('wrong')); } else note.textContent = t('err'); }
        };
        ol.append(el('li', {}, el('b', { textContent: String(i + 1) }), el('span', { textContent: r.n }), el('span', { className: 's', textContent: Math.round(r.s).toLocaleString() }), b));
      });
      const clear = el('button', { type: 'button', className: 'red', textContent: t('clear') });
      clear.onclick = async () => {
        if (clear.dataset.armed !== '1') { clear.dataset.armed = '1'; clear.textContent = t('clearSure'); return; }
        try { await call('/admin/clear', { method: 'POST', key, body: { game } }); list(key); } catch (err) { note.textContent = t('err'); }
      };
      const out = el('button', { type: 'button', className: 'ghost', textContent: t('logout') });
      out.onclick = () => { sessionStorage.removeItem(KEY); close(); };
      box.append(el('h2', { textContent: `${t('title')} · ${hooks.title || game}` }), ol, note, el('div', { className: 'bar' }, clear, out, closeBtn()));
      setTimeout(() => (box.querySelector('button') || box).focus(), 30);
    }
    function admin() {
      if (!can) return false;
      const key = sessionStorage.getItem(KEY);
      if (key) list(key); else login();
      return true;
    }

    refresh();
    return { start, submit, refresh, admin, busy: () => !!ov, get online() { return online; } };
  }

  window.JoulupelitOnline = { connect };
})();
