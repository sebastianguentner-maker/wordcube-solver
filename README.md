# WordCube Solver

Private Web-App für Buchstabenwürfel-Spiele (4x4-Raster, deutsch):
Foto vom Spielfeld machen → Buchstaben werden erkannt → alle gültigen
deutschen Wörter ab 4 Buchstaben anzeigen → Wort antippen zeigt den Weg
auf dem Feld sowie Bedeutung und Beispielsätze (aus Wiktionary).

## Benutzung
1. Seite öffnen, Passwort eingeben (wird auf dem Gerät gemerkt).
2. **Foto aufnehmen** oder **Bild auswählen**.
3. Die vier orangen Punkte auf die äußeren Ecken der 16 Würfel ziehen.
4. **Buchstaben erkennen** – gelbe Felder prüfen und ggf. antippen und korrigieren.
5. **Lösen** – Wort antippen für Weg, Bedeutung und Beispiele.

Ohne Foto geht es auch: Buchstaben einfach von Hand ins Raster tippen.

**Spielen:** Im Bereich „Spielen“ wird ein Zufallsbrett gewürfelt, die Zeit läuft
(1–5 Minuten oder ohne Zeit). Wörter eintippen oder Würfel nacheinander antippen.
Am Ende gibt es die Auswertung mit allen möglichen Wörtern. Unter „Würfel einstellen“
lassen sich die 16 Würfel des eigenen Spiels eintragen.

## Regeln
- Wörter ab 4 Buchstaben, Nachbarn auch diagonal, jeder Würfel höchstens einmal.
- Alle Beugungsformen zählen (ging, gegangen, Häuser, Hauses …).
- Umlaute werden als AE/OE/UE gespielt, ß als SS. Q und U sind einzelne Würfel.
- Eigennamen und Abkürzungen sind ausgeschlossen.
- Punkte: 4 Buchst. = 1, 5 = 2, 6 = 3, 7 = 5, 8+ = 11.

## Lokal starten
```bash
npm start   # http://localhost:8000
```

## Passwort ändern
```bash
node tools/set-password.mjs "neuesPasswort"
```
Der Schutz ist bewusst einfach (Prüfung im Browser) und hält nur zufällige Besucher ab.

## Wortliste neu bauen
```bash
apt-get install hunspell hunspell-tools
python3 tools/build_wordlist.py
```
Quellen: [drunkbit/wortschatz](https://github.com/drunkbit/wortschatz) (MIT),
Hunspell de_DE / igerman98 (GPL), [gambolputty/german-nouns](https://github.com/gambolputty/german-nouns)
(Wiktionary, CC BY-SA). Bedeutungen: [Wiktionary](https://de.wiktionary.org) (CC BY-SA).
Texterkennung: [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache 2.0).

## Tests
```bash
npm test
```
