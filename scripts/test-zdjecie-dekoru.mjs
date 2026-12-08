/**
 * ZDJĘCIE DEKORU W MAILU (zlecenie Dawida, 8.12.2026).
 *
 *   node --test scripts/test-zdjecie-dekoru.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WZORY } from '../src/generated/wzory-dekorow.js';
import { zdjecieDekoru, blokDekoru } from '../worker/zdjecie-dekoru.js';
import { mailOferty } from '../worker/mail-oferty.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('każdy dekor z pełną płytą ma lekki JPG do maila (node scripts/wzory-mail.mjs)', () => {
  const brak = [];
  for (const [marka, dekory] of Object.entries(WZORY)) {
    for (const [nazwa, w] of Object.entries(dekory)) {
      if (!w.slab) continue;
      const plik = path.join(ROOT, 'public', 'wzory', marka, `${w.k}-mail.jpg`);
      if (!fs.existsSync(plik)) brak.push(`${marka}: ${nazwa}`);
      else assert.ok(fs.statSync(plik).size < 120 * 1024, `${marka}/${w.k}-mail.jpg za ciężki do maila`);
    }
  }
  assert.deepEqual(brak, [], 'brakuje zdjęć do maili — uruchom node scripts/wzory-mail.mjs');
});

test('znany dekor daje zdjęcie do maila i link do całej płyty na kam24h.pl', () => {
  const z = zdjecieDekoru({ firma: 'technistone', dekor: 'Calacatta Aurelia' });
  assert.equal(z.mail, 'https://kam24h.pl/wzory/technistone/calacatta-aurelia-mail.jpg');
  assert.equal(z.plyta, 'https://kam24h.pl/wzory/technistone/calacatta-aurelia-slab.webp');
  const html = blokDekoru({ firma: 'technistone', dekor: 'Calacatta Aurelia' });
  assert.match(html, /calacatta-aurelia-mail\.jpg/);
  assert.match(html, />Calacatta Aurelia</, 'nazwa dekoru pod zdjęciem');
});

test('brak zdjęcia w bazie = pusty blok, mail jak dotąd', () => {
  for (const p of [
    null,
    {},
    { firma: 'interstone', dekor: 'Bianco Carrara' },
    { firma: 'technistone', dekor: 'Nie Ma Takiego' },
    { firma: '__proto__', dekor: 'constructor' },
    { firma: 'technistone', dekor: 'toString' },
    { firma: '../x', dekor: 'y' },
  ]) {
    assert.equal(zdjecieDekoru(p), null, JSON.stringify(p));
    assert.equal(blokDekoru(p), '');
  }
});

test('mail oferty: zdjęcie jest, gdy dekor ma płytę, i znika, gdy nie ma', () => {
  const o = { razem: 5000, opis: 'blat', pozycje: [] };
  const z = mailOferty('Jan', { ...o, parametry: { firma: 'avant-quartz', dekor: Object.keys(WZORY['avant-quartz'])[0] } }, 'https://kam24h.pl/oferta#x');
  assert.match(z, /-mail\.jpg/);
  const bez = mailOferty('Jan', { ...o, parametry: { firma: 'interstone', dekor: 'X' } }, 'https://kam24h.pl/oferta#x');
  assert.doesNotMatch(bez, /Wybrany dekor|<img/);
  assert.doesNotMatch(bez + z, /undefined/);
});
