// Erzeugt testfeld/testfeld.pdf: ein ausdruckbares 4x4-Testfeld in
// Originalgröße (Würfel ca. 18 mm) mit gedrehten Buchstaben.
// Aufruf: node tools/make-testfeld.cjs  (braucht Playwright + Chromium)
const { chromium } = require('playwright');
const path = require('path');

const BOARD = 'TUEGDHEBERAUNTSM';
const ROT = [0, 90, 180, 270, 270, 0, 90, 180, 180, 270, 0, 90, 90, 180, 270, 0];
const MARK = 'MWNZ'; // diese Buchstaben bekommen einen Unterstrich
const WORDS = ['HAMSTER', 'GEBÄUDE', 'BAUM', 'HAUS', 'MAUS', 'STERN', 'TRAUM', 'MUSTER',
  'RAUM', 'BAUER', 'BEERE', 'ERDE', 'DRAHT', 'TAUBE', 'HERDE', 'MAUER', 'SAUER', 'EBER'];

const die = (l, r) => `<div class="die"><span style="transform:rotate(${r}deg)" class="${MARK.includes(l) ? 'u' : ''}">${l}</span></div>`;

const html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><style>
@page { size: A4; margin: 18mm; }
body { font-family: "Liberation Sans", Arial, Helvetica, sans-serif; color: #111; }
h1 { font-size: 20pt; margin: 0 0 3mm; }
p { font-size: 11pt; margin: 0 0 3mm; line-height: 1.4; }
.tray { width: 86mm; height: 86mm; margin: 12mm auto 6mm; background: #4a4f57; border-radius: 4mm;
  padding: 3mm; box-sizing: border-box; display: grid; grid-template-columns: repeat(4, 1fr); gap: 2mm; }
.die { background: #fff; border-radius: 2.6mm; display: grid; place-items: center; }
.die span { font-weight: 700; font-size: 13mm; line-height: 1; display: block; }
.die span.u { text-decoration: underline; text-decoration-thickness: 0.9mm; text-underline-offset: 1mm; }
.cut { text-align: center; font-size: 9pt; color: #666; }
.key { display: grid; grid-template-columns: repeat(4, 12mm); gap: 1.5mm; margin: 4mm 0 6mm; }
.key div { border: 0.3mm solid #999; height: 12mm; display: grid; place-items: center; font-weight: 700; font-size: 16pt; border-radius: 1.5mm; }
.words { columns: 3; font-size: 12pt; line-height: 1.6; }
.page2 { break-before: page; }
.small { font-size: 9.5pt; color: #555; }
</style></head><body>
<h1>Testfeld für den WordCube Solver</h1>
<p>Auf A4 mit <strong>100&nbsp;% / „Tatsächliche Größe“</strong> drucken (nicht „An Seite anpassen“).
Dann sind die Würfel ca. 18&nbsp;mm groß, wie bei einem echten Spiel.</p>
<p>Zum Testen: Blatt flach hinlegen, von oben fotografieren (gutes Licht, kein Blitz-Spiegeln),
in der App „Per Foto“ wählen, die vier Punkte auf die äußeren Ecken der Würfel ziehen und „Buchstaben erkennen“ tippen.</p>
<div class="tray">${[...BOARD].map((l, i) => die(l, ROT[i])).join('')}</div>
<p class="cut">Kontrollmaß: Das graue Feld ist 86&nbsp;mm × 86&nbsp;mm.</p>

<div class="page2">
<h1>Lösung zum Vergleichen</h1>
<p>So sollte die App das Feld erkennen (Zeile für Zeile, Buchstaben aufrecht):</p>
<div class="key">${[...BOARD].map((l) => `<div>${l}</div>`).join('')}</div>
<p>Darin versteckt sind unter anderem:</p>
<div class="words">${WORDS.map((w) => `<div>${w}</div>`).join('')}</div>
<p class="small" style="margin-top:6mm">Insgesamt findet die App 501 Wörter ab 4 Buchstaben (inkl. aller Beugungsformen).
Hinweis: Die Drehung der Buchstaben ändert nichts an den Lösungen – das Feld darf beim Fotografieren beliebig gedreht liegen.</p>
</div>
</body></html>`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  const out = path.join(__dirname, '..', 'testfeld', 'testfeld.pdf');
  await page.pdf({ path: out, format: 'A4', preferCSSPageSize: true, printBackground: true });
  await browser.close();
  console.log('geschrieben:', out);
})();
