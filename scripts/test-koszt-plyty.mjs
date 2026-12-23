/**
 * KOSZT PŁYTY W EDYTORZE WŁAŚCICIELA (zlecenie Dawida, 23.12.2026).
 *
 *   npm run worker && node --test scripts/test-koszt-plyty.mjs
 *
 * Dwie rzeczy do upilnowania: że kwota jest policzona dobrze i że nikt poza
 * Dawidem jej nie zobaczy. Procenty w testach są zmyślone.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { wczytajSilnik } from './lib/silnik.mjs';
import { MATERIALY, oczyscKoszty, policzKosztPlyty } from '../src/app/koszt-plyty.js';
import { podpisz } from '../worker/panel.js';

const plik = (s) => fs.readFileSync(new URL('../' + s, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const { FIRMY, wycen } = await wczytajSilnik();
const blisko = (a, b, opis) => assert.ok(Math.abs(a - b) < 0.01, `${opis || ''} ${a} ≠ ${b}`);

// Dzień poza kampaniami, żeby test nie zależał od kalendarza.
const DZIEN = '2020-01-01';
const wycena = (slug, opcje = {}, nadpisz = {}) => {
  const firma = { ...FIRMY.find((f) => f.slug === slug), ...nadpisz };
  const dekor = nadpisz._dekor || Object.keys(firma.dekory)[0];
  const grubosc = Object.keys(firma.dekory[dekor]).find((g) => !(firma.pomijGrubosci || []).includes(g));
  const w = wycen(firma, { dekor, grubosc, odcinki: [{ gl: 60, dl: 250 }], opcje }, DZIEN);
  assert.ok(w.ok, w.blad);
  return w;
};

test('lista materiałów w panelu zgadza się z firmami w kalkulatorze', () => {
  assert.deepEqual(MATERIALY, FIRMY.map((f) => [f.slug, f.nazwa]).sort((a, b) => a[0].localeCompare(b[0])));
});

test('oba sposoby liczenia dają cenę zakupu netto za kupione płyty', () => {
  const w = wycena('technistone');
  const netto = w.materialBrutto / (1 + w.stawkaVat);
  const dodaje = policzKosztPlyty(w, { slug: 'technistone', koszty: oczyscKoszty({ technistone: { sposob: 'dodaje', procent: 25 } }) });
  blisko(dodaje.netto, netto / 1.25);
  blisko(dodaje.brutto, (netto / 1.25) * 1.23, 'faktura od dostawcy ma 23%, nie 8%');
  blisko(dodaje.nettoM2 * w.m2Platne, dodaje.netto);
  const upust = policzKosztPlyty(w, { slug: 'technistone', koszty: oczyscKoszty({ technistone: { sposob: 'upust', procent: 20 } }) });
  blisko(upust.netto, netto * 0.8);
});

test('przykład Dawida: zakup 1000 netto = 1230 z VAT, klient 1300 netto = 1404 z VAT', () => {
  const w = { ok: true, m2Platne: 1, materialBrutto: 1404, stawkaVat: 0.08, pozycje: [] };
  const k = policzKosztPlyty(w, { slug: 'dekton', koszty: oczyscKoszty({ dekton: { procent: 30 } }) });
  blisko(k.netto, 1000);
  blisko(k.brutto, 1230);
  blisko(k.klientNetto - k.netto, 300);
});

test('koszt nie zależy od stawki VAT klienta', () => {
  const koszty = oczyscKoszty({ technistone: { sposob: 'dodaje', procent: 25 } });
  const a = policzKosztPlyty(wycena('technistone', { dostawa: 'montaz' }), { slug: 'technistone', koszty });
  const b = policzKosztPlyty(wycena('technistone', { dostawa: 'odbior' }), { slug: 'technistone', koszty });
  blisko(a.netto, b.netto);
});

test('dopłata dostawcy za wykończenie wchodzi do kosztu, nasza praca nie', () => {
  const pacific = FIRMY.find((f) => f.slug === 'pacific');
  const _dekor = pacific.opcje.find((o) => o.id === 'mat').tylkoDekory.find((d) => pacific.dekory[d]);
  const koszty = oczyscKoszty({ pacific: { sposob: 'dodaje', procent: 0 }, technistone: { sposob: 'dodaje', procent: 0 } });
  const bez = policzKosztPlyty(wycena('pacific', {}, { _dekor }), { slug: 'pacific', koszty });
  const z = policzKosztPlyty(wycena('pacific', { mat: true }, { _dekor }), { slug: 'pacific', koszty });
  assert.ok(z.netto > bez.netto, 'dopłata z cennika dostawcy zniknęła z kosztu');

  const t = policzKosztPlyty(wycena('technistone', { mat: true, otwory: 3 }), { slug: 'technistone', koszty });
  blisko(t.netto, policzKosztPlyty(wycena('technistone'), { slug: 'technistone', koszty }).netto);
});

test('promocja ma własny procent, a bez niego wynik mówi o tym wprost', () => {
  const w = { ...wycena('technistone'), promo: { nazwa: 'x' } };
  const netto = w.materialBrutto / (1 + w.stawkaVat);
  const zPromo = policzKosztPlyty(w, { slug: 'technistone', koszty: oczyscKoszty({ technistone: { procent: 25, promo: 10 } }) });
  blisko(zPromo.netto, netto / 1.1);
  assert.equal(zPromo.zrodlo, 'panel');
  const bez = policzKosztPlyty(w, { slug: 'technistone', koszty: oczyscKoszty({ technistone: { procent: 25 } }) });
  assert.equal(bez.zrodlo, 'panel-bez-promocji');
});

test('cena wpisana ręcznie wygrywa, a nieznany koszt jest nieznany', () => {
  const w = wycena('technistone');
  const koszty = oczyscKoszty({ technistone: { procent: 25 } });
  blisko(policzKosztPlyty(w, { slug: 'technistone', koszty, recznaM2: 100 }).netto, 100 * w.m2Platne);
  assert.equal(policzKosztPlyty(w, { slug: 'dekton', koszty }), null);
  assert.equal(policzKosztPlyty(w, { slug: null, koszty }), null);
  assert.equal(policzKosztPlyty({ ok: false }, { slug: 'technistone', koszty }), null);
});

test('puste pole to brak danych, nie zero; śmieci odpadają', () => {
  assert.deepEqual(oczyscKoszty({ dekton: { sposob: 'dodaje', procent: '', promo: ' ' } }), {});
  assert.deepEqual(oczyscKoszty({ dekton: { sposob: 'upust', procent: 100 }, obca: { procent: 5 }, pacific: { procent: -1 } }), {});
  assert.deepEqual(oczyscKoszty({ dekton: { sposob: 'hak', procent: '12,5' } }), { dekton: { sposob: 'dodaje', procent: 12.5, promo: null } });
});

/* ─────────────────────────────────── worker: kto dostaje te liczby */

const { default: worker } = await import('../worker/worker.js');

function srodowisko() {
  const db = new DatabaseSync(':memory:');
  db.exec(plik('worker/schema.sql'));
  const BAZA = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      let dane = [];
      const api = {
        bind: (...a) => ((dane = a), api),
        run: async () => ({ meta: { changes: Number(stmt.run(...dane).changes) } }),
        first: async () => stmt.get(...dane) ?? null,
        all: async () => ({ results: stmt.all(...dane) }),
      };
      return api;
    },
  };
  return { BAZA, PANEL_HASLO: 'testowe-haslo', ALLOWED_ORIGIN: 'https://kam24h.pl' };
}
const ctx = { waitUntil() {}, passThroughOnException() {} };
const wolaj = (env, sciezka, cialo, cookie = '') =>
  worker.fetch(
    new Request('https://k24h.example' + sciezka, {
      method: cialo ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', origin: 'https://kam24h.pl', cookie },
      ...(cialo ? { body: JSON.stringify(cialo) } : {}),
    }),
    env,
    ctx
  );

test('droga: panel zapisuje → edytor z podpisem czyta → nikt inny', async () => {
  const env = srodowisko();
  const wygasa = Date.now() + 60000;
  const cookie = `k24h_panel=${wygasa}.${await podpisz(env.PANEL_HASLO, 'panel|' + wygasa)}`;
  const koszty = { dekton: { sposob: 'dodaje', procent: 41.7, promo: null } };

  assert.equal((await wolaj(env, '/panel/api/koszty', { koszty })).status, 401);
  assert.equal((await wolaj(env, '/panel/api/koszty')).status, 401);
  assert.equal((await wolaj(env, '/panel/api/koszty', { koszty }, cookie)).status, 200);
  assert.deepEqual((await (await wolaj(env, '/panel/api/koszty', null, cookie)).json()).koszty, koszty);

  // leadId 0 to wycena testowa — tam podgląd kosztu też ma działać.
  for (const leadId of [0, 7]) {
    const podpis = await podpisz(env.PANEL_HASLO, `oferta|${leadId}|${wygasa}`);
    const odp = await wolaj(env, '/koszt-plyty', { leadId, exp: wygasa, podpis });
    assert.equal(odp.status, 200);
    assert.equal(odp.headers.get('cache-control'), 'no-store');
    assert.deepEqual((await odp.json()).koszty, koszty);
  }

  const stary = Date.now() - 1;
  for (const zle of [
    {},
    { leadId: 7, exp: wygasa, podpis: 'x'.repeat(64) },
    { leadId: 7, exp: stary, podpis: await podpisz(env.PANEL_HASLO, `oferta|7|${stary}`) },
  ]) {
    const odp = await wolaj(env, '/koszt-plyty', zle);
    assert.equal(odp.status, 403);
    assert.doesNotMatch(await odp.text(), /41\.7/);
  }
  assert.doesNotMatch(await (await wolaj(env, '/ustawienia', {})).text(), /41\.7|koszt/);
});

test('koszt nie wchodzi do oferty ani do parametrów, które dostaje klient', () => {
  const ed = plik('src/app/oferta-dawida.js');
  const zamroz = ed.slice(ed.indexOf('function zamrozOferte('), ed.indexOf('function etykietaOdcinkaWiersz('));
  assert.ok(zamroz.length > 1000);
  assert.doesNotMatch(zamroz, /stan\.koszt|policzKoszt/);
  const wyslij = ed.slice(ed.indexOf('async function doWorkera('), ed.indexOf('const opisBledu'));
  assert.doesNotMatch(wyslij, /koszt/i);
  assert.match(ed, /w\.ok \? blokKosztu\(stan, w, oferta\)/, 'blok istnieje, ale nikt go nie rysuje');
});
