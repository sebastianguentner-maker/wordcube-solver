# WordCube Solver – Arbeitsstand für Claude

Private Web-App (statisch, kein Build-Schritt), gedacht für GitHub Pages.
Nutzer spricht Deutsch; UI-Texte und Kommentare auf Deutsch.

## Aufbau
- `index.html`, `css/style.css` – Oberfläche (mobil zuerst)
- `js/app.js` – Ablauf: Passwort, Foto, Ausrichten (4 Ecken ziehen), Raster, Lösungen, Details
- `js/ocr.js` – Entzerren (Homographie), Feld zerlegen, Buchstabe als größte Fläche extrahieren,
  Unterstrich-Erkennung (M/W, N/Z), **Mustervergleich** gegen gerenderte Schriften (primär),
  Tesseract.js als zweite Meinung bei unsicheren Feldern
- `js/solver.js` – Wörterbuch (sortiert, binäre Präfixsuche) + Tiefensuche über das 4x4-Feld
- `js/wiktionary.js` – Bedeutungen/Beispiele per Wiktionary-API (origin=*), folgt Grundformverweisen
- `js/dice.js` – Würfelsatz (Vorgabe nach deutscher Buchstabenhäufigkeit, in der App editierbar, localStorage) + Zufallsbrett
- `js/config.js` – SHA-256-Hash des Passworts (`tools/set-password.mjs`)
- `data/words.txt` – ~630.000 Spielformen, erzeugt von `tools/build_wordlist.py`
- `vendor/tesseract/` – Tesseract.js lokal (kein CDN)

## Entscheidungen
- Würfel ohne Umlaute, Q und U einzeln; Umlaute → AE/OE/UE, ß → SS
- Mindestlänge 4, alle Beugungsformen erlaubt, Eigennamen/Abkürzungen raus
- Einfaches Passwort im Browser reicht dem Nutzer
- Eingabe wahlweise per Foto oder von Hand (Umschalter in Schritt 1, Wahl wird gemerkt)
- Zwei Bereiche: Lösen (Foto/Hand) und Spielen (Zufallsbrett, Timer, Wörter tippen oder Würfel antippen, Auswertung)
- Zufallsbrett wird neu gewürfelt, bis es mindestens N Wörter (Vorgabe 50) und ein langes Wort (Vorgabe 9+) hat; ~14 % der Bretter erfüllen das
- Spielzeit Vorgabe 90 s; ungültige/doppelte Wörter werden sofort abgelehnt, Würfel leuchten kurz rot
- Spielwürfel reagieren auf pointerdown ohne Fokus (gegen Wackeln auf Handys); Ursache des Wackelns nicht sicher nachgestellt
- Neues Foto setzt Raster, Ergebnisse und Detailansicht zurück
- Offizielle deutsche Würfelbelegung ist öffentlich nicht auffindbar; Nutzer kann echte Würfel eintragen
- Keine geschützten Spielenamen verwenden (weder in Code, Texten noch Commits)

## Tests
- `npm test` (Löser + Wiktionary-Parser, Node)
- Erkennung wurde mit künstlichen Spielfeld-Fotos in Chromium getestet (7 Felder, 5 Schriften: 112/112)

## Offen / Ideen
- Test mit echten Fotos des Nutzers steht aus
- Wiktionary-Abruf nur mit nachgebauten Seiten getestet (Testumgebung hatte keinen Zugriff)
- Evtl. automatische Rastererkennung statt Ecken ziehen
