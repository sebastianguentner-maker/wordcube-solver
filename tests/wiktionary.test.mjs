import assert from 'node:assert/strict';
import { parseEntry, cleanWikitext } from '../js/wiktionary.js';

const haus = `{{Siehe auch|[[haus]]}}
== Haus ({{Sprache|Deutsch}}) ==
=== {{Wortart|Substantiv|Deutsch}}, {{n}} ===

{{Deutsch Substantiv Übersicht
|Genus=n
|Nominativ Singular=Haus
|Nominativ Plural=Häuser
}}

{{Worttrennung}}
:Haus, {{Pl.}} Häu·ser

{{Aussprache}}
:{{IPA}} {{Lautschrift|haʊ̯s}}

{{Bedeutungen}}
:[1] [[Gebäude]], das [[Mensch]]en zum [[Wohnen]] dient
:[2] {{K|übertr.}} [[Familie|Familie]], [[Geschlecht]]<ref>Duden</ref>

{{Herkunft}}
:von mittelhochdeutsch ''hūs''

{{Beispiele}}
:[1] ''Das'' '''Haus''' ''ist sehr groß.''<ref name="x">{{Ref-DWDS|Haus}}</ref>
::Quelle
:[2] ''Er stammt aus gutem'' '''Hause.'''

{{Wortbildungen}}
:[[Hausarzt]]

== Haus ({{Sprache|Englisch}}) ==
{{Bedeutungen}}
:[1] falsch
`;
const e = parseEntry('Haus', haus);
assert.deepEqual(e.types, ['Substantiv (das)']);
assert.equal(e.meanings.length, 2);
assert.equal(e.meanings[0].text, 'Gebäude, das Menschen zum Wohnen dient');
assert.equal(e.meanings[1].text, 'übertragen: Familie, Geschlecht');
assert.equal(e.examples.length, 2);
assert.equal(e.examples[0].text, 'Das Haus ist sehr groß.');
assert.equal(e.examples[1].num, '2');

const haeuser = `== Häuser ({{Sprache|Deutsch}}) ==
=== {{Wortart|Deklinierte Form|Deutsch}} ===

{{Worttrennung}}
:Häu·ser

{{Grammatische Merkmale}}
*Nominativ Plural des Substantivs '''[[Haus]]'''

{{Grundformverweis Dekl|Haus}}
`;
const h = parseEntry('Häuser', haeuser);
assert.deepEqual(h.baseForms, ['Haus']);
assert.equal(h.meanings.length, 0);
assert.equal(parseEntry('X', '== X ({{Sprache|Englisch}}) ==\n'), null);
assert.equal(cleanWikitext("{{ugs.}} ''toll''"), 'umgangssprachlich: toll');
console.log('OK');
