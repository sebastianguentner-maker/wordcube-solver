import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Dictionary, solve, normalize } from '../js/solver.js';

const t0 = Date.now();
const dict = new Dictionary(readFileSync(new URL('../data/words.txt', import.meta.url), 'utf8'));
console.log('Wörterbuch:', dict.size, 'Spielformen,', Date.now() - t0, 'ms');

assert.equal(normalize('Häuser'), 'HAEUSER');
assert.equal(normalize('Straße'), 'STRASSE');

// Feld:  H A U S
//        E R T E
//        G I N G
//        N E Q U
const board = 'HAUSERTEGINGNEQU'.split('');
const t1 = Date.now();
const res = solve(board, dict);
console.log('Lösungen:', res.length, 'in', Date.now() - t1, 'ms');
const forms = new Set(res.map((r) => r.form));
for (const w of ['HAUS', 'HAUSE', 'GING']) {
  assert.ok(forms.has(w), 'fehlt: ' + w);
}
// HAUS: H(0) A(1) U(2) S(3)
const haus = res.find((r) => r.form === 'HAUS');
assert.deepEqual(haus.path, [0, 1, 2, 3]);
// Pfade prüfen: Nachbarschaft, jedes Feld nur einmal, Buchstaben stimmen
for (const r of res) {
  assert.equal(new Set(r.path).size, r.path.length);
  assert.equal(r.path.map((i) => board[i]).join(''), r.form);
  for (let k = 1; k < r.path.length; k++) {
    const a = r.path[k - 1], b = r.path[k];
    assert.ok(Math.abs((a >> 2) - (b >> 2)) <= 1 && Math.abs((a & 3) - (b & 3)) <= 1, 'nicht benachbart: ' + r.form);
  }
  assert.ok(r.form.length >= 4);
}
// Umlaut-Wort über AE: Feld mit B A E R → BAER ("Bär")
const r2 = solve('BAERXXXXXXXXXXXX'.split(''), dict);
const baer = r2.find((r) => r.form === 'BAER');
assert.ok(baer && baer.spellings.includes('Bär'), 'Bär fehlt');
// Q und U als einzelne Würfel
const r3 = solve('QUAKXXXXXXXXXXXX'.split(''), dict);
assert.ok(r3.some((r) => r.form === 'QUAK'), 'QUAK fehlt');
console.log('Beispiele:', res.slice(0, 15).map((r) => r.spellings.join('/')).join(', '));
console.log('OK');
