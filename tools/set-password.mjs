// Setzt das Passwort der App: node tools/set-password.mjs "meinPasswort"
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const pw = process.argv[2];
if (!pw) {
  console.error('Aufruf: node tools/set-password.mjs "meinPasswort"');
  process.exit(1);
}
const hash = createHash('sha256').update('wordcube:' + pw).digest('hex');
const file = new URL('../js/config.js', import.meta.url);
const src = readFileSync(file, 'utf8').replace(/PASSWORD_HASH = '[^']*'/, `PASSWORD_HASH = '${hash}'`);
writeFileSync(file, src);
console.log('Passwort gesetzt.');
