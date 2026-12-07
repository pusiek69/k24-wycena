/**
 * ILOŚĆ SZTUK PRZY ELEMENCIE (zlecenie Dawida, 7.12.2026).
 *
 *   node --test scripts/test-sztuki.mjs
 *
 * Dawid: „jedynie co bym dodał to ilość sztuk". Klient, który potrzebuje
 * trzech identycznych parapetów, wpisywał dotąd trzy osobne odcinki.
 *
 * TWARDY WARUNEK ZLECENIA: sztuki są MNOŻNIKIEM FORMATEK W SILNIKU —
 * interfejs podaje samą liczbę i niczego nie liczy. Ten plik to pilnuje
 * od strony kwoty, bo tylko kwota obchodzi klienta:
 *
 *   1. sztuki = 1 (albo brak pola) → wycena CO DO ZŁOTÓWKI taka jak dotąd,
 *   2. sztuki = 2 → wycena równa dwóm osobno wpisanym odcinkom,
 *   3. śmieci w polu (0, −3, "dwa", 1,7, 99) nie wywracają wyceny.
 *
 * Bez przejścia tych testów zmiana NIE idzie na produkcję.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { wycen } from '../src/engine/wycena.js';
import { upakuj, sztuki, MAKS_SZTUK } from '../src/engine/pakowanie.js';
import { ROBOCIZNA, OPCJE, PLYTA_STANDARD } from '../src/firms/_domyslne.js';
import { zastosujUstawienia } from '../src/app/ustawienia.js';
import { odcinkiZParametrow } from '../src/app/parametry.js';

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

const OPCJE_BAZOWE = { zlew: 'podblat', plyta: 'nakladana', otwory: 2, pomieszczenie: 'kuchnia' };
const licz = (odcinki, opcje = {}) =>
  wycen(nowaFirma(), { dekor: 'Testowy', grubosc: '20', odcinki, opcje: { ...OPCJE_BAZOWE, ...opcje } });

/** To, co klient faktycznie widzi i płaci — plus liczby, z których to wyszło. */
const odcisk = (w) => ({
  ok: w.ok,
  razemZaokr: w.razemZaokr,
  razem: w.razem,
  razemNetto: w.razemNetto,
  materialBrutto: w.materialBrutto,
  uslugiBrutto: w.uslugiBrutto,
  m2Blatu: w.pak?.m2Blatu,
  m2Kupione: w.pak?.m2Kupione,
  plyty: w.pak?.plytyPelne,
  polowka: w.pak?.polowka,
  mb: w.pak?.mb,
  laczenia: w.pak?.laczenia,
  pozycje: (w.pozycje || []).map((p) => `${p.nazwa}|${p.brutto}`),
});

/** Strażnik: porównywanie dwóch pustych wycen niczego by nie dowiodło. */
const musiLiczyc = (w) => {
  assert.equal(w.ok, true, `wycena kontrolna nie policzyła się: ${w.blad || ''}`);
  assert.ok(w.razemZaokr > 0, 'wycena kontrolna musi mieć dodatnią kwotę');
  assert.ok(w.pak?.m2Blatu > 0, 'wycena kontrolna musi mieć metraż');
  return w;
};

/* ───────────── 1. sztuki = 1 nie ruszają NICZEGO ───────────── */

test('brak pola „szt" i szt=1 dają wycenę identyczną co do złotówki', () => {
  /*
   * To jest test porównawczy ze stanem sprzed zmiany: pozycja bez pola
   * `szt` przechodzi tą samą ścieżką co przed 7.12.2026, więc jeśli
   * równa się pozycji z `szt: 1`, to jedynka niczego nie przesunęła.
   */
  const warianty = [
    [{ gl: 60, dl: 300 }],
    [{ gl: 62, dl: 180 }, { gl: 62, dl: 90 }],
    [{ gl: 60, dl: 420 }],                       // dłuższy niż płyta — dzielenie na kawałki
    [{ gl: 90, dl: 200 }, { gl: 60, dl: 65 }, { gl: 40, dl: 120 }],
  ];
  for (const odcinki of warianty) {
    const bez = odcisk(musiLiczyc(licz(odcinki)));
    const zJedynka = odcisk(licz(odcinki.map((o) => ({ ...o, szt: 1 }))));
    assert.deepEqual(zJedynka, bez, `szt:1 zmieniło wycenę dla ${JSON.stringify(odcinki)}`);
  }
});

test('sztuki=1 nie ruszają wyceny także przy łazience i odbiorze własnym', () => {
  const odcinki = [{ gl: 60, dl: 140 }];
  for (const opcje of [{ pomieszczenie: 'lazienka', umywalki: 1 }, { odbior_wlasny: true }]) {
    assert.deepEqual(
      odcisk(licz(odcinki.map((o) => ({ ...o, szt: 1 })), opcje)),
      odcisk(musiLiczyc(licz(odcinki, opcje)))
    );
  }
});

/* ───────── 2. sztuki = N to N osobnych, identycznych elementów ───────── */

test('szt=2 to dokładnie dwa osobne odcinki o tych samych wymiarach', () => {
  const jedna = odcisk(musiLiczyc(licz([{ gl: 60, dl: 250, szt: 2 }])));
  const dwie = odcisk(musiLiczyc(licz([{ gl: 60, dl: 250 }, { gl: 60, dl: 250 }])));
  assert.deepEqual(jedna, dwie);
});

test('szt=3 przy parapetach to trzy formatki — metraż i kwota rosną trzykrotnie względem jednej', () => {
  const jeden = musiLiczyc(licz([{ gl: 25, dl: 150 }]));
  const trzy = musiLiczyc(licz([{ gl: 25, dl: 150, szt: 3 }]));
  const osobno = licz([{ gl: 25, dl: 150 }, { gl: 25, dl: 150 }, { gl: 25, dl: 150 }]);
  assert.deepEqual(odcisk(trzy), odcisk(osobno), 'szt=3 ma się równać trzem wpisom');
  assert.ok(Math.abs(trzy.pak.m2Blatu - 3 * jeden.pak.m2Blatu) < 0.001, 'metraż blatu rośnie trzykrotnie');
  assert.ok(trzy.razemZaokr > jeden.razemZaokr, 'trzy sztuki nie mogą kosztować tyle co jedna');
});

test('sztuki mieszają się z innymi elementami bez gubienia pozostałych', () => {
  const zMnoznikiem = odcisk(musiLiczyc(licz([{ gl: 60, dl: 300 }, { gl: 30, dl: 100, szt: 2 }])));
  const rozpisane = odcisk(licz([{ gl: 60, dl: 300 }, { gl: 30, dl: 100 }, { gl: 30, dl: 100 }]));
  assert.deepEqual(zMnoznikiem, rozpisane);
});

test('mnożnik działa w rozkroju, nie tylko w kwocie', () => {
  const plyta = { ...PLYTA_STANDARD };
  const jeden = upakuj([{ gl: 60, dl: 100 }], plyta);
  const dwa = upakuj([{ gl: 60, dl: 100, szt: 2 }], plyta);
  assert.ok(Math.abs(dwa.m2Blatu - 2 * jeden.m2Blatu) < 0.001);
  const formatki = (u) => u.uklad.reduce((s, pl) => s + pl.pasy.reduce((p, pas) => p + pas.elementy.length, 0), 0);
  assert.equal(formatki(dwa), 2 * formatki(jeden), 'w układzie mają leżeć dwie formatki');
});

/* ───────────── 3. śmieci w polu nie wywracają wyceny ───────────── */

test('nieprawidłowa ilość schodzi do 1, a nadmiarowa do 9', () => {
  assert.equal(sztuki(undefined), 1);
  assert.equal(sztuki(null), 1);
  assert.equal(sztuki(0), 1);
  assert.equal(sztuki(-3), 1);
  assert.equal(sztuki('dwa'), 1);
  assert.equal(sztuki(1.7), 1, 'ułamek ucinamy w dół, nie zaokrąglamy w górę');
  assert.equal(sztuki('3'), 3, 'liczba jako tekst z formularza ma działać');
  assert.equal(sztuki(99), MAKS_SZTUK, 'realna liczba ponad zakres przycina się do 9');
  /*
   * Infinity i NaN to nie „bardzo dużo", tylko uszkodzona wartość — i mają
   * schodzić do 1, a nie do 9. Kierunek jest celowy: gdyby śmieć zamieniał
   * się w maksimum, jedna pomyłka w parsowaniu mnożyłaby wycenę klienta
   * przez dziewięć. W drugą stronę najgorsze, co się stanie, to zaniżona
   * ilość, którą widać na ekranie przed wysłaniem.
   */
  assert.equal(sztuki(Infinity), 1);
  assert.equal(sztuki(NaN), 1);
});

test('śmieci w polu dają wycenę taką jak jedna sztuka, a nie błąd', () => {
  const wzorzec = odcisk(musiLiczyc(licz([{ gl: 60, dl: 200 }])));
  for (const smiec of [0, -5, 'dwa', null, {}, NaN]) {
    assert.deepEqual(odcisk(licz([{ gl: 60, dl: 200, szt: smiec }])), wzorzec, `poległo na ${String(smiec)}`);
  }
});

/* ───────── 4. droga z czatu: parametry konsultanta niosą ilość ───────── */

test('odcinkiZParametrow przepuszcza ilość sztuk i przycina ją do 1-9', () => {
  const odcinki = odcinkiZParametrow({
    odcinki: [
      { d: 60, w: 250, szt: 2 },
      { d: 25, w: 150, sztuk: 3, nazwa: 'Parapet' },
      { d: 60, w: 100 },
      { d: 60, w: 100, szt: 50 },
    ],
  });
  assert.equal(odcinki.length, 4);
  assert.equal(odcinki[0].szt, 2);
  assert.equal(odcinki[1].szt, 3, 'alias „sztuk" też ma być rozumiany');
  assert.equal(odcinki[1].etykieta, 'Parapet');
  assert.equal(odcinki[2].szt, undefined, 'bez ilości nie dopisujemy pola — stare wyceny bez zmian');
  assert.equal(odcinki[3].szt, MAKS_SZTUK);
});

test('ilość z czatu dojeżdża do kwoty', () => {
  const zCzatu = odcinkiZParametrow({ odcinki: [{ d: 60, w: 250, szt: 2 }] });
  assert.deepEqual(odcisk(musiLiczyc(licz(zCzatu))), odcisk(licz([{ gl: 60, dl: 250 }, { gl: 60, dl: 250 }])));
});
