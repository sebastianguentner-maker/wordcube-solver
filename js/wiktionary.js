// Bedeutungen und Beispielsätze aus dem deutschen Wiktionary holen.
// Wiktionary erlaubt Abfragen direkt aus dem Browser (origin=*).

const API = 'https://de.wiktionary.org/w/api.php';
const cache = new Map();

async function fetchWikitext(title) {
  const url = `${API}?action=parse&prop=wikitext&format=json&formatversion=2&redirects=1&origin=*&page=${encodeURIComponent(title)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Wiktionary antwortet nicht (' + res.status + ')');
  const data = await res.json();
  if (data.error) return null; // Seite existiert nicht
  return { title: data.parse.title, wikitext: data.parse.wikitext };
}

/** Nur den deutschen Abschnitt einer Seite. */
export function germanSection(wikitext) {
  const re = /^==[^=].*\{\{Sprache\|([^}]+)\}\}.*==\s*$/gm;
  let m, start = -1, end = wikitext.length;
  while ((m = re.exec(wikitext))) {
    if (start >= 0) { end = m.index; break; }
    if (m[1].trim() === 'Deutsch') start = m.index;
  }
  return start >= 0 ? wikitext.slice(start, end) : '';
}

// Einige häufige Abkürzungs-Vorlagen in Klartext
const ABBR = {
  'ugs.': 'umgangssprachlich', 'übertr.': 'übertragen', 'va.': 'veraltet',
  'veraltet': 'veraltet', 'geh.': 'gehoben', 'fachspr.': 'fachsprachlich',
  'reg.': 'regional', 'scherzh.': 'scherzhaft', 'abw.': 'abwertend',
  'österr.': 'österreichisch', 'schweiz.': 'schweizerisch', 'südd.': 'süddeutsch',
  'norddt.': 'norddeutsch', 'landsch.': 'landschaftlich', 'selten': 'selten',
  'Pl.': 'Plural', 'Sg.': 'Singular', 'trans.': 'transitiv', 'intrans.': 'intransitiv',
  'refl.': 'reflexiv', 'kPl.': 'kein Plural', 'kSg.': 'kein Singular',
  'vatd.': 'veraltend', 'salopp': 'salopp', 'derb': 'derb', 'vulg.': 'vulgär',
  'Gen.': 'Genitiv', 'Dativ': 'Dativ', 'Akk.': 'Akkusativ', 'Nom.': 'Nominativ',
  'Part.': 'Partizip', 'Hilfsverb haben': 'Hilfsverb haben', 'Hilfsverb sein': 'Hilfsverb sein',
  'ZT': '', 'Ü': '', 'Ref-Duden': '', 'Ref-DWDS': '',
};

function splitParams(inner) {
  // Parameter einer Vorlage trennen (ohne in verschachtelte [[ ]] hineinzuschauen)
  const parts = [];
  let depth = 0, cur = '';
  for (let i = 0; i < inner.length; i++) {
    const two = inner.slice(i, i + 2);
    if (two === '[[' || two === '{{') { depth++; cur += two; i++; continue; }
    if (two === ']]' || two === '}}') { depth--; cur += two; i++; continue; }
    if (inner[i] === '|' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += inner[i];
  }
  parts.push(cur);
  return parts;
}

function renderTemplate(inner) {
  const parts = splitParams(inner);
  const name = parts[0].trim();
  const pos = parts.slice(1).filter((p) => !/^\s*[\w-]+\s*=/.test(p)).map((p) => p.trim());
  if (name === 'K') {
    const labels = pos.map((p) => ABBR[p] || p).filter(Boolean);
    return labels.length ? labels.join(', ') + ':' : '';
  }
  if (name in ABBR) return ABBR[name] ? ABBR[name] + (/^(ugs\.|übertr\.|va\.|geh\.|fachspr\.|reg\.|scherzh\.|abw\.|vatd\.|salopp|derb|vulg\.)$/.test(name) ? ':' : '') : '';
  if (/^(Beispiele fehlen|Bedeutungen fehlen|Ü-Tabelle|Referenzen|Wikipedia)/.test(name)) return '';
  if (name === 'QS Beispiele' || name.startsWith('QS ')) return '';
  if (/^(Polytonisch|lang|Lautschrift|IPA|Hörbeispiele|Audio)$/i.test(name)) return pos[pos.length - 1] || '';
  // Unbekannte Vorlage: letzten Positionsparameter zeigen, falls vorhanden
  return '';
}

/** Wiki-Markup grob in lesbaren Text umwandeln. */
export function cleanWikitext(s) {
  let out = s
    .replace(/<ref[^>]*\/>/g, '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<sup>[\s\S]*?<\/sup>/g, '')
    .replace(/<\/?[a-z][^>]*>/gi, '');
  // Vorlagen von innen nach außen auflösen
  for (let guard = 0; guard < 10 && /\{\{/.test(out); guard++) {
    out = out.replace(/\{\{([^{}]*)\}\}/g, (_, inner) => renderTemplate(inner));
  }
  out = out
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/\S+\s([^\]]+)\]/g, '$1')
    .replace(/'''?/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/:\s*:/g, ':')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return out;
}

/** Nummerierte Zeilen eines Abschnitts wie {{Bedeutungen}} oder {{Beispiele}}. */
export function sectionLines(section, name) {
  const re = new RegExp('^\\{\\{' + name + '\\}\\}\\s*$', 'm');
  const m = re.exec(section);
  if (!m) return [];
  const rest = section.slice(m.index + m[0].length).split('\n');
  const lines = [];
  for (const raw of rest) {
    const line = raw.trim();
    if (!line) continue;
    if (/^\{\{[^}]+\}\}\s*$/.test(line) && !/^\{\{(K|ugs\.|übertr\.)/.test(line)) break; // nächster Abschnitt
    if (/^=/.test(line)) break;
    const lm = /^:+\s*(\[[^\]]*\])?\s*(.*)$/.exec(line);
    if (!lm) continue;
    if (line.startsWith('::')) continue; // Unterpunkte (meist Zitatquellen)
    const text = cleanWikitext(lm[2]);
    if (text) lines.push({ num: (lm[1] || '').replace(/[[\]]/g, ''), text });
  }
  return lines;
}

/** Verweise von gebeugten Formen auf die Grundform ("Häuser" -> "Haus"). */
export function baseFormRefs(section) {
  const refs = new Set();
  const re = /\{\{Grundformverweis[^|}]*\|([^|}]+)/g;
  let m;
  while ((m = re.exec(section))) refs.add(m[1].replace(/#.*/, '').trim());
  return [...refs];
}

/** Wortarten-Überschriften ("Substantiv, n", "Verb", ...) */
function wordTypes(section) {
  const types = [];
  const re = /^===\s*(.*?)\s*===\s*$/gm;
  let m;
  while ((m = re.exec(section))) {
    const t = [...m[1].matchAll(/\{\{Wortart\|([^|}]+)/g)].map((x) => x[1]);
    const g = /\{\{([mfn])\}\}/.exec(m[1]);
    if (t.length) types.push(t.join(', ') + (g ? ' (' + { m: 'der', f: 'die', n: 'das' }[g[1]] + ')' : ''));
  }
  return [...new Set(types)];
}

/** Eine Seite auswerten. */
export function parseEntry(title, wikitext) {
  const de = germanSection(wikitext);
  if (!de) return null;
  return {
    title,
    types: wordTypes(de),
    meanings: sectionLines(de, 'Bedeutungen'),
    examples: sectionLines(de, 'Beispiele'),
    baseForms: baseFormRefs(de),
  };
}

/**
 * Bedeutungen für eine Liste möglicher Schreibweisen holen.
 * Ergebnis: Liste von Einträgen; gebeugte Formen werden zur Grundform aufgelöst.
 */
export async function lookupWord(spellings) {
  const key = spellings.join('|');
  if (cache.has(key)) return cache.get(key);
  const promise = (async () => {
    const tried = new Set();
    const results = [];
    const candidates = [];
    for (const s of spellings) {
      candidates.push(s);
      const cap = s[0].toUpperCase() + s.slice(1);
      const low = s[0].toLowerCase() + s.slice(1);
      candidates.push(cap, low);
    }
    for (const title of candidates) {
      if (tried.has(title)) continue;
      tried.add(title);
      const page = await fetchWikitext(title);
      if (!page) continue;
      tried.add(page.title);
      const entry = parseEntry(page.title, page.wikitext);
      if (!entry) continue;
      entry.inflectedFrom = null;
      if (entry.meanings.length) results.push(entry);
      // Gebeugte Form: Grundform nachladen
      for (const base of entry.baseForms.slice(0, 3)) {
        if (tried.has(base)) continue;
        tried.add(base);
        const bp = await fetchWikitext(base);
        if (!bp) continue;
        const be = parseEntry(bp.title, bp.wikitext);
        if (be && be.meanings.length) {
          be.inflectedFrom = page.title;
          results.push(be);
        }
      }
    }
    return results;
  })();
  cache.set(key, promise);
  promise.catch(() => cache.delete(key));
  return promise;
}

export function externalLinks(word) {
  const w = encodeURIComponent(word);
  return [
    { label: 'Wiktionary', url: `https://de.wiktionary.org/wiki/${w}` },
    { label: 'Duden', url: `https://www.duden.de/suchen/dudenonline/${w}` },
    { label: 'DWDS', url: `https://www.dwds.de/wb/${w}` },
  ];
}
