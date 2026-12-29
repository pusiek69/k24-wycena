/**
 * „ZMIEŃ NA PARAPETY, BO WYCENIAMY PARAPETY, A NIE BLATY"
 * (zlecenie Dawida, 29.12.2026).
 *
 *   node --test scripts/test-parapet-slowa.mjs
 *
 * Przechodzimy całą ścieżkę parapetu — kreator, formularz, karta, oferta,
 * maile — i sprawdzamy WYRENDEROWANY tekst: ani jednego „blatu". Kuchnia
 * i łazienka mają mówić dokładnie to, co dotąd.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { slowa, slowaParapetu, czyParapet } from '../src/engine/slowa.js';
import { podstawDom, tekst, wczytajWidoki } from './lib/widok-tekst.mjs';

podstawDom();
const m = await wczytajWidoki();
const szablon = fs.readFileSync(new URL('../worker/worker.template.js', import.meta.url), 'utf8');

const PARAPET = { pomieszczenie: 'parapet', parapet: 'wewnetrzny', zlew: 'brak', zlewy: 1, plyta: 'brak', otwory: 0, dostawa: 'montaz' };
const KUCHNIA = { pomieszczenie: 'kuchnia', zlew: 'podblat', zlewy: 1, plyta: 'nakladana', otwory: 1, dostawa: 'montaz' };

/** „Blat" w dowolnej odmianie; „nablatowy" i „podblatowy" to inne słowa. */
const BLAT = /(^|[^\p{L}])bla(t|ci)\p{L}*/giu;
const bezBlatu = (t, gdzie) => {
  const trafienia = [...t.matchAll(BLAT)].map((x) => t.slice(Math.max(0, x.index - 40), x.index + 40).replace(/\s+/g, ' '));
  assert.deepEqual(trafienia, [], `${gdzie}: został „blat"`);
};
/** Sama treść maila — bez adresów i stylów. */
const tresc = (html) => html.replace(/<[^>]+>/g, ' ');

const liczby = (opcje, odcinki) =>
  m.FIRMY.filter((f) => f.trybCeny !== 'reczna' && f.dekory && Object.keys(f.dekory).length)
    .map((f) => {
      const dekor = Object.keys(f.dekory)[0];
      return m.wycen(f, { dekor, grubosc: Object.keys(f.dekory[dekor])[0], odcinki, opcje });
    })
    .filter((w) => w.ok);

const SILLS = [{ gl: 25, dl: 150, szt: 3 }];
const DLUGI = [{ gl: 25, dl: 420 }];

test('odmiana: każdy przypadek, wielkość liter i zlepki', () => {
  const pary = {
    'Ten blat, tego blatu, tym blatem, na blacie': 'Ten parapet, tego parapetu, tym parapetem, na parapecie',
    'Blaty, blatów, blatom, blatami, blatach': 'Parapety, parapetów, parapetom, parapetami, parapetach',
    'CHCE BLAT DO 2 TYGODNI': 'CHCE PARAPET DO 2 TYGODNI',
    '20 mm — standard na blat kuchenny': '20 mm — standard na parapet',
    'wycena blatu łazienkowego.': 'wycena parapetu.',
    'zlew nablatowy, podblatowy': 'zlew nablatowy, podblatowy',
    '(blat: 1,1 m²)': '(parapet: 1,1 m²)',
  };
  for (const [z, na] of Object.entries(pary)) assert.equal(slowaParapetu(z), na);
});

test('kuchnia, łazienka i brak pomieszczenia: tekst co do znaku ten sam', () => {
  const t = 'Blat kuchenny, na blacie, dopasowanie do zabudowy';
  for (const p of ['kuchnia', 'lazienka', '', undefined, null]) assert.equal(slowa(p)(t), t);
  assert.ok(czyParapet('parapet') && czyParapet('Parapety') && !czyParapet('kuchnia'));
});

test('słowa nie używają lookbehind — starsze Safari nie wczytałoby strony', () => {
  const kod = fs.readFileSync(new URL('../src/engine/slowa.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(kod, /\(\?<[!=]/);
});

test('silnik: pozycje i ostrzeżenia każdej firmy mówią o parapecie', () => {
  for (const odcinki of [SILLS, DLUGI])
    for (const w of liczby(PARAPET, odcinki))
      bezBlatu(JSON.stringify([w.pozycje, w.ostrzezenia]), w.firma.nazwa);
  assert.match(m.wycen(m.FIRMY[0], { odcinki: [], opcje: PARAPET }).blad, /wymiary parapetu/);
  assert.match(m.wycen(m.FIRMY[0], { odcinki: [], opcje: KUCHNIA }).blad, /wymiary blatu/);
});

test('kreator: materiał, kolekcje, wymiary i szczegóły bez blatu, kuchni i garnków', () => {
  const nic = () => {};
  const kroki = [
    m.pomocnikRodzaj(nic, 'parapet'),
    ...['konglomerat', 'spiek', 'naturalny'].map((r) => m.pomocnikMaterial(nic, r, { plyty: [], pomieszczenie: 'parapet' })),
    m.pomocnikWymiary(nic, 'parapet'),
    ...m.FIRMY.map((f) =>
      m.pomocnikSzczegoly(nic, 'parapet', { grubosci: ['12', '20'], domyslna: '20', opisy: f.opisGrubosci || {}, rodzaj: 'konglomerat' })
    ),
    ...m.FIRMY.map((f) =>
      m.pomocnikSzczegoly(nic, 'parapet', { grubosci: ['12', '20'], domyslna: '12', opisy: f.opisGrubosci || {}, rodzaj: 'spiek' })
    ),
  ];
  for (const k of kroki) {
    // Przycisk „← Kuchnia, łazienka czy parapet?" wraca do pierwszego pytania — zostaje.
    const t = tekst(k).replace(/← Kuchnia, łazienka czy parapet\?/g, '');
    bezBlatu(t, 'kreator');
    assert.doesNotMatch(t, /kuchni|garn|wysp|fartuch/i);
  }
});

for (const dostawa of ['montaz', 'odbior'])
  test(`karta, formularz, oferta i maile parapetu (${dostawa}) bez blatu`, () => {
    for (const odcinki of [SILLS, DLUGI])
      for (const w of liczby({ ...PARAPET, dostawa }, odcinki)) {
        const gdzie = `${w.firma.nazwa} ${odcinki[0].dl} cm`;
        const karta = tekst(m.kartaWyceny(w, { bezAlternatyw: true }));
        bezBlatu(karta, `karta ${gdzie}`);
        assert.doesNotMatch(karta, /wycięci|wysp/i);
        bezBlatu(tekst(m.bramkaWyceny(w)), `formularz ${gdzie}`);

        const s = m.szczegolyWyceny(w);
        const klient = { imie: 'Anna', telefon: '600100200', email: 'a@example.com', miejscowosc: 'Tarnobrzeg', terminId: 'pilne', telefonZgoda: 'tak', pomieszczenie: s.pomieszczenie, uwagi: '' };
        const doKlienta = tresc(m.mailDoKlienta('Anna', m.opisWyceny(w), slowa('parapet')(w.firma.notaKlient || ''), '', s));
        bezBlatu(doKlienta, `mail do klienta ${gdzie}`);
        assert.doesNotMatch(doKlienta, /wycięci/i);
        const doFirmy = tresc(m.mailDoFirmy(klient, s, { wycena: m.opisWyceny(w) }));
        bezBlatu(doFirmy, `mail do Dawida ${gdzie}`);
        assert.match(doFirmy, /KLIENT CHCE PARAPET DO 2 TYGODNI/);
        bezBlatu(m.leadTekstem(klient, s, {}), `mail tekstowy ${gdzie}`);

        const o = {
          opis: '', pomieszczenie: 'parapet', pozycje: s.pozycje, razem: s.razem, odbiorWlasny: s.odbiorWlasny, noty: w.ostrzezenia,
          rozrys: {
            statystyki: { plyt: 1, plytM2: 5, elementyM2: 1, odpadM2: 4, wykorzystanieProc: 20 },
            plyty: [{ nr: 1, szer: 3200, wys: 1600, poleElementowMm2: 1e6, elementy: m.elementyZOdcinkow(odcinki, 'parapet').map((e) => ({ ...e, x: 0, y: 0 })) }],
          },
          warianty: [{ opis: 'Inny kamień', material: 'Inny', razem: 1000 }],
        };
        const oferta = tekst(m.kartaOferty(o));
        bezBlatu(oferta, `oferta ${gdzie}`);
        assert.match(oferta, /te same parapety/);
        const mail = tresc(m.mailOferty('Anna', o, 'https://kam24h.pl/oferta#x'));
        bezBlatu(mail, `mail z ofertą ${gdzie}`);
        assert.doesNotMatch(oferta + mail, /kuchni/i);
      }
  });

test('sam kontakt bez wyceny też wie, że chodzi o parapet', () => {
  bezBlatu(tekst(m.bramkaKontaktu({ pomieszczenie: 'parapet' })), 'formularz bez wyceny');
  assert.match(tekst(m.bramkaKontaktu({})), /Kiedy planujesz blat\? \*/);
  const czat = fs.readFileSync(new URL('../src/app/czat.js', import.meta.url), 'utf8');
  assert.match(czat, /bramkaKontaktu\(\{ transkrypcja, pomieszczenie: stan\.pomieszczenie \}\)/);
  assert.match(fs.readFileSync(new URL('../src/app/bramka.js', import.meta.url), 'utf8'), /uwaga: s\(w\?\.firma\?\.notaKlient/);
  assert.match(szablon, /szczegoly\?\.pomieszczenie \|\| d\.pomieszczenie/);
  assert.match(szablon, /slowa\(pomieszczenie\)\('Pana\/Pani wycena blatu/);
});

test('SMS po ofercie: parapet, dalej jeden segment', async () => {
  const { wyslijSmsOferta } = await import('../worker/sms.js');
  const wyslane = [];
  const env = {
    MOST_SEKRET: 'x',
    SMS_MOST_WORKER: { fetch: async (r) => (wyslane.push((await r.json()).tresc), new Response('{}')) },
  };
  await wyslijSmsOferta(env, '600100200', 'parapet');
  await wyslijSmsOferta(env, '600100200', 'kuchnia');
  assert.match(wyslane[0], /wycena parapetu zostala/);
  assert.ok(wyslane[0].length <= 160);
  assert.match(wyslane[1], /wycena blatu zostala/);
  assert.match(szablon, /wyslijSmsOferta\(env, klient\.telefon, o\.pomieszczenie\)/);
});

test('kuchnia: karta, formularz, oferta i maile dalej mówią o blacie', () => {
  const w = liczby(KUCHNIA, [{ gl: 60, dl: 300 }])[0];
  const karta = tekst(m.kartaWyceny(w, { bezAlternatyw: true }));
  assert.match(karta, /\(blat: 1,8 m²\)/);
  assert.match(karta, /wyspach i blatach łączonych/);
  assert.match(karta, /Docięcie, obróbka krawędzi, wycięcia, transport i montaż u klienta\./);
  assert.match(tekst(m.bramkaWyceny(w)), /Kiedy planujesz blat\? \*/);
  assert.match(tekst(m.pomocnikRodzaj(() => {}, 'kuchnia')), /Najczęstszy wybór na blat kuchenny\./);
  assert.match(m.brakuje({ plytZostalo: 1 }, 2), /^Ten blat wymaga/);
  assert.match(m.brakuje({ plytZostalo: 1 }, 2, 'parapet'), /^Ten parapet wymaga[\s\S]*rozłożyć parapet\.$/);
  assert.equal(m.elementyZOdcinkow([{ gl: 60, dl: 300 }])[0].nazwa, 'Blat 1');
});
