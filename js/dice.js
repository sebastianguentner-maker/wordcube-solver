// Würfelsatz für den Spielmodus.
//
// Eine offizielle deutsche Würfelbelegung ist nicht öffentlich dokumentiert.
// Die Vorgabe hier ist nach deutscher Buchstabenhäufigkeit zusammengestellt
// (viel E, N, S, R, I, A, T; je ein Q, X, J, V, P, Z; Q und U auf getrennten
// Würfeln, keine Umlaute). Eigene Würfel lassen sich in der App eintragen.

export const DEFAULT_DICE = [
  'EANSTR', 'EINRSD', 'EUNTLH', 'EAIRDG',
  'EONSTM', 'EIURLB', 'EANDHK', 'EISTCW',
  'EUANRF', 'EOSDLZ', 'EINTHP', 'EURFMV',
  'EASLCJ', 'EONDGW', 'QIATMB', 'EUKSHX',
];

const DICE_KEY = 'wordcube-dice';

export function loadDice() {
  try {
    const saved = JSON.parse(localStorage.getItem(DICE_KEY) || 'null');
    if (Array.isArray(saved) && validateDice(saved).ok) return saved;
  } catch { /* ignorieren */ }
  return DEFAULT_DICE.slice();
}

export function saveDice(dice) {
  localStorage.setItem(DICE_KEY, JSON.stringify(dice));
}

export function resetDice() {
  localStorage.removeItem(DICE_KEY);
  return DEFAULT_DICE.slice();
}

/** Text (eine Zeile pro Würfel) in Würfel umwandeln und prüfen. */
export function parseDice(text) {
  const dice = text.split('\n').map((l) => l.toUpperCase().replace(/[^A-Z]/g, '')).filter(Boolean);
  return { dice, ...validateDice(dice) };
}

export function validateDice(dice) {
  if (dice.length !== 16) return { ok: false, error: `Es müssen genau 16 Würfel sein (gerade ${dice.length}).` };
  const bad = dice.findIndex((d) => d.length !== 6 || /[^A-Z]/.test(d));
  if (bad >= 0) return { ok: false, error: `Würfel ${bad + 1} braucht genau 6 Buchstaben A–Z.` };
  return { ok: true };
}

/** Zufälliges Spielfeld: Würfel mischen, je eine Seite und Drehung auswürfeln. */
export function rollBoard(dice, random = Math.random) {
  const order = dice.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order.map((d) => ({
    letter: dice[d][Math.floor(random() * 6)],
    rotation: Math.floor(random() * 4) * 90,
  }));
}
