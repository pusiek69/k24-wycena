/**
 * UMYWALKA — PERSONALIZACJA (zlecenie Dawida, 10.12.2026).
 *
 *   node --test scripts/test-umywalka-personalizacja.mjs
 *
 * Najważniejsza zasada: ZERO ZMYŚLONYCH CEN. Dodatek bez stawki w panelu
 * działa i idzie do zgłoszenia jako „wycena indywidualna", ale kwota go
 * nie zawiera. Dopiero wpisana stawka wprowadza go do kwoty.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STAN_DOMYSLNY,
  zacisnij,
  formatki,
  bryly,
  srodkiZlewow,
  ranty,
  granicePozycji,
  miejsceWyzlobienia,
} from '../src/umywalka/model.js';
import { wycenUmywalke, stawkaUstawiona } from '../src/umywalka/wycena-umywalki.js';
import { DOMYSLNE, scalUstawienia, BEZ_STAWKI_DOZWOLONE } from '../src/app/ustawienia.js';
import { szczegolyUmywalki, opisDoZgloszenia } from '../src/umywalka/formularz.js';

const { wczytajSilnik } = await import('./lib/silnik.mjs');
const silnik = await wczytajSilnik();
const firma = (slug) => silnik.FIRMY.find((f) => f.slug === slug);
const DATA = '2026-12-10';

const policz = (zmiany = {}, stawki) => {
  const stan = zacisnij({ ...STAN_DOMYSLNY, dekor: 'Absolute Naturale', ...structuredClone(zmiany) });
  return wycenUmywalke({ firma: firma(stan.marka), stan, stawki, dataISO: DATA });
};

test('nowe stawki startują BEZ wartości — nic nie jest zmyślone', () => {
  for (const k of ['umywalkaWieszak', 'umywalkaNoga', 'umywalkaWyzlobienie']) {
    assert.equal(DOMYSLNE[k], null, k);
    assert.ok(BEZ_STAWKI_DOZWOLONE.includes(k), k);
  }
  assert.equal(stawkaUstawiona(null), false);
  assert.equal(stawkaUstawiona(0), true, 'zero to świadoma decyzja „gratis", a nie brak stawki');
  // Z bazy przychodzi liczba — wtedy stawka jest ustawiona.
  assert.equal(scalUstawienia({ umywalkaWieszak: 250 }).umywalkaWieszak, 250);
  assert.equal(scalUstawienia({}).umywalkaWieszak, null);
});

test('domyślnie bez dodatków: kwota taka jak przed personalizacją', () => {
  const w = policz();
  assert.ok(w.ok);
  assert.deepEqual(w.indywidualne, []);
  assert.equal(w.stan.rails.length, 0);
  assert.equal(w.stan.legL || w.stan.legR, false);
  assert.equal(w.stan.chus, null);
  assert.equal(w.stan.oo, 0);
});

test('dodatek bez stawki → wycena indywidualna, kwota bez zmian (poza kamieniem na nogi)', () => {
  const baza = policz({ mode: 'under', sL: 50 });
  const z = policz({ mode: 'under', sL: 50, rails: [{ d: 60, x: null }], chus: 'P' });
  assert.equal(z.razem, baza.razem, 'wieszak i wyżłobienie bez stawki nie zmieniają kwoty');
  assert.deepEqual(z.indywidualne.map((x) => x.id).sort(), ['wieszaki', 'wyzlobienie']);
  assert.ok(!z.pozycje.some((p) => p.id === 'wieszaki' || p.id === 'wyzlobienie'));
});

test('dodatek ze stawką wchodzi do kwoty dokładnie o stawkę (VAT wariantu)', () => {
  const st = { ...DOMYSLNE, umywalkaWieszak: 246 };
  const baza = policz({ mode: 'under', sL: 50 }, st);
  const z = policz({ mode: 'under', sL: 50, rails: [{ d: 60, x: null }, { d: 40, x: 30 }] }, st);
  const poz = z.pozycje.find((p) => p.id === 'wieszaki');
  assert.equal(poz.ilosc, 2);
  // 246 brutto przy 23% → 200 netto → 216 brutto przy 8% (montaż w mieszkaniu)
  assert.equal(Math.round(poz.brutto * 100) / 100, 432);
  assert.equal(Math.round((z.razem - baza.razem) * 100) / 100, 432);
  assert.deepEqual(z.indywidualne, []);
});

test('nogi boczne: kamień z cennika (formatka), robota bez stawki → indywidualna', () => {
  const z = policz({ legL: true, legR: true, hb: 85 });
  const noga = formatki(z.stan).find((f) => f.k === 'leg');
  assert.ok(noga, 'noga jest formatką do wycięcia');
  assert.equal(noga.q, 2);
  assert.equal(noga.a, z.stan.W);
  assert.equal(noga.b, 85 - z.stan.H);
  assert.ok(z.indywidualne.some((x) => x.id === 'nogi'));
});

test('otwory dodatkowe liczą się stawką „otwór" — ta sama robota', () => {
  const baza = policz();
  const z = policz({ oo: 2 });
  const poz = z.pozycje.find((p) => p.id === 'otworyDod');
  const kran = baza.pozycje.find((p) => p.id === 'otwory');
  assert.equal(poz.ilosc, 2);
  assert.equal(Math.round(poz.brutto * 100), Math.round(kran.brutto * 2 * 100));
});

test('pozycja umywalki: na środku domyślnie, ustawiona przesuwa zlew, granice trzymają', () => {
  const S = zacisnij({ ...STAN_DOMYSLNY, mode: 'under', L: 120, W: 50, sL: 50, sW: 35 });
  assert.deepEqual(srodkiZlewow(S), [0]);
  S.px = 10;
  assert.deepEqual(srodkiZlewow(S), [-60 + 10 + 25]);
  assert.equal(ranty(S).lewy, 10);
  assert.equal(ranty(S).prawy, 60);
  S.px = 500;
  zacisnij(S);
  assert.equal(S.px, granicePozycji(S).px[1], 'za daleko — wraca do granicy');
  S.pz = 5;
  zacisnij(S);
  const otwor = bryly(S).filter((b) => b.k === 'top');
  assert.ok(otwor.length >= 3, 'blat nadal składa się z pasów wokół otworu');
});

test('wieszak bez listwy znika (zacisk w UI), w modelu długość musi się zmieścić', () => {
  const S = zacisnij({ ...STAN_DOMYSLNY, mode: 'top', L: 60, rails: [{ d: 80, x: null }, { d: 40, x: 99 }] });
  assert.deepEqual(S.rails.map((r) => r.d), [40], '80 cm nie mieści się w 60 cm blacie');
  assert.ok(Math.abs(S.rails[0].x) <= 60 / 2 - 40 / 2 - 5);
});

test('wyżłobienie: miejsce obok umywalki, przy braku miejsca uczciwie „nie mieści się"', () => {
  const szeroki = zacisnij({ ...STAN_DOMYSLNY, mode: 'under', L: 120, sL: 50, chus: 'P' });
  assert.equal(miejsceWyzlobienia(szeroki).miesci, true);
  assert.ok(miejsceWyzlobienia(szeroki).x > 25);
  const ciasny = zacisnij({ ...STAN_DOMYSLNY, mode: 'int', L: 120, sL: 100, chus: 'L' });
  assert.equal(miejsceWyzlobienia(ciasny).miesci, false);
});

test('zgłoszenie niesie personalizację i listę wyceny indywidualnej', () => {
  const w = policz({ mode: 'under', sL: 50, px: 12, rails: [{ d: 60, x: null }], legR: true, oo: 1 });
  const sz = szczegolyUmywalki(w, 'https://kam24h.pl/umywalka-na-wymiar?x');
  assert.equal(sz.personalizacja.pozycjaOdLewej, 12);
  assert.deepEqual(sz.personalizacja.wieszaki, [{ dl: 60, odLewej: null }]);
  assert.equal(sz.personalizacja.nogi.prawa, true);
  assert.deepEqual(sz.wycenaIndywidualna.map((x) => x.nazwa).length, 2);
  assert.ok(sz.ostrzezenia.some((o) => o.startsWith('WYCENA INDYWIDUALNA')));
  assert.match(opisDoZgloszenia(w), /Do wyceny indywidualnej \(poza kwotą\): wieszak na ręcznik we froncie, noga boczna/);
  // Pozycje bez kwoty nie trafiają do rozbicia jako „0 zł".
  assert.ok(!sz.pozycje.some((p) => /Wieszak|Noga/.test(p.nazwa)));
});

test('panel: puste pole stawki kasuje wpis (a nie zapisuje zera)', async () => {
  const { zapiszStawki } = await import('../worker/baza.js');
  const wywolania = [];
  const env = {
    BAZA: {
      prepare: (sql) => ({ bind: (...a) => ({ run: async () => wywolania.push([sql.trim().split(/\s+/)[0], ...a]) }) }),
    },
  };
  const ile = await zapiszStawki(env, { umywalkaWieszak: '', otwor: '184.5' }, ['umywalkaWieszak', 'otwor']);
  assert.equal(ile, 1);
  assert.deepEqual(wywolania[0], ['DELETE', 'umywalkaWieszak']);
  assert.equal(wywolania[1][0], 'INSERT');
});
