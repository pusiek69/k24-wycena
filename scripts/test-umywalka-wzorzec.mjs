/**
 * UMYWALKA — PRZEBUDOWA WG WZORCA KONFIGURATORÓW (zlecenie Dawida, 10.12.2026).
 *
 *   node --test scripts/test-umywalka-wzorzec.mjs
 *
 * Pilnuje tego, co przy tej przebudowie musiało zostać, i tego, co doszło:
 *   • marki umywalek: tylko Keralini i Avant Quartz, przełącznikiem w jednym miejscu,
 *   • cena dalej dopiero po formularzu, a podsumowanie nie pokazuje kwot,
 *   • zakładki sekcji prowadzą do sekcji, które naprawdę są na stronie.
 * Testy po źródle — strona buduje DOM i ładuje WebGL, w node się jej nie uruchomi.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const czytaj = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const main = czytaj('src/umywalka/main.js');
const html = czytaj('umywalka-na-wymiar.html');

test('umywalki liczą się tylko na Keralini i Avant Quartz — przełącznik w jednym miejscu', () => {
  assert.match(main, /const MARKI_UMYWALEK = \['keralini', 'avant-quartz'\];/);
  assert.match(main, /const FIRMY = WSZYSTKIE_FIRMY\.filter\(\(f\) => MARKI_UMYWALEK\.includes\(f\.slug\)\);/);
  // Krótka lista też nie przemyca wyłączonej marki.
  assert.match(main, /POLECANE\.filter\(\(p\) => FIRMY\.some\(\(f\) => f\.slug === p\.marka\)/);
  // Podpis marki z cennika, nie z „keralini ? … : Avant Quartz".
  assert.doesNotMatch(main, /=== 'keralini' \? 'Keralini' : 'Avant Quartz'/);
});

test('cena dalej dopiero po formularzu', () => {
  assert.match(main, /const CENA_PO_FORMULARZU = true;/);
});

test('podsumowanie nie pokazuje żadnej kwoty', () => {
  const od = main.indexOf('function rysujPodsumowanie()');
  const blok = main.slice(od, main.indexOf('\n}\n', od));
  assert.ok(od > 0, 'brak rysujPodsumowanie');
  assert.doesNotMatch(blok, /razem|zl\(|zł|cena\w*\s*:/i);
});

test('każda zakładka i każde „Zmień" prowadzi do istniejącej sekcji', () => {
  const cele = [...html.matchAll(/data-sekcja="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(cele, ['s-wymiary', 's-obrzeze', 'sinkCard', 's-kamien', 's-dodatki', 's-podsumowanie']);
  for (const id of cele) assert.match(html, new RegExp(`id="${id}"`), `brak sekcji #${id}`);
  const od = main.indexOf('function rysujPodsumowanie()');
  const blok = main.slice(od, main.indexOf('\n}\n', od));
  const zPodsumowania = [...blok.matchAll(/, '(s-[a-z]+|sinkCard)'\]/g)].map((m) => m[1]);
  assert.ok(zPodsumowania.length >= 6, 'podsumowanie ma mieć wiersz z „Zmień" dla każdej sekcji');
  for (const id of zPodsumowania) assert.ok(cele.includes(id), `„Zmień" prowadzi do nieznanej sekcji ${id}`);
});

test('podpowiedź „nie znasz wymiarów — zmierzymy" jest przy wymiarach', () => {
  assert.match(html, /Nie zna Pan\/Pani dokładnych wymiarów\?/);
});
