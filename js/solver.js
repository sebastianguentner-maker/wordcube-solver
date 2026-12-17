// Wörterbuch laden und Spielfeld lösen.
// Läuft im Browser und in Node (für Tests).

/** Spielform eines Wortes: GROSS, Ä->AE, Ö->OE, Ü->UE, ß->SS. */
export function normalize(word) {
  return word
    .toUpperCase()
    .replace(/Ä/g, 'AE')
    .replace(/Ö/g, 'OE')
    .replace(/Ü/g, 'UE')
    .replace(/ß/g, 'SS')
    .replace(/ẞ/g, 'SS');
}

export const MIN_LEN = 4;

/**
 * Wörterbuch aus dem Text von data/words.txt.
 * Die Datei ist nach Spielform sortiert; mehrere Zeilen können dieselbe
 * Spielform haben (z. B. "Masse" und "Maße").
 */
export class Dictionary {
  constructor(text) {
    const lines = text.split('\n');
    this.forms = [];      // eindeutige Spielformen, sortiert
    this.spellings = [];  // je Spielform: Liste der Schreibweisen
    let last = null;
    for (const line of lines) {
      const w = line.trim();
      if (!w) continue;
      const n = normalize(w);
      if (n === last) {
        this.spellings[this.spellings.length - 1].push(w);
      } else {
        this.forms.push(n);
        this.spellings.push([w]);
        last = n;
      }
    }
    // Sicherheitshalber prüfen, dass die Reihenfolge stimmt (binäre Suche!)
    for (let i = 1; i < this.forms.length; i++) {
      if (this.forms[i - 1] >= this.forms[i]) {
        throw new Error('Wortliste ist nicht sortiert bei ' + this.forms[i]);
      }
    }
  }

  get size() { return this.forms.length; }

  /** Index des ersten Eintrags >= s. */
  lowerBound(s) {
    let lo = 0, hi = this.forms.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.forms[mid] < s) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  /** 0 = kein Wort beginnt so, 1 = Präfix, 2 = Präfix und selbst ein Wort. */
  lookup(s) {
    const i = this.lowerBound(s);
    if (i >= this.forms.length) return { status: 0, index: -1 };
    const f = this.forms[i];
    if (f === s) return { status: 2, index: i };
    if (f.startsWith(s)) return { status: 1, index: -1 };
    return { status: 0, index: -1 };
  }
}

/** Nachbarfelder (auch diagonal) für ein size x size-Raster. */
function neighbours(size) {
  const result = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const n = [];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const rr = r + dr, cc = c + dc;
          if (rr >= 0 && rr < size && cc >= 0 && cc < size) n.push(rr * size + cc);
        }
      }
      result.push(n);
    }
  }
  return result;
}

/** Punkte nach den üblichen Regeln. */
export function points(len) {
  if (len <= 4) return 1;
  if (len === 5) return 2;
  if (len === 6) return 3;
  if (len === 7) return 5;
  return 11;
}

/**
 * Alle Wörter auf dem Feld finden.
 * @param {string[]} board  16 Buchstaben (A-Z), zeilenweise
 * @returns {{form:string, spellings:string[], path:number[], points:number}[]}
 */
export function solve(board, dict, minLen = MIN_LEN) {
  const size = Math.round(Math.sqrt(board.length));
  const adj = neighbours(size);
  const letters = board.map((l) => normalize(l || ''));
  const found = new Map();
  const used = new Array(board.length).fill(false);
  const path = [];

  function dfs(cell, prefix) {
    const s = prefix + letters[cell];
    const { status, index } = dict.lookup(s);
    if (status === 0) return;
    used[cell] = true;
    path.push(cell);
    if (status === 2 && s.length >= minLen && !found.has(s)) {
      found.set(s, {
        form: s,
        spellings: dict.spellings[index],
        path: path.slice(),
        points: points(s.length),
      });
    }
    for (const n of adj[cell]) if (!used[n]) dfs(n, s);
    path.pop();
    used[cell] = false;
  }

  for (let i = 0; i < board.length; i++) if (letters[i]) dfs(i, '');
  return [...found.values()].sort(
    (a, b) => b.form.length - a.form.length || a.form.localeCompare(b.form)
  );
}

/** Für die Anzeige: bevorzugte Schreibweisen (Groß/klein-Dubletten zusammengefasst). */
export function displaySpellings(spellings) {
  const seen = new Map();
  for (const s of spellings) {
    const key = s.toLowerCase();
    // Wenn es "Haus" und "haus" gibt, nur "Haus" zeigen
    if (!seen.has(key) || /^[A-ZÄÖÜ]/.test(s)) seen.set(key, s);
  }
  return [...seen.values()];
}
