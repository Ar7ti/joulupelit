// Pure leaderboard rules: games, plausibility limits, run tokens and the name filter.
// No Workers-only APIs here (only Web Crypto), so `node --test` can run it.

/**
 * Plausibility limits per game. A run token proves when the run started (server clock), so a score
 * must fit inside what a strong player can reach in that much real time:
 *   score <= base + perSec * seconds, extra <= extraBase + extraPerSec * seconds,
 * and the run must last at least minSec. Numbers come from autoplay runs (README, "Anti-cheat") with headroom above a perfect bot.
 */
export const GAMES = {
  tower: { name: 'Lahjatorni', maxScore: 2_000_000, base: 300, perSec: 260, extraBase: 3, extraPerSec: 1.5, minSec: 4 },
  flight: { name: 'Joulupukin lento', maxScore: 2_000_000, base: 600, perSec: 220, extraBase: 3, extraPerSec: 1.2, minSec: 6 },
  duel: { name: 'Lumipallosota', maxScore: 2_000_000, base: 600, perSec: 600, extraBase: 1, extraPerSec: 0.12, minSec: 8 },
  factory: { name: 'Tonttujen tehdas', maxScore: 2_000_000, base: 300, perSec: 320, extraBase: 3, extraPerSec: 2.5, minSec: 6 },
};

export const TOKEN_MAX_AGE_MS = 2 * 60 * 60 * 1000;   // a run token is good for 2 h
export const SUBMIT_LIMIT = { count: 20, windowMs: 10 * 60 * 1000 };     // per IP
export const ADMIN_LOCK = { fails: 8, windowMs: 15 * 60 * 1000 };       // per IP

const enc = new TextEncoder();
const b64url = (buf) => {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
export async function sha(text) {
  return b64url(await crypto.subtle.digest('SHA-256', enc.encode(text))).slice(0, 22);
}
function sameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export const sameSecret = sameText;

/** A run token: "<game>.<startedMs>.<nonce>.<signature>". */
export async function makeToken(secret, game, now) {
  const nonce = b64url(crypto.getRandomValues(new Uint8Array(12)));
  const body = `${game}.${now}.${nonce}`;
  return `${body}.${await hmac(secret, body)}`;
}
export async function readToken(secret, token, now) {
  if (typeof token !== 'string' || token.length > 200) return { error: 'token' };
  const parts = token.split('.');
  if (parts.length !== 4) return { error: 'token' };
  const [game, started, nonce, sig] = parts;
  if (!sameText(sig, await hmac(secret, `${game}.${started}.${nonce}`))) return { error: 'token' };
  const t = Number(started);
  if (!Number.isFinite(t) || t > now + 5000 || now - t > TOKEN_MAX_AGE_MS) return { error: 'expired' };
  return { game, started: t, nonce };
}

/** Is this result possible for a run that lasted `ms` milliseconds? Returns null or a reason. */
export function checkScore(game, score, extra, ms) {
  const r = GAMES[game];
  if (!r) return 'game';
  if (!Number.isSafeInteger(score) || score <= 0 || score > r.maxScore) return 'score';
  if (!Number.isSafeInteger(extra) || extra < 0 || extra > 100_000) return 'extra';
  const sec = ms / 1000;
  if (sec < r.minSec) return 'too_fast';
  if (score > r.base + r.perSec * sec) return 'too_high';
  if (extra > r.extraBase + r.extraPerSec * sec) return 'too_high';
  return null;
}

// ---------- names ----------
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '|': 'i' };
// Cyrillic letters that look like Latin ones, so "сука" and "cyka" meet in the same form.
const CYR = { а: 'a', в: 'b', е: 'e', ё: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x', и: 'u', й: 'u', л: 'l', д: 'd', б: 'b', з: 'z', п: 'p', ы: 'y', ь: '', ъ: '', я: 'ya', ю: 'yu', ж: 'zh', ш: 'sh', щ: 'sh', ч: 'ch', ц: 'c', ф: 'f', г: 'g', э: 'e' };
// Banned stems, matched anywhere in the squashed name. Kept short on purpose; see README.
const STEMS = [
  // English
  'fuck', 'fuk', 'fck', 'shit', 'bitch', 'cunt', 'dick', 'cock', 'pussy', 'nigg', 'nigga', 'fag', 'whore', 'slut', 'porn',
  'nazi', 'hitler', 'rape', 'penis', 'vagina', 'wank', 'twat', 'retard',
  // Finnish
  'vittu', 'vitun', 'vitu', 'paska', 'kusi', 'huora', 'homo', 'neekeri', 'mulkku', 'kyrpa', 'pillu', 'perkele', 'saatana',
  'runkku', 'hintti', 'jumalauta', 'kikkeli', 'persreika',
  // Russian (after the Cyrillic -> Latin squash) and translit
  'xyu', 'xye', 'xya', 'huy', 'pizd', 'pizda', 'ebat', 'ebal', 'eblan', 'yeba', 'blya', 'blyat', 'bljat', 'cyka',
  'pidor', 'pidar', 'pidr', 'gandon', 'zalup', 'shlyux', 'shlyuh', 'myda', 'mudak', 'debil', 'dolbo',
];
// Short words that are only bad on their own, not inside other words ("ass" vs "Tassu").
const WORDS = ['ass', 'sex', 'anal', 'hui', 'xer', 'gay', 'kys'];

function squash(s) {
  let out = '';
  for (const ch of s.normalize('NFKD').toLowerCase()) {
    if (/\p{M}/u.test(ch)) continue;
    const c = CYR[ch] ?? LEET[ch] ?? ch;
    out += c;
  }
  return out;
}
export function isRude(name) {
  const words = squash(name).split(/[^a-z]+/).filter(Boolean);
  const all = words.join('').replace(/(.)\1+/g, '$1');
  const allRaw = words.join('');
  if (STEMS.some(w => allRaw.includes(w) || all.includes(w.replace(/(.)\1+/g, '$1')))) return true;
  return words.some(w => WORDS.includes(w) || WORDS.includes(w.replace(/(.)\1+/g, '$1')));
}
/** Clean a typed name: allowed characters only, 1..12 characters, rude names become "Tonttu". */
export function cleanName(raw) {
  let s = typeof raw === 'string' ? raw : '';
  s = s.normalize('NFC').replace(/[^\p{L}\p{N} ._'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 12).trim();
  if (!s) return { name: 'Tonttu', changed: true };
  if (isRude(s)) return { name: 'Tonttu', changed: true };
  return { name: s, changed: s !== raw };
}
