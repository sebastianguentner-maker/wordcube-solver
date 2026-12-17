import { PASSWORD_HASH } from './config.js';
import { Dictionary, solve, displaySpellings, normalize } from './solver.js';
import { recognizeBoard, getWorker, squareToQuad } from './ocr.js';
import { lookupWord, externalLinks } from './wiktionary.js';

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
  let list = solutions.filter((r) => (!len || r.form.length === len) && (!q || r.form.includes(q)));
  if (sort === 'alpha') list = [...list].sort((a, b) => a.form.localeCompare(b.form));

  const container = $('results');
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
      h.textContent = `${title} (${items.length}, je ${items[0].points} ${items[0].points === 1 ? 'Punkt' : 'Punkte'})`;
      container.appendChild(h);
    }
    const chips = document.createElement('div');
    chips.className = 'chips';
    for (const r of items) {
      const b = document.createElement('button');
      b.className = 'chip' + (selected === r ? ' active' : '');
      b.textContent = displaySpellings(r.spellings).join(' / ');
      b.addEventListener('click', () => openDetail(r));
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

async function openDetail(r) {
  selected = r;
  renderList();
  const names = displaySpellings(r.spellings);
  $('detail-title').textContent = names.join(' / ');
  $('detail-sub').textContent = `${r.form.length} Buchstaben · ${r.points} ${r.points === 1 ? 'Punkt' : 'Punkte'} · gespielt als ${r.form}`;
  boardLetters().forEach((l, i) => { detailCells[i].textContent = l; });
  $('detail').hidden = false;
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => drawPath(detailCells, $('detail-path'), r.path));
  drawPath(cells, $('board-path'), r.path);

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

async function loadPhoto(file) {
  if (!file) return;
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

/* ---------------- Start ---------------- */

function startApp() {
  $('app').hidden = false;
  buildBoard();
  buildDetailBoard();
  setupAlignDrag();
  loadDictionary();

  $('mode-photo').addEventListener('click', () => setMode('photo'));
  $('mode-manual').addEventListener('click', () => setMode('manual', true));
  setMode(localStorage.getItem(MODE_KEY) || 'photo');
  $('camera-input').addEventListener('change', (e) => loadPhoto(e.target.files[0]));
  $('file-input').addEventListener('change', (e) => loadPhoto(e.target.files[0]));
  $('reset-quad-btn').addEventListener('click', () => { resetQuad(); drawAlign(); });
  $('recognize-btn').addEventListener('click', runRecognition);
  $('solve-btn').addEventListener('click', runSolve);
  $('clear-btn').addEventListener('click', () => {
    cells.forEach((c) => { c.value = ''; c.classList.remove('unsure'); });
    saveBoard(); clearHighlight();
    $('results-card').hidden = true;
    cells[0].focus();
  });
  $('len-filter').addEventListener('change', renderList);
  $('sort-select').addEventListener('change', renderList);
  $('search').addEventListener('input', renderList);
  document.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', closeDetail));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('detail').hidden) closeDetail(); });
  window.addEventListener('resize', () => { if (photo) drawAlign(); });
}

initAuth();
