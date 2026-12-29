/**
 * PARAPET Z RESZTKI Z PLACU (decyzja Dawida, 21.12.2026).
 *
 *   node --test scripts/test-parapet-resztki.mjs
 *
 * Pojedynczy parapet z nowej płyty kosztuje połówkę albo całą płytę.
 * Gdy na wyprzedaży leży resztka, w której te same parapety się mieszczą,
 * kalkulator ma to klientowi podpowiedzieć — i nic poza tym nie zmieniać.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
const { wczytajSilnik } = await import('./lib/silnik.mjs');
const m = await wczytajSilnik();
const { wycen, resztkaNaParapet, FIRMY, zastosujUstawienia } = m;
const { opcjeZeSzczegolow } = await import('../src/app/parametry.js');

zastosujUstawienia(FIRMY, {});
const firma = FIRMY.find((f) => f.slug === 'technistone') || FIRMY.find((f) => f.trybCeny === 'katalog');
const dekor = Object.keys(firma.dekory)[0];
const grubosc = Object.keys(firma.dekory[dekor])[0];

const resztka = (n = {}) => ({
  id: 1, nazwa: 'Bianco resztka', opis: '', kodPlyty: '', firmaSlug: '', gruboscMm: 20,
  plytaDlCm: 160, plytaGlCm: 60, cenaNormalnaM2: 0, cenaM2: 300, plytRazem: 1, plytZostalo: 1,
  zdjecie: '', opublikowana: true, ...n,
});

const parapet = (odcinki, pom = 'parapet') =>
  wycen(firma, { dekor, grubosc, odcinki, opcje: opcjeZeSzczegolow({}, pom) });

test('jeden parapet mieszczący się w resztce dostaje podpowiedź z kwotą', () => {
  const w = parapet([{ gl: 25, dl: 120 }]);
  assert.equal(w.ok, true, w.blad);
  const t = resztkaNaParapet(w, [resztka()]);
  assert.ok(t, 'brak podpowiedzi');
  assert.match(t, /Bianco resztka/);
  assert.match(t, /160×60 cm/);
  assert.doesNotMatch(t, /rabat/i);
});

test('parapet większy niż resztka — bez podpowiedzi', () => {
  const w = parapet([{ gl: 30, dl: 200 }]);
  assert.equal(resztkaNaParapet(w, [resztka()]), null);
});

test('sprzedana albo ukryta resztka nie jest podpowiadana', () => {
  const w = parapet([{ gl: 25, dl: 120 }]);
  assert.equal(resztkaNaParapet(w, [resztka({ plytZostalo: 0 })]), null);
  assert.equal(resztkaNaParapet(w, [resztka({ opublikowana: false })]), null);
});

test('droższa resztka nie jest podpowiadana', () => {
  const w = parapet([{ gl: 25, dl: 120 }]);
  assert.equal(resztkaNaParapet(w, [resztka({ cenaM2: 999999 })]), null);
});

test('blat kuchenny nie dostaje podpowiedzi o resztce', () => {
  const w = parapet([{ gl: 25, dl: 120 }], 'kuchnia');
  assert.equal(resztkaNaParapet(w, [resztka()]), null);
});

test('parapet zewnętrzny: podpowiadamy wyłącznie resztkę granitu', () => {
  const w = wycen(firma, { dekor, grubosc, odcinki: [{ gl: 25, dl: 120 }], opcje: opcjeZeSzczegolow({ zewnetrzny: true }, 'parapet') });
  assert.equal(resztkaNaParapet(w, [resztka()]), null);
  assert.match(resztkaNaParapet(w, [resztka({ nazwa: 'Granit Impala', kategoria: 'naturalny' })]), /Granit Impala/);
});
