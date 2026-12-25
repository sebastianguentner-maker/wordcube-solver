// Buchstabenerkennung: Foto entzerren, in 16 Felder teilen, jeden Würfel
// einzeln mit Tesseract lesen (in vier Drehungen, die sicherste gewinnt).

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const WARP = 512; // Seitenlänge des entzerrten Rasters in Pixeln

/** Homographie, die das Einheitsquadrat auf das Viereck quad abbildet. */
export function squareToQuad(q) {
  const [p0, p1, p2, p3] = q; // oben links, oben rechts, unten rechts, unten links
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  let a13 = 0, a23 = 0;
  if (dx3 !== 0 || dy3 !== 0) {
    const den = dx1 * dy2 - dx2 * dy1;
    a13 = (dx3 * dy2 - dx2 * dy3) / den;
    a23 = (dx1 * dy3 - dx3 * dy1) / den;
  }
  const a11 = p1.x - p0.x + a13 * p1.x, a21 = p3.x - p0.x + a23 * p3.x, a31 = p0.x;
  const a12 = p1.y - p0.y + a13 * p1.y, a22 = p3.y - p0.y + a23 * p3.y, a32 = p0.y;
  return (u, v) => {
    const w = a13 * u + a23 * v + 1;
    return { x: (a11 * u + a21 * v + a31) / w, y: (a12 * u + a22 * v + a32) / w };
  };
}

/**
 * Bildausschnitt innerhalb des Vierecks gerade ziehen (Graustufen).
 * Es wird ringsum ein Rand (pad, Anteil der Feldgröße) mitgenommen, damit
 * Buchstaben auch dann vollständig sind, wenn die Ecken nicht genau sitzen.
 */
export function warpGray(imageData, quad, boardSize = WARP, pad = 0.15) {
  const map = squareToQuad(quad);
  const { width: W, height: H, data } = imageData;
  const offset = Math.round(boardSize * pad);
  const size = boardSize + 2 * offset;
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const p = map((x - offset + 0.5) / boardSize, (y - offset + 0.5) / boardSize);
      const sx = Math.min(W - 2, Math.max(0, p.x - 0.5));
      const sy = Math.min(H - 2, Math.max(0, p.y - 0.5));
      const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
      const g = (xx, yy) => {
        const i = (yy * W + xx) * 4;
        return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      };
      out[y * size + x] =
        g(x0, y0) * (1 - fx) * (1 - fy) + g(x0 + 1, y0) * fx * (1 - fy) +
        g(x0, y0 + 1) * (1 - fx) * fy + g(x0 + 1, y0 + 1) * fx * fy;
    }
  }
  return { gray: out, size, offset, boardSize };
}

function otsu(values) {
  const hist = new Array(256).fill(0);
  for (const v of values) hist[Math.max(0, Math.min(255, v | 0))]++;
  const total = values.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; thr = t; }
  }
  return thr;
}

/**
 * Ein Feld aufbereiten: Schwellwert, Buchstabe als größte zusammenhängende
 * Fläche in der Mitte finden, sauber schwarz auf weiß zeichnen.
 * Gibt null zurück, wenn nichts Brauchbares gefunden wurde.
 */
export function extractLetter(warped, row, col, grid = 4) {
  const { gray, size, offset, boardSize } = warped;
  const cell = boardSize / grid;
  // Fenster etwas größer als das Feld, damit nichts abgeschnitten wird
  const half = cell * 0.62;
  const cxCell = offset + (col + 0.5) * cell, cyCell = offset + (row + 0.5) * cell;
  const x0 = Math.max(0, Math.round(cxCell - half)), y0 = Math.max(0, Math.round(cyCell - half));
  const n = Math.min(Math.round(2 * half), size - x0, size - y0);
  const vals = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) vals[y * n + x] = gray[(y0 + y) * size + x0 + x];

  // Kontrast strecken, dann Otsu
  let lo = 255, hi = 0;
  for (const v of vals) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (hi - lo < 25) return null; // leeres / einfarbiges Feld
  const norm = vals.map((v) => ((v - lo) / (hi - lo)) * 255);
  const thr = otsu(norm);
  const ink = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) ink[i] = norm[i] < thr ? 1 : 0;

  // Polarität: Die Würfelfläche ist der größte Teil des Feldes, der Buchstabe
  // die kleinere Fläche. Ist "dunkel" in der Mehrheit, ist der Würfel dunkel.
  // Gezählt wird nur im Bereich der Würfelfläche (80 % des Feldes um die Mitte).
  let dark = 0, total = 0;
  const r = cell * 0.4;
  const ax = Math.max(0, Math.round(cxCell - x0 - r)), bx = Math.min(n, Math.round(cxCell - x0 + r));
  const ay = Math.max(0, Math.round(cyCell - y0 - r)), by = Math.min(n, Math.round(cyCell - y0 + r));
  for (let y = ay; y < by; y++) for (let x = ax; x < bx; x++) { dark += ink[y * n + x]; total++; }
  const inverted = dark / total > 0.5;
  if (inverted) for (let i = 0; i < ink.length; i++) ink[i] ^= 1;

  // Zusammenhängende Flächen; die nicht den Rand berühren und nahe der Mitte liegen
  const label = new Int32Array(n * n).fill(-1);
  const comps = [];
  const stack = [];
  for (let start = 0; start < n * n; start++) {
    if (!ink[start] || label[start] >= 0) continue;
    const id = comps.length;
    const c = { id, area: 0, minX: n, minY: n, maxX: 0, maxY: 0, border: false, sx: 0, sy: 0 };
    label[start] = id; stack.push(start);
    while (stack.length) {
      const p = stack.pop();
      const x = p % n, y = (p / n) | 0;
      c.area++; c.sx += x; c.sy += y;
      if (x < c.minX) c.minX = x; if (x > c.maxX) c.maxX = x;
      if (y < c.minY) c.minY = y; if (y > c.maxY) c.maxY = y;
      if (x === 0 || y === 0 || x === n - 1 || y === n - 1) c.border = true;
      const nb = [p - 1, p + 1, p - n, p + n];
      if (x === 0) nb[0] = -1; if (x === n - 1) nb[1] = -1;
      for (const q of nb) if (q >= 0 && q < n * n && ink[q] && label[q] < 0) { label[q] = id; stack.push(q); }
    }
    comps.push(c);
  }
  const centreX = cxCell - x0, centreY = cyCell - y0;
  const candidates = comps.filter((c) => {
    if (c.area < cell * cell * 0.01) return false;
    const cx = c.sx / c.area, cy = c.sy / c.area;
    const nearCentre = Math.abs(cx - centreX) < cell * 0.3 && Math.abs(cy - centreY) < cell * 0.3;
    const h = c.maxY - c.minY + 1, w = c.maxX - c.minX + 1;
    // Große Flächen (Zwischenräume, Würfelkanten) ausschließen
    return nearCentre && h < cell * 0.9 && w < cell * 0.9 && !(c.border && (h > cell * 0.6 || w > cell * 0.6));
  });
  if (!candidates.length) return null;
  candidates.sort((p, q) => q.area - p.area);
  const main = candidates[0];
  // Kleine Teile (z. B. Unterstriche bei M/W) ignorieren
  const keep = new Set([main.id]);
  // Unterstrich suchen: schmaler Balken neben dem Buchstaben verrät, wo "unten" ist
  let downTurns = null;
  const mw = main.maxX - main.minX + 1, mh = main.maxY - main.minY + 1;
  for (const c of comps) {
    if (c === main || c.border || c.area < main.area * 0.03 || c.area > main.area * 0.6) continue;
    const w = c.maxX - c.minX + 1, h = c.maxY - c.minY + 1;
    const cx = c.sx / c.area, cy = c.sy / c.area;
    const horizontal = w >= mw * 0.4 && h <= w * 0.35;
    const vertical = h >= mh * 0.4 && w <= h * 0.35;
    const gap = Math.max(mw, mh) * 0.5;
    if (horizontal && cx > main.minX && cx < main.maxX) {
      if (cy > main.maxY && cy - main.maxY < gap) downTurns = 0;
      else if (cy < main.minY && main.minY - cy < gap) downTurns = 2;
    } else if (vertical && cy > main.minY && cy < main.maxY) {
      if (cx > main.maxX && cx - main.maxX < gap) downTurns = 1;
      else if (cx < main.minX && main.minX - cx < gap) downTurns = 3;
    }
  }

  const w = main.maxX - main.minX + 1, h = main.maxY - main.minY + 1;
  const side = Math.max(w, h);
  const out = 64;
  const scale = (out * 0.62) / side;
  const canvas = makeCanvas(out, out);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(out, out);
  const offX = (out - w * scale) / 2, offY = (out - h * scale) / 2;
  for (let y = 0; y < out; y++) {
    for (let x = 0; x < out; x++) {
      const sx = Math.floor((x - offX) / scale) + main.minX;
      const sy = Math.floor((y - offY) / scale) + main.minY;
      let v = 255;
      if (sx >= main.minX && sx <= main.maxX && sy >= main.minY && sy <= main.maxY) {
        const l = label[sy * n + sx];
        if (keep.has(l)) v = 0;
      }
      const i = (y * out + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  canvas.downTurns = downTurns;
  return canvas;
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function rotated(canvas, quarterTurns) {
  const s = canvas.width;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d');
  ctx.translate(s / 2, s / 2);
  ctx.rotate((quarterTurns * Math.PI) / 2);
  ctx.drawImage(canvas, -s / 2, -s / 2);
  return c;
}

let workerPromise = null;

/** Tesseract einmalig starten (alle Dateien liegen lokal unter vendor/). */
export function getWorker(onProgress) {
  if (!workerPromise) {
    const base = new URL('../vendor/tesseract/', import.meta.url).href;
    workerPromise = (async () => {
      const worker = await window.Tesseract.createWorker('eng', 1, {
        workerPath: base + 'worker.min.js',
        corePath: base + 'core/',
        langPath: base + 'lang',
        logger: (m) => onProgress && onProgress(m),
      });
      await worker.setParameters({
        tessedit_pageseg_mode: '10', // ein einzelnes Zeichen
        tessedit_char_whitelist: LETTERS,
      });
      return worker;
    })();
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

async function readCanvas(worker, canvas) {
  const { data } = await worker.recognize(canvas);
  const text = (data.text || '').replace(/[^A-Z]/g, '');
  return { letter: text.slice(0, 1), confidence: text.length === 1 ? data.confidence : data.confidence * 0.5 };
}

/**
 * Alle 16 Felder lesen. Zuerst Mustervergleich; ist der unsicher, entscheidet
 * Tesseract mit.
 * @returns {Promise<{letter:string, confidence:number}[]>}
 */
export async function recognizeBoard(imageData, quad, onProgress, grid = 4) {
  const warped = warpGray(imageData, quad);
  const result = [];
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const raw = extractLetter(warped, r, c, grid);
      let best = { letter: '', confidence: 0 };
      if (raw) {
        const letterCanvas = raw instanceof HTMLCanvasElement ? raw : toCanvas(raw);
        letterCanvas.downTurns = raw.downTurns;
        const cands = matchLetter(letterCanvas);
        const top = cands[0], second = cands[1] || { score: 0 };
        const margin = top.score - second.score;
        // Ähnlichkeit grob in eine Sicherheit 0..100 übersetzen
        let confidence = Math.max(0, Math.min(100, (top.score - 0.35) * 150 + margin * 300));
        let letter = top.letter;
        // D und O werden leicht verwechselt: D hat eine gerade Außenkante, O nicht.
        // (Kalibriert an 7 Schriften mit/ohne Unschärfe: D >= 0,91, O <= 0,83)
        const top5 = cands.slice(0, 5).map((x) => x.letter);
        if ((letter === 'O' || letter === 'D') && top5.includes('D') && top5.includes('O')) {
          const straight = straightSide(letterCanvas);
          const decided = straight >= 0.88 ? 'D' : 'O';
          if (decided !== letter) { letter = decided; }
          // Grenzbereich: gelb markieren, damit man kurz hinschaut
          confidence = straight > 0.84 && straight < 0.92 ? Math.min(confidence, 60) : Math.max(confidence, 75);
        }
        if (confidence < 70 && letter !== 'D' && letter !== 'O') {
          // Zweite Meinung von Tesseract
          try {
            const worker = await getWorker();
            let tBest = { letter: '', confidence: 0 };
            const turns = raw.downTurns != null ? [raw.downTurns] : [0, 1, 2, 3];
            for (const turn of turns) {
              const res = await readCanvas(worker, turn ? rotated(letterCanvas, turn) : letterCanvas);
              if (res.letter && res.confidence > tBest.confidence) tBest = res;
            }
            const shortlist = cands.slice(0, 3).map((x) => x.letter);
            if (tBest.letter && shortlist.includes(tBest.letter) && tBest.confidence > 50) {
              letter = tBest.letter;
              confidence = Math.max(confidence, 75);
            }
          } catch (err) {
            console.warn('Tesseract nicht verfügbar:', err);
          }
        }
        best = { letter, confidence, alternatives: cands.slice(1, 4).map((x) => x.letter) };
      }
      result.push(best);
      onProgress && onProgress(result.length / (grid * grid));
    }
  }
  return result;
}

function toCanvas(off) {
  const c = document.createElement('canvas');
  c.width = off.width; c.height = off.height;
  c.getContext('2d').drawImage(off, 0, 0);
  return c;
}

/* ---------- Mustervergleich (ergänzt Tesseract) ---------- */

const FEAT = 20; // Merkmalsraster FEAT x FEAT
const TEMPLATE_FONTS = [
  'Arial', 'Helvetica', 'Roboto', 'Verdana', 'Futura', 'Avenir', 'Segoe UI',
  'DejaVu Sans', 'Liberation Sans', 'sans-serif',
];

/** Merkmalsvektor: Buchstabe auf FEAT x FEAT skaliert (Seitenverhältnis bleibt), Graustufen 0..1. */
function features(srcCanvas, angleRad = 0) {
  const S = 96;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, S, S);
  ctx.translate(S / 2, S / 2); ctx.rotate(angleRad);
  const k = S / Math.max(srcCanvas.width, srcCanvas.height) * 0.9;
  ctx.drawImage(srcCanvas, -srcCanvas.width * k / 2, -srcCanvas.height * k / 2, srcCanvas.width * k, srcCanvas.height * k);
  const d = ctx.getImageData(0, 0, S, S).data;
  let minX = S, minY = S, maxX = -1, maxY = -1;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    if (d[(y * S + x) * 4] < 128) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  if (maxX < 0) return null;
  const w = maxX - minX + 1, h = maxY - minY + 1;
  const side = Math.max(w, h);
  const out = new Float32Array(FEAT * FEAT);
  const cnt = new Float32Array(FEAT * FEAT);
  const ox = (side - w) / 2, oy = (side - h) / 2;
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const fx = Math.min(FEAT - 1, Math.floor(((x - minX + ox) / side) * FEAT));
    const fy = Math.min(FEAT - 1, Math.floor(((y - minY + oy) / side) * FEAT));
    out[fy * FEAT + fx] += d[(y * S + x) * 4] < 128 ? 1 : 0;
    cnt[fy * FEAT + fx] += 1;
  }
  for (let i = 0; i < out.length; i++) out[i] = cnt[i] ? out[i] / cnt[i] : 0;
  // Mittelwertfrei und normiert -> Skalarprodukt = Korrelation
  let mean = 0; for (const v of out) mean += v; mean /= out.length;
  let norm = 0; for (let i = 0; i < out.length; i++) { out[i] -= mean; norm += out[i] * out[i]; }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  // Gerade Kanten: Wie viel jeder Seite des Rahmens ist mit Tinte belegt?
  // (D hat links eine durchgehende Kante, O nirgends - hilft bei D/O, B/8-ähnlichen Fällen)
  const band = (len) => Math.max(1, Math.round(len * 0.1));
  const ink = (x, y) => d[(y * S + x) * 4] < 128;
  const cover = (fixedFrom, fixedTo, along0, along1, vertical) => {
    let hit = 0;
    for (let a = along0; a <= along1; a++) {
      let any = false;
      for (let f = fixedFrom; f <= fixedTo && !any; f++) any = vertical ? ink(f, a) : ink(a, f);
      if (any) hit++;
    }
    return hit / (along1 - along0 + 1);
  };
  const bx = band(w), by = band(h);
  const sides = [
    cover(minY, minY + by - 1, minX, maxX, false), // oben
    cover(maxX - bx + 1, maxX, minY, maxY, true),  // rechts
    cover(maxY - by + 1, maxY, minX, maxX, false), // unten
    cover(minX, minX + bx - 1, minY, maxY, true),  // links
  ];
  return { vec: out, aspect: w / h, sides };
}

let templates = null;
function getTemplates() {
  if (templates) return templates;
  templates = [];
  const S = 120;
  const seen = new Set();
  for (const font of TEMPLATE_FONTS) {
    for (const weight of ['bold', 'normal']) {
      for (const L of LETTERS) {
        const c = document.createElement('canvas');
        c.width = c.height = S;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, S, S);
        ctx.fillStyle = '#000';
        ctx.font = `${weight} 80px "${font}", sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(L, S / 2, S / 2);
        const f = features(c);
        if (!f) continue;
        // Gleiche Schrift doppelt (nicht installiert -> Ersatzschrift) überspringen
        const key = L + Array.from(f.vec.slice(0, 60), (v) => v.toFixed(2)).join();
        if (seen.has(key)) continue;
        seen.add(key);
        templates.push({ letter: L, ...f });
        // M, W, N, Z tragen oft einen Unterstrich. Auf unscharfen Fotos
        // verschmilzt er mit dem Buchstaben - dafür eigene Muster.
        if ('MWNZ'.includes(L)) {
          const m = ctx.measureText(L);
          const left = S / 2 - m.actualBoundingBoxLeft, right = S / 2 + m.actualBoundingBoxRight;
          const bottom = S / 2 + m.actualBoundingBoxDescent;
          ctx.fillRect(left, bottom, right - left, 7);
          const fu = features(c);
          if (fu) templates.push({ letter: L, ...fu });
        }
      }
    }
  }
  return templates;
}

/**
 * Buchstaben per Mustervergleich bestimmen.
 * Liefert die besten Kandidaten mit Ähnlichkeit (0..1) und Drehung.
 */
export function matchLetter(letterCanvas) {
  const tpl = getTemplates();
  const turns = letterCanvas.downTurns != null ? [letterCanvas.downTurns] : [0, 1, 2, 3];
  const best = new Map(); // Buchstabe -> beste Ähnlichkeit
  for (const t of turns) {
    for (const deg of [-14, -7, 0, 7, 14]) {
      const f = features(letterCanvas, (t * 90 + deg) * Math.PI / 180);
      if (!f) continue;
      for (const T of tpl) {
        let dot = 0;
        for (let i = 0; i < f.vec.length; i++) dot += f.vec[i] * T.vec[i];
        const aspectPenalty = Math.abs(Math.log(f.aspect / T.aspect)) * 0.25;
        let sidePenalty = 0;
        for (let k = 0; k < 4; k++) sidePenalty += Math.abs(f.sides[k] - T.sides[k]);
        const score = dot - aspectPenalty - sidePenalty * 0.08;
        if (!best.has(T.letter) || best.get(T.letter).score < score) best.set(T.letter, { letter: T.letter, score, turn: t });
      }
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}

/**
 * Wie "gerade" ist die geradeste Außenkante des Buchstabens? (0..1)
 * Für jede Seite wird das Randprofil (z. B. linkester Tintenpunkt pro Zeile)
 * per Gerade angenähert; gezählt wird, wie viele Zeilen nah an der Geraden
 * liegen. D hat eine gerade Seite (~1), O nicht (~0,3-0,5). Funktioniert auch
 * bei leicht schief liegenden Würfeln, weil die Gerade schräg sein darf.
 */
export function straightSide(canvas) {
  const W = canvas.width, H = canvas.height;
  const d = canvas.getContext('2d').getImageData(0, 0, W, H).data;
  const ink = (x, y) => d[(y * W + x) * 4] < 128;
  let minX = W, minY = H, maxX = -1, maxY = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ink(x, y)) {
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  if (maxX < 0) return 0;
  const profiles = [[], [], [], []]; // links, rechts, oben, unten
  for (let y = minY; y <= maxY; y++) {
    let l = -1, r = -1;
    for (let x = minX; x <= maxX; x++) if (ink(x, y)) { if (l < 0) l = x; r = x; }
    if (l >= 0) { profiles[0].push([y, l]); profiles[1].push([y, r]); }
  }
  for (let x = minX; x <= maxX; x++) {
    let t = -1, b = -1;
    for (let y = minY; y <= maxY; y++) if (ink(x, y)) { if (t < 0) t = y; b = y; }
    if (t >= 0) { profiles[2].push([x, t]); profiles[3].push([x, b]); }
  }
  const extent = Math.max(maxX - minX, maxY - minY) + 1;
  const tol = Math.max(1.5, extent * 0.05);
  let best = 0;
  for (const prof of profiles) {
    const cut = Math.floor(prof.length * 0.08);
    const pts = prof.slice(cut, prof.length - cut);
    if (pts.length < 5) continue;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const [a, v] of pts) { sx += a; sy += v; sxx += a * a; sxy += a * v; }
    const n = pts.length, den = n * sxx - sx * sx;
    const k = den ? (n * sxy - sx * sy) / den : 0, m = (sy - k * sx) / n;
    // Robuster: zweiter Durchgang nur mit den Punkten nahe der ersten Geraden
    const near = pts.filter(([a, v]) => Math.abs(v - (k * a + m)) <= tol * 2);
    let k2 = k, m2 = m;
    if (near.length >= 5) {
      let ax = 0, ay = 0, axx = 0, axy = 0;
      for (const [a, v] of near) { ax += a; ay += v; axx += a * a; axy += a * v; }
      const nn = near.length, dd = nn * axx - ax * ax;
      k2 = dd ? (nn * axy - ax * ay) / dd : 0; m2 = (ay - k2 * ax) / nn;
    }
    const frac = pts.filter(([a, v]) => Math.abs(v - (k2 * a + m2)) <= tol).length / n;
    if (frac > best) best = frac;
  }
  return best;
}
