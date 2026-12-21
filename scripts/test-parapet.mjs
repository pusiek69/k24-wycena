/**
 * PARAPET — TRZECIA OPCJA KALKULATORA (zlecenie Dawida, 21.12.2026).
 *
 *   node --test scripts/test-parapet.mjs
 *
 * Dawid: „chciałbym do mojego planera wycenę parapetów". Parapet idzie tym
 * samym silnikiem co blat, ale:
 *   1. bez zlewu, płyty grzewczej i otworów — nawet gdyby przyszły w parametrach,
 *   2. bez pomiaru Prolinerem i bez stałej podstawy obróbki (jak łazienka),
 *   3. z możliwością odbioru własnego (jak łazienka),
 *   4. kuchnia i łazienka liczą CO DO ZŁOTÓWKI tak jak przed zmianą.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { wycen } from '../src/engine/wycena.js';
import { ROBOCIZNA, OPCJE, PLYTA_STANDARD } from '../src/firms/_domyslne.js';
import { zastosujUstawienia } from '../src/app/ustawienia.js';
import {
  opcjeZeSzczegolow,
  opcjeZParametrow,
  odczytajSzczegoly,
  toParapet,
  toLazienka,
} from '../src/app/parametry.js';

const nowaFirma = () => {
  const f = {
    slug: 'test',
    nazwa: 'Test',
    typ: 'konglomerat kwarcowy',
    aktywna: true,
    trybCeny: 'katalog',
    cenyUslug: 'brutto',
    plyta: { ...PLYTA_STANDARD },
    robocizna: ROBOCIZNA,
    opcje: OPCJE,
    obrobkaNaturalnaZaM2: 0,
    dekory: { Testowy: { 20: 800 } },
  };
  zastosujUstawienia([f], {});
  return f;
};

const PARAPETY = [{ gl: 25, dl: 150, szt: 3 }];
const licz = (odcinki, opcje) => wycen(nowaFirma(), { dekor: 'Testowy', grubosc: '20', odcinki, opcje });
const nazwy = (w) => w.pozycje.map((p) => p.nazwa).join(' | ');

test('parapet rozpoznajemy i nie mylimy z łazienką', () => {
  assert.equal(toParapet('parapet'), true);
  assert.equal(toParapet('Parapety'), true);
  assert.equal(toParapet('kuchnia'), false);
  assert.equal(toParapet(''), false);
  assert.equal(toLazienka('parapet'), false);
});

test('parapet z kreatora: same „brak" i bez otworów', () => {
  const o = opcjeZeSzczegolow({ nablatowy: true, licowana: true, otwory: 3, zlewy: 2 }, 'parapet');
  assert.deepEqual(o, { pomieszczenie: 'parapet', parapet: 'wewnetrzny', zlew: 'brak', zlewy: 1, plyta: 'brak', otwory: 0, dostawa: 'montaz' });
  assert.equal(opcjeZeSzczegolow({ zewnetrzny: true }, 'parapet').parapet, 'zewnetrzny');
  assert.equal(opcjeZeSzczegolow({ odbior: true }, 'parapet').dostawa, 'odbior');
});

test('parapet od konsultanta: wycięcia z parametrów są ignorowane', () => {
  const o = opcjeZParametrow({ pomieszczenie: 'parapet', zlew_nablatowy: true, indukcja_licowana: true, otwory: 2, odbior_wlasny: true });
  assert.equal(o.pomieszczenie, 'parapet');
  assert.equal(o.zlew, 'brak');
  assert.equal(o.plyta, 'brak');
  assert.equal(o.otwory, 0);
  assert.equal(o.dostawa, 'odbior');
});

test('wycena parapetu: materiał, obróbka i montaż — bez zlewu, płyty, otworów i Prolinera', () => {
  const w = licz(PARAPETY, opcjeZeSzczegolow({}, 'parapet'));
  assert.equal(w.ok, true, w.blad);
  const t = nazwy(w);
  assert.match(t, /Docięcie/);
  assert.match(t, /montaż/i);
  assert.doesNotMatch(t, /zlew|płyt[ęy] nakładan|płyt[ęy] licowan|Otwory|Proliner/i);
  // Bez stałej podstawy obróbki kuchennej: obróbka = sama stawka od m².
  const obrobka = w.pozycje.find((p) => /Docięcie/.test(p.nazwa));
  const kuchnia = licz(PARAPETY, { zlew: 'podblat', plyta: 'nakladana', otwory: 0, pomieszczenie: 'kuchnia' });
  const obrobkaKuchnia = kuchnia.pozycje.find((p) => /Docięcie/.test(p.nazwa));
  assert.ok(obrobka.brutto < obrobkaKuchnia.brutto, 'parapet nie może płacić podstawy obróbki blatu kuchennego');
  assert.ok(w.razem < kuchnia.razem);
});

test('parapet z odbiorem własnym: bez montażu i z VAT 23%', () => {
  const w = licz(PARAPETY, opcjeZeSzczegolow({ odbior: true }, 'parapet'));
  assert.equal(w.ok, true, w.blad);
  assert.equal(w.odbiorWlasny, true);
  assert.equal(w.stawkaVat, 0.23);
  assert.doesNotMatch(nazwy(w), /montaż/i);
});

test('montaż parapetu od sztuki: wewnętrzny 150 zł, zewnętrzny 250 zł netto', () => {
  const montaz = (w) => w.pozycje.find((p) => /Montaż parapetu/.test(p.nazwa));
  const wewn = licz(PARAPETY, opcjeZeSzczegolow({}, 'parapet'));
  const zewn = licz(PARAPETY, opcjeZeSzczegolow({ zewnetrzny: true }, 'parapet'));
  // 3 sztuki, VAT 8% przy montażu: netto × 3 × 1,08.
  assert.equal(Math.round(montaz(wewn).brutto), Math.round(150 * 3 * 1.08));
  assert.equal(Math.round(montaz(zewn).brutto), Math.round(250 * 3 * 1.08));
  assert.match(montaz(zewn).nazwa, /zewnętrznego/);
  // Montaż blatu (baza + od m²) przy parapecie nie wchodzi.
  assert.doesNotMatch(nazwy(wewn), /Transport i montaż u klienta/);
});

test('stawki montażu parapetu z panelu nadpisują domyślne', () => {
  const f = nowaFirma();
  zastosujUstawienia([f], { montazParapetuWewn: 123 * 1.23 });
  const w = wycen(f, { dekor: 'Testowy', grubosc: '20', odcinki: [{ gl: 25, dl: 100 }], opcje: opcjeZeSzczegolow({}, 'parapet') });
  const m = w.pozycje.find((p) => /Montaż parapetu/.test(p.nazwa));
  assert.equal(Math.round(m.brutto), Math.round(123 * 1.08));
});

test('kuchnia i łazienka liczą jak przed zmianą (parapet nic im nie zabiera)', () => {
  const k = licz([{ gl: 60, dl: 300 }], opcjeZeSzczegolow({ otwory: 1 }, 'kuchnia'));
  assert.match(nazwy(k), /Proliner/);
  assert.match(nazwy(k), /zlew/i);
  const l = licz([{ gl: 55, dl: 120 }], opcjeZeSzczegolow({ otwory: 1 }, 'lazienka'));
  assert.doesNotMatch(nazwy(l), /Proliner/);
  assert.match(nazwy(l), /zlew/i);
});

test('wiadomość z pomocnika parapetu daje odbiór własny', () => {
  const s = odczytajSzczegoly('Parapet bez montażu — odbiór własny z zakładu. Proszę o wycenę parapetu.');
  assert.equal(s.odbior, true);
  assert.equal(s.zewnetrzny, false);
  assert.equal(odczytajSzczegoly('Parapet zewnętrzny, z montażem u klienta.').zewnetrzny, true);
});

test('jeden parapet z płyty: nota, ile jeszcze takich zmieści się bez dopłaty za kamień', () => {
  const w = licz([{ gl: 25, dl: 150 }], opcjeZeSzczegolow({}, 'parapet'));
  const nota = (w.ostrzezenia || []).find((t) => /wytniemy jeszcze/.test(t));
  assert.ok(nota, 'brak noty o kolejnych parapetach');
  const ile = Number(nota.match(/jeszcze (\d+)/)[1]);
  assert.ok(ile >= 5, `na płycie standardowej powinno wejść kilka kolejnych, jest ${ile}`);
  // Sprawdzenie w drugą stronę: tyle sztuk więcej NIE zmienia ceny kamienia.
  const pelna = licz([{ gl: 25, dl: 150, szt: Math.min(9, 1 + ile) }], opcjeZeSzczegolow({}, 'parapet'));
  if (1 + ile <= 9) assert.equal(Math.round(pelna.materialBrutto), Math.round(w.materialBrutto));
  assert.doesNotMatch(nota, /rabat/i);
});

test('blat kuchenny nie dostaje noty o parapetach', () => {
  const k = licz([{ gl: 60, dl: 150 }], opcjeZeSzczegolow({ otwory: 1 }, 'kuchnia'));
  assert.ok(!(k.ostrzezenia || []).some((t) => /wytniemy jeszcze/.test(t)));
});
