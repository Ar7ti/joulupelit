import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, isRude, checkScore, makeToken, readToken, GAMES } from '../src/lib.js';

test('normal Finnish, English and Russian names pass', () => {
  for (const n of ['Aino', 'Väinö', 'Sukka', 'Tassu', 'Hannu', 'Kassandra', 'Matti K.', 'Анна', 'Пётр', 'Classic', 'Sebastian', 'Huikea'])
    assert.equal(isRude(n), false, n);
});
test('rude names are caught, also with tricks', () => {
  for (const n of ['fuck', 'F.u.c.k', 'fuuuck', 'vittu', 'V1ttu', 'paska', 'сука', 'хуй', 'blyat', 'ass', 'Big Ass', 'PERKELE', 'h0mo'])
    assert.equal(isRude(n), true, n);
});
test('cleanName trims, limits and replaces', () => {
  assert.equal(cleanName('  Aino  ').name, 'Aino');
  assert.equal(cleanName('<script>x').name, 'scriptx');
  assert.equal(cleanName('abcdefghijklmnop').name.length, 12);
  assert.equal(cleanName('').name, 'Tonttu');
  assert.equal(cleanName('vittu').name, 'Tonttu');
  assert.equal(cleanName(42).name, 'Tonttu');
});
test('scores must fit the run time', () => {
  const r = GAMES.factory;
  assert.equal(checkScore('factory', 500, 10, 60_000), null);
  assert.equal(checkScore('factory', 500, 10, 2_000), 'too_fast');
  assert.equal(checkScore('factory', r.base + r.perSec * 60 + 1, 10, 60_000), 'too_high');
  assert.equal(checkScore('factory', 1.5, 0, 60_000), 'score');
  assert.equal(checkScore('nope', 10, 0, 60_000), 'game');
});
test('run tokens are signed, bound to a game and expire', async () => {
  const t = await makeToken('s3cret', 'duel', 1000);
  assert.deepEqual((await readToken('s3cret', t, 5000)).game, 'duel');
  assert.equal((await readToken('other', t, 5000)).error, 'token');
  assert.equal((await readToken('s3cret', t.replace('duel', 'tower'), 5000)).error, 'token');
  assert.equal((await readToken('s3cret', t, 1000 + 3 * 3600_000)).error, 'expired');
});
