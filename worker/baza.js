/**
 * ══════════════════════════════════════════════════════════════════════════
 *  BAZA KLIENTÓW — zapis i odczyt (Cloudflare D1)
 *
 *  Schemat: worker/schema.sql
 *
 *  ZASADA NADRZĘDNA: zapis do bazy nie ma prawa przewrócić wysyłki maili.
 *  Każde wywołanie z /lead jest opakowane w try/catch po stronie workera,
 *  a funkcje tutaj nie rzucają niczym, czego nie da się złapać.
 *
 *  DEDUPLIKACJA: klient rozpoznawany jest po numerze telefonu (9 cyfr)
 *  albo po mailu. Kolejna wycena dokleja się do istniejącej karty, zamiast
 *  zakładać drugą — dzięki temu w panelu widać historię, a nie listę
 *  powtórzeń tego samego człowieka.
 * ══════════════════════════════════════════════════════════════════════════
 */

// Lista planowanych terminów mieszka po stronie frontu — panel, mail
// i formularz mają pokazywać dokładnie to samo. Patrz src/app/termin.js.
import { znanyTermin } from '../src/app/termin.js';
import { znanyKanal } from '../src/app/kontakt-telefon.js';
import { oczyscKoszty } from '../src/app/koszt-plyty.js';

/** Lejek sprzedaży. Kolejność ma znaczenie — w tej kolejności stoją w panelu. */
export const STATUSY = [
  { id: 'nowy', nazwa: 'Nowy' },
  { id: 'cieply', nazwa: 'Ciepły' },
  { id: 'pomiar', nazwa: 'Pomiar umówiony' },
  { id: 'oferta', nazwa: 'Oferta wysłana' },
  { id: 'wygrany', nazwa: 'Wygrany' },
  { id: 'przegrany', nazwa: 'Przegrany' },
  { id: 'fake', nazwa: 'Fake' },
];

/**
 * TEMAT SPRAWY — wyłącznie dla kart zakładanych ręcznie w panelu
 * (zlecenie Dawida, 16.09.2026). Przy zgłoszeniu z kalkulatora rodzaj
 * roboty wynika z samej wyceny, więc tam tego pola nie ruszamy.
 */
export const TEMATY = [
  { id: 'blat_kuchenny', nazwa: 'Blat kuchenny' },
  { id: 'blat_lazienkowy', nazwa: 'Blat łazienkowy' },
  { id: 'nagrobek', nazwa: 'Nagrobek' },
  { id: 'inne', nazwa: 'Inne' },
];

const NAZWY_TEMATOW = Object.fromEntries(TEMATY.map((t) => [t.id, t.nazwa]));
export const znanyTemat = (t) => TEMATY.some((x) => x.id === t);

/** Źródło karty założonej w panelu — po nim panel poznaje „dodany ręcznie". */
export const ZRODLO_RECZNE = 'biuro';

/** Statusy, których kwoty sumują się do „ile wisi w lejku". */
export const W_LEJKU = ['cieply', 'oferta'];

const NAZWY_STATUSOW = Object.fromEntries(STATUSY.map((s) => [s.id, s.nazwa]));
export const znanyStatus = (s) => STATUSY.some((x) => x.id === s);

/** Maile testowe Dawida — zgłoszenia z nich to prawie zawsze próba działania. */
const MAILE_TESTOWE = ['kamieniarstwo24h@gmail.com', 'pusiex69@gmail.com'];

/** Ile miesięcy trzymamy kartę bez żadnego ruchu (decyzja Dawida, 19.08.2026). */
export const RETENCJA_MIESIECY = 24;

/* ─────────────────────────────────────────────────────── klucze i drobiazgi */

/**
 * Numer do porównań: same cyfry, bez kierunkowego. „+48 796 991 128",
 * „0048796991128" i „796-991-128" to ten sam klient.
 */
export function kluczTelefonu(telefon) {
  let c = String(telefon || '').replace(/\D/g, '');
  if (c.startsWith('0048')) c = c.slice(4);
  else if (c.startsWith('48') && c.length > 9) c = c.slice(2);
  return c.length >= 9 ? c.slice(-9) : c;
}

export const kluczEmaila = (email) => String(email || '').trim().toLowerCase();

const teraz = () => new Date().toISOString();
const dzis = () => new Date().toISOString().slice(0, 10);
const liczba = (x) => Math.round(Number(x) || 0);

/** Data sprzed N miesięcy w ISO — do retencji. */
function przedMiesiacami(ile) {
  const d = new Date();
  d.setMonth(d.getMonth() - ile);
  return d.toISOString();
}

/* ───────────────────────────────────────────────────────────────── zapis */

/**
 * Zapisuje zgłoszenie z kalkulatora. Zwraca { klientId, nowy } albo null,
 * gdy bazy nie ma (np. lokalne uruchomienie bez bindowania D1).
 *
 * @param {any} env      środowisko workera (env.BAZA to baza D1)
 * @param {object} lead  { imie, telefon, email, miejscowosc, kwota, opis,
 *                         szczegoly, zrodlo, partnerKod }
 */
export async function zapiszLead(env, lead) {
  const baza = env.BAZA;
  if (!baza) return null;

  const telefon = String(lead.telefon || '').trim();
  const email = String(lead.email || '').trim();
  const tk = kluczTelefonu(telefon);
  const ek = kluczEmaila(email);
  const czas = teraz();

  const istniejacy = await znajdzKlienta(baza, tk, ek);
  const flagi = await wykryjFlagi(baza, { tk, ek, telefon, istniejacy });

  const s = lead.szczegoly && typeof lead.szczegoly === 'object' ? lead.szczegoly : {};
  // Planowany termin realizacji — do bazy wpuszczamy WYŁĄCZNIE znane
  // wartości, bo panel rysuje po nich kolumnę i filtr. Cokolwiek innego
  // (stary klient, podrobione żądanie) zapisujemy jako puste.
  const termin = znanyTermin(lead.termin) ? String(lead.termin || '') : '';
  /*
   * ZGODA NA TELEFON (01.09.2026) — ta sama zasada co przy terminie:
   * do bazy wpuszczamy wyłącznie znane wartości, bo panel rysuje po nich
   * plakietkę. Cokolwiek innego zapisujemy jako puste, czyli „nie pytaliśmy" —
   * a to NIE jest zgoda na telefon.
   */
  const telefonZgoda = znanyKanal(lead.telefonZgoda) ? String(lead.telefonZgoda || '') : '';
  const kwota = liczba(lead.kwota || s.razem);
  const zrodlo = czytelneZrodlo(lead.zrodlo);
  // PROGRAM PARTNERSKI (26.10.2026): kod zwalidowany już w obsluzLead
  // (istnieje, aktywny, w okresie przypisania) — tu tylko zapis.
  const partnerKod = String(lead.partnerKod || '');

  let klientId = istniejacy?.id ?? null;
  let nowy = false;

  if (klientId) {
    await baza
      .prepare(
        `UPDATE klienci SET imie = COALESCE(NULLIF(?, ''), imie),
                            telefon = COALESCE(NULLIF(?, ''), telefon),
                            email = COALESCE(NULLIF(?, ''), email),
                            miejscowosc = COALESCE(NULLIF(?, ''), miejscowosc),
                            telefon_klucz = COALESCE(NULLIF(?, ''), telefon_klucz),
                            email_klucz = COALESCE(NULLIF(?, ''), email_klucz),
                            flagi = ?, wycen = wycen + 1,
                            kwota_ostatnia = ?, kwota_max = MAX(kwota_max, ?),
                            -- Termin nadpisujemy tylko, gdy klient go teraz
                            -- podał: druga wycena bez zaznaczenia nie ma
                            -- prawa skasować tego, co powiedział za pierwszym.
                            termin = COALESCE(NULLIF(?, ''), termin),
                            -- ⚠ Zgodę na telefon nadpisujemy TYLKO wtedy, gdy
                            -- klient teraz coś zaznaczył. Druga wycena bez
                            -- odpowiedzi nie ma prawa skasować „nie dzwonić",
                            -- które powiedział za pierwszym razem — to jest
                            -- dokładnie ten telefon, którego Dawid chce uniknąć.
                            telefon_zgoda = COALESCE(NULLIF(?, ''), telefon_zgoda),
                            -- PIERWSZY partner wygrywa: raz przypisanej karty
                            -- kolejny kod nie podbiera (decyzja Dawida).
                            partner_kod = CASE WHEN partner_kod = '' THEN ? ELSE partner_kod END,
                            ruch = ?
         WHERE id = ?`
      )
      .bind(
        String(lead.imie || '').trim(),
        telefon,
        email,
        String(lead.miejscowosc || '').trim(),
        tk,
        ek,
        JSON.stringify([...new Set([...bezpieczneFlagi(istniejacy.flagi), ...flagi])]),
        kwota,
        kwota,
        termin,
        telefonZgoda,
        partnerKod,
        czas,
        klientId
      )
      .run();
  } else {
    nowy = true;
    const wynik = await baza
      .prepare(
        `INSERT INTO klienci (imie, telefon, email, miejscowosc, telefon_klucz, email_klucz,
                              status, zrodlo, zrodlo_szczegol, flagi, wycen,
                              kwota_ostatnia, kwota_max, termin, telefon_zgoda,
                              partner_kod, utworzono, ruch)
         VALUES (?, ?, ?, ?, ?, ?, 'nowy', ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        String(lead.imie || '').trim(),
        telefon,
        email,
        String(lead.miejscowosc || '').trim(),
        tk,
        ek,
        zrodlo.typ,
        zrodlo.szczegol,
        JSON.stringify(flagi),
        kwota,
        kwota,
        termin,
        telefonZgoda,
        partnerKod,
        czas,
        czas
      )
      .run();
    klientId = wynik.meta?.last_row_id ?? null;
  }

  if (!klientId) return null;

  await baza
    .prepare(
      `INSERT INTO wyceny (klient_id, utworzono, kwota, firma, dekor, grubosc,
                           m2, mb, pomieszczenie, odbior, kod_plyty, opis, kategoria)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      klientId,
      czas,
      kwota,
      String(s.firma || ''),
      String(s.dekor || ''),
      String(s.grubosc || ''),
      Number(s.m2Blatu || 0),
      Number(s.mb || 0),
      String(lead.pomieszczenie || s.pomieszczenie || ''),
      s.odbiorWlasny ? 1 : 0,
      String(s.kodPlyty || ''),
      String(lead.opis || '').slice(0, 500),
      String(s.rodzaj || '')
    )
    .run();

  // Parametry wejściowe wyceny — z nich „Powtórz wycenę" w panelu odtwarza
  // kalkulator. Osobny UPDATE, żeby nie ruszać zgodności INSERT-u wyżej.
  if (s.parametry && typeof s.parametry === 'object') {
    try {
      await baza
        .prepare(
          `UPDATE wyceny SET dane = ? WHERE id =
             (SELECT id FROM wyceny WHERE klient_id = ? ORDER BY utworzono DESC, id DESC LIMIT 1)`
        )
        .bind(JSON.stringify(s.parametry).slice(0, 4000), klientId)
        .run();
    } catch {
      /* parametry to bonus — bez nich lead i tak jest kompletny */
    }
  }

  if (!nowy) {
    await dopiszNotatke(baza, klientId, 'system', `Kolejna wycena: ${opisWyceny(s, kwota)}`);
  }

  return { klientId, nowy };
}

/**
 * ══════════════════════════════════════════════════════════════════════════
 *  KLIENT DODANY RĘCZNIE W PANELU  (zlecenie Dawida, 16.09.2026)
 *
 *  „Chcę w kalkulatorze zbierać WSZYSTKICH klientów — czasem klient
 *   przychodzi do biura i chcę móc go wpisać ręcznie w panelu."
 *
 *  Karta ląduje w tej samej tabeli co zgłoszenia z kalkulatora, więc lejek,
 *  filtry, CSV, retencja i sekcja „Na dziś" widzą ją bez żadnej zmiany.
 *  Różnica jest jedna: `zrodlo = 'biuro'` i brak wyceny.
 *
 *  DEDUPLIKACJA JEST TU WAŻNIEJSZA NIŻ PRZY LEADZIE. Klient, który
 *  wcześniej liczył blat na stronie, a teraz przyszedł do biura, to ten sam
 *  człowiek — gdyby powstała druga karta, Dawid dzwoniłby dwa razy i nie
 *  widziałby, że wycena już jest. Dlatego szukamy po tym samym kluczu
 *  telefonu i maila co `zapiszLead`, a przy trafieniu DOPISUJEMY się do
 *  istniejącej karty i mówimy o tym wprost w odpowiedzi.
 *
 *  Zwraca { ok, klientId, nowy, istnial } albo { ok: false, blad }.
 * ══════════════════════════════════════════════════════════════════════════
 */
export async function dodajKlientaRecznie(env, dane, opcje = {}) {
  // PROGRAM PARTNERSKI (26.10.2026): /partner używa tej samej drogi, tylko
  // z własnym źródłem — lejek, filtry i deduplikacja działają bez zmian.
  const zrodloKarty = String(opcje.zrodlo || ZRODLO_RECZNE);
  const zrodloSzczegol = String(opcje.zrodloSzczegol || 'dodany w panelu');
  const baza = env.BAZA;
  if (!baza) return { ok: false, blad: 'Panel nie ma podpiętej bazy.' };

  const d = dane && typeof dane === 'object' ? dane : {};
  const imie = String(d.imie || '').trim().slice(0, 120);
  const telefon = String(d.telefon || '').trim().slice(0, 40);
  const email = String(d.email || '').trim().slice(0, 160);
  const miejscowosc = String(d.miejscowosc || '').trim().slice(0, 80);
  const notatka = String(d.notatka || '').trim().slice(0, 2000);
  const temat = znanyTemat(d.temat) ? String(d.temat) : '';
  /*
   * Kratka „zgoda na telefon" w biurze: zaznaczona = klient się zgodził.
   * NIEzaznaczoną zapisujemy jako PUSTE („nie pytaliśmy"), nigdy jako 'nie'.
   * „Nie dzwonić" to wyraźna odmowa klienta i nie wolno jej domniemywać
   * z tego, że Dawid nie kliknął kratki — panel pokazałby wtedy czerwone
   * NIE DZWONIĆ komuś, kto o tym nie powiedział ani słowa.
   */
  const telefonZgoda = d.telefonZgoda === true || d.telefonZgoda === 'tak' ? 'tak' : '';

  // Minimum obowiązkowe: imię i telefon. Reszta jest dobrowolna, bo formularz
  // wypełnia się przy kliencie stojącym przy biurku.
  if (!imie) return { ok: false, blad: 'Wpisz imię i nazwisko.' };
  const tk = kluczTelefonu(telefon);
  if (tk.length !== 9) return { ok: false, blad: 'Telefon musi mieć 9 cyfr.' };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return { ok: false, blad: 'Adres e-mail wygląda na niepełny.' };

  const ek = kluczEmaila(email);
  const czas = teraz();
  const istniejacy = await baza
    .prepare(
      `SELECT id, imie, telefon, email, miejscowosc, temat, wycen FROM klienci
        WHERE telefon_klucz = ?1 OR (?2 <> '' AND email_klucz = ?2) LIMIT 1`
    )
    .bind(tk, ek)
    .first();

  if (istniejacy?.id) {
    const zmiany = [
      ['imię', istniejacy.imie, imie],
      ['telefon', istniejacy.telefon, telefon],
      ['mail', istniejacy.email, email],
      ['miejscowość', istniejacy.miejscowosc, miejscowosc],
    ]
      .filter(([, stare, nowe]) => nowe && String(stare || '') !== nowe)
      .map(([co, stare, nowe]) => `${co}: ${stare || '—'} → ${nowe}`);

    await baza
      .prepare(
        `UPDATE klienci SET imie = COALESCE(NULLIF(?, ''), imie),
                            telefon = COALESCE(NULLIF(?, ''), telefon),
                            email = COALESCE(NULLIF(?, ''), email),
                            miejscowosc = COALESCE(NULLIF(?, ''), miejscowosc),
                            telefon_klucz = COALESCE(NULLIF(?, ''), telefon_klucz),
                            email_klucz = COALESCE(NULLIF(?, ''), email_klucz),
                            temat = COALESCE(NULLIF(?, ''), temat),
                            -- Zgodę tylko DOPISUJEMY: pusta kratka nie ma prawa
                            -- skasować „nie dzwonić" z formularza na stronie.
                            telefon_zgoda = COALESCE(NULLIF(?, ''), telefon_zgoda),
                            ruch = ?
          WHERE id = ?`
      )
      .bind(imie, telefon, email, miejscowosc, tk, ek, temat, telefonZgoda, czas, istniejacy.id)
      .run();

    await dopiszNotatke(
      baza,
      istniejacy.id,
      'system',
      ['Klient z biura — karta już istniała, dopisano do niej.', ...zmiany].join(' ')
    );
    if (notatka) await dopiszNotatke(baza, istniejacy.id, 'dawid', notatka);

    return { ok: true, klientId: istniejacy.id, nowy: false, istnial: true, wycen: istniejacy.wycen };
  }

  const wynik = await baza
    .prepare(
      `INSERT INTO klienci (imie, telefon, email, miejscowosc, telefon_klucz, email_klucz,
                            status, zrodlo, zrodlo_szczegol, flagi, wycen,
                            kwota_ostatnia, kwota_max, temat, telefon_zgoda, utworzono, ruch)
       VALUES (?, ?, ?, ?, ?, ?, 'nowy', ?, ?, '[]', 0, 0, 0, ?, ?, ?, ?)`
    )
    .bind(imie, telefon, email, miejscowosc, tk, ek, zrodloKarty, zrodloSzczegol, temat, telefonZgoda, czas, czas)
    .run();

  const klientId = wynik.meta?.last_row_id ?? null;
  if (!klientId) return { ok: false, blad: 'Nie udało się zapisać karty.' };

  await dopiszNotatke(
    baza,
    klientId,
    'system',
    `Dodany ręcznie w panelu (biuro)${temat ? ` — ${NAZWY_TEMATOW[temat]}` : ''}`
  );
  if (notatka) await dopiszNotatke(baza, klientId, 'dawid', notatka);

  return { ok: true, klientId, nowy: true, istnial: false, wycen: 0 };
}

const opisWyceny = (s, kwota) =>
  [s.firma, s.dekor, kwota ? `${kwota} zł` : ''].filter(Boolean).join(' · ') || 'zapytanie bez kwoty';

/** Karta rozpoznawana po telefonie ALBO mailu; numer jest silniejszy. */
async function znajdzKlienta(baza, tk, ek) {
  if (tk) {
    const poTelefonie = await baza
      .prepare(`SELECT id, flagi FROM klienci WHERE telefon_klucz = ? LIMIT 1`)
      .bind(tk)
      .first();
    if (poTelefonie) return poTelefonie;
  }
  if (ek) {
    return await baza
      .prepare(`SELECT id, flagi FROM klienci WHERE email_klucz = ? LIMIT 1`)
      .bind(ek)
      .first();
  }
  return null;
}

const bezpieczneFlagi = (json) => {
  try {
    const x = JSON.parse(json || '[]');
    return Array.isArray(x) ? x : [];
  } catch {
    return [];
  }
};

/**
 * Szare flagi — podpowiedź, nie wyrok. Statusu nie ustawiamy automatycznie
 * na „fake": decyzję podejmuje Dawid, my tylko zwracamy uwagę.
 */
async function wykryjFlagi(baza, { tk, ek, telefon, istniejacy }) {
  const flagi = [];
  if (MAILE_TESTOWE.includes(ek)) flagi.push('test');
  if (kluczTelefonu(telefon).length !== 9) flagi.push('telefon');

  // Dwa zgłoszenia z tego samego numeru w kwadrans to zwykle klikanie
  // w kółko albo bot — nie mylić z klientem wracającym po tygodniu.
  if (istniejacy?.id) {
    const swieze = await baza
      .prepare(
        `SELECT COUNT(*) AS ile FROM wyceny
         WHERE klient_id = ? AND utworzono > datetime('now', '-15 minutes')`
      )
      .bind(istniejacy.id)
      .first();
    if ((swieze?.ile ?? 0) >= 1) flagi.push('dubel');
  }
  return flagi;
}

/**
 * Źródło wizyty. Gdy klient nie zgodził się na marketing, przeglądarka
 * przysyła { typ: 'nieznane' } — i tak to zapisujemy, bez kombinowania.
 */
function czytelneZrodlo(zrodlo) {
  const z = zrodlo && typeof zrodlo === 'object' ? zrodlo : {};
  const typ = ['ads', 'organiczne', 'nieznane'].includes(z.typ) ? z.typ : 'nieznane';
  const szczegol = [z.gclid ? `gclid` : '', z.utm_source || '', z.utm_campaign || '', z.referrer || '']
    .filter(Boolean)
    .join(' · ')
    .slice(0, 200);
  return { typ, szczegol };
}

async function dopiszNotatke(baza, klientId, autor, tresc) {
  await baza
    .prepare(`INSERT INTO notatki (klient_id, utworzono, autor, tresc) VALUES (?, ?, ?, ?)`)
    .bind(klientId, teraz(), autor, String(tresc).slice(0, 2000))
    .run();
  await baza.prepare(`UPDATE klienci SET ruch = ? WHERE id = ?`).bind(teraz(), klientId).run();
}

/* ──────────────────────────────────────────────────────────────── odczyt */

/** Liczniki i kwoty do paska na górze panelu. */
export async function podsumowanie(env) {
  const baza = env.BAZA;
  const wiersze = await baza
    .prepare(`SELECT status, COUNT(*) AS ile, SUM(kwota_ostatnia) AS kwota FROM klienci GROUP BY status`)
    .all();

  const wg = {};
  for (const s of STATUSY) wg[s.id] = { nazwa: s.nazwa, ile: 0, kwota: 0 };
  for (const w of wiersze.results || []) {
    if (!wg[w.status]) wg[w.status] = { nazwa: w.status, ile: 0, kwota: 0 };
    wg[w.status].ile = w.ile;
    wg[w.status].kwota = liczba(w.kwota);
  }

  const wLejku = W_LEJKU.reduce((suma, id) => suma + (wg[id]?.kwota || 0), 0);
  const naDzisIle = await baza
    .prepare(`SELECT COUNT(*) AS ile FROM klienci WHERE oddzwonic IS NOT NULL AND oddzwonic <= ?`)
    .bind(dzis())
    .first();

  const ostatnie = await odczytajMeta(baza, 'ostatnie-wejscie');
  const nowych = ostatnie
    ? (
        await baza
          .prepare(`SELECT COUNT(*) AS ile FROM klienci WHERE utworzono > ?`)
          .bind(ostatnie)
          .first()
      )?.ile ?? 0
    : 0;

  return { statusy: wg, wLejku, naDzis: naDzisIle?.ile ?? 0, nowych, odKiedy: ostatnie || null };
}

/**
 * Lista kart. Filtry są opcjonalne; „naDzis" ma pierwszeństwo, bo to
 * najważniejszy widok w panelu.
 */
export async function lista(env, filtry = {}) {
  const warunki = [];
  const dane = [];

  if (filtry.naDzis) {
    warunki.push(`oddzwonic IS NOT NULL AND oddzwonic <= ?`);
    dane.push(dzis());
  }
  if (filtry.status && znanyStatus(filtry.status)) {
    warunki.push(`status = ?`);
    dane.push(filtry.status);
  }
  // Planowany termin — po nim Dawid wyławia klientów „na już".
  // `znanyTermin` odrzuca puste, więc filtr „każdy termin" nie zawęża nic.
  if (filtry.termin && filtry.termin !== '' && znanyTermin(filtry.termin)) {
    warunki.push(`termin = ?`);
    dane.push(String(filtry.termin));
  }
  if (filtry.od) {
    warunki.push(`utworzono >= ?`);
    dane.push(String(filtry.od));
  }
  if (filtry.do) {
    warunki.push(`utworzono <= ?`);
    dane.push(String(filtry.do) + 'T23:59:59Z');
  }
  if (filtry.kwotaOd) {
    warunki.push(`kwota_max >= ?`);
    dane.push(liczba(filtry.kwotaOd));
  }
  if (filtry.szukaj) {
    warunki.push(`(imie LIKE ?1 OR telefon LIKE ?1 OR email LIKE ?1 OR miejscowosc LIKE ?1)`);
    dane.push(`%${String(filtry.szukaj).slice(0, 60)}%`);
  }

  const gdzie = warunki.length ? `WHERE ${warunki.join(' AND ')}` : '';
  // Klient, który kliknął „pasuje mi", wisi na górze, dopóki sprawa jest
  // otwarta (nowy/ciepły) — to najgorętszy telefon do wykonania.
  const przypiete = `CASE WHEN feedback = 'pasuje' AND status IN ('nowy','cieply') THEN 0 ELSE 1 END`;
  const porzadek = filtry.naDzis ? `oddzwonic ASC, ruch DESC` : `${przypiete}, ruch DESC`;
  const limit = Math.min(Number(filtry.limit) || 200, 500);

  const wynik = await env.BAZA.prepare(
    `SELECT * FROM klienci ${gdzie} ORDER BY ${porzadek} LIMIT ${limit}`
  )
    .bind(...dane)
    .all();

  const karty = (wynik.results || []).map(kartaSkrocona);

  /*
   * OTWARCIA OFERT NA LIŚCIE (zlecenie Dawida, 29.10.2026): kto otworzył
   * wycenę, a kto nie — widać bez wchodzenia w kartę. Jedna zbiorcza
   * kwerenda o NAJNOWSZĄ wersję Dawida każdego klienta z listy; licznik
   * otwarć i data siedzą przy wersji (ofertaPoTokenie podbija tę, którą
   * klient właśnie zobaczył). `oferta: null` = nic nie wysłano.
   */
  if (karty.length) {
    try {
      /*
       * ⚠ BEZ listy parametrów (naprawa 2.11.2026): przy 107 kartach
       * wiązanie po parametrze na kartę przebiło limit zmiennych D1 (100)
       * i kwerenda padała — catch gasił wszystkie plakietki. Bierzemy
       * najnowsze wersje Dawida WSZYSTKICH klientów (dziesiątki wierszy)
       * i filtrujemy mapą po stronie JS — koszt pomijalny, limit nie
       * istnieje niezależnie od długości listy.
       */
      const ostatnie = await env.BAZA.prepare(
        `SELECT klient_id, otwarcia, ostatnie_otwarcie FROM wyceny
          WHERE wersja = 'dawid'
            AND id IN (SELECT MAX(id) FROM wyceny WHERE wersja = 'dawid' GROUP BY klient_id)`
      ).all();
      const mapa = new Map(
        (ostatnie.results || []).map((w) => [
          w.klient_id,
          { otwarcia: w.otwarcia || 0, ostatnieOtwarcie: w.ostatnie_otwarcie || '' },
        ])
      );
      for (const k of karty) k.oferta = mapa.get(k.id) || null;
    } catch (e) {
      // Lista bez plakietek jest lepsza niż brak listy.
      console.error('otwarcia ofert', e?.message || e);
      for (const k of karty) k.oferta = null;
    }
  }
  return karty;
}

const kartaSkrocona = (k) => ({
  id: k.id,
  imie: k.imie,
  telefon: k.telefon,
  email: k.email,
  miejscowosc: k.miejscowosc,
  status: k.status,
  statusNazwa: NAZWY_STATUSOW[k.status] || k.status,
  oddzwonic: k.oddzwonic,
  zrodlo: k.zrodlo,
  zrodloSzczegol: k.zrodlo_szczegol,
  flagi: bezpieczneFlagi(k.flagi),
  feedback: k.feedback || '',
  budzet: k.budzet || '',
  pora: k.pora || '',
  termin: k.termin || '',
  // Temat sprawy — wypełniany tylko przy kartach zakładanych ręcznie.
  temat: k.temat || '',
  tematNazwa: NAZWY_TEMATOW[k.temat] || '',
  // Karta z biura, nie z kalkulatora — panel maluje po tym plakietkę.
  reczny: k.zrodlo === ZRODLO_RECZNE,
  // Puste znaczy „nie pytaliśmy" — panel odróżnia to od wyraźnego „nie".
  telefonZgoda: k.telefon_zgoda || '',
  // Kod partnera z programu partnerskiego ('' = klient bez partnera).
  partnerKod: k.partner_kod || '',
  wycen: k.wycen,
  kwota: k.kwota_ostatnia,
  kwotaMax: k.kwota_max,
  utworzono: k.utworzono,
  ruch: k.ruch,
});

/** Pełna karta: dane, historia wycen, log notatek. */
export async function karta(env, id) {
  const k = await env.BAZA.prepare(`SELECT * FROM klienci WHERE id = ?`).bind(id).first();
  if (!k) return null;

  const wyceny = await env.BAZA.prepare(
    `SELECT * FROM wyceny WHERE klient_id = ? ORDER BY utworzono DESC, id DESC`
  )
    .bind(id)
    .all();
  const notatki = await env.BAZA.prepare(
    `SELECT * FROM notatki WHERE klient_id = ? ORDER BY utworzono DESC, id DESC`
  )
    .bind(id)
    .all();

  // Wszystkie wątki klienta naraz — jedno zapytanie zamiast jednego
  // na wycenę. Rozdzielamy je niżej po `wycena_id`.
  const wiadomosci = await env.BAZA.prepare(
    `SELECT wycena_id, autor, tresc, utworzono FROM wiadomosci
      WHERE klient_id = ? ORDER BY id ASC`
  )
    .bind(id)
    .all();
  const watki = new Map();
  for (const m of wiadomosci.results || []) {
    if (!watki.has(m.wycena_id)) watki.set(m.wycena_id, []);
    watki.get(m.wycena_id).push({ autor: m.autor, tresc: m.tresc, utworzono: m.utworzono });
  }

  /*
   * Rozmowa jest przypięta do PIERWSZEJ wersji oferty (żeby przetrwała
   * aktualizacje), a w karcie ma się pokazać przy NAJNOWSZEJ — bo to ją
   * Dawid ma przed oczami. Tu przekładamy jedno na drugie.
   */
  const wiersze = wyceny.results || [];
  const watkiWgGrupy = new Map();
  for (const w of wiersze) {
    const grupa = w.watek || w.token;
    if (!grupa || !watki.has(w.id)) continue;
    watkiWgGrupy.set(grupa, watki.get(w.id));
  }
  // Przy najnowszej wersji zostawiamy rozmowę tylko raz — przy pozostałych
  // wersjach z tej samej grupy ma jej nie być, żeby nie dublować dymków.
  const najnowszaWGrupie = new Map();
  for (const w of wiersze) {
    const grupa = w.watek || w.token;
    if (!grupa) continue;
    const dotad = najnowszaWGrupie.get(grupa);
    if (!dotad || w.id > dotad) najnowszaWGrupie.set(grupa, w.id);
  }
  for (const w of wiersze) {
    const grupa = w.watek || w.token;
    if (grupa && najnowszaWGrupie.get(grupa) !== w.id) watki.set(w.id, []);
  }

  return {
    ...kartaSkrocona(k),
    wyceny: wiersze.map((w) => ({
      ...w,
      dane: bezpiecznyJson(w.dane),
      // Rozmowa wisi przy PIERWSZEJ wersji, ale pokazujemy ją przy
      // NAJNOWSZEJ — na tę Dawid patrzy i z niej odpisuje.
      rozmowa: watki.get(w.id) || watkiWgGrupy.get(w.watek || w.token) || [],
    })),
    notatki: notatki.results || [],
  };
}

/* ───────────────────────────────────────────────────────────────── zmiany */

export async function ustawStatus(env, id, status) {
  if (!znanyStatus(status)) return false;
  const stary = await env.BAZA.prepare(`SELECT status FROM klienci WHERE id = ?`).bind(id).first();
  if (!stary) return false;
  if (stary.status === status) return true;

  await env.BAZA.prepare(`UPDATE klienci SET status = ?, ruch = ? WHERE id = ?`)
    .bind(status, teraz(), id)
    .run();
  // PROGRAM PARTNERSKI (26.10.2026): data PIERWSZEJ wygranej — od niej liczy
  // się kolejność prowizji (pierwsze 15% → kolejne 10%) i miesiąc rozliczenia.
  // Stemplujemy raz; cofnięcie statusu i ponowna wygrana nie przesuwa daty.
  if (status === 'wygrany') {
    await env.BAZA.prepare(
      `UPDATE klienci SET wygrany_kiedy = ? WHERE id = ? AND wygrany_kiedy = ''`
    )
      .bind(teraz().slice(0, 10), id)
      .run();
  }
  await dopiszNotatke(
    env.BAZA,
    id,
    'system',
    `Status: ${NAZWY_STATUSOW[stary.status] || stary.status} → ${NAZWY_STATUSOW[status]}`
  );
  return true;
}

export async function ustawOddzwonic(env, id, data) {
  const czysta = /^\d{4}-\d{2}-\d{2}$/.test(String(data || '')) ? String(data) : null;
  await env.BAZA.prepare(`UPDATE klienci SET oddzwonic = ?, ruch = ? WHERE id = ?`)
    .bind(czysta, teraz(), id)
    .run();
  await dopiszNotatke(
    env.BAZA,
    id,
    'system',
    czysta ? `Oddzwonić: ${czysta}` : 'Zdjęto termin kontaktu'
  );
  return true;
}

export async function dodajNotatke(env, id, tresc) {
  const t = String(tresc || '').trim();
  if (!t) return false;
  await dopiszNotatke(env.BAZA, id, 'dawid', t);
  return true;
}

export async function skasujKlienta(env, id) {
  // Kasujemy JAWNIE, nie licząc na kaskadę z klucza obcego: SQLite wymusza
  // ją tylko przy włączonym `PRAGMA foreign_keys`, a na tym nie chcemy
  // opierać usunięcia danych klienta (RODO liczy się bardziej niż elegancja).
  await env.BAZA.prepare(`DELETE FROM wiadomosci WHERE klient_id = ?`).bind(id).run();
  await env.BAZA.prepare(`DELETE FROM notatki WHERE klient_id = ?`).bind(id).run();
  await env.BAZA.prepare(`DELETE FROM wyceny WHERE klient_id = ?`).bind(id).run();
  await env.BAZA.prepare(`DELETE FROM klienci WHERE id = ?`).bind(id).run();
  return true;
}

const bezpiecznyJson = (t) => {
  try {
    const x = JSON.parse(t || 'null');
    return x && typeof x === 'object' ? x : null;
  } catch {
    return null;
  }
};

/* ───────────────────────────────────── oferty Dawida („Powtórz wycenę") */

/**
 * Zapisuje wersję wyceny przygotowaną przez Dawida — jako KOLEJNY wiersz,
 * nigdy nadpisanie: oryginał klienta zostaje nietknięty. Zwraca token
 * linku wyceny online.
 */
/**
 * Zapisuje wersję oferty. `watek` łączy kolejne wersje TEJ SAMEJ oferty —
 * pusty znaczy „nowa oferta", wtedy wątkiem staje się jej własny token.
 * Dzięki temu link klienta się nie zmienia, a historia wersji zostaje.
 */
export async function zapiszOferte(env, klientId, oferta, token, watek = '') {
  const baza = env.BAZA;
  const czas = teraz();
  const kwota = liczba(oferta.razem);

  await baza
    .prepare(
      `INSERT INTO wyceny (klient_id, utworzono, kwota, firma, dekor, grubosc,
                           m2, mb, pomieszczenie, odbior, kod_plyty, opis,
                           kategoria, wersja, dane, token, watek)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'dawid', ?, ?, ?)`
    )
    .bind(
      klientId,
      czas,
      kwota,
      String(oferta.firma || ''),
      String(oferta.dekor || ''),
      String(oferta.grubosc || ''),
      Number(oferta.m2 || 0),
      Number(oferta.mb || 0),
      String(oferta.pomieszczenie || ''),
      oferta.odbiorWlasny ? 1 : 0,
      // Kod płyty przy ofertach Dawida ZOSTAWAŁ PUSTY, choć edytor go zna.
      // Bez niego panel nie miał czego zlinkować do magazynu (26.08.2026).
      String(oferta.kodPlyty || ''),
      String(oferta.opis || '').slice(0, 500),
      String(oferta.kategoria || ''),
      jsonOferty(oferta),
      token,
      watek || token
    )
    .run();

  // ID wyceny jest potrzebne rozmowie: wątek wisi przy KONKRETNEJ ofercie,
  // żeby dwie wyceny dla tego samego klienta nie zlały się w jeden czat.
  const swieza = await baza
    .prepare(`SELECT id FROM wyceny WHERE token = ? LIMIT 1`)
    .bind(token)
    .first();

  /*
   * Status idzie na „Oferta wysłana" tylko z wcześniejszych etapów lejka.
   * Wygranego, przegranego ani fake nie cofamy — klik w panelu nie może
   * odkręcić decyzji, którą Dawid już podjął.
   */
  const stary = await baza.prepare(`SELECT status FROM klienci WHERE id = ?`).bind(klientId).first();
  const wolno = ['nowy', 'cieply', 'pomiar'];
  if (stary && wolno.includes(stary.status)) {
    await baza
      .prepare(`UPDATE klienci SET status = 'oferta', kwota_ostatnia = ?, ruch = ? WHERE id = ?`)
      .bind(kwota, czas, klientId)
      .run();
  } else {
    await baza
      .prepare(`UPDATE klienci SET kwota_ostatnia = ?, ruch = ? WHERE id = ?`)
      .bind(kwota, czas, klientId)
      .run();
  }

  await dopiszNotatke(
    baza,
    klientId,
    'system',
    (watek && watek !== token
      ? `Zaktualizowano ofertę (ten sam link): ${oferta.opis || ''} — ${kwota} zł`
      : `Wysłano ofertę od Dawida: ${oferta.opis || ''} — ${kwota} zł`) +
      (oferta.korektaOpis ? ` (${oferta.korektaOpis})` : '')
  );

  return { token, watek: watek || token, wycenaId: swieza?.id || 0 };
}

/**
 * Oferta do zapisu w kolumnie `dane`.
 *
 * Wcześniej stało tu `slice(0, 16000)` — i to była pułapka: ucięty JSON
 * przestaje się parsować, więc strona oferty pokazałaby klientowi pustkę
 * zamiast wyceny. Od kiedy oferta niesie też rozrys płyt (współrzędne
 * każdego elementu), limit realnie można dobić.
 *
 * Dlatego: próbujemy zapisać całość, a gdy urwałoby się pole — odcinamy
 * NAJPIERW rozrys (dodatek), zostawiając wycenę w całości.
 */
const LIMIT_OFERTY = 200000;

function jsonOferty(oferta) {
  const pelna = JSON.stringify(oferta);
  if (pelna.length <= LIMIT_OFERTY) return pelna;
  const bezRozrysu = JSON.stringify({ ...oferta, rozrys: null });
  return bezRozrysu.length <= LIMIT_OFERTY ? bezRozrysu : JSON.stringify({ ...oferta, rozrys: null, pozycje: [] });
}

/**
 * Wycena online po tokenie z linku. Każde otwarcie przez klienta podbija
 * licznik „klient obejrzał" (z datą); podgląd z panelu licznika nie rusza.
 */
export async function ofertaPoTokenie(env, token, { podglad = false } = {}) {
  const czysty = String(token || '').trim();
  if (!/^[a-f0-9]{32,64}$/.test(czysty)) return null;

  const wpis = await env.BAZA.prepare(`SELECT * FROM wyceny WHERE token = ? LIMIT 1`)
    .bind(czysty)
    .first();
  if (!wpis) return null;

  /*
   * JEDEN LINK = NAJNOWSZA WERSJA (zlecenie Dawida, 25.08.2026).
   *
   * Klient dostał link do KONKRETNEJ wersji, ale ma zobaczyć tę najnowszą
   * z tego wątku — także wtedy, gdy odwieża stronę w trakcie rozmowy
   * telefonicznej, a Dawid właśnie coś poprawił. Dzięki temu stare,
   * rozesłane wcześniej linki nie umierają: prowadzą do tego samego wątku.
   *
   * Publikacja to pojedynczy INSERT, więc klient nigdy nie zobaczy
   * półproduktu — albo poprzednią wersję, albo nową w całości.
   */
  const grupa = wpis.watek || wpis.token;
  const wersje = await env.BAZA.prepare(
    `SELECT * FROM wyceny WHERE watek = ? ORDER BY id ASC`
  )
    .bind(grupa)
    .all();
  const lista = wersje.results?.length ? wersje.results : [wpis];
  const pierwsza = lista[0];
  const w = lista[lista.length - 1];

  if (!podglad) {
    // Licznik podbijamy przy WERSJI, którą klient właśnie zobaczył —
    // inaczej nie dałoby się powiedzieć, czy czytał tę po poprawkach.
    await env.BAZA.prepare(
      `UPDATE wyceny SET otwarcia = otwarcia + 1, ostatnie_otwarcie = ? WHERE id = ?`
    )
      .bind(teraz(), w.id)
      .run();
  }

  const klient = await env.BAZA.prepare(`SELECT imie FROM klienci WHERE id = ?`)
    .bind(w.klient_id)
    .first();

  return {
    klientId: w.klient_id,
    wycenaId: w.id,
    watek: grupa,
    // Wątek rozmowy i feedback wiszą przy PIERWSZEJ wersji, więc przetrwają
    // każdą aktualizację — klient nie traci rozmowy przez to, że Dawid
    // poprawił kwotę.
    watekId: pierwsza.id,
    wersjaNr: lista.length,
    imie: klient?.imie || '',
    // Data PIERWSZEJ wysyłki — tak klient pamięta tę ofertę.
    utworzono: pierwsza.utworzono,
    // Kiedy opublikowano to, co widzi teraz. Różne od `utworzono` znaczy
    // „oferta była aktualizowana" — strona mówi o tym wprost.
    opublikowano: w.utworzono,
    zaktualizowana: lista.length > 1,
    oferta: bezpiecznyJson(w.dane),
    rozmowa: await rozmowaOferty(env, pierwsza.id),
  };
}

/* ─────────────────────────────────── rozmowa pod ofertą */

/**
 * ROZMOWA POD OFERTĄ (zlecenie Dawida, 24.08.2026)
 *
 * Wątek wisi przy ofercie, nie przy kliencie — ten sam klient może mieć
 * wycenę kuchni i łazienki, a rozmowy o nich to dwie różne sprawy.
 * W panelu Dawid i tak widzi je wszystkie na karcie klienta.
 *
 * Klient pisze BEZ LOGOWANIA: autoryzuje go token z linku do oferty.
 */
export async function rozmowaOferty(env, wycenaId) {
  if (!env.BAZA || !(wycenaId > 0)) return [];
  const w = await env.BAZA.prepare(
    `SELECT autor, tresc, utworzono FROM wiadomosci WHERE wycena_id = ? ORDER BY id ASC`
  )
    .bind(wycenaId)
    .all();
  return w.results || [];
}

/**
 * Dane potrzebne do sprawdzenia, czy klient nie spamuje: ile już napisał
 * i kiedy ostatnio. Liczymy TYLKO jego wiadomości — odpowiedzi Dawida
 * nie mogą zużywać limitu klienta.
 */
export async function kontekstRozmowy(env, wycenaId) {
  const pusty = { odKlienta: 0, ostatnia: null };
  if (!env.BAZA || !(wycenaId > 0)) return pusty;
  const r = await env.BAZA.prepare(
    `SELECT COUNT(*) AS ile, MAX(utworzono) AS ostatnia
       FROM wiadomosci WHERE wycena_id = ? AND autor = 'klient'`
  )
    .bind(wycenaId)
    .first();
  return { odKlienta: Number(r?.ile || 0), ostatnia: r?.ostatnia || null };
}

/**
 * Dopisuje wiadomość do wątku. Treść jest już sprawdzona przez
 * worker/rozmowa.js — tutaj tylko zapis i ślad w notatkach, żeby wpis
 * w karcie klienta pokazywał ruch w sprawie.
 */
export async function dopiszWiadomosc(env, { wycenaId, klientId, autor, tresc }) {
  const czas = teraz();
  await env.BAZA.prepare(
    `INSERT INTO wiadomosci (wycena_id, klient_id, autor, tresc, utworzono)
     VALUES (?, ?, ?, ?, ?)`
  )
    .bind(wycenaId, klientId, autor, tresc, czas)
    .run();

  // Ruch w sprawie — żeby klient odezwał się na liście „na dziś", a nie
  // czekał niezauważony na dole tabeli.
  await env.BAZA.prepare(`UPDATE klienci SET ruch = ? WHERE id = ?`).bind(czas, klientId).run();

  return { autor, tresc, utworzono: czas };
}

/* ─────────────────────────────────────────────────── feedback po wycenie */

const FEEDBACKI = ['pasuje', 'za_drogo', 'zastanowi'];
const OPIS_FEEDBACKU = {
  pasuje: 'Pasuje mi — proszę o kontakt',
  za_drogo: 'Cena za wysoka',
  zastanowi: 'Muszę się zastanowić',
};

/**
 * Odpowiedź klienta na pokazaną wycenę. Klienta rozpoznajemy po telefonie
 * albo mailu — dokładnie tych, które przed chwilą zostawił w bramce.
 *
 * „Pasuje mi" podnosi status na CIEPŁY, ale wyłącznie z „nowy" — jeśli
 * Dawid zdążył już coś ustawić (pomiar, oferta), klik klienta tego nie cofa.
 * Feedback zapisuje się też przy ostatniej wycenie, bo z tego liczy się
 * statystyka „ile procent uznało cenę za wysoką" per rodzaj materiału.
 */
/**
 * STAWKI ZAKŁADU (panel → kalkulator)
 *
 * Stawki naszej pracy, które Dawid ustawia w panelu (montaż, obróbka,
 * wycięcia, otwory). Leżą w tabeli `ustawienia` jako pary klucz→liczba;
 * kalkulator dopytuje o nie przy starcie strony, a bez nich liczy
 * wartościami domyślnymi z kodu.
 *
 * To NASZE ceny sprzedaży — cen zakupu materiału ani przeliczników
 * dostawców tu nie ma i być nie może.
 */
export async function odczytajStawki(env, dozwolone = null) {
  if (!env.BAZA) return {};
  const wynik = await env.BAZA.prepare(`SELECT klucz, wartosc FROM ustawienia`).all();
  const stawki = {};
  for (const w of wynik.results || []) {
    /*
     * Filtr kluczy (26.10.2026): w tej samej tabeli mieszka od teraz także
     * NIEJAWNA konfiguracja programu partnerskiego (klucze `partner*`).
     * Publiczny /ustawienia podaje listę stawek silnika i dostaje TYLKO je —
     * bez listy (stare wywołania panelu) zachowanie jak dotąd.
     */
    if (dozwolone && !dozwolone.includes(w.klucz)) continue;
    const liczba = Number(w.wartosc);
    if (Number.isFinite(liczba)) stawki[w.klucz] = liczba;
  }
  return stawki;
}

/**
 * Zapis stawek z panelu. Przyjmuje wyłącznie klucze z listy dozwolonych
 * i liczby nieujemne — panel jest jedynym wołającym, ale baza nie może
 * zależeć od tego, że formularz się nie pomyli.
 */
export async function zapiszStawki(env, stawki, dozwolone) {
  const czas = teraz();
  let zapisanych = 0;
  for (const [klucz, wartosc] of Object.entries(stawki || {})) {
    if (!dozwolone.includes(klucz)) continue;
    /*
     * PUSTE POLE = brak stawki / wartość domyślna (10.12.2026). Do teraz
     * Number('') dawało 0 i wyczyszczone pole zapisywało stawkę ZERO —
     * cicho darmową usługę. Teraz wpis znika z bazy, a kalkulator wraca
     * do wartości z kodu (przy dodatkach umywalki: „wycena indywidualna").
     */
    if (wartosc === null || wartosc === undefined || String(wartosc).trim() === '') {
      await env.BAZA.prepare(`DELETE FROM ustawienia WHERE klucz = ?`).bind(klucz).run();
      continue;
    }
    const liczba = Number(wartosc);
    if (!Number.isFinite(liczba) || liczba < 0) continue;
    await env.BAZA.prepare(
      `INSERT INTO ustawienia (klucz, wartosc, zmieniono) VALUES (?, ?, ?)
       ON CONFLICT(klucz) DO UPDATE SET wartosc = excluded.wartosc, zmieniono = excluded.zmieniono`
    )
      .bind(klucz, String(liczba), czas)
      .run();
    zapisanych++;
  }
  return zapisanych;
}

export async function zapiszFeedback(env, dane) {
  const baza = env.BAZA;
  if (!baza) return null;

  const feedback = String(dane.feedback || '');
  if (!FEEDBACKI.includes(feedback)) return null;

  // Ze strony wyceny online klient jest znany wprost (token → klientId);
  // z kalkulatora rozpoznajemy go po telefonie albo mailu z bramki.
  const klient = dane.klientId
    ? await baza.prepare(`SELECT id FROM klienci WHERE id = ?`).bind(Number(dane.klientId)).first()
    : await znajdzKlienta(baza, kluczTelefonu(dane.telefon), kluczEmaila(dane.email));
  if (!klient?.id) return null;

  const budzet = String(dane.budzet || '').slice(0, 40);
  const pora = String(dane.pora || '').slice(0, 40);
  // Który wariant materiałowy wskazał klient (zlecenie z 25.08.2026).
  // To jest NAJWAŻNIEJSZA informacja z całego feedbacku: mówi wprost,
  // na czym Dawid ma oprzeć rozmowę, więc ląduje w notatce.
  const wariant = String(dane.wariant || '').slice(0, 120);
  // Przy KTÓREJ wersji oferty klient odpowiedział — po aktualizacjach
  // pod tym samym linkiem to jedyny sposób, żeby to odtworzyć.
  const wersja = Number(dane.wersja) || 1;

  await baza
    .prepare(
      `UPDATE klienci SET feedback = ?,
                          budzet = COALESCE(NULLIF(?, ''), budzet),
                          pora = COALESCE(NULLIF(?, ''), pora),
                          status = CASE WHEN ? = 'pasuje' AND status = 'nowy' THEN 'cieply' ELSE status END,
                          ruch = ?
       WHERE id = ?`
    )
    .bind(feedback, budzet, pora, feedback, teraz(), klient.id)
    .run();

  await baza
    .prepare(
      `UPDATE wyceny SET feedback = ? WHERE id =
         (SELECT id FROM wyceny WHERE klient_id = ? ORDER BY utworzono DESC, id DESC LIMIT 1)`
    )
    .bind(feedback, klient.id)
    .run();

  const szczegol = [
    wariant && `wybrał wariant: ${wariant}`,
    wersja > 1 && `wersja oferty: ${wersja}`,
    pora && `pora: ${pora}`,
    budzet && `budżet: ${budzet}`,
  ]
    .filter(Boolean)
    .join(', ');
  await dopiszNotatke(
    baza,
    klient.id,
    'system',
    `Klient po wycenie: ${OPIS_FEEDBACKU[feedback]}${szczegol ? ` (${szczegol})` : ''}`
  );

  // Opis i szczegóły wracają do workera, bo od 26.10.2026 feedback idzie
  // też mailem do Dawida — mail ma mówić tym samym językiem co notatka.
  return { klientId: klient.id, opis: OPIS_FEEDBACKU[feedback], szczegol };
}

/**
 * Ile procent klientów uznało cenę za dobrą / za wysoką / do przemyślenia —
 * osobno dla konglomeratu, spieku i kamienia naturalnego. Z tego Dawid
 * ocenia, czy poziom cen w danym materiale trzyma się rynku.
 */
export async function statystykaFeedbacku(env) {
  const wiersze = await env.BAZA.prepare(
    `SELECT kategoria, feedback, COUNT(*) AS ile FROM wyceny WHERE feedback != '' GROUP BY kategoria, feedback`
  ).all();

  const wg = {};
  for (const w of wiersze.results || []) {
    const kat = w.kategoria || 'inne';
    wg[kat] = wg[kat] || { razem: 0, pasuje: 0, za_drogo: 0, zastanowi: 0 };
    wg[kat][w.feedback] = w.ile;
    wg[kat].razem += w.ile;
  }
  return wg;
}

/* ─────────────────────────────────────────────────────── meta i sprzątanie */

export async function odczytajMeta(baza, klucz) {
  const w = await baza.prepare(`SELECT wartosc FROM meta WHERE klucz = ?`).bind(klucz).first();
  return w?.wartosc ?? null;
}

export async function zapiszMeta(baza, klucz, wartosc) {
  await baza
    .prepare(
      `INSERT INTO meta (klucz, wartosc) VALUES (?, ?)
       ON CONFLICT(klucz) DO UPDATE SET wartosc = excluded.wartosc`
    )
    .bind(klucz, String(wartosc))
    .run();
}

/*
 * KOSZT PŁYT (23.12.2026) — procenty, z których edytor właściciela liczy,
 * ile Dawid płaci dostawcy. TAJEMNICA HANDLOWA, dlatego osobny wpis w `meta`,
 * a nie tabela `ustawienia`: tamtą czyta publiczna trasa /ustawienia.
 */
const KLUCZ_KOSZTOW = 'koszt-plyt';

export async function odczytajKosztyPlyt(env) {
  try {
    return oczyscKoszty(JSON.parse((await odczytajMeta(env.BAZA, KLUCZ_KOSZTOW)) || '{}'));
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    return {};
  }
}

export async function zapiszKosztyPlyt(env, surowe) {
  const koszty = oczyscKoszty(surowe);
  await zapiszMeta(env.BAZA, KLUCZ_KOSZTOW, JSON.stringify(koszty));
  return koszty;
}

/**
 * RETENCJA (RODO): karta bez żadnego ruchu przez 24 miesiące znika razem
 * z wycenami i notatkami. Wołane przy wejściu do panelu — nie potrzeba
 * osobnego crona, a i tak wykona się co najwyżej raz dziennie.
 */
export async function posprzataj(env) {
  const baza = env.BAZA;
  const ostatnie = await odczytajMeta(baza, 'sprzatanie');
  if (ostatnie === dzis()) return 0;

  const granica = przedMiesiacami(RETENCJA_MIESIECY);
  const stare = await baza.prepare(`SELECT id FROM klienci WHERE ruch < ?`).bind(granica).all();
  for (const k of stare.results || []) await skasujKlienta(env, k.id);

  await zapiszMeta(baza, 'sprzatanie', dzis());
  return (stare.results || []).length;
}

/* ──────────────────────────────────────────────────────────────────── CSV */

const pole = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;

export async function csv(env) {
  const wiersze = await env.BAZA.prepare(`SELECT * FROM klienci ORDER BY utworzono DESC`).all();
  const naglowki = [
    'id', 'utworzono', 'imie', 'telefon', 'email', 'miejscowosc', 'status',
    'oddzwonic', 'zrodlo', 'temat', 'flagi', 'wycen', 'kwota_ostatnia', 'kwota_max', 'ostatni_ruch',
  ];
  const linie = [naglowki.join(';')];
  for (const k of wiersze.results || []) {
    linie.push(
      [
        k.id, k.utworzono, k.imie, k.telefon, k.email, k.miejscowosc,
        NAZWY_STATUSOW[k.status] || k.status, k.oddzwonic || '', k.zrodlo,
        NAZWY_TEMATOW[k.temat] || '',
        bezpieczneFlagi(k.flagi).join(' '), k.wycen, k.kwota_ostatnia, k.kwota_max, k.ruch,
      ]
        .map(pole)
        .join(';')
    );
  }
  // BOM, żeby Excel nie zrobił krzaków z polskich znaków.
  return '﻿' + linie.join('\r\n');
}
