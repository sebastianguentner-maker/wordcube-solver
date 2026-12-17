#!/usr/bin/env python3
"""Baut data/words.txt, die Wortliste der App.

Quellen (werden nach tools/.cache heruntergeladen):
  1. drunkbit/wortschatz  (MIT)  - ~590.000 Wortformen inkl. Beugungen
  2. Hunspell de_DE (igerman98, GPL) via npm-Paket dictionary-de,
     mit `unmunch` zu allen Formen erweitert und mit `hunspell` geprüft
  3. gambolputty/german-nouns (Wiktionary, CC BY-SA) - alle Deklinationsformen
     der Substantive; liefert außerdem die Liste der Eigennamen
     (Vornamen, Nachnamen, Orte, ...), die herausgefiltert werden.

Benötigt: curl, npm, unmunch und hunspell (apt-get install hunspell hunspell-tools).

Ausgabe: eine Zeile pro Wort in Originalschreibweise (mit Umlauten),
sortiert nach der Spielform (GROSS, Ä->AE, Ö->OE, Ü->UE, ß->SS).
Nur Wörter, deren Spielform 4 bis 16 Buchstaben hat.
"""
import csv, os, re, subprocess, sys, tarfile, glob

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "tools", ".cache")
OUT = os.path.join(ROOT, "data", "words.txt")
os.makedirs(CACHE, exist_ok=True)
ENV = dict(os.environ, LANG="C.UTF-8", LC_ALL="C.UTF-8")

WORTSCHATZ = "https://raw.githubusercontent.com/drunkbit/wortschatz/main/wortliste/original/_alle.txt"
NOUNS = "https://raw.githubusercontent.com/gambolputty/german-nouns/main/german_nouns/nouns.csv"
NAME_POS = {"Toponym", "Vorname", "Nachname", "Eigenname", "Straßenname", "Abkürzung"}
WORD_RE = re.compile(r"^[A-Za-zÄÖÜäöüß]+$")


def fetch(url, name):
    path = os.path.join(CACHE, name)
    if not os.path.exists(path):
        print("lade", url, file=sys.stderr)
        subprocess.run(["curl", "-sfL", "-o", path, url], check=True)
    return path


def norm(w):
    w = w.upper().replace("Ä", "AE").replace("Ö", "OE").replace("Ü", "UE").replace("ß", "SS")
    return w


def hunspell_ok(words, dic):
    """Gibt die Wörter zurück, die hunspell als korrekt akzeptiert."""
    p = subprocess.run(["hunspell", "-d", dic, "-i", "utf-8", "-G"], input="\n".join(words),
                       capture_output=True, text=True, env=ENV, check=True)
    return set(p.stdout.split())


def hunspell_forms():
    d = os.path.join(CACHE, "dictionary-de")
    if not os.path.exists(os.path.join(d, "de.dic")):
        os.makedirs(d, exist_ok=True)
        subprocess.run(["npm", "pack", "dictionary-de@3", "--silent", "--pack-destination", d], check=True)
        tgz = glob.glob(os.path.join(d, "dictionary-de-*.tgz"))[0]
        with tarfile.open(tgz) as t:
            for m in ("package/index.dic", "package/index.aff"):
                t.extract(m, d, filter="data")
        os.rename(os.path.join(d, "package/index.dic"), os.path.join(d, "de.dic"))
        os.rename(os.path.join(d, "package/index.aff"), os.path.join(d, "de.aff"))
    dic = os.path.join(d, "de")
    raw = subprocess.run(["unmunch", dic + ".dic", dic + ".aff"], capture_output=True, env=ENV).stdout
    cand = {w for w in raw.decode("utf-8", "ignore").split() if WORD_RE.match(w)}
    ok = hunspell_ok(sorted(cand), dic)
    # Kleingeschriebene Substantive prüfen wir noch einmal großgeschrieben
    rest = [w[0].upper() + w[1:] for w in cand - ok if w[0].islower()]
    ok |= hunspell_ok(rest, dic)
    return ok


def noun_data():
    common, names = set(), set()
    with open(fetch(NOUNS, "nouns.csv"), encoding="utf-8") as f:
        for row in csv.DictReader(f):
            pos = set(row["pos"].split(","))
            forms = {v for k, v in row.items() if k not in ("lemma", "pos") and not k.startswith("genus") and v}
            forms.add(row["lemma"])
            forms = {w for w in forms if WORD_RE.match(w)}
            (names if pos & NAME_POS else common).update(forms)
    return common, names


def main():
    words = set()
    with open(fetch(WORTSCHATZ, "wortschatz.txt"), encoding="utf-8") as f:
        ws = {l.strip() for l in f if WORD_RE.match(l.strip())}
    print("wortschatz:", len(ws), file=sys.stderr)
    hs = hunspell_forms()
    print("hunspell:", len(hs), file=sys.stderr)
    common, names = noun_data()
    print("wiktionary-substantive:", len(common), "eigennamen:", len(names), file=sys.stderr)
    words = ws | hs | common

    # Eigennamen raus (über die Spielform, damit auch kleingeschriebene
    # Dubletten wie "berlin" verschwinden) - außer dieselbe Spielform ist auch
    # ein normales Substantiv (z. B. "Rose") oder laut Hunspell kleingeschrieben
    # ein Wort.
    keep = {norm(w) for w in common} | {norm(w) for w in hs if w[0].islower()}
    name_norms = {norm(w) for w in names} - keep
    before = len(words)
    words = {w for w in words if norm(w) not in name_norms}
    removed = before - len(words)
    # Abkürzungen in Großbuchstaben (ABC, ZDF, ...) raus
    # Abkürzungen mit Großbuchstaben im Wort (UStG, eBay, ...) raus
    words = {w for w in words if not any(ch.isupper() for ch in w[1:])}
    print("eigennamen entfernt:", removed, file=sys.stderr)

    # Pro Spielform die Schreibweisen sammeln; Groß/klein-Dubletten zusammenfassen
    by_norm = {}
    for w in words:
        n = norm(w)
        if 4 <= len(n) <= 16 and n.isascii() and n.isalpha():
            by_norm.setdefault(n, set()).add(w)
    lines = []
    for n in sorted(by_norm):
        spellings = by_norm[n]
        # Bevorzugt großgeschriebene Variante (Substantiv), aber beide behalten,
        # wenn sie sich wirklich unterscheiden (z. B. "Weg" / "weg").
        for s in sorted(spellings, key=lambda s: (s.lower(), s)):
            lines.append(s)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print("spielformen:", len(by_norm), "zeilen:", len(lines), "->", OUT, file=sys.stderr)


if __name__ == "__main__":
    main()
