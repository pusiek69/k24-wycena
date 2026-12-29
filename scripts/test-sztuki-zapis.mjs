/**
 * LICZBA SZTUK W ZAPISIE WYCENY (29.12.2026).
 *
 *   node --test scripts/test-sztuki-zapis.mjs
 *
 * Od 7.12 klient wpisuje „2 szt.", ale zapis zgłoszenia tę liczbę gubił:
 * mail do Dawida jej nie pokazywał, a „Edytuj tę wycenę" liczyło jedną
 * sztukę. Pilnujemy całego obiegu: zapis → JSON → edytor → ta sama kwota.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { podstawDom, wczytajWidoki } from './lib/widok-tekst.mjs';

podstawDom();
const m = await wczytajWidoki();
const zrodlo = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tresc = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const OPCJE = {
  kuchnia: { pomieszczenie: 'kuchnia', zlew: 'podblat', zlewy: 1, plyta: 'nakladana', otwory: 1, dostawa: 'montaz' },
  lazienka: { pomieszczenie: 'lazienka', zlew: 'nablat', zlewy: 2, plyta: 'brak', otwory: 1, dostawa: 'odbior' },
  parapet: { pomieszczenie: 'parapet', parapet: 'zewnetrzny', zlew: 'brak', zlewy: 1, plyta: 'brak', otwory: 0, dostawa: 'montaz' },
};
const ODCINKI = {
  kuchnia: [{ gl: 60, dl: 250, szt: 2 }, { gl: 90, dl: 200, etykieta: 'Wyspa' }],
  lazienka: [{ gl: 55, dl: 120, szt: 3 }],
  parapet: [{ gl: 25, dl: 150, szt: 4, etykieta: 'Parapet' }, { gl: 30, dl: 90 }],
};
const KLIENT = { imie: 'Anna', telefon: '600100200', email: 'a@example.com', miejscowosc: 'Tarnobrzeg', terminId: 'pilne', telefonZgoda: 'tak', uwagi: '' };

for (const p of Object.keys(OPCJE))
  test(`${p}: kwota z edytora = kwota klienta przy kilku sztukach`, () => {
    let sprawdzone = 0;
    for (const f of m.FIRMY.filter((x) => x.dekory && Object.keys(x.dekory).length)) {
      const dekor = Object.keys(f.dekory)[0];
      const w = m.wycen(f, { dekor, grubosc: Object.keys(f.dekory[dekor])[0], odcinki: ODCINKI[p], opcje: OPCJE[p] });
      if (!w.ok) continue;
      const s = JSON.parse(JSON.stringify(m.szczegolyWyceny(w)));
      const e = m.wycen(f, { dekor, grubosc: s.parametry.grubosc, odcinki: s.parametry.odcinki, opcje: s.parametry.opcje });
      assert.equal(e.razem, w.razem, `${f.nazwa}: edytor liczy inaczej niż klient`);
      sprawdzone++;

      const szt = ODCINKI[p][0].szt;
      const wymiar = new RegExp(`${ODCINKI[p][0].gl}×${ODCINKI[p][0].dl} cm — ${szt} szt\\.`);
      assert.match(tresc(m.mailDoFirmy(KLIENT, s, {})), wymiar);
      assert.match(m.leadTekstem(KLIENT, s, {}), wymiar);
    }
    assert.ok(sprawdzone > 3);
  });

test('edytor: czyta sztuki z linku, ma na nie pole i zapisuje je w ofercie', () => {
  const ed = zrodlo('src/app/oferta-dawida.js');
  assert.match(ed, /etykieta: czystaEtykieta\(o\.etykieta\),\n\s+szt: sztuki\(o\.szt\)/);
  assert.match(ed, /'aria-label': 'liczba sztuk'/);
  assert.equal(ed.match(/odcinki: stan\.odcinki\.map\(odcinekDoZapisu\)/g).length, 2);
  assert.match(ed, /const opisOdcinkow = \(odcinki\) => opisZWyceny/);
});

test('jedna sztuka: zapis bez pola `szt`, jak dotąd', () => {
  const f = m.FIRMY.find((x) => x.dekory && Object.keys(x.dekory).length);
  const dekor = Object.keys(f.dekory)[0];
  const w = m.wycen(f, { dekor, grubosc: Object.keys(f.dekory[dekor])[0], odcinki: [{ gl: 60, dl: 300, szt: 1 }], opcje: OPCJE.kuchnia });
  assert.deepEqual(m.szczegolyWyceny(w).odcinki, [{ gl: 60, dl: 300 }]);
});

test('rozkrój w mailu podpisuje każdą sztukę jej własnym odcinkiem', () => {
  const f = m.FIRMY.find((x) => x.dekory && Object.keys(x.dekory).length);
  const dekor = Object.keys(f.dekory)[0];
  const w = m.wycen(f, { dekor, grubosc: Object.keys(f.dekory[dekor])[0], odcinki: ODCINKI.parapet, opcje: OPCJE.parapet });
  const kawalki = w.pak.uklad.flatMap((p) => p.pasy.flatMap((x) => x.elementy));
  assert.equal(kawalki.filter((k) => k.odcinek === 0 && k.dl === 150).length, 4);
  assert.equal(kawalki.filter((k) => k.odcinek === 1 && k.dl === 90).length, 1);
});

test('rozrys oferty rysuje wszystkie sztuki i podpisuje je czytelnie', () => {
  const el = m.elementyZOdcinkow([{ gl: 25, dl: 150, szt: 3 }], 'parapet');
  const nazwy = m.rozrysuj(el, { szer: 3200, wys: 1600 }).plyty.flatMap((p) => p.elementy.map((e) => e.nazwa)).sort();
  assert.deepEqual(nazwy, ['Parapet 1, szt. 1', 'Parapet 1, szt. 2', 'Parapet 1, szt. 3']);
  assert.equal(m.elementyZOdcinkow([{ gl: 60, dl: 300 }])[0].nazwa, 'Blat 1');
});

test('ścieżka zapasowa: sztuki odczytane ze zdania klienta', () => {
  assert.deepEqual(m.odczytajWymiary('Wymiary parapetu: Parapet 25×150 cm — 3 szt., Parapet 30×90 cm.'), [
    { gl: 25, dl: 150, szt: 3 },
    { gl: 30, dl: 90 },
  ]);
  assert.deepEqual(m.odczytajWymiary('60x250 cm, 2 szt. i 60×300 cm, 60×180 cm.'), [
    { gl: 60, dl: 250, szt: 2 },
    { gl: 60, dl: 300 },
    { gl: 60, dl: 180 },
  ]);
  assert.match(zrodlo('src/app/kroki.js'), /i < sztuki\(o\.szt\)/);
});

test('grubość parapetu według Dawida: 2–3 cm, spiek 12 lub 20 mm', () => {
  for (const r of ['konglomerat', 'naturalny'])
    for (const g of ['20', '30']) assert.equal(m.opisGrubosciParapetu(r, g), '20 lub 30 mm (2–3 cm) — standard na parapet');
  for (const g of ['12', '20']) assert.equal(m.opisGrubosciParapetu('spiek', g), '12 lub 20 mm — standard na parapet');
  assert.match(m.opisGrubosciParapetu('spiek', '8'), /niestandardowa\. Standard na parapet: 12 lub 20 mm/);
  assert.match(zrodlo('src/app/czat.js'), /rodzaj: rodzajMaterialu\(firma\)/);
});
