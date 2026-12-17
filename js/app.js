import { PASSWORD_HASH } from './config.js';
import { Dictionary, solve, displaySpellings, normalize, MIN_LEN as MIN_WORD } from './solver.js';
import { recognizeBoard, getWorker, squareToQuad } from './ocr.js';
import { lookupWord, externalLinks } from './wiktionary.js';
import { loadDice, saveDice, resetDice, parseDice, rollBoard } from './dice.js';

const $ = (id) => document.getElementById(id);
const SIZE = 4;
const AUTH_KEY = 'wordcube-auth';
const BOARD_KEY = 'wordcube-board';

/* ---------------- Passwort ---------------- */

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function initAuth() {
  if (localStorage.getItem(AUTH_KEY) === PASSWORD_HASH) return startApp();
  $('login').hidden = false;
  $('password').focus();
  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const hash = await sha256('wordcube:' + $('password').value);
    if (hash === PASSWORD_HASH) {
      localStorage.setItem(AUTH_KEY, hash);
      $('login').hidden = true;
      startApp();
    } else {
      $('login-error').hidden = false;
    }
  });
}

/* ---------------- Wörterbuch ---------------- */

let dict = null;
let dictPromise = null;

function loadDictionary() {
  if (!dictPromise) {
    dictPromise = (async () => {
      const res = await fetch('data/words.txt');
      if (!res.ok) throw new Error('Wortliste nicht gefunden');
      const text = await res.text();
      dict = new Dictionary(text);
      $('dict-status').textContent = `${dict.size.toLocaleString('de-DE')} Wörter geladen`;
      return dict;
    })();
    dictPromise.catch((err) => {
      $('dict-status').textContent = 'Fehler: ' + err.message;
      dictPromise = null;
    });
  }
  return dictPromise;
}

/* ---------------- Spielfeld ---------------- */

const cells = [];

function buildBoard() {
  const board = $('board');
  for (let i = 0; i < SIZE * SIZE; i++) {
    const input = document.createElement('input');
    input.className = 'die';
    input.maxLength = 2;
    input.autocomplete = 'off';
    input.autocapitalize = 'characters';
    input.spellcheck = false;
    input.inputMode = 'text';
    input.setAttribute('aria-label', `Feld ${Math.floor(i / SIZE) + 1}-${(i % SIZE) + 1}`);
    input.addEventListener('focus', () => input.select());
    input.addEventListener('input', () => {
      const letters = normalize(input.value).replace(/[^A-Z]/g, '');
      input.value = letters.slice(-1);
      input.classList.remove('unsure');
      saveBoard();
      clearHighlight();
      if (!$('results-card').hidden) { $('results-card').hidden = true; solutions = []; }
      if (input.value && i < SIZE * SIZE - 1) cells[i + 1].focus();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !input.value && i > 0) { cells[i - 1].focus(); e.preventDefault(); }
      if (e.key === 'Enter') { e.preventDefault(); runSolve(); }
      const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -SIZE, ArrowDown: SIZE };
      if (e.key in moves) {
        const j = i + moves[e.key];
        if (j >= 0 && j < SIZE * SIZE) { cells[j].focus(); e.preventDefault(); }
      }
    });
    cells.push(input);
    board.appendChild(input);
  }
  const saved = JSON.parse(localStorage.getItem(BOARD_KEY) || '[]');
  saved.forEach((l, i) => { if (cells[i]) cells[i].value = l; });
}

function boardLetters() { return cells.map((c) => c.value.toUpperCase()); }
function saveBoard() { localStorage.setItem(BOARD_KEY, JSON.stringify(boardLetters())); }

function setBoard(result) {
  result.forEach((r, i) => {
    cells[i].value = r.letter || '';
    cells[i].classList.toggle('unsure', !r.letter || r.confidence < 70);
  });
  saveBoard();
}

/** Weg eines Wortes auf einem Spielfeld einzeichnen. */
function drawPath(dieEls, svg, path) {
  dieEls.forEach((el) => {
    el.classList.remove('on');
    const n = el.querySelector('.num');
    if (n) n.remove();
  });
  svg.innerHTML = '';
  if (!path || !path.length) return;
  const wrap = svg.parentElement.getBoundingClientRect();
  const pts = path.map((idx, k) => {
    const el = dieEls[idx];
    el.classList.add('on');
    if (el.tagName !== 'INPUT') {
      const n = document.createElement('span');
      n.className = 'num';
      n.textContent = k + 1;
      el.appendChild(n);
    }
    const r = el.getBoundingClientRect();
    return [((r.left + r.width / 2 - wrap.left) / wrap.width) * 400, ((r.top + r.height / 2 - wrap.top) / wrap.height) * 400];
  });
  const ns = 'http://www.w3.org/2000/svg';
  const line = document.createElementNS(ns, 'polyline');
  line.setAttribute('points', pts.map((p) => p.join(',')).join(' '));
  svg.appendChild(line);
  const dot = document.createElementNS(ns, 'circle');
  dot.setAttribute('cx', pts[0][0]); dot.setAttribute('cy', pts[0][1]); dot.setAttribute('r', 14);
  svg.appendChild(dot);
}

function clearHighlight() { drawPath(cells, $('board-path'), null); }

/* ---------------- Lösen ---------------- */

let solutions = [];
let selected = null;

async function runSolve() {
  const letters = boardLetters();
  const missing = letters.filter((l) => !l).length;
  if (missing) {
    alert(`Es fehlen noch ${missing} Buchstaben.`);
    cells[letters.findIndex((l) => !l)].focus();
    return;
  }
  $('solve-btn').disabled = true;
  $('solve-btn').textContent = 'Wörterbuch lädt …';
  try {
    const d = await loadDictionary();
    solutions = solve(letters, d);
    renderResults();
    $('results-card').hidden = false;
    $('results-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    alert('Fehler: ' + err.message);
  } finally {
    $('solve-btn').disabled = false;
    $('solve-btn').textContent = '✨ Lösen';
  }
}

function renderResults() {
  const total = solutions.reduce((s, r) => s + r.points, 0);
  const longest = solutions[0] ? solutions[0].form.length : 0;
  $('results-summary').innerHTML = solutions.length
    ? `<strong>${solutions.length}</strong> Wörter, zusammen <strong>${total}</strong> Punkte. Längstes Wort: ${longest} Buchstaben.`
    : 'Keine Wörter gefunden.';

  const lenSel = $('len-filter');
  const prev = lenSel.value;
  const lens = [...new Set(solutions.map((r) => r.form.length))].sort((a, b) => b - a);
  lenSel.innerHTML = '<option value="0">alle</option>' +
    lens.map((l) => `<option value="${l}">${l} Buchstaben (${solutions.filter((r) => r.form.length === l).length})</option>`).join('');
  if (lens.includes(+prev)) lenSel.value = prev;
  renderList();
}

function renderList() {
  const len = +$('len-filter').value;
  const sort = $('sort-select').value;
  const q = normalize($('search').value.trim());
  const list = solutions.filter((r) => (!len || r.form.length === len) && (!q || r.form.includes(q)));
  renderSolutionList($('results'), list, sort, { onClick: (r) => openDetail(r, solverContext()) });
}

/** Lösungen als Chips, nach Länge gruppiert oder alphabetisch. */
function renderSolutionList(container, list, sort, { onClick, found } = {}) {
  if (sort === 'alpha') list = [...list].sort((a, b) => a.form.localeCompare(b.form));
  container.innerHTML = '';
  if (!list.length) {
    container.innerHTML = '<p class="muted">Keine passenden Wörter.</p>';
    return;
  }
  const groups = sort === 'len'
    ? [...new Set(list.map((r) => r.form.length))].map((l) => [`${l} Buchstaben`, list.filter((r) => r.form.length === l)])
    : [['', list]];
  for (const [title, items] of groups) {
    if (title) {
      const h = document.createElement('h3');
      const extra = found ? `, ${items.filter((r) => found.has(r.form)).length} gefunden` : '';
      h.textContent = `${title} (${items.length}${extra}, je ${items[0].points} ${items[0].points === 1 ? 'Punkt' : 'Punkte'})`;
      container.appendChild(h);
    }
    const chips = document.createElement('div');
    chips.className = 'chips';
    for (const r of items) {
      const b = document.createElement('button');
      b.className = 'chip' + (selected === r ? ' active' : '') + (found && found.has(r.form) ? ' found' : '');
      b.textContent = displaySpellings(r.spellings).join(' / ');
      b.addEventListener('click', () => onClick(r));
      chips.appendChild(b);
    }
    container.appendChild(chips);
  }
}

/* ---------------- Wort-Details ---------------- */

const detailCells = [];

function buildDetailBoard() {
  const board = $('detail-board');
  for (let i = 0; i < SIZE * SIZE; i++) {
    const d = document.createElement('div');
    d.className = 'die';
    detailCells.push(d);
    board.appendChild(d);
  }
}

function solverContext() {
  return { letters: boardLetters(), mainCells: cells, mainSvg: $('board-path'), rerender: renderList };
}

/**
 * Details zu einem Wort zeigen.
 * ctx: { letters, mainCells, mainSvg, rerender } - welches Brett dazugehört.
 */
async function openDetail(r, ctx) {
  selected = r;
  if (ctx.rerender) ctx.rerender();
  const names = displaySpellings(r.spellings);
  $('detail-title').textContent = names.join(' / ');
  $('detail-sub').textContent = `${r.form.length} Buchstaben · ${r.points} ${r.points === 1 ? 'Punkt' : 'Punkte'} · gespielt als ${r.form}`;
  ctx.letters.forEach((l, i) => { detailCells[i].textContent = l; });
  $('detail').hidden = false;
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => drawPath(detailCells, $('detail-path'), r.path));
  if (ctx.mainCells) drawPath(ctx.mainCells, ctx.mainSvg, r.path);

  $('detail-links').innerHTML = 'Nachschlagen: ' + externalLinks(names[0])
    .map((l) => `<a href="${l.url}" target="_blank" rel="noopener">${l.label}</a>`).join('');

  const def = $('detail-def');
  def.innerHTML = '<p class="muted">Bedeutung wird geladen …</p>';
  try {
    const entries = await lookupWord(r.spellings);
    if (selected !== r) return;
    def.innerHTML = entries.length ? entries.map(renderEntry).join('')
      : '<p class="muted">Keine Bedeutung im Wiktionary gefunden. Probiere die Links unten.</p>';
  } catch (err) {
    if (selected !== r) return;
    def.innerHTML = `<p class="muted">Bedeutung konnte nicht geladen werden (${escapeHtml(err.message)}). Bist du online?</p>`;
  }
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderEntry(e) {
  const from = e.inflectedFrom ? `<p class="muted">„${escapeHtml(e.inflectedFrom)}“ ist eine Form von <strong>${escapeHtml(e.title)}</strong>.</p>` : '';
  const types = e.types.length ? `<p class="muted">${escapeHtml(e.types.join(' · '))}</p>` : '';
  const list = (items) => items.map((m) => `<li>${m.num ? `<span class="muted">[${escapeHtml(m.num)}]</span> ` : ''}${escapeHtml(m.text)}</li>`).join('');
  const meanings = `<h4>Bedeutung</h4><ul>${list(e.meanings.slice(0, 8))}</ul>`;
  const examples = e.examples.length ? `<h4>Beispiele</h4><ul class="examples">${list(e.examples.slice(0, 6))}</ul>` : '';
  return `<div class="entry"><h3>${escapeHtml(e.title)}</h3>${from}${types}${meanings}${examples}</div>`;
}

function closeDetail() {
  $('detail').hidden = true;
  document.body.style.overflow = '';
}

/* ---------------- Foto & Ausrichten ---------------- */

let photo = null;       // ImageData in Arbeitsgröße
let photoCanvas = null; // Canvas mit dem Foto
let quad = null;        // 4 Ecken in Foto-Koordinaten

const MAX_SIDE = 1600;

/** Alles zurücksetzen, was zum vorigen Spielfeld gehört. */
function resetSolver() {
  cells.forEach((c) => { c.value = ''; c.classList.remove('unsure'); });
  saveBoard();
  clearHighlight();
  solutions = [];
  selected = null;
  $('results').innerHTML = '';
  $('results-card').hidden = true;
  $('search').value = '';
  $('len-filter').value = '0';
  $('ocr-status').textContent = '';
  closeDetail();
}

async function loadPhoto(file, input) {
  if (!file) return;
  if (input) input.value = ''; // dasselbe Bild später erneut wählbar
  resetSolver();
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Bild konnte nicht gelesen werden'));
      i.src = url;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    photoCanvas = document.createElement('canvas');
    photoCanvas.width = Math.round(img.naturalWidth * scale);
    photoCanvas.height = Math.round(img.naturalHeight * scale);
    const ctx = photoCanvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, photoCanvas.width, photoCanvas.height);
    photo = ctx.getImageData(0, 0, photoCanvas.width, photoCanvas.height);
    resetQuad();
    $('align').hidden = false;
    $('ocr-status').textContent = '';
    drawAlign();
    $('align').scrollIntoView({ behavior: 'smooth', block: 'start' });
    getWorker(); // Texterkennung schon mal im Hintergrund laden
  } catch (err) {
    alert(err.message);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function resetQuad() {
  const w = photo.width, h = photo.height;
  const s = Math.min(w, h) * 0.8;
  const x = (w - s) / 2, y = (h - s) / 2;
  quad = [{ x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s }];
}

function drawAlign() {
  const canvas = $('align-canvas');
  canvas.width = photoCanvas.width;
  canvas.height = photoCanvas.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(photoCanvas, 0, 0);
  const map = squareToQuad(quad);
  const unit = photoCanvas.width / canvas.getBoundingClientRect().width || 1; // Foto-Pixel pro Bildschirm-Pixel
  ctx.lineWidth = 2.5 * unit;
  ctx.strokeStyle = 'rgba(255, 140, 50, 0.95)';
  for (let k = 0; k <= SIZE; k++) {
    const t = k / SIZE;
    for (const [a, b] of [[map(t, 0), map(t, 1)], [map(0, t), map(1, t)]]) {
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  }
  for (const p of quad) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 14 * unit, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 140, 50, 0.35)';
    ctx.fill();
    ctx.lineWidth = 3 * unit;
    ctx.stroke();
  }
}

function setupAlignDrag() {
  const canvas = $('align-canvas');
  let dragging = -1;
  const toPhoto = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * canvas.width, y: ((e.clientY - r.top) / r.height) * canvas.height };
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (!quad) return;
    const p = toPhoto(e);
    const unit = canvas.width / canvas.getBoundingClientRect().width;
    let best = -1, bestD = (40 * unit) ** 2;
    quad.forEach((q, i) => {
      const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    });
    if (best >= 0) {
      dragging = best;
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (dragging < 0) return;
    const p = toPhoto(e);
    quad[dragging] = { x: Math.max(0, Math.min(canvas.width, p.x)), y: Math.max(0, Math.min(canvas.height, p.y)) };
    drawAlign();
  });
  const stop = () => { dragging = -1; };
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
}

async function runRecognition() {
  if (!photo) return;
  const btn = $('recognize-btn');
  btn.disabled = true;
  const bar = $('ocr-progress');
  bar.hidden = false;
  bar.firstElementChild.style.width = '0%';
  $('ocr-status').textContent = 'Lese Würfel …';
  try {
    const result = await recognizeBoard(photo, quad, (p) => {
      bar.firstElementChild.style.width = Math.round(p * 100) + '%';
    });
    setBoard(result);
    const unsure = result.filter((r) => !r.letter || r.confidence < 70).length;
    $('ocr-status').textContent = unsure
      ? `Fertig. ${unsure} Feld${unsure === 1 ? '' : 'er'} unsicher (gelb) – bitte prüfen.`
      : 'Fertig. Bitte kurz prüfen, ob alles stimmt.';
    $('board-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    console.error(err);
    $('ocr-status').textContent = 'Fehler bei der Erkennung: ' + err.message;
  } finally {
    btn.disabled = false;
    setTimeout(() => { bar.hidden = true; }, 600);
  }
}

/* ---------------- Eingabeart ---------------- */

const MODE_KEY = 'wordcube-mode';

function setMode(mode, focus = false) {
  const photoMode = mode !== 'manual';
  $('mode-photo').setAttribute('aria-selected', String(photoMode));
  $('mode-manual').setAttribute('aria-selected', String(!photoMode));
  $('photo-panel').hidden = !photoMode;
  $('manual-hint').hidden = photoMode;
  $('board-title').textContent = photoMode ? 'Buchstaben prüfen' : 'Buchstaben eingeben';
  $('board-hint').textContent = photoMode
    ? 'Falsch erkannt? Feld antippen und richtigen Buchstaben eingeben. Gelb markierte Felder sind unsicher.'
    : 'Ein Buchstabe pro Feld. Mit den Pfeiltasten oder durch Antippen kannst du einzelne Felder ändern.';
  localStorage.setItem(MODE_KEY, photoMode ? 'photo' : 'manual');
  if (focus && !photoMode) {
    const firstEmpty = cells.find((c) => !c.value) || cells[0];
    firstEmpty.focus();
  }
}

/* ---------------- Spielmodus ---------------- */

const game = {
  board: null,      // [{letter, rotation}]
  dieEls: [],
  words: [],        // eingegebene Spielformen, in Reihenfolge
  trace: [],        // angetippte Würfel (Indizes)
  timer: null,
  endsAt: 0,
  running: false,
  solutions: [],
};

function setView(view) {
  const isGame = view === 'game';
  $('view-solve').setAttribute('aria-selected', String(!isGame));
  $('view-game').setAttribute('aria-selected', String(isGame));
  $('solver-view').hidden = isGame;
  $('game-view').hidden = !isGame;
  localStorage.setItem('wordcube-view', isGame ? 'game' : 'solve');
}

function buildGameBoard() {
  const board = $('game-board');
  for (let i = 0; i < SIZE * SIZE; i++) {
    const d = document.createElement('button');
    d.type = 'button';
    d.className = 'die';
    d.tabIndex = -1;
    // pointerdown statt click: reagiert sofort, und der Knopf bekommt keinen
    // Fokus (Fokus kann auf Handys ein kurzes Scrollen/Wackeln auslösen)
    d.addEventListener('pointerdown', (e) => { e.preventDefault(); tapDie(i); });
    d.addEventListener('click', (e) => { if (e.detail === 0) tapDie(i); }); // Tastatur
    game.dieEls.push(d);
    board.appendChild(d);
  }
}

function renderGameBoard() {
  const rotate = $('game-rotate').checked;
  game.board.forEach((cell, i) => {
    const el = game.dieEls[i];
    const span = document.createElement('span');
    span.className = 'rot' + (rotate && 'MWNZ'.includes(cell.letter) ? ' u' : '');
    span.textContent = cell.letter;
    if (rotate) span.style.transform = `rotate(${cell.rotation}deg)`;
    el.replaceChildren(span);
    el.setAttribute('aria-label', `Würfel ${cell.letter}`);
  });
  drawPath(game.dieEls, $('game-path'), null);
}

function gameLetters() { return game.board ? game.board.map((c) => c.letter) : []; }

/** Prüft, ob ein Wort auf dem Brett gelegt werden kann; liefert den Weg oder null. */
function findPath(letters, word) {
  const adj = (a, b) => a !== b && Math.abs((a >> 2) - (b >> 2)) <= 1 && Math.abs((a & 3) - (b & 3)) <= 1;
  const used = new Array(16).fill(false);
  const path = [];
  const dfs = (i, k) => {
    if (letters[i] !== word[k] || used[i]) return false;
    used[i] = true; path.push(i);
    if (k === word.length - 1) return true;
    for (let j = 0; j < 16; j++) if (adj(i, j) && dfs(j, k + 1)) return true;
    used[i] = false; path.pop();
    return false;
  };
  for (let i = 0; i < 16; i++) if (dfs(i, 0)) return path;
  return null;
}

function formatTime(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Zufallsbrett würfeln mit mindestens minWords Wörtern und mindestens einem
 * Wort der Länge minLong. Bei den Vorgabewürfeln erfüllen ~14 % aller Bretter
 * "50 Wörter + ein 9er-Wort"; Neu-Würfeln dauert < 1 ms pro Brett.
 */
function rollGoodBoard(dict, minWords, minLong) {
  const dice = loadDice();
  let best = null, bestScore = -1;
  for (let i = 0; i < 3000; i++) {
    const board = rollBoard(dice);
    const sol = solve(board.map((c) => c.letter), dict);
    const longest = sol.length ? sol[0].form.length : 0; // sortiert: längste zuerst
    if (sol.length >= minWords && longest >= minLong) return { board, solutions: sol };
    const score = Math.min(1, sol.length / Math.max(1, minWords)) + Math.min(1, longest / Math.max(1, minLong));
    if (score > bestScore) { best = { board, solutions: sol }; bestScore = score; }
  }
  return best; // mit sehr ungewöhnlichen eigenen Würfeln: das beste gefundene
}

async function startGame() {
  const btns = [$('game-start'), $('game-again')];
  btns.forEach((b) => { b.disabled = true; });
  let dict;
  try {
    dict = await loadDictionary();
  } catch (err) {
    alert('Wörterbuch konnte nicht geladen werden: ' + err.message);
    return;
  } finally {
    btns.forEach((b) => { b.disabled = false; });
  }
  const rolled = rollGoodBoard(dict, +$('game-min').value, +$('game-long').value);
  game.board = rolled.board;
  game.words = [];
  game.trace = [];
  game.solutions = rolled.solutions;
  game.byForm = new Map(rolled.solutions.map((r) => [r.form, r]));
  game.running = true;
  selected = null;
  renderGameBoard();
  renderGameWords();
  $('game-word').value = '';
  $('game-msg').textContent = '';
  $('game-setup').hidden = true;
  $('game-play').hidden = false;
  $('game-result').hidden = true;
  $('game-word').disabled = false;

  const seconds = +$('game-time').value;
  clearInterval(game.timer);
  const timerEl = $('game-timer');
  timerEl.classList.remove('low');
  if (seconds > 0) {
    game.endsAt = Date.now() + seconds * 1000;
    const tick = () => {
      const left = Math.max(0, Math.ceil((game.endsAt - Date.now()) / 1000));
      timerEl.textContent = formatTime(left);
      timerEl.classList.toggle('low', left <= 15);
      if (left <= 0) { signalEnd(); endGame(); }
    };
    tick();
    game.timer = setInterval(tick, 250);
  } else {
    timerEl.textContent = '∞';
  }
  keepAwake(true);
  $('game-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* nicht unterstützt */ }
}

function signalEnd() {
  try { navigator.vibrate && navigator.vibrate([300, 150, 300]); } catch { /* egal */ }
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.35].forEach((t) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.25, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.3);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.3);
    });
  } catch { /* egal */ }
}

function tapDie(i) {
  if (!game.running) return;
  const t = game.trace;
  const last = t[t.length - 1];
  if (last === i) { t.pop(); }                         // letzten Würfel nochmal antippen = zurück
  else if (t.includes(i)) { return; }                  // schon benutzt
  else if (t.length && !(Math.abs((last >> 2) - (i >> 2)) <= 1 && Math.abs((last & 3) - (i & 3)) <= 1)) {
    $('game-msg').textContent = 'Dieser Würfel liegt nicht neben dem letzten.';
    return;
  } else { t.push(i); }
  $('game-msg').textContent = '';
  $('game-word').value = t.map((k) => game.board[k].letter).join('');
  drawPath(game.dieEls, $('game-path'), t);
}

function clearTrace() {
  game.trace = [];
  $('game-word').value = '';
  drawPath(game.dieEls, $('game-path'), null);
}

/** Würfel (und Eingabefeld) kurz rot aufleuchten lassen. */
function flashBad(path) {
  const els = (path || []).map((i) => game.dieEls[i]);
  els.forEach((el) => { el.classList.remove('bad'); void el.offsetWidth; el.classList.add('bad'); });
  const input = $('game-word');
  input.classList.remove('bad'); void input.offsetWidth; input.classList.add('bad');
  setTimeout(() => { els.forEach((el) => el.classList.remove('bad')); input.classList.remove('bad'); }, 700);
}

function addGameWord() {
  if (!game.running) return;
  const word = normalize($('game-word').value).replace(/[^A-Z]/g, '');
  const msg = $('game-msg');
  if (!word) return;
  const path = game.trace.length && game.trace.map((k) => game.board[k].letter).join('') === word
    ? game.trace.slice() : findPath(gameLetters(), word);
  if (word.length < MIN_WORD) { msg.textContent = `„${word}“ ist zu kurz (mindestens ${MIN_WORD} Buchstaben).`; flashBad(path); }
  else if (!path) { msg.textContent = `„${word}“ lässt sich auf dem Brett nicht legen.`; flashBad(null); }
  else if (game.words.includes(word)) { msg.textContent = `„${word}“ hast du schon.`; flashBad(path); }
  else if (!game.byForm.has(word)) { msg.textContent = `„${word}“ steht nicht im Wörterbuch.`; flashBad(path); }
  else {
    game.words.push(word);
    const r = game.byForm.get(word);
    msg.textContent = `„${displaySpellings(r.spellings)[0]}“ +${r.points} (${game.words.length} ${game.words.length === 1 ? 'Wort' : 'Wörter'}).`;
    renderGameWords();
  }
  clearTrace();
}

function renderGameWords() {
  const box = $('game-words');
  box.innerHTML = '';
  [...game.words].reverse().forEach((w) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.innerHTML = `${w}<span class="x" aria-hidden="true">✕</span>`;
    b.title = 'Antippen zum Entfernen';
    b.addEventListener('click', () => {
      if (!game.running) return;
      game.words = game.words.filter((x) => x !== w);
      renderGameWords();
    });
    box.appendChild(b);
  });
}

async function endGame() {
  if (!game.running) return;
  game.running = false;
  clearInterval(game.timer);
  keepAwake(false);
  clearTrace();
  $('game-word').disabled = true;
  $('game-timer').textContent = 'Zeit!';
  const byForm = game.byForm;
  const valid = game.words.filter((w) => byForm.has(w));
  const points = valid.reduce((s, w) => s + byForm.get(w).points, 0);
  const total = game.solutions.reduce((s, r) => s + r.points, 0);
  const pct = game.solutions.length ? Math.round((valid.length / game.solutions.length) * 100) : 0;
  $('game-summary').innerHTML =
    `Du hast <strong>${valid.length}</strong> gültige Wörter gefunden und <strong>${points}</strong> Punkte erreicht. ` +
    `Möglich waren ${game.solutions.length} Wörter mit ${total} Punkten (${pct} % gefunden).` +
    (game.words.length > valid.length ? (game.words.length - valid.length === 1 ? ' 1 Wort steht nicht im Wörterbuch.' : ` ${game.words.length - valid.length} Wörter stehen nicht im Wörterbuch.`) : '');

  const mine = $('game-mine');
  mine.innerHTML = '';
  if (!game.words.length) mine.innerHTML = '<p class="muted">Keine Wörter eingegeben.</p>';
  for (const w of game.words) {
    const r = byForm.get(w);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip ' + (r ? 'ok' : 'bad');
    b.innerHTML = r ? `${displaySpellings(r.spellings)[0]}<small>+${r.points}</small>` : `${w}<small>nicht im Wörterbuch</small>`;
    if (r) b.addEventListener('click', () => openDetail(r, gameContext()));
    mine.appendChild(b);
  }
  renderGameAll();
  $('game-play').hidden = false;
  $('game-setup').hidden = false;
  $('game-result').hidden = false;
  $('game-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderGameAll() {
  renderSolutionList($('game-all'), game.solutions, 'len', {
    found: new Set(game.words),
    onClick: (r) => openDetail(r, gameContext()),
  });
}

function gameContext() {
  return { letters: gameLetters(), mainCells: game.dieEls, mainSvg: $('game-path'), rerender: renderGameAll };
}

function setupDiceEditor() {
  const show = (dice) => { $('dice-text').value = dice.join('\n'); };
  show(loadDice());
  $('dice-save').addEventListener('click', () => {
    const r = parseDice($('dice-text').value);
    const msg = $('dice-msg');
    if (!r.ok) { msg.textContent = r.error; msg.className = 'error-text'; return; }
    saveDice(r.dice); show(r.dice);
    msg.textContent = 'Gespeichert. Gilt ab dem nächsten Spiel.'; msg.className = 'muted';
  });
  $('dice-reset').addEventListener('click', () => {
    show(resetDice());
    $('dice-msg').textContent = 'Vorgabe wiederhergestellt.'; $('dice-msg').className = 'muted';
  });
}

function setupGame() {
  buildGameBoard();
  setupDiceEditor();
  $('view-solve').addEventListener('click', () => setView('solve'));
  $('view-game').addEventListener('click', () => setView('game'));
  setView(localStorage.getItem('wordcube-view') || 'solve');
  $('game-start').addEventListener('click', startGame);
  $('game-again').addEventListener('click', startGame);
  $('game-stop').addEventListener('click', () => {
    if (game.running && confirm('Spiel jetzt beenden und auswerten?')) endGame();
  });
  $('game-form').addEventListener('submit', (e) => { e.preventDefault(); addGameWord(); });
  $('game-clear-word').addEventListener('click', clearTrace);
  $('game-word').addEventListener('input', () => {
    if (game.trace.length) { game.trace = []; drawPath(game.dieEls, $('game-path'), null); }
  });
  $('game-rotate').addEventListener('change', () => { if (game.board) renderGameBoard(); });
  $('game-to-solver').addEventListener('click', () => {
    resetSolver();
    gameLetters().forEach((l, i) => { cells[i].value = l; });
    saveBoard();
    setView('solve');
    setMode('manual');
    runSolve();
  });
}

/* ---------------- Start ---------------- */

function startApp() {
  $('app').hidden = false;
  buildBoard();
  buildDetailBoard();
  setupAlignDrag();
  setupGame();
  loadDictionary();

  $('mode-photo').addEventListener('click', () => setMode('photo'));
  $('mode-manual').addEventListener('click', () => setMode('manual', true));
  setMode(localStorage.getItem(MODE_KEY) || 'photo');
  $('camera-input').addEventListener('change', (e) => loadPhoto(e.target.files[0], e.target));
  $('file-input').addEventListener('change', (e) => loadPhoto(e.target.files[0], e.target));
  $('reset-quad-btn').addEventListener('click', () => { resetQuad(); drawAlign(); });
  $('recognize-btn').addEventListener('click', runRecognition);
  $('solve-btn').addEventListener('click', runSolve);
  $('clear-btn').addEventListener('click', () => { resetSolver(); cells[0].focus(); });
  $('len-filter').addEventListener('change', renderList);
  $('sort-select').addEventListener('change', renderList);
  $('search').addEventListener('input', renderList);
  document.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', closeDetail));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('detail').hidden) closeDetail(); });
  window.addEventListener('resize', () => { if (photo) drawAlign(); });
}

initAuth();
