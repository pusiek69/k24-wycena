/**
 * GRUBOŚĆ JAKO PRZYCISKI W KROKU SZCZEGÓŁÓW (8.12.2026).
 *
 *   node --test scripts/test-grubosc-przyciski.mjs
 *
 * Przy Dektonie (8/12/20 mm) asystent pytał w czacie „Jaka grubość — 12 czy
 * 20 mm?" i bez przycisków — klient musiał odpisać, a wyglądało to tak, jakby
 * kalkulator stanął. Teraz grubość jest zwykłą grupą przycisków w kroku
 * „Kilka szczegółów i liczymy", z zaznaczoną grubością domyślną.
 *
 * Testy po źródle (jak test-nawigacja-wstecz): pomocnicy budują DOM i ciągną
 * firmy przez import.meta.glob, więc w node się ich nie uruchomi.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { odczytajSzczegoly } from '../src/app/parametry.js';

const zrodlo = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const czat = zrodlo('src/app/czat.js');
const pom = zrodlo('src/app/pomocnicy.js');
const szczegoly = pom.slice(pom.indexOf('export function pomocnikSzczegoly'), pom.indexOf('export function pomocnikKamien'));

test('krok szczegółów ma grupę „Grubość blatu" — tylko przy więcej niż jednej grubości', () => {
  assert.match(szczegoly, /'Grubość blatu'/);
  assert.match(szczegoly, /const zGruboscia = grubosci\.length > 1/);
  assert.match(szczegoly, /const gruboscGrupa = zGruboscia/);
  // Zaznaczona jest grubość domyślna z cennika, a gdy jej brak — pierwsza.
  assert.match(szczegoly, /grubosci\.includes\(String\(grubosc\.domyslna\)\) \? String\(grubosc\.domyslna\) : grubosci\[0\]/);
});

test('bez wyboru grubości wiadomość jest co do znaku taka jak dotąd', () => {
  assert.match(szczegoly, /zGruboscia \? `Grubość blatu: \$\{wybor\.grubosc\} mm\. ` : ''/);
});

test('wybrana grubość idzie do czatu jako dodatek i jest zapamiętana z materiałem i dekorem', () => {
  assert.match(szczegoly, /wyslij\('szczegoly', opis\(\), zGruboscia \? \{ grubosc: wybor\.grubosc \} : \{\}\)/);
  assert.match(czat, /function wybrano\(wartosc, wiadomosc, dodatki = \{\}\)/);
  assert.match(czat, /stan\.gruboscWybrana = dodatki\?\.grubosc[\s\S]{0,120}material: stan\.material, dekor: stan\.dekor/);
});

test('czat podaje grubości do pomocnika i kliknięcie wygrywa przy wycenie', () => {
  assert.match(czat, /pomocnikSzczegoly\(wybrano, stan\.pomieszczenie, gruboscDoWyboru\(\)[,)]/);
  // Ścieżka przez konsultanta: parametry modelu nadpisuje kliknięta grubość.
  assert.match(czat, /const gruboscKlik = wybor && kliknietaGrubosc\(wybor\.slug, wybor\.dane\?\.dekor\);\s*if \(gruboscKlik\) wybor\.dane\.grubosc = gruboscKlik;/);
  // Ścieżka zapasowa (konsultant milczy) też liczy klikniętą grubość.
  assert.match(czat, /grubosc: kliknietaGrubosc\(stan\.material, stan\.dekor\) \|\| gruboscDomyslna\(firma, stan\.dekor\)/);
  // Kliknięta grubość obowiązuje tylko dla tego samego materiału i dekoru.
  assert.match(czat, /g\.material === slug && g\.dekor === dekor \? g\.grubosc : null/);
});

test('zdanie o grubości nie psuje odczytu reszty szczegółów', () => {
  const k = odczytajSzczegoly(
    'Zlew nablatowy, płyta indukcyjna licowana z blatem, otwory w blacie: 2, z montażem u klienta. Grubość blatu: 12 mm. Proszę o wycenę blatu kuchennego.'
  );
  assert.equal(k.nablatowy, true);
  assert.equal(k.licowana, true);
  assert.equal(k.otwory, 2);
  assert.equal(k.odbior, false);
  const l = odczytajSzczegoly(
    'Umywalka nablatowa, liczba umywalek: 2, otwory w blacie: 3, bez montażu — odbiór własny z zakładu. Grubość blatu: 20 mm. Proszę o wycenę blatu łazienkowego.'
  );
  assert.equal(l.zlewy, 2);
  assert.equal(l.otwory, 3);
  assert.equal(l.odbior, true);
});
