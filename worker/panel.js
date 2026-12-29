/**
 * ══════════════════════════════════════════════════════════════════════════
 *  PANEL BAZY KLIENTÓW — dla Dawida, pod adresem workera:
 *
 *      https://k24h.kamieniarstwo24h.workers.dev/panel
 *
 *  Panel NIE stoi na kam24h.pl: siedzi przy bazie, nie ma go w mapie
 *  witryny ani w buildzie Netlify, a nagłówek X-Robots-Tag trzyma go poza
 *  wyszukiwarką.
 *
 *  DOSTĘP: hasło z sekretu PANEL_HASLO (Cloudflare → Variables and Secrets).
 *  Po zalogowaniu leci podpisane ciasteczko ważne 30 dni — na telefonie
 *  nie trzeba logować się przy każdym wejściu. Po kilku błędnych hasłach
 *  z tego samego adresu panel milknie na kwadrans.
 * ══════════════════════════════════════════════════════════════════════════
 */

import { resend, nadawca, doDawida } from './poczta.js';
import { linkPlyty } from '../src/app/magazyn-linki.js';
import { PARAMETRY } from '../src/app/ustawienia.js';
import { MATERIALY } from '../src/app/koszt-plyty.js';
import { poprawnyKod } from './partnerzy.js';
import {
  partnerPoKodzie,
  listaPartnerow,
  zapiszPartnera,
  zapiszKonfigPartnerska,
  rozliczenieMiesiaca,
} from './partnerzy-baza.js';
import { sprawdzWiadomosc } from './rozmowa.js';
import { sprawdzDostep, listaTablic } from './trello.js';
import {
  STATUSY as ZAKUPY_STATUSY,
  wczytajKonfig,
  zapiszKonfig,
  konfigDlaPanelu,
  synchronizuj,
  zestawienie,
  // `ustawStatus` istnieje juz w baza.js (status karty klienta) — bez aliasu
  // worker nie startuje wcale: „Identifier has already been declared".
  ustawStatus as ustawStatusZakupu,
  ustawStatusGrupy,
  ustawDostawce,
} from './zakupy.js';
import { TEMAT_DO_KLIENTA, mailDoKlienta } from './mail-rozmowa.js';
import { rozpoznajDyktando } from './dyktando.js';

import {
  STATUSY,
  TEMATY,
  W_LEJKU,
  RETENCJA_MIESIECY,
  dodajKlientaRecznie,
  podsumowanie,
  lista,
  karta,
  ustawStatus,
  ustawOddzwonic,
  dodajNotatke,
  skasujKlienta,
  posprzataj,
  csv,
  statystykaFeedbacku,
  odczytajMeta,
  zapiszMeta,
  odczytajStawki,
  zapiszStawki,
  odczytajKosztyPlyt,
  zapiszKosztyPlyt,
  dopiszWiadomosc,
  rozmowaOferty,
} from './baza.js';
import {
  listaPlyt,
  zapiszPlyte,
  ustawPublikacje,
  ustawDostepnosc,
  skasujPlyte,
} from './wyprzedaz-baza.js';

/*
 * STAWKI ZAKŁADU EDYTOWALNE W PANELU.
 *
 * Lista musi zgadzać się z PARAMETRY w src/app/ustawienia.js — tam siedzą
 * wartości domyślne i nakładanie ich na firmy. Tutaj są tylko etykiety
 * dla formularza i lista dozwolonych kluczy (baza nie ufa formularzowi).
 *
 * To NASZE ceny sprzedaży. Cen zakupu materiału ani przeliczników
 * dostawców w panelu nie ma — te żyją w pricing/zrodla, poza repozytorium.
 */
/*
 * Lista pochodzi teraz WPROST z src/app/ustawienia.js. Do 16.09.2026 stała
 * tu jej kopia i przy dokładaniu stawek z cennika Dawida trzeba było
 * pamiętać o dwóch miejscach — a klucz spoza tej listy panel po cichu
 * odrzucał przy zapisie. Jedno źródło prawdy zamyka tę klasę pomyłek.
 */
/*
 * GRUPY STAWEK NA EKRANIE (priorytet 3 z projektu panelu, 28.11.2026).
 *
 * 31 stawek jednym ciągiem to 3798 px przewijania na telefonie i żadnej
 * podpowiedzi, gdzie szukać transportu. Grupy są WYŁĄCZNIE ukladem ekranu
 * — kalkulator ich nie widzi — dlatego stoją tutaj, a nie w PARAMETRY.
 *
 * Nowa stawka nie może z tego ekranu wypaść po cichu, więc:
 *   • klucz spoza grup ląduje w „Pozostałe" (widoczny, nie zgubiony),
 *   • test-stawki.mjs pilnuje, żeby „Pozostałe" było puste i żeby każdy
 *     klucz należał do dokładnie jednej grupy.
 */
export const GRUPY_STAWEK = [
  {
    id: 'obrobka',
    tytul: 'Obróbka',
    klucze: ['obrobkaBaza', 'obrobkaZaM2', 'obrobkaNaturalnaZaM2'],
  },
  {
    id: 'montaz',
    tytul: 'Montaż i dojazd',
    klucze: ['montazBaza', 'montazZaM2', 'montazParapetuWewn', 'montazParapetuZewn', 'pomiar', 'transportKm', 'montazDzien', 'dodatkowaOsoba'],
  },
  {
    id: 'zlew',
    tytul: 'Zlew i otwory',
    klucze: ['zlewPodblatowy', 'udzialNablatowego', 'otwor', 'zbrojenie'],
  },
  {
    id: 'dodatki',
    tytul: 'Dodatki i wykończenia',
    klucze: [
      'mat', 'listwa', 'krawedz', 'kanaliki', 'ociekaczSpad', 'ociekaczRowki',
      'impregnacja', 'projektCad', 'podswietlenie', 'frezowanie', 'polerSpodu', 'nacieciaLed',
    ],
  },
  {
    id: 'plyta',
    tytul: 'Płyta nakładana / licowana',
    klucze: ['plytaNakladana', 'plytaLicowana'],
  },
  {
    id: 'umywalki',
    tytul: 'Umywalki',
    klucze: ['umywalkaPogrubienieMb', 'umywalkaNiecka', 'umywalkaWieszak', 'umywalkaNoga', 'umywalkaWyzlobienie'],
  },
  {
    id: 'rozkroj',
    tytul: 'Rozkrój — parametry techniczne',
    klucze: ['rzazMm', 'marginesPlytyMm'],
  },
];
/* Kosz na klucze, których nikt nie przypisał do grupy. Ma zostawać pusty. */
export const GRUPA_RESZTA = { id: 'inne', tytul: 'Pozostałe' };

const GRUPA_KLUCZA = new Map();
for (const g of GRUPY_STAWEK) for (const k of g.klucze) GRUPA_KLUCZA.set(k, g.id);

/*
 * „Wartość przykładowa" czytamy z opisu w PARAMETRY, a nie z drugiej listy
 * tutaj — to ten sam zdanie, które zniknie, gdy Dawid dopracuje cenę, więc
 * plakietka gasi się sama i nie ma czego zapomnieć.
 */
const PRZYKLADOWA = /przykładow/i;

export const STAWKI = PARAMETRY.map(({ klucz, label, jednostka, domyslnie, krok, opis }) => ({
  klucz,
  label,
  jednostka,
  domyslnie,
  grupa: GRUPA_KLUCZA.get(klucz) || GRUPA_RESZTA.id,
  ...(krok ? { krok } : {}),
  ...(opis ? { opis } : {}),
  ...(PRZYKLADOWA.test(opis || '') ? { przykladowa: true } : {}),
}));
const KLUCZE_STAWEK = STAWKI.map((s) => s.klucz);
/* Puste grupy nie jadą do panelu — inaczej Dawid dostaje akordeon bez treści. */
const GRUPY_DLA_PANELU = [...GRUPY_STAWEK, GRUPA_RESZTA]
  .map(({ id, tytul }) => ({ id, tytul, ile: STAWKI.filter((s) => s.grupa === id).length }))
  .filter((g) => g.ile > 0);

const CIASTKO = 'k24h_panel';
const WAZNOSC_DNI = 30;
const MAKS_PROB = 8;

/* ────────────────────────────────────────────────────────────── routing */

export async function obsluzPanel(request, env) {
  const url = new URL(request.url);
  const sciezka = url.pathname.replace(/\/$/, '') || '/panel';

  if (!env.PANEL_HASLO) return odpowiedzHtml(stronaBledu('Panel nie ma ustawionego hasła.'), 503);
  if (!env.BAZA) return odpowiedzHtml(stronaBledu('Panel nie ma podpiętej bazy.'), 503);

  if (sciezka === '/panel/login' && request.method === 'POST') return await zaloguj(request, env);
  if (sciezka === '/panel/wyloguj') return wyloguj();

  const wpuszczony = await sprawdzCiastko(request, env);
  if (!wpuszczony) {
    if (sciezka.startsWith('/panel/api')) return json({ error: 'Brak dostępu.' }, 401);
    return odpowiedzHtml(stronaLogowania());
  }

  if (sciezka === '/panel') return await stronaPanelu(env);
  if (sciezka === '/panel/api/dane') return await apiDane(request, env);
  if (sciezka === '/panel/api/karta') return await apiKarta(request, env);
  if (sciezka === '/panel/api/zmien' && request.method === 'POST') return await apiZmien(request, env);
  // Klient z biura wpisywany ręcznie (zlecenie Dawida, 16.09.2026).
  if (sciezka === '/panel/api/dyktando' && request.method === 'POST')
    return await apiDyktando(request, env);
  if (sciezka === '/panel/api/klient' && request.method === 'POST')
    return await apiKlientNowy(request, env);
  if (sciezka === '/panel/api/csv') return await apiCsv(env);
  if (sciezka === '/panel/api/stawki') return await apiStawki(request, env);
  if (sciezka === '/panel/api/koszty') return await apiKoszty(request, env);
  if (sciezka === '/panel/api/sms-auto') return await apiSmsAuto(request, env, 'smsPoOfercie');
  if (sciezka === '/panel/api/sms-dawid') return await apiSmsAuto(request, env, 'smsDoDawida');
  if (sciezka === '/panel/api/test') return await apiTest(request, env);
  if (sciezka === '/panel/api/odpowiedz' && request.method === 'POST')
    return await apiOdpowiedz(request, env);
  if (sciezka === '/panel/api/partnerzy' && request.method === 'POST')
    return json(await listaPartnerow(env));
  if (sciezka === '/panel/api/partnerzy/zapisz' && request.method === 'POST')
    return await apiPartnerZapisz(request, env);
  if (sciezka === '/panel/api/partnerzy/konfig' && request.method === 'POST')
    return await apiPartnerKonfig(request, env);
  if (sciezka === '/panel/api/partnerzy/rozliczenie' && request.method === 'POST')
    return await apiPartnerRozliczenie(request, env);
  if (sciezka === '/panel/api/wyprzedaz') return await apiWyprzedaz(request, env);
  if (sciezka === '/panel/api/wyprzedaz/zapisz' && request.method === 'POST')
    return await apiWyprzedazZapisz(request, env);
  if (sciezka === '/panel/api/wyprzedaz/publikuj' && request.method === 'POST')
    return await apiWyprzedazPublikuj(request, env);
  if (sciezka === '/panel/api/wyprzedaz/dostepnosc' && request.method === 'POST')
    return await apiWyprzedazDostepnosc(request, env);
  if (sciezka === '/panel/api/wyprzedaz/usun' && request.method === 'POST')
    return await apiWyprzedazUsun(request, env);

  // ZAKUPY Z TRELLO (06.09.2026) — patrz worker/zakupy.js.
  if (sciezka === '/panel/api/zakupy') return await apiZakupy(request, env);
  if (sciezka === '/panel/api/zakupy/konfig' && request.method === 'POST')
    return await apiZakupyKonfig(request, env);
  if (sciezka === '/panel/api/zakupy/tablice' && request.method === 'POST')
    return await apiZakupyTablice(request, env);
  if (sciezka === '/panel/api/zakupy/sync' && request.method === 'POST')
    return await apiZakupySync(request, env);
  if (sciezka === '/panel/api/zakupy/status' && request.method === 'POST')
    return await apiZakupyStatus(request, env);
  if (sciezka === '/panel/api/zakupy/dostawca' && request.method === 'POST')
    return await apiZakupyDostawca(request, env);

  return json({ error: 'Nieznany adres panelu.' }, 404);
}

/* ─────────────────────────────────────────────────────────── logowanie */

/**
 * Ciasteczko to `wygasa.podpis`, gdzie podpis = HMAC-SHA256 z hasła.
 * Nie ma sesji w bazie: znajomość hasła jest jedynym sekretem, a zmiana
 * hasła unieważnia wszystkie wydane ciasteczka.
 */
export async function podpisz(sekret, tekst) {
  const klucz = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(sekret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const podpis = await crypto.subtle.sign('HMAC', klucz, new TextEncoder().encode(tekst));
  return [...new Uint8Array(podpis)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Porównanie odporne na mierzenie czasu — hasło i podpis to sekrety. */
function rowneStale(a, b) {
  const x = String(a);
  const y = String(b);
  if (x.length !== y.length) return false;
  let r = 0;
  for (let i = 0; i < x.length; i++) r |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return r === 0;
}

async function sprawdzCiastko(request, env) {
  const ciastka = String(request.headers.get('cookie') || '');
  const wartosc = ciastka
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(CIASTKO + '='))
    ?.slice(CIASTKO.length + 1);
  if (!wartosc) return false;

  const [wygasa, podpis] = wartosc.split('.');
  if (!wygasa || !podpis) return false;
  if (Number(wygasa) < Date.now()) return false;
  return rowneStale(podpis, await podpisz(env.PANEL_HASLO, 'panel|' + wygasa));
}

async function zaloguj(request, env) {
  const ip = request.headers.get('cf-connecting-ip') || 'nieznany';
  const blokada = await sprawdzBlokade(env, ip);
  if (blokada) return odpowiedzHtml(stronaLogowania('Za dużo prób. Proszę spróbować za kwadrans.'), 429);

  const dane = await request.formData().catch(() => null);
  const haslo = String(dane?.get('haslo') || '');

  if (!rowneStale(haslo, env.PANEL_HASLO)) {
    await zapiszNieudane(env, ip);
    return odpowiedzHtml(stronaLogowania('Nieprawidłowe hasło.'), 401);
  }

  await env.BAZA.prepare(`DELETE FROM logowania WHERE ip = ?`).bind(ip).run();

  const wygasa = Date.now() + WAZNOSC_DNI * 86400000;
  const ciastko =
    `${CIASTKO}=${wygasa}.${await podpisz(env.PANEL_HASLO, 'panel|' + wygasa)}; ` +
    `Path=/panel; Max-Age=${WAZNOSC_DNI * 86400}; HttpOnly; Secure; SameSite=Lax`;

  return new Response(null, { status: 302, headers: { location: '/panel', 'set-cookie': ciastko } });
}

function wyloguj() {
  return new Response(null, {
    status: 302,
    headers: {
      location: '/panel',
      'set-cookie': `${CIASTKO}=; Path=/panel; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
    },
  });
}

async function sprawdzBlokade(env, ip) {
  const w = await env.BAZA.prepare(`SELECT proby, do_kiedy FROM logowania WHERE ip = ?`)
    .bind(ip)
    .first();
  return w && w.proby >= MAKS_PROB && w.do_kiedy > new Date().toISOString();
}

async function zapiszNieudane(env, ip) {
  const doKiedy = new Date(Date.now() + 15 * 60000).toISOString();
  await env.BAZA.prepare(
    `INSERT INTO logowania (ip, proby, do_kiedy) VALUES (?, 1, ?)
     ON CONFLICT(ip) DO UPDATE SET
       proby = CASE WHEN logowania.do_kiedy < ? THEN 1 ELSE logowania.proby + 1 END,
       do_kiedy = ?`
  )
    .bind(ip, doKiedy, new Date().toISOString(), doKiedy)
    .run();
}

/* ──────────────────────────────────────────────────────────────── API */

async function apiDane(request, env) {
  const p = new URL(request.url).searchParams;
  const filtry = {
    status: p.get('status') || '',
    termin: p.get('termin') || '',
    szukaj: p.get('szukaj') || '',
    od: p.get('od') || '',
    do: p.get('do') || '',
    kwotaOd: p.get('kwotaOd') || '',
  };

  const [suma, naDzis, wszystkie, feedback] = await Promise.all([
    podsumowanie(env),
    lista(env, { naDzis: true }),
    lista(env, filtry),
    statystykaFeedbacku(env),
  ]);

  // Licznik „nowych od ostatniego wejścia" przesuwamy dopiero po odczycie,
  // żeby Dawid zobaczył liczbę, zanim się wyzeruje.
  await zapiszMeta(env.BAZA, 'ostatnie-wejscie', new Date().toISOString());

  return json({
    podsumowanie: suma,
    naDzis,
    lista: wszystkie,
    statusy: STATUSY,
    wLejku: W_LEJKU,
    feedback,
  });
}

async function apiKarta(request, env) {
  const id = Number(new URL(request.url).searchParams.get('id'));
  const k = id ? await karta(env, id) : null;
  if (!k) return json({ error: 'Nie ma takiej karty.' }, 404);

  /*
   * „Powtórz wycenę": link do kalkulatora z wczytanymi parametrami tej
   * wyceny i podpisem właściciela (HMAC z hasła panelu, ważny 7 dni).
   * Parametry jadą we FRAGMENCIE adresu (#…) — fragment nie wychodzi
   * w referrerze ani do statystyk, więc podpis nigdzie nie wycieka.
   */
  const exp = Date.now() + 7 * 86400000;
  const sig = await podpisz(env.PANEL_HASLO, `oferta|${k.id}|${exp}`);
  const doBase64 = (obj) =>
    btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(obj))))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

  for (const w of k.wyceny) {
    /*
     * PODGLĄD WYSŁANEJ OFERTY (zlecenie Dawida, 25.08.2026):
     * „chciałbym mieć dostęp również do wysłanej nowej wyceny do klienta".
     *
     * Link prowadzi na tę samą stronę co link z maila, więc Dawid widzi
     * DOKŁADNIE to, co klient — razem z jego wiadomością, rozrysem
     * i wariantami, w wersji zamrożonej w chwili wysyłki.
     *
     * Doklejamy podpis właściciela, żeby strona zapytała o dane w trybie
     * PODGLĄDU. Bez tego każde zajrzenie Dawida podbijałoby licznik
     * „klient obejrzał" i statystyka, po której pozna, czy oferta została
     * przeczytana, przestałaby cokolwiek znaczyć.
     */
    if (w.wersja === 'dawid' && w.token) {
      w.podglad =
        'https://kam24h.pl/oferta#' +
        w.token +
        '~' +
        doBase64({ leadId: k.id, exp, podpis: sig });
    }

    /*
     * AKTUALIZUJ OFERTĘ (zlecenie Dawida, 25.08.2026): otwiera edytor
     * z parametrami TEJ oferty i tokenem wątku, więc kolejna wersja
     * pójdzie pod tym samym linkiem, który klient już ma.
     */
    if (w.wersja === 'dawid' && w.watek && w.dane?.parametry) {
      w.aktualizuj =
        'https://kam24h.pl/#powtorz=' +
        doBase64({
          leadId: k.id, exp, podpis: sig, imie: k.imie,
          parametry: w.dane.parametry, watek: w.watek,
        });
    }

    /*
     * LINK DO PŁYTY W MAGAZYNIE (zlecenie Dawida, 26.08.2026):
     * „ciężko mi ją znaleźć na magazynie". Kod płyty leży w kolumnie
     * `kod_plyty`, a przy ofertach Dawida także w zamrożonych danych.
     * Adres składamy TU, po stronie serwera, bo przeglądarkowy skrypt
     * panelu siedzi w szablonie i nie ma jak zaimportować modułu.
     */
    const kod = w.kod_plyty || w.dane?.kodPlyty || '';
    if (kod) {
      w.kodPlyty = kod;
      w.magazyn = linkPlyty(kod);
    }

    if (w.wersja || !w.dane || !w.dane.firma) continue; // tylko wyceny klienta z parametrami
    w.powtorz =
      'https://kam24h.pl/#powtorz=' +
      doBase64({ leadId: k.id, exp, podpis: sig, parametry: w.dane, imie: k.imie });
  }

  /*
   * ZRÓB WYCENĘ DLA KLIENTA Z BIURA (16.09.2026). Karta założona ręcznie
   * nie ma czego „powtórzyć" — nie było pierwszej wyceny. Zamiast tego
   * dostaje link otwierający PUSTY edytor właściciela podpisany na TĘ kartę,
   * więc gotowa oferta wróci na nią, a nie na nowo założoną.
   *
   * Nagrobków kalkulator nie liczy, więc przy tym temacie linku nie ma —
   * przycisk, który prowadzi do wyceny blatu, byłby myleniem Dawida.
   */
  if (!k.wyceny.length && k.temat !== 'nagrobek') {
    const lazienka = k.temat === 'blat_lazienkowy';
    k.zrobWycene =
      'https://kam24h.pl/#powtorz=' +
      doBase64({
        leadId: k.id,
        exp,
        podpis: sig,
        imie: k.imie,
        parametry: {
          firma: '',
          dekor: '',
          grubosc: '20',
          odcinki: [{ gl: lazienka ? 55 : 60, dl: lazienka ? 160 : 300 }],
          opcje: {
            pomieszczenie: lazienka ? 'lazienka' : 'kuchnia',
            zlew: 'podblat',
            zlewy: 1,
            plyta: lazienka ? 'brak' : 'nakladana',
            otwory: lazienka ? 1 : 2,
            dostawa: 'montaz',
          },
        },
      });
  }
  return json(k);
}

/**
 * WPROWADZANIE GŁOSOWE — transkrypt z mikrofonu na pola formularza.
 *
 * Trasa siedzi POD `/panel`, bo ciasteczko logowania ma `Path=/panel`
 * i tylko tutaj w ogóle dojeżdża. To jest zarazem cała autoryzacja:
 * bez hasła panelu nikt nie wywoła modelu za pieniądze Dawida.
 *
 * Nic nie zapisujemy — odpowiedź wraca do formularza, a zapis to osobne
 * kliknięcie w `/panel/api/klient`.
 */
async function apiDyktando(request, env) {
  const d = await request.json().catch(() => null);
  const wynik = await rozpoznajDyktando(env, d?.tekst);
  if (!wynik.ok) return json({ error: wynik.blad }, 400);
  return json({ ok: true, dane: wynik.dane });
}

/**
 * DODANIE KLIENTA Z BIURA. Cała walidacja i deduplikacja siedzą
 * w `dodajKlientaRecznie` (worker/baza.js) — tu zostaje samo przyjęcie
 * żądania i przetłumaczenie wyniku na odpowiedź panelu.
 */
async function apiKlientNowy(request, env) {
  const d = await request.json().catch(() => null);
  const wynik = await dodajKlientaRecznie(env, d);
  if (!wynik.ok) return json({ error: wynik.blad }, 400);
  return json({ ok: true, id: wynik.klientId, nowy: wynik.nowy, istnial: wynik.istnial });
}

async function apiZmien(request, env) {
  const d = await request.json().catch(() => null);
  const id = Number(d?.id);
  if (!d || !id) return json({ error: 'Brak karty.' }, 400);

  if (d.status !== undefined && !(await ustawStatus(env, id, d.status)))
    return json({ error: 'Nieznany status.' }, 400);
  if (d.oddzwonic !== undefined) await ustawOddzwonic(env, id, d.oddzwonic);
  /*
   * PROGRAM PARTNERSKI (26.10.2026): ręczne przypisanie, gdy klient podał
   * partnera telefonicznie. Pusty kod = odpięcie; nieznany kod = odmowa,
   * żeby literówka nie fundowała partnerowi cudzych prowizji.
   */
  if (d.partnerKod !== undefined) {
    const kod = String(d.partnerKod || '').trim();
    if (kod && !(await partnerPoKodzie(env, kod)))
      return json({ error: 'Nie ma partnera o takim kodzie.' }, 400);
    await env.BAZA.prepare(`UPDATE klienci SET partner_kod = ?, ruch = ? WHERE id = ?`)
      .bind(kod, new Date().toISOString(), id)
      .run();
    await dodajNotatke(env, id, kod ? `Przypisano do partnera: ${kod}` : 'Odpięto od partnera');
  }
  if (d.notatka !== undefined) await dodajNotatke(env, id, d.notatka);
  if (d.skasuj === true) {
    await skasujKlienta(env, id);
    return json({ ok: true, skasowany: true });
  }

  return json({ ok: true, karta: await karta(env, id) });
}

/* ───────────────────────── program partnerski (26.10.2026) ───────────── */

async function apiPartnerZapisz(request, env) {
  const d = await request.json().catch(() => null);
  const wynik = await zapiszPartnera(env, d);
  return json(wynik, wynik.ok ? 200 : 400);
}

async function apiPartnerKonfig(request, env) {
  const d = await request.json().catch(() => null);
  const wynik = await zapiszKonfigPartnerska(env, d);
  return json(wynik, wynik.ok ? 200 : 400);
}

async function apiPartnerRozliczenie(request, env) {
  const d = await request.json().catch(() => null);
  const wynik = await rozliczenieMiesiaca(env, d?.miesiac);
  return json(wynik, wynik.ok ? 200 : 400);
}

/**
 * GLOBALNY WYŁĄCZNIK SMS-ów po ofercie (2.11.2026) — furtka: przepływ
 * jest zero-klik (SMS idzie automatycznie), ale Dawid może go wyłączyć
 * w jednym miejscu. Brak wpisu = włączone.
 */
async function apiSmsAuto(request, env, klucz) {
  // Dwa wyłączniki tą samą drogą (2.11 i 13.11.2026): SMS do KLIENTA po
  // ofercie (smsPoOfercie) i SMS do DAWIDA o wycenie/wiadomości (smsDoDawida).
  if (!['smsPoOfercie', 'smsDoDawida'].includes(klucz)) return json({ error: 'Nieznany przełącznik.' }, 400);
  if (request.method === 'POST') {
    const d = await request.json().catch(() => null);
    await env.BAZA.prepare(
      `INSERT INTO ustawienia (klucz, wartosc, zmieniono) VALUES (?, ?, ?)
       ON CONFLICT(klucz) DO UPDATE SET wartosc = excluded.wartosc, zmieniono = excluded.zmieniono`
    )
      .bind(klucz, d?.wlaczony ? '1' : '0', new Date().toISOString())
      .run();
  }
  const w = await env.BAZA.prepare(`SELECT wartosc FROM ustawienia WHERE klucz = ?`).bind(klucz).first();
  return json({ ok: true, wlaczony: !(w && Number(w.wartosc) === 0) });
}

/**
 * Stawki zakładu: odczyt (GET) i zapis (POST) z panelu.
 * Zapis idzie przez listę dozwolonych kluczy — nic spoza STAWKI nie wejdzie.
 */
async function apiStawki(request, env) {
  if (request.method === 'POST') {
    const d = await request.json().catch(() => null);
    if (!d || typeof d !== 'object') return json({ error: 'Niepoprawne dane.' }, 400);
    const ile = await zapiszStawki(env, d.stawki, KLUCZE_STAWEK);
    return json({ ok: true, zapisanych: ile, stawki: await odczytajStawki(env) });
  }
  return json({ ok: true, opis: STAWKI, grupy: GRUPY_DLA_PANELU, stawki: await odczytajStawki(env) });
}

/**
 * KOSZT PŁYT (23.12.2026): ile Dawid płaci dostawcom. Tylko za ciasteczkiem
 * panelu; edytor na kam24h.pl dostaje to samo przez /koszt-plyty za podpisem.
 */
async function apiKoszty(request, env) {
  if (request.method === 'POST') {
    const d = await request.json().catch(() => null);
    if (!d?.koszty || typeof d.koszty !== 'object') return json({ error: 'Niepoprawne dane.' }, 400);
    return json({ ok: true, koszty: await zapiszKosztyPlyt(env, d.koszty) });
  }
  return json({ ok: true, materialy: MATERIALY, koszty: await odczytajKosztyPlyt(env) });
}

/**
 * WYPRZEDAŻ PŁYT (zlecenie Dawida, 30.08.2026).
 *
 * Panel widzi WSZYSTKO — szkice, opublikowane i sprzedane naraz
 * (`wszystkie: true`), bo Dawid musi móc dokończyć szkic i odkręcić
 * pomyłkowe „sprzedana". Produkcja (worker.template.js `/wyprzedaz`)
 * widzi wyłącznie płyty dostępne. Filtr jest zamierzenie w dwóch
 * miejscach: tu decyduje WIDOCZNOŚĆ DLA DAWIDA, tam WIDOCZNOŚĆ DLA
 * KLIENTA — i to są dwa różne pytania.
 */
async function apiWyprzedaz(request, env) {
  const plyty = await listaPlyt(env, { wszystkie: true });
  const zLinkiem = await Promise.all(
    plyty.map(async (p) => ({ ...p, linkPodgladu: await linkPodgladuWyprzedazy(env, p.id) }))
  );
  return json({ ok: true, plyty: zLinkiem });
}

/**
 * Link „Podgląd" — Dawid otwiera DOKŁADNIE tę samą stronę i ten sam kod,
 * co klient zobaczy po publikacji, tylko z jednym doklejonym szkicem.
 * Podpis ważny 14 dni: dłużej, niż zwykle trwa dopracowanie oferty,
 * a krócej niż „na zawsze", gdyby link kiedyś wyciekł.
 */
async function linkPodgladuWyprzedazy(env, id) {
  const exp = Date.now() + 14 * 24 * 3600000;
  const podpis = await podpisz(env.PANEL_HASLO, `wyprzedaz|${id}|${exp}`);
  const paczka = { podgladId: id, exp, podpis };
  const bajty = new TextEncoder().encode(JSON.stringify(paczka));
  const b64 = btoa(String.fromCharCode(...bajty))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `https://kam24h.pl/wyprzedaz-plyt#wyprzedazPodglad=${b64}`;
}

/** Zapis (nowa płyta albo edycja) — walidacja siedzi w wyprzedaz-baza.js. */
async function apiWyprzedazZapisz(request, env) {
  const d = await request.json().catch(() => null);
  if (!d || typeof d !== 'object') return json({ error: 'Niepoprawne dane.' }, 400);
  const wynik = await zapiszPlyte(env, d);
  if (!wynik.ok) return json({ error: wynik.blad }, 400);
  return json({
    ok: true,
    id: wynik.id,
    plyta: { ...wynik.plyta, linkPodgladu: await linkPodgladuWyprzedazy(env, wynik.id) },
  });
}

/**
 * Publikacja / cofnięcie — osobny krok od zapisu, żeby „chcę to zobaczyć,
 * zanim pójdzie na stronę" (warunek Dawida) było naprawdę osobnym
 * kliknięciem, a nie zgadywaniem, czy zapis od razu publikuje.
 *
 * Wyłącznie z zalogowanego panelu (jak reszta /panel/api) — strona
 * podglądu NIE publikuje sama, tylko odsyła Dawida z powrotem do panelu.
 * Jedno miejsce publikacji jest prostsze do obronienia niż dwie ścieżki
 * autoryzacji dla tej samej operacji.
 */
async function apiWyprzedazPublikuj(request, env) {
  const d = await request.json().catch(() => null);
  const id = Number(d?.id);
  if (!id) return json({ error: 'Brak płyty.' }, 400);
  const ok = await ustawPublikacje(env, id, d?.opublikowana !== false);
  if (!ok) return json({ error: 'Nie znaleziono płyty.' }, 404);
  return json({ ok: true });
}

/** „Sprzedana" / „wróciła" — zmiana licznika sztuk bez kasowania wiersza. */
async function apiWyprzedazDostepnosc(request, env) {
  const d = await request.json().catch(() => null);
  const id = Number(d?.id);
  if (!id) return json({ error: 'Brak płyty.' }, 400);
  const ok = await ustawDostepnosc(env, id, d?.plytZostalo);
  if (!ok) return json({ error: 'Nie znaleziono płyty.' }, 404);
  return json({ ok: true });
}

async function apiWyprzedazUsun(request, env) {
  const d = await request.json().catch(() => null);
  const id = Number(d?.id);
  if (!id) return json({ error: 'Brak płyty.' }, 400);
  return json({ ok: await skasujPlyte(env, id) });
}

/**
 * WYCENA TESTOWA — podpisany link do kalkulatora w trybie właściciela,
 * bez żadnego leada. Dawid sprawdza skutki zmiany stawek jednym kliknięciem,
 * a baza klientów i statystyki zostają nietknięte (`leadId: 0` — worker
 * nie ma czego zapisać, więc wysyłka jest wyłączona po stronie edytora).
 */
async function apiTest(request, env) {
  const p = new URL(request.url).searchParams;
  const exp = Date.now() + 2 * 3600000;
  const paczka = {
    leadId: 0,
    test: true,
    exp,
    podpis: await podpisz(env.PANEL_HASLO, `oferta|0|${exp}`),
    imie: 'wycena testowa',
    parametry: {
      firma: p.get('firma') || 'avant-quartz',
      dekor: p.get('dekor') || '',
      grubosc: p.get('grubosc') || '20',
      odcinki: [{ gl: Number(p.get('gl')) || 60, dl: Number(p.get('dl')) || 300 }],
      opcje: {
        pomieszczenie: 'kuchnia',
        zlew: 'podblat',
        zlewy: 1,
        plyta: 'nakladana',
        otwory: Number(p.get('otwory')) || 2,
        dostawa: 'montaz',
      },
    },
  };
  const bajty = new TextEncoder().encode(JSON.stringify(paczka));
  const b64 = btoa(String.fromCharCode(...bajty))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return json({ ok: true, link: `https://kam24h.pl/#powtorz=${b64}` });
}

/**
 * DAWID ODPISUJE W WĄTKU (zlecenie z 24.08.2026).
 *
 * Wątek wisi przy konkretnej wycenie, więc przychodzi tu `wycena` — i to
 * z niej bierzemy klienta oraz token do linku. Adres oferty NIE przychodzi
 * z przeglądarki: składamy go z tokenu w bazie, żeby nikt nie podstawił
 * klientowi cudzego linku.
 */
async function apiOdpowiedz(request, env) {
  const d = await request.json().catch(() => null);
  const wycenaId = Number(d?.wycena);
  if (!wycenaId) return json({ error: 'Brak wyceny.' }, 400);

  const sprawdzenie = sprawdzWiadomosc(d?.tresc, {});
  if (!sprawdzenie.ok) return json({ error: sprawdzenie.powod }, 400);

  const w = await env.BAZA.prepare(
    `SELECT id, klient_id, token, opis FROM wyceny WHERE id = ? LIMIT 1`
  )
    .bind(wycenaId)
    .first();
  if (!w) return json({ error: 'Nie ma takiej wyceny.' }, 404);

  await dopiszWiadomosc(env, {
    wycenaId: w.id,
    klientId: w.klient_id,
    autor: 'dawid',
    tresc: sprawdzenie.tresc,
  });

  const klient = await env.BAZA.prepare(`SELECT imie, email FROM klienci WHERE id = ?`)
    .bind(w.klient_id)
    .first();

  // Mail tylko wtedy, gdy jest gdzie i po co: bez adresu albo bez tokenu
  // odpowiedź zostaje w panelu, a Dawid widzi to po zwróconym `mail:false`.
  let mail = false;
  if (klient?.email && w.token) {
    mail = await resend(env, {
      from: nadawca(env),
      to: [klient.email],
      reply_to: doDawida(env),
      subject: TEMAT_DO_KLIENTA,
      html: mailDoKlienta({
        imie: klient.imie,
        tresc: sprawdzenie.tresc,
        link: `https://kam24h.pl/oferta#${w.token}`,
      }),
    });
  }

  return json({ ok: true, mail, rozmowa: await rozmowaOferty(env, w.id) });
}

async function apiCsv(env) {
  return new Response(await csv(env), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="klienci-${new Date().toISOString().slice(0, 10)}.csv"`,
      'x-robots-tag': 'noindex',
    },
  });
}

/* ───────────────────────────────────────────────────────────── strony */

const json = (dane, status = 200) =>
  new Response(JSON.stringify(dane), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'x-robots-tag': 'noindex' },
  });

const odpowiedzHtml = (html, status = 200) =>
  new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'x-robots-tag': 'noindex, nofollow',
      'referrer-policy': 'no-referrer',
      'cache-control': 'no-store',
      /*
       * Mikrofon JAWNIE dopuszczony dla wlasnej domeny (16.09.2026).
       * Bez naglowka i tak dziala, ale na kam24h.pl analogiczna polityka
       * z pustymi nawiasami wylaczala dyktowanie w edytorze CALKOWICIE,
       * a przegladarka mowila tylko "brak dostepu". Wpis jest tu po to,
       * zeby przy nastepnym zaostrzaniu naglowkow bylo widac, ze panel
       * mikrofonu POTRZEBUJE. Kamera i lokalizacja zostaja wylaczone.
       */
      'permissions-policy': 'microphone=(self), camera=(), geolocation=()',
      /*
       * ⚠ `img-src` MUSI tu być — bez niego obowiązuje `default-src 'none'`
       * i przeglądarka blokuje KAŻDY obrazek w panelu.
       *
       * Tak padł upload zdjęć w wyprzedaży płyt (30.08–31.08.2026): kod
       * wczytywał plik, robił podgląd przez `data:` URI — i przeglądarka
       * go blokowała, więc `Image.onerror` odpalał się dla POPRAWNEGO JPEG-a.
       * Dawid dostawał „Nie umiem odczytać tego pliku" niezależnie od formatu
       * i rozmiaru. Nie działały też miniatury przy wierszach płyt.
       * Testy tego nie łapały, bo szły przez API, a nie przez przeglądarkę.
       *
       *   data:  — podgląd zdjęcia zrobiony z canvas przed wysłaniem
       *   'self' — zdjęcia wgrane do bazy, serwowane z /wyprzedaz/zdjecie/<id>
       *   https: — zdjęcia wskazane adresem, które Dawid wkleja w formularzu
       *            (pole „adres w internecie")
       */
      'content-security-policy':
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; " +
        "img-src 'self' data: https:; " +
        "connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    },
  });

/* ═══════════════════════════════════════════════ ZAKUPY (Trello) ═══════
 *
 * Zlecenie Dawida (06.09.2026). Cała logika siedzi w worker/zakupy.js —
 * tutaj są tylko trasy i to, co panel oddaje przeglądarce.
 *
 * ⚠ TOKEN TRELLO NIGDY NIE WYCHODZI DO PRZEGLĄDARKI. `konfigDlaPanelu`
 * oddaje wyłącznie „czy jest" i cztery ostatnie znaki, żeby Dawid poznał,
 * który token wkleił. Panel jest za hasłem, ale sekret w HTML-u to sekret
 * w historii przeglądarki, w cache i w zrzucie ekranu.
 */

async function apiZakupy(request, env) {
  const url = new URL(request.url);
  const status = url.searchParams.get('status') || 'do_kupienia';
  const konfig = await wczytajKonfig(env);
  const ostatnia = await env.BAZA.prepare(`SELECT wartosc FROM zakupy_konfig WHERE klucz = 'ostatniaSync'`)
    .first()
    .catch(() => null);

  return json({
    ok: true,
    konfig: konfigDlaPanelu(konfig),
    statusy: ZAKUPY_STATUSY,
    ostatniaSync: ostatnia?.wartosc || '',
    grupy: await zestawienie(env, { status }),
  });
}

async function apiZakupyKonfig(request, env) {
  const d = await request.json().catch(() => null);
  const pola = {};
  // Puste pole znaczy „nie ruszaj", a nie „skasuj" — inaczej zapis samej
  // tablicy kasowałby token, którego formularz nie odsyła z powrotem.
  for (const p of ['klucz', 'token', 'tablica', 'tablicaNazwa']) {
    if (typeof d?.[p] === 'string' && d[p].trim()) pola[p] = d[p].trim();
  }
  if (!Object.keys(pola).length) return json({ error: 'Nie ma czego zapisać.' }, 400);
  await zapiszKonfig(env, pola);

  // Od razu mówimy, czy klucze działają — Dawid ma się dowiedzieć teraz,
  // a nie przy pierwszej nieudanej synchronizacji.
  const konfig = await wczytajKonfig(env);
  const test = konfig.klucz && konfig.token ? await sprawdzDostep(konfig) : { ok: false, blad: 'Brak kompletu.' };
  return json({ ok: true, konfig: konfigDlaPanelu(konfig), test });
}

async function apiZakupyTablice(request, env) {
  const konfig = await wczytajKonfig(env);
  const odp = await listaTablic(konfig);
  if (!odp.ok) return json({ error: odp.blad }, 400);
  return json({ ok: true, tablice: odp.tablice });
}

async function apiZakupySync(request, env) {
  const odp = await synchronizuj(env);
  if (!odp.ok) return json({ error: odp.blad }, 400);
  return json(odp);
}

async function apiZakupyStatus(request, env) {
  const d = await request.json().catch(() => null);
  if (d?.klucz) {
    return json(await ustawStatusGrupy(env, { klucz: d.klucz, dostawca: d.dostawca || '', status: d.status }));
  }
  const id = Number(d?.id);
  if (!id) return json({ error: 'Brak pozycji.' }, 400);
  const odp = await ustawStatusZakupu(env, { id, status: d?.status });
  if (!odp.ok) return json({ error: odp.blad }, 400);
  return json(odp);
}

async function apiZakupyDostawca(request, env) {
  const d = await request.json().catch(() => null);
  if (!d?.klucz) return json({ error: 'Brak produktu.' }, 400);
  return json(await ustawDostawce(env, { klucz: d.klucz, dostawca: d.dostawca || '' }));
}

async function stronaPanelu(env) {
  // Retencja RODO: karty bez ruchu dłużej niż RETENCJA_MIESIECY znikają.
  // Robimy to przy wejściu (raz dziennie), więc nie potrzeba osobnego crona.
  try {
    await posprzataj(env);
  } catch (e) {
    console.error('sprzatanie', e?.message || e);
  }
  return odpowiedzHtml(HTML_PANELU);
}

const STYL = `
/* Rozmowa pod ofertą — dymki jak w czacie: klient z lewej, Dawid z prawej.
 *
 * UWAGA NA KOLORY (bug od Dawida, 25.08.2026): pierwsza wersja dawała
 * dymkom sztywne JASNE tło (#f0ede7) i nie ustawiała koloru tekstu.
 * Panel ma tryb ciemny (prefers-color-scheme), w którym --tekst jest
 * jasny — wychodziło jasne na jasnym i treści nie było widać.
 *
 * Teraz: tła bierzemy ze ZMIENNYCH motywu (działają w obu trybach),
 * a kolor tekstu podajemy JAWNIE przy każdym dymku.
 *
 * Dymki to <li> wewnątrz .log, więc najpierw kasujemy kreski i wcięcia,
 * które .log li na nie nakłada.
 */
.watek{margin:10px 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px}
.watek li{max-width:82%;padding:9px 12px;border-top:0;border-left:0;border-radius:12px;
font-size:14px;line-height:1.5;white-space:pre-wrap;word-break:break-word;color:var(--tekst)}
.watek .od-klienta{align-self:flex-start;background:var(--tlo);color:var(--tekst);
border:1px solid var(--linia);border-bottom-left-radius:3px}
/* Złoty odcień przez przezroczystość — dobrze siada i na białym, i na ciemnym. */
.watek .od-dawida{align-self:flex-end;background:rgba(138,106,47,.16);color:var(--tekst);
border:1px solid var(--akcent);border-left:1px solid var(--akcent);padding-left:12px;
border-bottom-right-radius:3px}
.watek .kiedy{display:block;font-size:11px;color:var(--szary);margin-bottom:3px}
.watek .pusto{align-self:stretch;max-width:none;background:none;border:0;padding:0;color:var(--szary)}
.odpowiedz{margin-top:10px}
.odpowiedz textarea{width:100%;min-height:64px;background:var(--pole);color:var(--tekst)}
.nowa-wiad{display:inline-block;margin-left:6px;padding:1px 7px;border-radius:9px;
background:var(--akcent);color:var(--naAkcencie);font-size:11px;font-weight:bold}

/* MOTYW. Domyslnie idziemy za ustawieniem systemu, ale od 28.11.2026 panel
 * ma wlasny przelacznik (projekt panelu, zlecenie Dawida). Dlatego kolory
 * siedza w zmiennych i sa deklarowane TRZY razy:
 *   1. :root                      - jasny, punkt wyjscia
 *   2. @media prefers dark        - ciemny z systemu, ale TYLKO gdy Dawid
 *                                   nie wybral recznie jasnego
 *   3. :root[data-motyw=ciemny]   - ciemny wybrany recznie
 * Bez „:not" w punkcie 2 reczne przelaczenie na jasny nie zadzialaloby na
 * komputerze ustawionym systemowo na ciemny. Paleta bez zmian - dochodzi
 * tylko --akcent-tlo (tlo aktywnej pozycji menu) i --cien.
 */
:root{--tlo:#f4f4f2;--karta:#fff;--tekst:#17150f;--szary:#6d6a60;--linia:#e2e0d8;
--akcent:#8a6a2f;--akcent-tlo:#f1ead9;--zielony:#2f6b3a;--czerwony:#9a3524;
--pole:#fff;--naAkcencie:#fff;--cien:0 1px 3px rgba(40,34,20,.07);
color-scheme:light}
@media (prefers-color-scheme:dark){:root:not([data-motyw="jasny"]){--tlo:#15140f;
--karta:#1e1c17;--tekst:#f0eee6;--szary:#a09b8e;--linia:#332f26;--akcent:#c9a24a;
--akcent-tlo:#2b2619;--zielony:#7fbf8c;--czerwony:#e08a76;--pole:#26241d;
--naAkcencie:#17150f;--cien:0 1px 3px rgba(0,0,0,.4);color-scheme:dark}}
:root[data-motyw="ciemny"]{--tlo:#15140f;--karta:#1e1c17;--tekst:#f0eee6;
--szary:#a09b8e;--linia:#332f26;--akcent:#c9a24a;--akcent-tlo:#2b2619;
--zielony:#7fbf8c;--czerwony:#e08a76;--pole:#26241d;--naAkcencie:#17150f;
--cien:0 1px 3px rgba(0,0,0,.4);color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:var(--tlo);color:var(--tekst);
font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding-bottom:3rem}
header{position:sticky;top:0;z-index:5;background:var(--karta);border-bottom:1px solid var(--linia);
padding:.7rem .9rem;display:flex;align-items:center;gap:.6rem}
header h1{font-size:1.05rem;margin:0;flex:1}
a,button{font:inherit}
.mini{color:var(--szary);font-size:.82rem}
/* Kod płyty: do zaznaczenia jednym kliknięciem i czytelny w obu motywach —
   kolory jawnie, bo dziedziczone już raz zniknęły w trybie ciemnym. */
.kod-plyty{user-select:all;background:var(--pole);color:var(--tekst);
border:1px solid var(--linia);border-radius:3px;padding:0 .28em;
font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.95em}
/* Wyprzedaż płyt: miniatura obok opisu, żeby Dawid poznawał płytę po
   zdjęciu, a nie po nazwie — na placu leżą trzy podobne granity. */
/* PILNE: jedyna plakietka, ktora ma krzyczec - reszta jest stonowana. */
.znacznik.pilne{background:var(--zloto,#c9a86a);color:#13110f;font-weight:700;
letter-spacing:.05em;border-color:transparent}
.plyta-wiersz{display:flex;gap:.7rem;align-items:flex-start}
/* Kolor JAWNIE ze zmiennych motywu: wpisany na sztywno jasny roz
   (#f0c9bd) byl pomyslany pod tryb ciemny i w jasnym dawal jasny tekst
   na jasnym tle - „uzupelnij: kategoria" bylo nie do odczytania. */
.znacznik.uwaga{background:rgba(194,64,44,.14);border-color:var(--czerwony);color:var(--czerwony)}
.znacznik.nie-dzwonic{background:#5a2418;border-color:#8d3a26;color:#ffd9cf;font-weight:700}
.znacznik.prosi-telefon{background:#2f4a24;border-color:#4e7a3c;color:#d7edc9;font-weight:700}
/* Karta z biura, nie z kalkulatora - stonowany granat, zeby nie konkurowal
   z PILNE ani z NIE DZWONIC. To informacja o pochodzeniu, nie alarm. */
.znacznik.reczny{background:#26314a;border-color:#47597f;color:#cfdaf3;font-weight:600}
.nowy-klient label{display:block;margin:.5rem 0}
.nowy-klient input,.nowy-klient select,.nowy-klient textarea{width:100%;box-sizing:border-box}
.nowy-klient .dwie{display:grid;grid-template-columns:1fr 1fr;gap:.6rem}
.nowy-klient label.kratka{display:flex;align-items:center;gap:.5rem;font-size:.9rem;color:var(--tekst)}
.nowy-klient label.kratka input{width:auto}
/* Wprowadzanie glosowe (16.09.2026). Ramka celowo skromna — to pomoc
   przy formularzu, a nie osobny ekran. */
.dyktando{border:1px dashed var(--linia);border-radius:10px;padding:.55rem .7rem;margin:0 0 .7rem}
.dyktando .mikrofon{display:flex;align-items:center;gap:.6rem;flex-wrap:wrap}
.dyktando .slychac{margin-top:.5rem;font-size:.9rem;line-height:1.45;color:var(--tekst);
white-space:pre-wrap;word-break:break-word}
.dyktando .slychac:empty{display:none}
.dyktando .niepewne{color:var(--szary)}
.btn.nagrywa{background:var(--czerwony);color:#fff}
/* Pola wypelnione z mikrofonu — zeby od razu bylo widac, czego nie pisala reka. */
.zglosu{outline:2px solid var(--zielony);outline-offset:1px}
.dzwon.dzwon-stop{opacity:.45;text-decoration:line-through}
.plyta-mini{width:76px;height:56px;object-fit:cover;border-radius:4px;
border:1px solid var(--linia);flex:0 0 auto;background:var(--pole)}
.plyta-mini.pusta{display:flex;align-items:center;justify-content:center;
font-size:.62rem;color:var(--szary);text-align:center;line-height:1.2}
.plyta-tresc{flex:1;min-width:0}
.plyta-akcje{margin-top:.45rem;display:flex;flex-wrap:wrap;gap:.3rem}
.plyta-form label{display:block;margin:.5rem 0}
.plyta-form input,.plyta-form select{width:100%;box-sizing:border-box}
.plyta-form .dwie{display:grid;grid-template-columns:1fr 1fr;gap:.6rem}
main{padding:.9rem;max-width:820px;margin:0 auto}
section{margin-bottom:1.4rem}
h2{font-size:.78rem;letter-spacing:.09em;text-transform:uppercase;color:var(--szary);
margin:0 0 .55rem;font-weight:600}
/* Oczko otwarc ofert: zlote = ogladal, szare = wyslana i nieotwarta. */
.znacznik.oczko-zlote{background:#fdf6e9;border:1px solid #c9a86a;color:#8a6a2f;font-weight:bold}
.znacznik.oczko-szare{background:#f1efe9;border:1px solid #d8d3c6;color:#8c8474;opacity:.85}
.chipy{display:flex;flex-wrap:wrap;gap:.4rem}
.chip{background:var(--karta);border:1px solid var(--linia);border-radius:999px;
padding:.3rem .7rem;font-size:.85rem;cursor:pointer;color:inherit}
.chip[aria-pressed="true"]{border-color:var(--akcent);color:var(--akcent);font-weight:600}
.chip b{font-variant-numeric:tabular-nums}
.lejek{background:var(--karta);border:1px solid var(--linia);border-radius:12px;
padding:.75rem .9rem;margin-top:.6rem}
.lejek strong{font-size:1.5rem;font-variant-numeric:tabular-nums;display:block}
.karta{background:var(--karta);border:1px solid var(--linia);border-radius:12px;
padding:.75rem .85rem;margin-bottom:.6rem}
.karta.dzis{border-left:4px solid var(--akcent)}
.karta.goracy{border-left:4px solid var(--zielony)}
.znacznik.dobry{border-color:var(--zielony);color:var(--zielony)}
label.stawka{display:block;font-size:.82rem;color:var(--tekst);margin:0 0 .6rem}
label.stawka input{margin-top:.2rem}
.stawki-siatka{display:grid;grid-template-columns:1fr;gap:.2rem}
@media (min-width:620px){.stawki-siatka{grid-template-columns:1fr 1fr;gap:.2rem .9rem}}
.zmieniona{color:var(--akcent)}
.przelicznik{display:block;margin-top:.15rem}
table.reakcje{width:100%;border-collapse:collapse;font-size:.88rem}
table.reakcje th{font-size:.72rem;letter-spacing:.06em;text-transform:uppercase;color:var(--szary);
font-weight:600;text-align:left;padding:.15rem .5rem .3rem 0}
table.reakcje td{padding:.25rem .5rem .25rem 0;border-top:1px solid var(--linia);font-variant-numeric:tabular-nums}
.gora{display:flex;gap:.5rem;align-items:flex-start}
.gora .kto{flex:1;min-width:0}
.kto b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kwota{font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap}
.znacznik{display:inline-block;font-size:.72rem;padding:.1rem .45rem;border-radius:999px;
border:1px solid var(--linia);color:var(--szary);margin-right:.3rem}
.znacznik.flaga{border-color:var(--czerwony);color:var(--czerwony)}
.akcje{display:flex;gap:.4rem;margin-top:.6rem}
.akcje a,.akcje button{flex:1;text-align:center;text-decoration:none;padding:.55rem .3rem;
border-radius:9px;border:1px solid var(--linia);background:var(--pole);color:inherit;cursor:pointer}
.akcje a.dzwon{background:var(--akcent);border-color:var(--akcent);color:#fff;font-weight:600}
label{display:block;font-size:.78rem;color:var(--szary);margin:.55rem 0 .2rem}
/* Kolor podajemy JAWNIE, nie przez inherit — patrz uwaga przy <option>. */
select,input,textarea{width:100%;padding:.5rem;border:1px solid var(--linia);border-radius:9px;
background:var(--pole);color:var(--tekst)}
/* <option> stylujemy BEZPOŚREDNIO: rozwinięta lista to widżet systemowy,
   ktory na Windows rysuje sie na bialym tle. W trybie ciemnym --tekst jest
   jasny — wychodzilo jasne na bialym (kontrast 1,16) i klient Dawida
   „nie widzial nic w rozwijanych". */
option,optgroup{background:var(--pole);color:var(--tekst)}
input::placeholder,textarea::placeholder{color:var(--szary)}
textarea{min-height:4.2rem;resize:vertical}
.btn{background:var(--akcent);color:var(--naAkcencie);border:0;border-radius:9px;padding:.55rem 1rem;
cursor:pointer;font-weight:600}
.btn.cichy{background:transparent;color:var(--szary);border:1px solid var(--linia);font-weight:400}
/* ZAKUPY Z TRELLO (06.09.2026). Lista jest czytana przy telefonie do
   dostawcy, wiec liczba sztuk ma byc widoczna od razu, a rozwiniecie
   „ktore groby" ma nie rozpychac ekranu, dopoki nikt go nie otworzy. */
.btn.maly{padding:.25rem .6rem;font-size:.82rem;border-radius:7px}
.zakupy-grupa h3{margin:0 0 .5rem;font-size:1rem}
.zakupy-produkt{padding:.45rem 0;border-top:1px solid var(--linia);line-height:1.9}
.zakupy-produkt:first-of-type{border-top:0}
.zakupy-karty{margin:.35rem 0 .2rem 1.1rem;padding:0;font-size:.88rem;color:var(--szary)}
.zakupy-karty li{margin:.15rem 0}
/* Podpowiedz dostawcy z historii to DOMYSL, nie fakt — zamowienie u zlego
   dostawcy kosztuje, wiec musi sie roznic wygladem od dopisku Dawida. */
.plakietka-podpowiedz{border:1px solid var(--akcent);color:var(--akcent);
border-radius:9px;padding:0 .45em;font-size:.72rem}
.log{list-style:none;margin:.5rem 0 0;padding:0;font-size:.88rem}
.log li{border-top:1px solid var(--linia);padding:.4rem 0}
.log .kiedy{color:var(--szary);font-size:.76rem}
.log li.system{color:var(--szary)}
.log li.od-dawida{border-left:3px solid var(--akcent);padding-left:.5rem}
.filtry{display:grid;grid-template-columns:1fr 1fr;gap:.5rem}
.filtry .szeroko{grid-column:1/-1}
.pusto{color:var(--szary);padding:.6rem 0}
form.logowanie{max-width:22rem;margin:16vh auto;padding:1.4rem;background:var(--karta);
border:1px solid var(--linia);border-radius:14px}
form.logowanie h1{font-size:1.1rem;margin:0 0 1rem}
.blad{color:var(--czerwony);font-size:.88rem;margin-bottom:.6rem}

/* ═══════════════════ NAWIGACJA PANELU (28.11.2026) ═══════════════════
 *
 * Projekt przebudowy panelu, priorytet 1. Do tej pory dziewiec sekcji
 * stalo jedna pod druga: 3666 px scrolla na komputerze, 4272 px na
 * telefonie, a lista zgloszen - rzecz uzywana codziennie - na samym dole.
 *
 * Teraz: na szerokim ekranie menu boczne (252 px, i tak bylo puste -
 * tresc zajmowala 820 px z 1280), na telefonie dolny pasek z czterema
 * pozycjami. W tresci widoczny jest JEDEN widok; reszta sekcji jest
 * ukryta regula „main>section{display:none}", a pokazuje ja klasa
 * „aktywny". Sekcje, ich id i kod rysujacy zostaja NIETKNIETE - stad
 * taki mechanizm, a nie przepisywanie szablonu.
 *
 * Blok stoi na koncu arkusza CELOWO: nadpisuje wczesniejsze reguly
 * „main" i „header" bez podnoszenia specyficznosci selektorow.
 */
.sidebar{position:fixed;inset:0 auto 0 0;width:252px;z-index:20;background:var(--karta);
border-right:1px solid var(--linia);display:flex;flex-direction:column;
padding:1rem .85rem .85rem;overflow-y:auto}
.marka{display:flex;align-items:center;gap:.6rem;padding:0 .5rem .85rem}
.marka-logo{width:34px;height:34px;border-radius:8px;background:var(--akcent);
color:var(--naAkcencie);display:flex;align-items:center;justify-content:center;
font-weight:700;font-size:.85rem;letter-spacing:.02em;flex:0 0 auto}
.marka b{font-size:.92rem;display:block;line-height:1.2}
.marka .nowe{display:block;font-size:.76rem}
.szukajka{position:relative;margin:0 .25rem .65rem}
.szukajka input{padding-left:2.15rem}
.szukajka svg{position:absolute;left:.7rem;top:50%;transform:translateY(-50%);
color:var(--szary);pointer-events:none}
.przycisk-dodaj{display:flex;align-items:center;justify-content:center;gap:.5rem;
width:calc(100% - .5rem);margin:0 .25rem 1rem;background:var(--akcent);
color:var(--naAkcencie);border:0;border-radius:10px;padding:.7rem;
font-weight:600;cursor:pointer}
.menu-grupa{font-size:.68rem;font-weight:600;letter-spacing:.09em;color:var(--szary);
text-transform:uppercase;padding:.85rem .6rem .35rem}
.menu a{display:flex;align-items:center;gap:.7rem;padding:.55rem .6rem;margin:1px 0;
border-radius:9px;color:var(--tekst);text-decoration:none;font-size:.92rem}
.menu a svg{color:var(--szary);flex:0 0 auto}
.menu a:hover{background:var(--akcent-tlo)}
.menu a.aktywny{background:var(--akcent-tlo);color:var(--akcent);font-weight:600}
.menu a.aktywny svg{color:var(--akcent)}
.licznik{margin-left:auto;font-size:.74rem;font-weight:600;color:var(--szary);
background:var(--tlo);border-radius:20px;padding:.05rem .5rem;
font-variant-numeric:tabular-nums}
.menu a.aktywny .licznik{background:var(--karta);color:var(--akcent)}
/* Czerwony licznik tylko przy „Dzis" - to jedyna liczba, ktora znaczy
   „zrob to teraz". Reszta jest neutralna, zeby nie bylo tecza. */
.licznik.wazny{background:rgba(154,53,36,.14);color:var(--czerwony)}
.licznik:empty{display:none}
.znacznik-wstrzymany{margin-left:auto;font-size:.64rem;font-weight:600;color:var(--szary);
border:1px solid var(--linia);border-radius:20px;padding:.05rem .45rem;
text-transform:uppercase;letter-spacing:.04em}
.sidebar-stopka{margin-top:auto;border-top:1px solid var(--linia);padding-top:.5rem}
.ikonka{background:none;border:0;color:var(--szary);padding:.35rem;border-radius:8px;
display:flex;cursor:pointer}
.ikonka:hover{background:var(--tlo)}

/* Uklad tresci: na szerokim ekranie pasek boczny trzyma 252 px z lewej,
   gorny pasek i dolny pasek sa wtedy niepotrzebne. */
header{display:none}
main{margin:0 0 0 252px;max-width:900px;padding:1.4rem 1.8rem 3.5rem}
main>section{display:none;margin-bottom:1.4rem}
main>section.aktywny{display:block}
.dolny,.arkusz,.arkusz-tlo{display:none}

/* Dolny pasek i arkusz „Wiecej" - telefon. Cztery pozycje, bo piata
   przestaje byc trafialna palcem; nadmiar idzie do arkusza. */
.dolny{position:fixed;left:0;right:0;bottom:0;z-index:25;background:var(--karta);
border-top:1px solid var(--linia);
padding:.35rem .25rem calc(.35rem + env(safe-area-inset-bottom));
justify-content:space-around;align-items:center}
.dolny a{display:flex;flex-direction:column;align-items:center;gap:2px;font-size:.7rem;
color:var(--szary);text-decoration:none;padding:.25rem .6rem;border-radius:10px;
min-width:62px;text-align:center}
.dolny a.aktywny{color:var(--akcent);font-weight:600}
.dolny a.dodaj-okr{margin-top:-22px}
.dolny a.dodaj-okr .kolo{width:48px;height:48px;border-radius:50%;background:var(--akcent);
color:var(--naAkcencie);display:flex;align-items:center;justify-content:center;
box-shadow:0 3px 8px rgba(0,0,0,.2)}
.arkusz-tlo{position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:30}
.arkusz{position:fixed;left:0;right:0;bottom:-100%;z-index:31;background:var(--karta);
border-radius:16px 16px 0 0;padding:.6rem .9rem calc(1.1rem + env(safe-area-inset-bottom));
transition:bottom .2s ease;max-height:75vh;overflow-y:auto}
.arkusz.otwarty{bottom:0}
.arkusz .uchwyt{width:38px;height:4px;border-radius:4px;background:var(--linia);
margin:.25rem auto .75rem}
.arkusz .menu a{padding:.7rem .6rem;font-size:.95rem}
@media (prefers-reduced-motion:reduce){.arkusz{transition:none}}

@media (max-width:899px){
  .sidebar{display:none}
  header{display:flex}
  .dolny{display:flex}
  .arkusz-tlo.otwarty{display:block}
  .arkusz.otwarty{display:block}
  main{margin:0;max-width:none;padding:.9rem .9rem 5.5rem}
}

/* „Dodaj klienta" jest teraz osobnym widokiem, wiec przycisk rozwijajacy
   formularz w samej sekcji nie ma co robic - formularz otwiera sie sam. */
#reczny-pokaz{display:none}

/* ══════ KARTA KLIENTA JAKO OSOBNY EKRAN (priorytet 2) ══════
 *
 * Karta rozwijala sie W SRODKU listy i na telefonie miala ~1500 px: zeby
 * obejrzec piatego klienta, trzeba bylo przewinac czterech i wrocic.
 * Teraz jest osobnym widokiem z „← Wróć".
 */
.karta-wroc{margin:0 0 .9rem}
.karta-tytul{display:flex;align-items:baseline;gap:.55rem;flex-wrap:wrap}
.karta-tytul b{font-size:1.25rem;line-height:1.25}
.karta-tytul .kwota{margin-left:auto;font-size:1.05rem}
.karta-plakietki{margin-top:.5rem}
/* Na szerokim ekranie trzy przyciski rozciagniete na 900 px to za duzo
   ciezaru jak na jeden numer telefonu. */
@media (min-width:900px){.karta-akcje{max-width:34rem}}
.karta-komunikat{margin:.9rem 0 0}
/* „Skasuj kartę…" daleko od „Zapisz zmiany" i za kreska - to jedyna
   akcja na tym ekranie, ktorej nie da sie cofnac. */
.karta-kasuj{margin-top:2.2rem;border-top:1px solid var(--linia);padding-top:.9rem}
.btn.niebezpieczny{color:var(--czerwony)}
.btn.niebezpieczny:hover{border-color:var(--czerwony)}

@media (max-width:899px){
  /* Pasek Zadzwon / SMS / Mail zostaje pod palcem przez caly czas czytania
     karty - to jest ekran, z ktorego sie dzwoni. Wysokosc dolnego paska
     mierzy skrypt (--dolny-wys), zeby nie wpisywac jej tu na sztywno. */
  #karta{padding-bottom:3.6rem}
  .karta-akcje{position:fixed;left:0;right:0;bottom:var(--dolny-wys,62px);z-index:22;
  margin:0;background:var(--karta);border-top:1px solid var(--linia);padding:.5rem .9rem}
}

/* ══════ STAWKI W GRUPACH (priorytet 3) ══════
 *
 * 31 pól jednym ciągiem to 3798 px na telefonie. Grupa to <details>:
 * zwijanie dostajemy od przeglądarki, bez ani jednej linii JS.
 */
.grupa-stawek{background:var(--karta);border:1px solid var(--linia);border-radius:12px;
box-shadow:var(--cien);margin-bottom:.5rem;overflow:hidden}
.grupa-stawek summary{list-style:none;display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;
padding:.65rem .9rem;cursor:pointer;font-weight:600;font-size:.95rem;min-height:44px}
.grupa-stawek summary::-webkit-details-marker{display:none}
.grupa-stawek summary:hover{background:var(--akcent-tlo)}
.grupa-stawek summary .strzalka{margin-left:auto;color:var(--szary);transition:transform .15s}
.grupa-stawek[open] summary .strzalka{transform:rotate(90deg)}
.grupa-stawek .stawki-siatka{padding:.2rem .9rem .8rem}
.grupa-licznik{font-size:.76rem;font-weight:600;color:var(--szary);background:var(--pole);
border:1px solid var(--linia);border-radius:999px;padding:.05rem .45rem;
font-variant-numeric:tabular-nums}
/* [hidden] MUSI wygrac z label.stawka{display:block} - inaczej szukajka
   chowa pole tylko w DOM-ie, a Dawid dalej je widzi na ekranie. */
label.stawka[hidden],.grupa-stawek[hidden]{display:none}
.grupa-stawek .sms-pola{padding:0 .9rem .7rem}
.grupa-stawek .sms-pola p{margin:.2rem 0}
/* Stawka, której Dawid jeszcze nie potwierdził: czerwona obwódka pola
   i słowo pod nim, żeby nie trafiła do klienta jako pewnik. */
label.stawka.przykladowa input{border-color:var(--czerwony)}
.przykladowa-slowo{display:block;color:var(--czerwony)}
/* Przy 31 polach „Zapisz" na samym końcu znaczy przewijanie w ślepo. */
.pasek-zapisu{position:sticky;bottom:0;z-index:6;display:flex;gap:.5rem;align-items:center;
flex-wrap:wrap;background:var(--karta);border-top:1px solid var(--linia);
margin:.9rem -1.8rem 0;padding:.6rem 1.8rem}
.pasek-zapisu .mini{margin:0 0 0 auto}
@media (max-width:899px){
  /* Nad dolnym menu, dokładnie tak jak pasek „Zadzwoń" na karcie klienta. */
  .pasek-zapisu{margin:.9rem -.9rem 0;padding:.6rem .9rem;bottom:var(--dolny-wys,62px)}
  .pasek-zapisu .mini{margin:0;width:100%}
}
`;

const stronaLogowania = (blad = '') => `<!doctype html><html lang="pl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Baza klientów</title><style>${STYL}</style></head>
<body><form class="logowanie" method="post" action="/panel/login">
<h1>Baza klientów</h1>
${blad ? `<p class="blad">${blad}</p>` : ''}
<label for="haslo">Hasło</label>
<input id="haslo" name="haslo" type="password" autocomplete="current-password" autofocus>
<p><button class="btn" type="submit">Wejdź</button></p>
<p class="mini">Dostęp tylko dla właściciela. Po zalogowaniu urządzenie pamięta dostęp przez 30 dni.</p>
</form></body></html>`;

const stronaBledu = (tresc) => `<!doctype html><html lang="pl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Baza klientów</title><style>${STYL}</style></head>
<body><form class="logowanie"><h1>Baza klientów</h1><p class="blad">${tresc}</p>
<p class="mini">Ustaw brakującą konfigurację w panelu Cloudflare i odśwież stronę.</p></form></body></html>`;

/* Aplikacja panelu. Skrypt celowo bez szablonów z odwrotnym apostrofem —
   cały plik jest literałem szablonowym, więc obyłoby się bez ucieczek. */
const HTML_PANELU = `<!doctype html><html lang="pl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Baza klientów</title><style>${STYL}</style>
<script>/* Reczny wybor motywu czytamy przed pierwszym malowaniem - inaczej
panel mrugnalby jasnym tlem przed przelaczeniem na ciemne. */
try{var m=localStorage.getItem('k24h-motyw');if(m)document.documentElement.setAttribute('data-motyw',m);}catch(e){}</script>
</head>
<body>
<aside class="sidebar">
  <div class="marka">
    <div class="marka-logo">K24</div>
    <div><b>Baza klientów</b><span class="mini nowe" id="nowe"></span></div>
  </div>
  <div class="szukajka"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
    <input id="nav-szukaj" type="search" aria-label="Szukaj klienta" placeholder="Szukaj: nazwisko, telefon, miasto">
  </div>
  <button class="przycisk-dodaj" type="button" data-idz="dodaj"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg> Dodaj klienta</button>
  <nav class="menu">
    <div class="menu-grupa">Codzienna praca</div>
    <a href="#dzis" data-widok="dzis"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 9h18M9 15l2 2 4-4"/></svg> Dziś <span class="licznik wazny" id="nav-ile-dzis"></span></a>
    <a href="#zgloszenia" data-widok="zgloszenia"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M16 4h3a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M9 11h6M9 15h6"/></svg> Zgłoszenia <span class="licznik" id="nav-ile-zgloszenia"></span></a>
    <div class="menu-grupa">Narzędzia</div>
    <a href="#wyprzedaz" data-widok="wyprzedaz"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 2H3v9l10 10 9-9-10-10Z"/><circle cx="7.5" cy="7.5" r="1.3" fill="currentColor" stroke="none"/></svg> Wyprzedaż płyt <span class="licznik" id="nav-ile-wyprzedaz"></span></a>
    <a href="#partnerzy" data-widok="partnerzy"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="9" cy="8" r="3.4"/><path d="M2.8 20c.6-3.4 3.1-5.2 6.2-5.2s5.6 1.8 6.2 5.2"/><circle cx="17" cy="9" r="2.6"/><path d="M15.4 14.6c2.8.2 4.9 1.8 5.5 4.6"/></svg> Partnerzy <span class="licznik" id="nav-ile-partnerzy"></span></a>
    <a href="#reakcje" data-widok="reakcje"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/></svg> Reakcje na wyceny</a>
    <div class="menu-grupa">Ustawienia</div>
    <a href="#stawki" data-widok="stawki"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2.2"/><circle cx="8" cy="17" r="2.2"/></svg> Stawki zakładu</a>
    <a href="#zakupy" data-widok="zakupy"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/><path d="M3 3h2l2.4 12.2a1.5 1.5 0 0 0 1.5 1.2h7.6a1.5 1.5 0 0 0 1.5-1.2L20 7H6"/></svg> Zakupy <span class="znacznik-wstrzymany">wstrzymane</span></a>
  </nav>
  <div class="sidebar-stopka"><nav class="menu">
    <a href="#" id="motyw-przelacz"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z"/></svg> Tryb jasny / ciemny</a>
    <a href="/panel/wyloguj"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg> Wyloguj</a>
  </nav></div>
</aside>
<header><h1 id="tytul-widoku">Dziś</h1><span class="mini nowe"></span>
<button class="ikonka" type="button" id="szukaj-mobile" aria-label="Szukaj klienta"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg></button>
<button class="ikonka" type="button" id="motyw-mobile" aria-label="Tryb jasny / ciemny"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z"/></svg></button></header>
<main>
  <section id="podsumowanie"></section>
  <section id="recznie">
    <h2>Klient z biura</h2>
    <p><button class="btn" type="button" id="reczny-pokaz">+ Dodaj klienta</button>
    <span class="mini">gdy ktoś przyszedł osobiście — trafi do tej samej bazy co zgłoszenia z kalkulatora</span></p>
    <div id="reczny-formularz"></div>
  </section>
  <section id="dzis"></section>
  <section id="reakcje"></section>
  <section id="stawki"></section>
  <section id="wyprzedaz"></section>
  <section id="partnerzy"></section>
  <section id="zakupy"></section>
  <section id="karta"></section>
  <section id="zgloszenia">
    <h2>Wszystkie zgłoszenia</h2>
    <div class="filtry">
      <select id="f-status"><option value="">Każdy status</option></select>
      <select id="f-termin">
        <option value="">Każdy termin</option>
        <option value="pilne">Tylko PILNE (do 2 tyg.)</option>
        <option value="miesiac">W ciągu miesiąca</option>
        <option value="kwartal">Za 1–3 miesiące</option>
        <option value="pol_roku">Za 3–6 miesięcy</option>
        <option value="pozniej">Później — dopiero planuje</option>
      </select>
      <label class="mini" style="display:inline-flex;align-items:center;gap:.35rem;min-height:40px">
        <input type="checkbox" id="f-nieotwarte"> 👁 tylko nieotwarte oferty</label>
      <input id="f-kwota" type="number" inputmode="numeric" placeholder="Kwota od (zł)">
      <input id="f-od" type="date" aria-label="Zgłoszenia od">
      <input id="f-do" type="date" aria-label="Zgłoszenia do">
      <input id="f-szukaj" class="szeroko" type="search" placeholder="Szukaj: nazwisko, telefon, mail, miejscowość">
      <button class="btn cichy szeroko" id="f-czysc" type="button">Wyczyść filtry</button>
    </div>
    <div id="lista"></div>
    <p><a class="mini" href="/panel/api/csv">Pobierz wszystko jako CSV</a>
    &nbsp;·&nbsp;<span class="mini">Karty bez ruchu przez ${RETENCJA_MIESIECY} mies. kasują się same.</span></p>
  </section>
</main>
<nav class="dolny">
  <a href="#dzis" data-widok="dzis"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 9h18M9 15l2 2 4-4"/></svg> Dziś</a>
  <a href="#zgloszenia" data-widok="zgloszenia"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M16 4h3a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M9 11h6M9 15h6"/></svg> Zgłoszenia</a>
  <a href="#dodaj" class="dodaj-okr" data-widok="dodaj"><span class="kolo"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span> Dodaj</a>
  <a href="#" id="przycisk-wiecej"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/></svg> Więcej</a>
</nav>
<div class="arkusz-tlo" id="arkusz-tlo"></div>
<div class="arkusz" id="arkusz-wiecej" role="dialog" aria-label="Pozostałe widoki">
  <div class="uchwyt"></div>
  <nav class="menu">
    <div class="menu-grupa">Narzędzia</div>
    <a href="#wyprzedaz" data-widok="wyprzedaz"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 2H3v9l10 10 9-9-10-10Z"/><circle cx="7.5" cy="7.5" r="1.3" fill="currentColor" stroke="none"/></svg> Wyprzedaż płyt</a>
    <a href="#partnerzy" data-widok="partnerzy"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="9" cy="8" r="3.4"/><path d="M2.8 20c.6-3.4 3.1-5.2 6.2-5.2s5.6 1.8 6.2 5.2"/><circle cx="17" cy="9" r="2.6"/><path d="M15.4 14.6c2.8.2 4.9 1.8 5.5 4.6"/></svg> Partnerzy</a>
    <a href="#reakcje" data-widok="reakcje"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/></svg> Reakcje na wyceny</a>
    <div class="menu-grupa">Ustawienia</div>
    <a href="#stawki" data-widok="stawki"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2.2"/><circle cx="8" cy="17" r="2.2"/></svg> Stawki zakładu</a>
    <a href="#zakupy" data-widok="zakupy"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/><path d="M3 3h2l2.4 12.2a1.5 1.5 0 0 0 1.5 1.2h7.6a1.5 1.5 0 0 0 1.5-1.2L20 7H6"/></svg> Zakupy <span class="znacznik-wstrzymany">wstrzymane</span></a>
    <a href="/panel/wyloguj"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg> Wyloguj</a>
  </nav>
</div>
<script>
var STATUSY = [], dane = null, otwarta = null;
var TEMATY = ${JSON.stringify(TEMATY)};

function esc(t){ var d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; }
function zl(n){ return (Math.round(Number(n)||0)).toLocaleString('pl-PL') + ' zł'; }
function dzien(iso){ if(!iso) return ''; var d = new Date(iso); return d.toLocaleDateString('pl-PL',{day:'2-digit',month:'2-digit',year:'2-digit'}); }
function godzina(iso){ if(!iso) return ''; var d = new Date(iso); return d.toLocaleString('pl-PL',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}); }
function tel(t){ return String(t||'').replace(/[^0-9+]/g,''); }

/* ═════ NAWIGACJA PANELU (28.11.2026) ═════
 *
 * Panel mial dziewiec sekcji jedna pod druga i zero nawigacji. Teraz
 * jest menu (boczne na komputerze, dolny pasek na telefonie), a w tresci
 * stoi JEDEN widok.
 *
 * Sekcje, ich id i funkcje rysujace zostaly NIETKNIETE. Widok to tylko
 * lista id sekcji, ktore maja dostac klase „aktywny" - stad mapa ponizej
 * zamiast nowych atrybutow w szablonie (tanie wdrozenie, a markup sekcji
 * sprawdzaja testy).
 *
 * „Dzis" sklada sie z dwoch sekcji: lejka i listy do obdzwonienia.
 */
var WIDOKI = {
  dzis:       {tytul:'Dziś',               sekcje:['podsumowanie','dzis']},
  zgloszenia: {tytul:'Zgłoszenia',         sekcje:['zgloszenia']},
  dodaj:      {tytul:'Dodaj klienta',      sekcje:['recznie']},
  wyprzedaz:  {tytul:'Wyprzedaż płyt',     sekcje:['wyprzedaz']},
  partnerzy:  {tytul:'Partnerzy',          sekcje:['partnerzy']},
  reakcje:    {tytul:'Reakcje na wyceny',  sekcje:['reakcje']},
  stawki:     {tytul:'Stawki zakładu',     sekcje:['stawki']},
  zakupy:     {tytul:'Zakupy (Trello)',    sekcje:['zakupy']},
  /* Karta nie ma swojej pozycji w menu - podswietla „Zgłoszenia", bo stamtad
     sie na nia wchodzi. Adres niesie numer karty: #karta-123. */
  karta:      {tytul:'Karta klienta',      sekcje:['karta'], menu:'zgloszenia'}
};
var widokAktywny = 'dzis';
/* Dokad wraca „← Wróć" - na Dzis albo na Zgloszenia, zaleznie od tego,
   skad Dawid wszedl na karte. */
var widokPoKarcie = 'zgloszenia';

function pokaz(nazwa, bezPrzewijania){
  if(!WIDOKI[nazwa]) nazwa = 'dzis';
  if(nazwa !== 'karta'){
    /* Wyjscie z karty. Bez zerowania kazde wczytaj() dociagaloby ja
       z serwera, choc nikt na nia nie patrzy. */
    otwarta = null;
    if(nazwa !== 'dodaj') widokPoKarcie = nazwa;
  }
  widokAktywny = nazwa;
  var sekcje = WIDOKI[nazwa].sekcje;
  [].forEach.call(document.querySelectorAll('main > section'), function(s){
    s.classList.toggle('aktywny', sekcje.indexOf(s.id) !== -1);
  });
  var podswietl = WIDOKI[nazwa].menu || nazwa;
  [].forEach.call(document.querySelectorAll('[data-widok]'), function(a){
    a.classList.toggle('aktywny', a.getAttribute('data-widok') === podswietl);
  });
  var tyt = document.getElementById('tytul-widoku');
  if(tyt) tyt.textContent = WIDOKI[nazwa].tytul;
  /* „Dodaj klienta" to teraz widok, a nie sekcja z przyciskiem - formularz
     ma stac otwarty od wejscia, inaczej ekran bylby pusty. */
  if(nazwa === 'dodaj' && !recznyOtwarty){ recznyOtwarty = true; formularzReczny(); }
  var adres = '#' + nazwa + (nazwa === 'karta' && otwarta ? '-' + otwarta : '');
  if(location.hash !== adres) history.replaceState(null, '', adres);
  if(!bezPrzewijania) window.scrollTo(0, 0);
}

/* Wejscie na karte. „odRazu === false" przy starcie strony: lista statusow
   przyjezdza dopiero z wczytaj(), wiec karte rysuje potem rysuj(). */
function otworzKarte(id, odRazu){
  otwarta = Number(id);
  var sek = document.getElementById('karta');
  if(sek) sek.innerHTML = '<p class="pusto">Wczytuję kartę…</p>';
  pokaz('karta');
  if(odRazu !== false) pokazKarte(otwarta);
}

/* Adres #karta-123 ma dzialac po odswiezeniu i z zakladki. Samo „#karta"
   bez numeru nie jest dokad isc - spada na widok startowy. */
function zHasza(){
  var s = (location.hash || '').replace(/^#/, '');
  var m = /^karta-([0-9]+)$/.exec(s);
  if(m) return {widok:'karta', id:Number(m[1])};
  return {widok: (WIDOKI[s] && s !== 'karta') ? s : '', id:0};
}

/* Dolny pasek na telefonie ma zmienna wysokosc (zalezy od obszaru
   bezpiecznego), a przyklejony pasek karty musi stanac DOKLADNIE nad nim. */
function zmierzDolnyPasek(){
  var d = document.querySelector('.dolny');
  var h = (d && d.offsetHeight) || 0;
  document.documentElement.style.setProperty('--dolny-wys', h + 'px');
}

function licznikNav(id, ile){
  var e = document.getElementById(id);
  if(e) e.textContent = ile ? String(ile) : '';
}

function przelaczArkusz(otworz){
  var a = document.getElementById('arkusz-wiecej');
  var t = document.getElementById('arkusz-tlo');
  if(a) a.classList.toggle('otwarty', otworz);
  if(t) t.classList.toggle('otwarty', otworz);
}

/* MOTYW. Domyslnie decyduje system (prefers-color-scheme w arkuszu).
   Reczny wybor trzymamy TYLKO w przegladarce - wyglad panelu nie ma po co
   jechac do bazy, a zapis moze byc zablokowany (tryb prywatny), wiec
   kazde siegniecie po localStorage jest w try. */
function ustawMotyw(m){
  if(m === 'ciemny' || m === 'jasny'){
    document.documentElement.setAttribute('data-motyw', m);
    try { localStorage.setItem('k24h-motyw', m); } catch(e){}
  } else {
    document.documentElement.removeAttribute('data-motyw');
    try { localStorage.removeItem('k24h-motyw'); } catch(e){}
  }
}

function przelaczMotyw(){
  var teraz = document.documentElement.getAttribute('data-motyw');
  if(!teraz){
    teraz = (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches)
      ? 'ciemny' : 'jasny';
  }
  ustawMotyw(teraz === 'ciemny' ? 'jasny' : 'ciemny');
}

function blisko(e, selektor){
  return (e.target && e.target.closest) ? e.target.closest(selektor) : null;
}

function startNawigacji(){
  document.addEventListener('click', function(e){
    var przejscie = blisko(e, '[data-widok],[data-idz]');
    if(przejscie){
      e.preventDefault();
      przelaczArkusz(false);
      pokaz(przejscie.getAttribute('data-widok') || przejscie.getAttribute('data-idz'));
      return;
    }
    if(blisko(e, '#motyw-przelacz,#motyw-mobile')){ e.preventDefault(); przelaczMotyw(); return; }
    if(blisko(e, '#przycisk-wiecej')){ e.preventDefault(); przelaczArkusz(true); return; }
    if(blisko(e, '#arkusz-tlo')){ przelaczArkusz(false); return; }
    if(blisko(e, '#szukaj-mobile')){
      pokaz('zgloszenia');
      var p = document.getElementById('f-szukaj');
      if(p) p.focus();
      return;
    }
  });

  /* Wejscie z zakladki albo „wstecz" w przegladarce. */
  window.addEventListener('hashchange', function(){
    var c = zHasza();
    if(c.widok === 'karta'){ if(c.id !== otwarta) otworzKarte(c.id); return; }
    if(c.widok && c.widok !== widokAktywny) pokaz(c.widok);
  });

  zmierzDolnyPasek();
  window.addEventListener('resize', zmierzDolnyPasek);

  /* Szukajka w menu i szukajka nad lista zgloszen to JEDEN filtr: wartosc
     trzyma #f-szukaj (z niego czyta filtry()), a pole w menu jest tylko
     drugim wejsciem do tego samego. Pisanie w menu przerzuca na Zgloszenia,
     bo tam widac wynik. */
  var nav = document.getElementById('nav-szukaj');
  var czasNav;
  if(nav) nav.addEventListener('input', function(){
    var pole = document.getElementById('f-szukaj');
    if(pole) pole.value = nav.value;
    if(widokAktywny !== 'zgloszenia') pokaz('zgloszenia', true);
    clearTimeout(czasNav);
    czasNav = setTimeout(wczytaj, 350);
  });

  var start = zHasza();
  if(start.widok === 'karta') otworzKarte(start.id, false);
  else pokaz(start.widok || 'dzis');
}

/* Lista wyboru z zaznaczona wartoscia - uzywana przy kategorii i typie plyty. */
function wybor(id, wartosc, pary){
  var opcje = pary.map(function(para){
    return '<option value="' + esc(para[0]) + '"'
      + (String(wartosc) === para[0] ? ' selected' : '') + '>' + esc(para[1]) + '</option>';
  }).join('');
  return '<select id="' + id + '">' + opcje + '</select>';
}

function filtry(){
  var p = new URLSearchParams();
  var s = document.getElementById('f-status').value; if(s) p.set('status', s);
  var t = document.getElementById('f-termin').value; if(t) p.set('termin', t);
  var k = document.getElementById('f-kwota').value; if(k) p.set('kwotaOd', k);
  var od = document.getElementById('f-od').value; if(od) p.set('od', od);
  var dd = document.getElementById('f-do').value; if(dd) p.set('do', dd);
  var q = document.getElementById('f-szukaj').value.trim(); if(q) p.set('szukaj', q);
  return p.toString();
}

async function wczytaj(){
  var odp = await fetch('/panel/api/dane?' + filtry(), {headers:{'accept':'application/json'}});
  if(odp.status === 401){ location.reload(); return; }
  dane = await odp.json();
  STATUSY = dane.statusy;
  if(!document.getElementById('f-status').dataset.gotowe){
    var sel = document.getElementById('f-status');
    STATUSY.forEach(function(s){ var o = document.createElement('option'); o.value = s.id; o.textContent = s.nazwa; sel.appendChild(o); });
    sel.dataset.gotowe = '1';
  }
  rysuj();
}

function rysuj(){
  var p = dane.podsumowanie;
  /* „+N nowych" stoi i w pasku bocznym, i w gornym pasku telefonu - stad
     klasa, a nie samo id. */
  var tekstNowych = p.nowych ? ('+' + p.nowych + ' nowych') : '';
  [].forEach.call(document.querySelectorAll('.nowe'), function(el){ el.textContent = tekstNowych; });
  licznikNav('nav-ile-dzis', dane.naDzis.length);
  licznikNav('nav-ile-zgloszenia', dane.lista.length);

  var chipy = STATUSY.map(function(s){
    var w = p.statusy[s.id] || {ile:0};
    return '<button class="chip" type="button" data-status="' + s.id + '" aria-pressed="' +
      (document.getElementById('f-status').value === s.id) + '">' + esc(s.nazwa) + ' <b>' + w.ile + '</b></button>';
  }).join('');

  document.getElementById('podsumowanie').innerHTML =
    '<h2>Lejek</h2><div class="chipy">' + chipy + '</div>' +
    '<div class="lejek"><span class="mini">W lejku (ciepły + oferta wysłana)</span>' +
    '<strong>' + zl(p.wLejku) + '</strong></div>';

  document.getElementById('dzis').innerHTML =
    '<h2>Na dziś' + (dane.naDzis.length ? ' (' + dane.naDzis.length + ')' : '') + '</h2>' +
    (dane.naDzis.length ? dane.naDzis.map(function(k){ return kartaHtml(k, true); }).join('')
                        : '<p class="pusto">Nikogo nie trzeba dziś oddzwaniać.</p>');

  document.getElementById('reakcje').innerHTML = reakcjeHtml(dane.feedback);

  rysujStawki();
  rysujWyprzedaz();
  rysujPartnerzy();

  /* Filtr „nieotwarte oferty" (29.10.2026): wyslana oferta + zero otwarc
     = pierwszy telefon do wykonania. Filtruje po stronie przegladarki —
     lista i tak jest w pamieci. */
  var nieotwarte = document.getElementById('f-nieotwarte');
  var doListy = (nieotwarte && nieotwarte.checked)
    ? dane.lista.filter(function(k){ return k.oferta && !k.oferta.otwarcia; })
    : dane.lista;
  document.getElementById('lista').innerHTML =
    doListy.length ? doListy.map(function(k){ return kartaHtml(k, false); }).join('')
                   : '<p class="pusto">Brak zgłoszeń dla tych filtrów.</p>';

  if(otwarta) pokazKarte(otwarta);
}

/* ═══════════════════ KLIENT Z BIURA (zlecenie Dawida, 16.09.2026) ══════
 *
 * Formularz ma byc szybki: Dawid wypelnia go przy kliencie stojacym przy
 * biurku. Obowiazkowe sa DWA pola - imie i telefon. Reszte mozna dopisac
 * pozniej na karcie, tak samo jak przy zgloszeniu z kalkulatora.
 */
var recznyOtwarty = false;

/* ═══════════ WPROWADZANIE GLOSOWE (zlecenie Dawida, 16.09.2026) ═══════════
 *
 * „Mowie imie, nazwisko, email, telefon, wymiary blatow, a na tej podstawie
 *  uzupelniaja sie dane w kalkulatorze."
 *
 * Mowe na tekst zamienia SAMA PRZEGLADARKA (Web Speech API): nic nie kosztuje
 * i zaden dzwiek nie opuszcza komputera. Do workera idzie dopiero TEKST,
 * a model rozbiera go na pola (/panel/api/dyktando).
 *
 * Wynik LADUJE W POLACH, nie w bazie. Zapis to osobne kliknięcie — dzieki
 * temu przeslyszany numer telefonu Dawid poprawia, zamiast go szukac.
 *
 * Bez obslugi mikrofonu (Firefox, stare przegladarki) przycisku po prostu
 * nie ma, a formularz dziala dokladnie tak, jak dzialal.
 */
var Mowa = window.SpeechRecognition || window.webkitSpeechRecognition;
var sluch = null, slyszane = '', porzucone = false;

function mikrofonHtml(){
  if(!Mowa) return '';
  return '<div class="dyktando">' +
    '<div class="mikrofon">' +
      '<button class="btn" type="button" id="dy-start">&#127908; Wprowadź głosowo</button>' +
      '<span class="mini" id="dy-info">Kliknij, powiedz dane klienta, kliknij drugi raz.</span>' +
    '</div><div class="slychac" id="dy-slychac"></div></div>';
}

/* Ta sama reguła co w src/app/dyktando.js#sklejSegmenty — panel jest
   jednym wielkim napisem i nie ma jak zaimportować modułu. Pilnuje tego
   test w scripts/test-dyktando.mjs, żeby obie kopie nie rozjechały się. */
function sklejSegmenty(segmenty){
  /* UWAGA NA UKOŚNIKI. Ten skrypt siedzi w literale szablonowym, wiec JS
     zdejmuje jeden ukosnik zanim kod trafi do przegladarki. Klasy znakow
     w wyrazeniach regularnych pisze sie tu PODWOJNYM ukosnikiem; pojedynczy
     zamienil kiedys klase "bialy znak" w zwykla litere "s" i regula
     kasowala kazde "s" (zlapane na produkcji 16.09.2026). Pilnuje tego
     test "PANEL: klasy znakow w regexach". */
  var czyste = (segmenty || [])
    .map(function(t){ return String(t == null ? '' : t).replace(/\\s+/g, ' ').trim(); })
    .filter(Boolean);
  function slowa(t){ return t.toLowerCase().split(' ').filter(Boolean); }
  function zaczynaSieOd(b, a){
    var x = slowa(a), y = slowa(b);
    if(!x.length || y.length < x.length) return false;
    return x.every(function(w, k){ return w === y[k]; });
  }
  var przyjete = [];
  czyste.forEach(function(segment){
    var ostatni = przyjete[przyjete.length - 1];
    if(!ostatni){ przyjete.push(segment); return; }
    if(zaczynaSieOd(ostatni, segment)) return;                    // powtorka
    if(zaczynaSieOd(segment, ostatni)){ przyjete[przyjete.length-1] = segment; return; }
    przyjete.push(segment);
  });
  return przyjete.join(' ');
}

/* Kopia src/app/dyktando.js#opiszBladMowy — patrz uwaga przy sklejSegmenty. */
function opiszBladMowy(kod){
  if(kod === 'no-speech')
    return 'Nic nie usłyszałem — mikrofon działa, ale nie złapał mowy. Powiedz głośniej albo bliżej mikrofonu.';
  if(kod === 'network')
    return 'Rozpoznawanie mowy w Chrome nie połączyło się z siecią — sprawdź internet i spróbuj jeszcze raz.';
  if(kod === 'audio-capture')
    return 'Nie znalazłem działającego mikrofonu — sprawdź, czy jest podłączony i wybrany w ustawieniach systemu.';
  if(kod === 'aborted') return 'Przerwane — kliknij i podyktuj jeszcze raz.';
  return 'Mikrofon nie zadziałał (' + kod + ') — wpisz ręcznie.';
}

function dyInfo(t){ var e = document.getElementById('dy-info'); if(e) e.textContent = t; }

function dyPrzycisk(nagrywa){
  var b = document.getElementById('dy-start');
  if(!b) return;
  if(nagrywa){ b.classList.add('nagrywa'); b.textContent = '■ Zakończ i rozpoznaj'; }
  else { b.classList.remove('nagrywa'); b.textContent = '🎤 Wprowadź głosowo'; }
}

/* Zwiniecie formularza w trakcie mowienia nie moze zostawic wlaczonego
   mikrofonu ani wyslac tego, co akurat zdazyl uslyszec. */
function zatrzymajMikrofon(){
  if(!sluch) return;
  porzucone = true;
  try { sluch.abort(); } catch(e){}
  sluch = null;
  dyPrzycisk(false);
}

function przelaczMikrofon(){
  if(sluch){ sluch.stop(); return; }   // drugie klikniecie = koniec dyktowania

  slyszane = '';
  porzucone = false;
  var r = new Mowa();
  r.lang = 'pl-PL';
  r.continuous = true;      // Dawid mowi kilka zdan, nie jedno haslo
  r.interimResults = true;  // podglad na zywo — widac, ze mikrofon slucha

  /*
   * ⚠ BUG ZGŁOSZONY PRZEZ DAWIDA (16.09.2026): „dubluje strasznie — źle
   * zczytuje co mówię i POWTARZA CYFRY".
   *
   * Pierwsza wersja doklejała do bufora wyniki od "e.resultIndex" — niby
   * „tylko nowe". Chrome jednak POPRAWIA wcześniej zamknięte fragmenty
   * (najczęściej liczby, bo „sześćset sto" doprecyzowuje dopiero po ciągu
   * dalszym) i zgłasza je jeszcze raz — wtedy numer telefonu wychodził
   * jako „600 100 600 100 200".
   *
   * Teraz transkrypt składamy ZA KAŻDYM RAZEM OD ZERA z całej listy
   * wyników: bufor niczego nie pamięta, więc nie ma czego doliczyć dwa
   * razy. Wstępne wyniki idą OSOBNO, jako sam podgląd — nigdy do bufora.
   */
  r.onresult = function(e){
    var finalne = [], wstepne = '';
    for(var i = 0; i < e.results.length; i++){
      if(e.results[i].isFinal) finalne.push(e.results[i][0].transcript);
      else wstepne += e.results[i][0].transcript;
    }
    slyszane = sklejSegmenty(finalne);
    /* Slad surowych zdarzen - zeby kolejne zgloszenie o powtarzaniu przyszlo
       z faktami, a nie z domyslem. Nic nie wysyla, siedzi w pamieci karty. */
    (window.__dyktandoSlad = window.__dyktandoSlad || []).push(
      { finalne: finalne, wstepne: wstepne, zlozone: slyszane });
    var box = document.getElementById('dy-slychac');
    if(box) box.innerHTML = esc(slyszane) +
      (wstepne ? '<span class="niepewne">' + esc(wstepne) + '</span>' : '');
  };

  /* Trzy rozne przyczyny oddaja ten sam blad "not-allowed", a rady sa
     sprzeczne. Wysylanie kogos do klodki, ktora nic nie oferuje, to czas
     stracony przy kliencie (zgloszenie Dawida, 16.09.2026). */
  r.onerror = function(e){
    porzucone = true;   // zeby onend nie nadpisal tego komunikatu
    if(e.error !== 'not-allowed' && e.error !== 'service-not-allowed'){
      /* Ta sama mapa co src/app/dyktando.js#opiszBladMowy — panel jest jednym
         wielkim napisem i nie ma jak zaimportować modułu; test w
         scripts/test-dyktando.mjs pilnuje, żeby kopie się nie rozjechały. */
      dyInfo(opiszBladMowy(e.error));
      return;
    }
    var polityka = document.permissionsPolicy || document.featurePolicy;
    if(polityka && !polityka.allowsFeature('microphone')){
      dyInfo(window.self !== window.top
        ? 'Ta strona jest w ramce, która nie wpuszcza mikrofonu — otwórz panel w osobnej karcie.'
        : 'Mikrofon blokuje ustawienie serwera. Kłódka przy adresie tu nie pomoże — daj znać, to poprawię.');
      return;
    }
    dyInfo('Sprawdzam, dlaczego…');
    (navigator.permissions ? navigator.permissions.query({name:'microphone'}) : Promise.reject())
      .then(function(p){
        if(p.state === 'denied') dyInfo('Chrome ma zapamiętaną blokadę mikrofonu dla tej strony. Kliknij kłódkę przy adresie → Mikrofon → Zezwalaj, i odśwież stronę.');
        else if(p.state === 'prompt') dyInfo('Przeglądarka pyta o zgodę — kliknij „Zezwól" w okienku u góry i spróbuj jeszcze raz.');
        else dyInfo('Mikrofon nie odpowiada. Sprawdź, czy nie używa go inny program i czy jest włączony w ustawieniach Windowsa.');
      })
      .catch(function(){ dyInfo('Mikrofon nie odpowiada. Sprawdź, czy nie używa go inny program.'); });
  };

  r.onend = function(){
    sluch = null;
    dyPrzycisk(false);
    if(porzucone) return;
    if(slyszane.trim()) rozpoznajGlos(slyszane);
    else dyInfo('Nic nie usłyszałem — spróbuj jeszcze raz.');
  };

  try { r.start(); } catch(e){ dyInfo('Nie udało się włączyć mikrofonu.'); return; }
  sluch = r;
  dyPrzycisk(true);
  dyInfo('Słucham… mów spokojnie, potem kliknij „Zakończ".');
}

async function rozpoznajGlos(tekst){
  dyInfo('Rozpoznaję…');
  var odp;
  try {
    odp = await (await fetch('/panel/api/dyktando', {
      method: 'POST',
      headers: {'content-type':'application/json'},
      body: JSON.stringify({ tekst: tekst })
    })).json();
  } catch(e){ dyInfo('Brak połączenia — wpisz ręcznie.'); return; }
  if(odp.error){ dyInfo(odp.error); return; }
  wpiszZDyktanda(odp.dane);
}

function wpiszZDyktanda(d){
  if(!d){ dyInfo('Nic nie rozpoznałem — wpisz ręcznie.'); return; }
  var wpisane = [];

  function wstaw(id, wartosc, nazwa){
    if(!wartosc) return;
    var e = document.getElementById(id);
    if(!e) return;
    e.value = wartosc;
    // Lista wyboru odrzuca wartosc, ktorej nie ma wsrod opcji — wtedy
    // udawanie, ze cos wpisalismy, byloby klamstwem na ekranie.
    if(e.value !== wartosc) return;
    e.classList.add('zglosu');
    wpisane.push(nazwa);
  }

  wstaw('rk-imie', d.imie, 'imię i nazwisko');
  wstaw('rk-telefon', d.telefon, 'telefon');
  wstaw('rk-email', d.email, 'e-mail');
  wstaw('rk-miejscowosc', d.miejscowosc, 'miejscowość');
  wstaw('rk-temat', d.temat, 'temat');
  /* Wymiary nie maja w tym formularzu wlasnej rubryki (odcinki wpisuje sie
     dopiero w wycenie) — ida do notatki, zeby nie przepadly. */
  wstaw('rk-notatka', [d.notatka, d.wymiary].filter(Boolean).join(' '),
    d.wymiary ? 'notatka z wymiarami' : 'notatka');

  dyInfo(wpisane.length
    ? 'Wpisałem: ' + wpisane.join(', ') + '. Sprawdź i popraw, zanim zapiszesz.'
    : 'Nic nie rozpoznałem — powiedz jeszcze raz albo wpisz ręcznie.');
}

function formularzReczny(){
  zatrzymajMikrofon();
  var opcje = TEMATY.map(function(t){
    return '<option value="' + esc(t.id) + '">' + esc(t.nazwa) + '</option>';
  }).join('');

  document.getElementById('reczny-formularz').innerHTML = recznyOtwarty ?
    '<div class="lejek nowy-klient">' +
      mikrofonHtml() +
      '<div class="dwie">' +
        '<label>Imię i nazwisko *<input id="rk-imie" autocomplete="off"></label>' +
        '<label>Telefon *<input id="rk-telefon" type="tel" inputmode="tel" autocomplete="off" placeholder="np. 600 100 200"></label>' +
      '</div>' +
      '<div class="dwie">' +
        '<label>Temat<select id="rk-temat"><option value="">— jeszcze nie wiadomo —</option>' + opcje + '</select></label>' +
        '<label>Miejscowość<input id="rk-miejscowosc" autocomplete="off"></label>' +
      '</div>' +
      '<label>E-mail (opcjonalnie)<input id="rk-email" type="email" autocomplete="off"></label>' +
      '<label>Notatka — co ustaliliście<textarea id="rk-notatka" rows="3" placeholder="np. przyszedł z wymiarami, chce spiek, oddzwonić po weekendzie"></textarea></label>' +
      '<label class="kratka"><input id="rk-zgoda" type="checkbox"> Klient zgodził się na kontakt telefoniczny</label>' +
      '<p class="mini">Niezaznaczone znaczy „nie pytaliśmy" — karta nie dostanie wtedy ani „PROSI O TELEFON", ani „NIE DZWOŃ".</p>' +
      '<p><button class="btn" type="button" id="rk-zapisz">Zapisz klienta</button> ' +
      '<button class="btn cichy" type="button" id="rk-anuluj">Anuluj</button> ' +
      '<span class="mini" id="rk-info"></span></p>' +
    '</div>' : '';

  if(recznyOtwarty) document.getElementById('rk-imie').focus();
  document.getElementById('reczny-pokaz').textContent = recznyOtwarty ? 'Zwin formularz' : '+ Dodaj klienta';
}

function polem(id){ var e = document.getElementById(id); return e ? e.value.trim() : ''; }

async function zapiszRecznego(){
  var info = document.getElementById('rk-info');
  var przycisk = document.getElementById('rk-zapisz');
  info.textContent = 'Zapisuję…';
  przycisk.disabled = true;

  var odp = await (await fetch('/panel/api/klient', {
    method: 'POST',
    headers: {'content-type':'application/json'},
    body: JSON.stringify({
      imie: polem('rk-imie'),
      telefon: polem('rk-telefon'),
      email: polem('rk-email'),
      miejscowosc: polem('rk-miejscowosc'),
      temat: polem('rk-temat'),
      notatka: polem('rk-notatka'),
      telefonZgoda: document.getElementById('rk-zgoda').checked
    })
  })).json();

  przycisk.disabled = false;
  if(odp.error){ info.textContent = odp.error; return; }

  /*
   * Gdy numer albo mail juz byly w bazie, NIE zakladamy drugiej karty -
   * dopisujemy sie do istniejacej. Dawid musi o tym wiedziec, bo inaczej
   * zastanawialby sie, gdzie zniknal nowy wpis.
   */
  recznyOtwarty = false;
  formularzReczny();

  /* Po zapisie ladujemy wprost na karcie nowego klienta - to i tak jest
     nastepny krok (notatka, termin, telefon). Komunikat jedzie z nami
     zamiast okienka alert(): Dawid ma obie rece zajete klientem. */
  komunikatKarty = odp.istnial
    ? 'Ten klient już był w bazie — to jego karta, dopisałem notatkę. Nic się nie zdublowało.'
    : 'Dodane. To jest karta nowego klienta.';
  otworzKarte(Number(odp.id), false);
  await wczytaj();
}


/*
 * PLAKIETKA OTWARC OFERTY (zlecenie Dawida, 29.10.2026): „kto otworzyl,
 * a kto nie — bez wchodzenia w karte". Zlota = klient ogladal (z liczba
 * otwarc), szara = oferta wyslana i NIEOTWARTA (telefon!). Klient bez
 * wyslanej oferty plakietki nie ma — nie ma czego otwierac.
 */
function oczkoOferty(k){
  if(!k.oferta) return '';
  var ile = k.oferta.otwarcia || 0;
  var kiedy = k.oferta.ostatnieOtwarcie
    ? 'ostatnio: ' + godzina(k.oferta.ostatnieOtwarcie)
    : 'klient jeszcze nie otworzyl oferty';
  return '<span class="znacznik ' + (ile ? 'oczko-zlote' : 'oczko-szare') + '"' +
    ' title="Otwarcia oferty - ' + esc(kiedy) + '">👁 ' + ile + '</span>';
}

/* Plakietki klienta. Jedno miejsce dla listy i dla karty - inaczej przy
   kazdej zmianie reguly trzeba by pamietac o dwoch. */
function plakietkiKarty(k){
  var flagi = (k.flagi||[]).map(function(f){ return '<span class="znacznik flaga">' + esc(opisFlagi(f)) + '</span>'; }).join('');
  if(k.feedback) flagi = znacznikFeedbacku(k) + flagi;
  // PILNE idzie PRZED wszystkim innym - to jest ta jedna rzecz, po ktorej
  // Dawid ustawia kolejnosc obdzwaniania (zlecenie z 30.08.2026).
  if(k.termin === 'pilne') flagi = '<span class="znacznik pilne">PILNE - do 2 tygodni</span>' + flagi;
  /*
   * NIE DZWONIC idzie jeszcze PRZED „PILNE" (zlecenie Dawida, 01.09.2026).
   * Pilnosc mowi, KIEDY sie odezwac; ta plakietka mowi, CZY wolno dzwonic —
   * i to jest wazniejsze. Dawid mial telefon, z ktorego klientka nie byla
   * zadowolona, i wlasnie temu ma to zapobiec.
   *
   * Puste pole (zgloszenia sprzed tej daty) NIE dostaje zadnej plakietki:
   * „nie pytalismy" to co innego niz „nie chce", a udawanie zgody byloby
   * dokladnie tym bledem, ktory naprawiamy.
   */
  if(k.telefonZgoda === 'nie')
    flagi = '<span class="znacznik nie-dzwonic">NIE DZWONIC - woli mail</span>' + flagi;
  else if(k.telefonZgoda === 'tak')
    flagi = '<span class="znacznik prosi-telefon">PROSI O TELEFON</span>' + flagi;
  // Skad wzieła sie karta. Idzie na KONIEC rzedu plakietek: to informacja
  // o pochodzeniu, a nie sygnal operacyjny jak PILNE czy NIE DZWONIC.
  if(k.reczny) flagi = flagi + '<span class="znacznik reczny">DODANY RĘCZNIE</span>';
  return flagi;
}

function kartaHtml(k, dzis){
  var flagi = oczkoOferty(k) + plakietkiKarty(k);
  var goracy = (k.feedback === 'pasuje' || k.termin === 'pilne') && (k.status === 'nowy' || k.status === 'cieply');
  return '<article class="karta' + (dzis ? ' dzis' : '') + (goracy ? ' goracy' : '') + '" data-id="' + k.id + '">' +
    '<div class="gora"><div class="kto"><b>' + esc(k.imie || 'Klient') + ' · ' + esc(k.miejscowosc || '—') + '</b>' +
    '<span class="mini">' + esc(k.statusNazwa) + ' · ' + dzien(k.utworzono) +
    (k.wycen > 1 ? ' · ' + k.wycen + ' wyceny' : '') +
    (k.tematNazwa ? ' · ' + esc(k.tematNazwa) : '') +
    (k.termin ? ' · termin: ' + esc(krotkiTermin(k.termin)) : '') +
    (k.oddzwonic ? ' · oddzwonić ' + esc(k.oddzwonic) : '') + '</span></div>' +
    /* Karta bez wyceny pokazywalaby „0 zl", czyli kwote, ktorej nikt nie
       podal — a to co innego niz wycena na zero zlotych. */
    '<span class="kwota">' + (k.wycen ? zl(k.kwota) : '<span class="mini">bez wyceny</span>') + '</span></div>' +
    (flagi ? '<div style="margin-top:.4rem">' + flagi + '</div>' : '') +
    '<div class="akcje">' +
      /*
       * Przy odmowie przycisk zostaje KLIKALNY, ale wyszarzony i z ostrzezeniem
       * w tytule. Blokowanie go na twardo byloby przesada — bywa, ze klient sam
       * prosi mailem o telefon. Chodzi o to, zeby Dawid nie zadzwonil ODRUCHOWO.
       */
      '<a class="dzwon' + (k.telefonZgoda === 'nie' ? ' dzwon-stop' : '') + '" href="tel:' + esc(tel(k.telefon)) + '"' +
        (k.telefonZgoda === 'nie' ? ' title="Klient prosil o kontakt mailem - nie dzwon bez potrzeby"' : '') +
        '>Zadzwoń</a>' +
      '<a href="sms:' + esc(tel(k.telefon)) + '">SMS</a>' +
      (k.email ? '<a href="mailto:' + esc(k.email) + '">Mail</a>' : '') +
      '<button type="button" data-karta="' + k.id + '">Otwórz</button>' +
    '</div></article>';
}

var STAWKI_OPIS = [], STAWKI_WART = {}, STAWKI_GRUPY = [], stawkiNarysowane = false;

var STRZALKA_GRUPY = '<svg class="strzalka" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
var LUPA_STAWEK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>';

/* Szukajka stawek ma trafiać też bez ogonków — Dawid pisze „montaz". */
var OGONKI = {'\u0105':'a','\u0107':'c','\u0119':'e','\u0142':'l','\u0144':'n','\u00f3':'o','\u015b':'s','\u017a':'z','\u017c':'z'};
function bezOgonkow(t){
  var s = String(t == null ? '' : t).toLowerCase(), w = '', i;
  for(i = 0; i < s.length; i++){ w += (OGONKI[s.charAt(i)] || s.charAt(i)); }
  return w;
}
function slowaStawki(s){
  return bezOgonkow(s.label + ' ' + s.jednostka + ' ' + (s.opis || '') + ' ' + s.klucz);
}

function stawkaHtml(s){
  var v = (STAWKI_WART[s.klucz] !== undefined) ? STAWKI_WART[s.klucz] : s.domyslnie;
  /*
   * Stawka BEZ WARTOSCI (10.12.2026, personalizacja umywalki): puste pole
   * = opcja idzie do klienta jako „wycena indywidualna” i nie wchodzi
   * do kwoty. Wpisanie liczby wlacza ja do wyceny automatycznej.
   */
  if (v === null || v === undefined) {
    return '<label class="stawka przykladowa">' + esc(s.label) +
      '<span class="mini"> \u2014 ' + esc(s.jednostka) + (s.opis ? ' \u00b7 ' + esc(s.opis) : '') + '</span>' +
      '<input type="number" step="' + (s.krok || 1) + '" min="0" data-stawka="' + s.klucz + '" value="" placeholder="brak stawki">' +
      '<span class="mini przykladowa-slowo">brak stawki \u2014 klient widzi \u201ewycena indywidualna\u201d</span>' +
      '</label>';
  }
  var domyslna = Number(v) === Number(s.domyslnie);
  /*
   * Przeliczenie pod polem (16.09.2026). W polu stoi kwota BRUTTO PRZY 23%,
   * a cennik Dawida jest podany netto i brutto przy 8% — bez tej podpowiedzi
   * nie da sie porownac jednego z drugim inaczej niz kalkulatorem w reku.
   */
  var kwota = Number(v) || 0;
  var przelicznik = /rzaz|margines|udzial/.test(s.klucz) ? '' :
    '<span class="mini przelicznik">= ' + (kwota / 1.23).toFixed(2).replace('.', ',') + ' z\u0142 netto \u00b7 '
    + ((kwota / 1.23) * 1.08).toFixed(2).replace('.', ',') + ' z\u0142 brutto (8%)</span>';
  return '<label class="stawka' + (s.przykladowa ? ' przykladowa' : '') + '">' + esc(s.label) +
    '<span class="mini"> \u2014 ' + esc(s.jednostka) + (s.opis ? ' \u00b7 ' + esc(s.opis) : '') + '</span>' +
    '<input type="number" step="' + (s.krok || 1) + '" min="0" data-stawka="' + s.klucz + '" value="' + v + '">' +
    przelicznik +
    (s.przykladowa ? '<span class="mini przykladowa-slowo">warto\u015b\u0107 przyk\u0142adowa \u2014 do potwierdzenia</span>' : '') +
    (domyslna ? '' : '<span class="mini zmieniona">zmieniona (domy\u015blnie ' + s.domyslnie + ')</span>') +
    '</label>';
}

/*
 * SZUKAJKA STAWEK ukrywa pola, a NIE przerysowuje ekranu. Przerysowanie
 * wyrzuciloby kwote, ktora Dawid wlasnie wpisal i jeszcze nie zapisal.
 */
function filtrujStawki(fraza){
  var f = bezOgonkow(fraza || '').trim();
  var trafione = {}, widoczne = 0;
  STAWKI_OPIS.forEach(function(s){
    var pole = document.querySelector('[data-stawka="' + s.klucz + '"]');
    if(!pole) return;
    var pasuje = !f || slowaStawki(s).indexOf(f) !== -1;
    pole.parentElement.hidden = !pasuje;
    if(pasuje){ trafione[s.grupa] = (trafione[s.grupa] || 0) + 1; widoczne++; }
  });
  [].forEach.call(document.querySelectorAll('#stawki [data-grupa]'), function(d){
    var ile = trafione[d.getAttribute('data-grupa')] || 0;
    var wszystkie = Number(d.getAttribute('data-ile')) || 0;
    var licznik = d.querySelector('.grupa-licznik');
    if(licznik) licznik.textContent = f ? (ile + ' z ' + wszystkie) : String(wszystkie);
    d.hidden = !!f && ile === 0;
    /* Przy szukaniu grupy otwieraja sie same; po wyczyszczeniu pola
       wracaja do tego, co Dawid sam zwinal lub rozwinal. */
    if(f){
      if(d.dataset.bylo === undefined) d.dataset.bylo = d.open ? '1' : '';
      d.open = true;
    } else if(d.dataset.bylo !== undefined){
      d.open = d.dataset.bylo === '1';
      delete d.dataset.bylo;
    }
  });
  var sms = document.getElementById('stawki-sms');
  if(sms) sms.hidden = !!f;
  var pusto = document.getElementById('stawki-pusto');
  if(pusto) pusto.hidden = !(f && widoczne === 0);
}

async function rysujStawki(){
  /* Stawki nie zaleza od danych listy, a rysuj() chodzi po kazdym zapisie
     Drugie rysowanie wyrzuciloby wpisana kwote i wyczyscilo szukajke. */
  if(stawkiNarysowane) return;
  if(!STAWKI_OPIS.length){
    var d = await (await fetch('/panel/api/stawki')).json();
    STAWKI_OPIS = d.opis || []; STAWKI_WART = d.stawki || {}; STAWKI_GRUPY = d.grupy || [];
  }
  if(!STAWKI_OPIS.length) return;   // nie udalo sie wczytac - probujemy ponownie

  var grupy = STAWKI_GRUPY.map(function(g){
    var wGrupie = STAWKI_OPIS.filter(function(s){ return s.grupa === g.id; });
    var przykladowe = wGrupie.some(function(s){ return s.przykladowa; });
    /* Otwarte od razu: pierwsza grupa (Obrobka) i kazda z wartosciami
       przykladowymi - ostrzezenie ma byc widoczne bez klikania. */
    var otwarta = przykladowe || g.id === STAWKI_GRUPY[0].id;
    return '<details class="grupa-stawek" data-grupa="' + g.id + '" data-ile="' + wGrupie.length + '"' +
      (otwarta ? ' open' : '') + '><summary>' + esc(g.tytul) +
      ' <span class="grupa-licznik">' + wGrupie.length + '</span>' +
      (przykladowe ? ' <span class="znacznik uwaga">warto\u015bci przyk\u0142adowe</span>' : '') +
      STRZALKA_GRUPY + '</summary>' +
      '<div class="stawki-siatka">' + wGrupie.map(stawkaHtml).join('') + '</div></details>';
  }).join('');

  [['sms-auto','/panel/api/sms-auto'], ['sms-dawid','/panel/api/sms-dawid']].forEach(function(para){
    fetch(para[1]).then(function(r){return r.json();}).then(function(d){
      var c = document.getElementById(para[0]);
      if(c){ c.checked = !!d.wlaczony; c.onchange = function(){
        fetch(para[1], {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({wlaczony: c.checked})});
      }; }
    });
  });
  document.getElementById('stawki').innerHTML =
    '<h2>Stawki zak\u0142adu</h2>' +
    '<p class="mini">Kwoty brutto przy 23% \u2014 kalkulator sam schodzi do stawki wariantu ' +
    '(8% z monta\u017cem). Zmiana dzia\u0142a od razu, tak\u017ce w wycenach klient\u00f3w. ' +
    'Ceny kamienia zmienia si\u0119 w cenniku, nie tutaj.</p>' +
    '<div class="szukajka">' + LUPA_STAWEK +
    '<input id="stawki-szukaj" type="search" aria-label="Znajd\u017a stawk\u0119" ' +
    'placeholder="Znajd\u017a stawk\u0119, np. transport"></div>' +
    grupy +
    '<p class="mini" id="stawki-pusto" hidden>\u017badna stawka nie pasuje do tego s\u0142owa.</p>' +
    '<details class="grupa-stawek" id="stawki-sms"><summary>Powiadomienia SMS' +
    STRZALKA_GRUPY + '</summary><div class="sms-pola">' +
      '<p class="mini"><label style="display:inline-flex;align-items:center;gap:.4rem;min-height:40px">' +
      '<input type="checkbox" id="sms-auto"> SMS do klienta po wys\u0142aniu wyceny (automatycznie, gdy karta ma numer)</label></p>' +
      '<p class="mini"><label style="display:inline-flex;align-items:center;gap:.4rem;min-height:40px">' +
      '<input type="checkbox" id="sms-dawid"> SMS do mnie (796 991 128) o nowej wycenie i wiadomo\u015bci klienta</label></p>' +
    '</div></details>' +
    '<details class="grupa-stawek" id="koszty-plyt"><summary>Koszt p\u0142yt \u2014 ile p\u0142acisz dostawcy' +
    STRZALKA_GRUPY + '</summary><div class="sms-pola" id="koszty-pola"><p class="mini">Wczytuj\u0119\u2026</p></div></details>' +
    '<div class="pasek-zapisu">' +
      '<button class="btn" type="button" id="stawki-zapisz">Zapisz stawki</button> ' +
      '<button class="btn cichy" type="button" id="stawki-test">Wycena testowa \u2197</button> ' +
      '<span class="mini" id="stawki-info">zmiany dzia\u0142aj\u0105 od razu w kalkulatorze</span>' +
    '</div>';
  stawkiNarysowane = true;
  rysujKoszty();
}

/*
 * KOSZT PLYT (23.12.2026). Osobny zapis, a nie wspolny ze stawkami: tamte
 * ida do publicznego kalkulatora, te nie moga opuscic panelu i edytora.
 */
function kosztWierszHtml(m, k){
  var opcja = function(v, t){ return '<option value="' + v + '"' + (k.sposob === v ? ' selected' : '') + '>' + t + '</option>'; };
  var pole = function(nazwa, opis){
    var v = (k[nazwa] === null || k[nazwa] === undefined) ? '' : k[nazwa];
    return '<input type="number" min="0" step="0.1" inputmode="decimal" style="width:6.5rem" data-koszt-pole="' + nazwa + '" value="' + esc(v) +
      '" placeholder="' + opis + '" aria-label="' + esc(m[1]) + ' \u2014 ' + opis + '">';
  };
  return '<div data-koszt="' + esc(m[0]) + '" style="display:flex;flex-wrap:wrap;gap:.4rem;align-items:center;padding:.45rem 0;border-top:1px solid var(--linia)">' +
    '<b style="flex:1 1 9rem">' + esc(m[1]) + '</b>' +
    '<select data-koszt-pole="sposob" aria-label="' + esc(m[1]) + ' \u2014 spos\u00f3b" style="width:auto">' +
      opcja('dodaje', 'dok\u0142adam % do zakupu') + opcja('upust', 'mam % taniej od ceny klienta') + '</select>' +
    pole('procent', '%') + pole('promo', '% promo') + '</div>';
}

async function rysujKoszty(){
  var c = document.getElementById('koszty-pola');
  if(!c) return;
  try {
    var r = await fetch('/panel/api/koszty');
    var d = await r.json();
    if(!r.ok || !d.ok) throw new Error();
    c.innerHTML = '<p class="mini">Z tego edytor wyceny liczy, ile p\u0142acisz za p\u0142yt\u0119. Widzisz to tylko Ty. ' +
      'Przyk\u0142ad: przy 25% dok\u0142adanych do zakupu p\u0142yta za 1250 z\u0142 dla klienta kosztuje Ci\u0119 1000 z\u0142. ' +
      'Drugie pole jest na czas promocji dostawcy. Puste pole = koszt nieznany. Te liczby nie zmieniaj\u0105 cen dla klient\u00f3w.</p>' +
      d.materialy.map(function(m){ return kosztWierszHtml(m, d.koszty[m[0]] || {sposob:'dodaje'}); }).join('') +
      '<p style="padding-top:.6rem"><button class="btn" type="button" id="koszty-zapisz">Zapisz koszty p\u0142yt</button> ' +
      '<span class="mini" id="koszty-info" role="status"></span></p>';
  } catch(e) {
    c.innerHTML = '<p class="mini">Nie uda\u0142o si\u0119 wczyta\u0107 koszt\u00f3w. Od\u015bwie\u017c panel.</p>';
  }
}

async function zapiszKoszty(przycisk){
  var koszty = {}, wpisane = 0, info = document.getElementById('koszty-info');
  [].forEach.call(document.querySelectorAll('[data-koszt]'), function(w){
    var k = {};
    [].forEach.call(w.querySelectorAll('[data-koszt-pole]'), function(i){ k[i.dataset.kosztPole] = i.value; });
    if(k.procent !== '' || k.promo !== '') wpisane++;
    koszty[w.dataset.koszt] = k;
  });
  przycisk.disabled = true;
  try {
    var r = await fetch('/panel/api/koszty', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({koszty: koszty})});
    var d = await r.json();
    if(!r.ok || !d.ok) throw new Error();
    var ile = Object.keys(d.koszty).length;
    info.textContent = ile < wpisane
      ? 'Zapisano ' + ile + ' z ' + wpisane + ' \u2014 popraw pozosta\u0142e: % taniej do 99, % dok\u0142adany do 500.'
      : 'Zapisano. Zobaczysz to po otwarciu wyceny.';
  } catch(e) {
    info.textContent = 'Nie uda\u0142o si\u0119 zapisa\u0107. Spr\u00f3buj jeszcze raz.';
  }
  przycisk.disabled = false;
}


/**
 * PROGRAM PARTNERSKI (zlecenie Dawida, 26.10.2026) - panel.
 *
 * Partnerzy (stolarze, firmy meblowe, projektanci) polecaja klientow linkiem
 * kam24h.pl/p/KOD. Tu: lista z licznikami i suma prowizji, dodawanie,
 * przelacznik Standard/Premium, konfiguracja programu (NIEJAWNA - nie
 * wychodzi na strone) i zestawienie do rozliczenia miesiecznego.
 */
var PARTNERZY = [], PARTNER_KONFIG = null;

async function rysujPartnerzy(){
  var d = await (await fetch('/panel/api/partnerzy', {method:'POST', headers:{'content-type':'application/json'}, body:'{}'})).json();
  PARTNERZY = d.partnerzy || []; PARTNER_KONFIG = d.konfig || {};
  licznikNav('nav-ile-partnerzy', PARTNERZY.length);

  var wiersze = PARTNERZY.length ? PARTNERZY.map(function(pp){
    var link = 'https://kam24h.pl/p/' + pp.kod;
    return '<li class="' + (pp.aktywny ? '' : 'system') + '">' +
      '<b>' + esc(pp.nazwa) + '</b> (' + esc(pp.kod) + ') · ' + esc(pp.typ) +
      ' · <button class="chip" type="button" data-partner-status="' + pp.id + '">' +
        (pp.status === 'premium' ? '★ Premium' : 'Standard') + '</button>' +
      ' · <button class="chip" type="button" data-partner-aktywny="' + pp.id + '">' +
        (pp.aktywny ? 'aktywny' : 'wyłączony') + '</button>' +
      '<br><span class="mini">stawki: ' + poleStawki(pp, 'procPierwsze', 'pierwsze') +
        poleStawki(pp, 'procKolejne', 'kolejne') + poleStawki(pp, 'procPremium', 'Premium') +
        '<span style="color:#8c8474">(puste = globalna)</span></span>' +
      '<br><span class="mini">leady: ' + pp.leadow + ' · wygrane: ' + pp.wygranych +
      ' · prowizja od początku: <b>' + zl(pp.prowizjaSuma) + '</b> · ' +
      '<a href="' + esc(link) + '" target="_blank" rel="noopener">' + esc(link) + '</a></span></li>';
  }).join('') : '<li class="mini">Jeszcze nie ma partnerów. Dodaj pierwszego poniżej.</li>';

  var k = PARTNER_KONFIG;
  document.getElementById('partnerzy').innerHTML =
    '<h2>Partnerzy</h2>' +
    '<div class="lejek" id="partnerzy-tresc">' +
      '<p class="mini">Link partnera: kam24h.pl/p/KOD. Klient z linku jest przypisany ' +
      'przez tyle dni, ile stoi w konfiguracji. Prowizja: pierwsze wygrane zlecenie partnera ' +
      'po stawce „pierwsze", kolejne po „kolejne", Premium zawsze po swojej.</p>' +
      '<ul class="log" id="partnerzy-lista">' + wiersze + '</ul>' +
      '<h3>Dodaj partnera</h3>' +
      '<p class="stawki-siatka">' +
        '<input id="pn-nazwa" placeholder="Nazwa (np. Stolarnia Kowalski)"> ' +
        '<input id="pn-kod" placeholder="kod do linku (np. kowalski)"> ' +
        '<select id="pn-typ"><option value="stolarz">stolarz</option><option value="meble">firma meblowa</option><option value="projektant">projektant</option><option value="inny">inny</option></select> ' +
        '<input id="pn-telefon" placeholder="telefon"> ' +
        '<input id="pn-email" placeholder="e-mail"> ' +
        '<button class="btn" type="button" id="pn-dodaj">+ Dodaj partnera</button></p>' +
      '<h3>Konfiguracja programu <span class="mini">(niejawna — nie wychodzi na stronę)</span></h3>' +
      '<p class="stawki-siatka">' +
        '<label class="stawka">% pierwsze zlecenie<input type="number" min="0" max="50" id="pk-pierwsze" value="' + k.procPierwsze + '"></label>' +
        '<label class="stawka">% kolejne<input type="number" min="0" max="50" id="pk-kolejne" value="' + k.procKolejne + '"></label>' +
        '<label class="stawka">% Premium<input type="number" min="0" max="50" id="pk-premium" value="' + k.procPremium + '"></label>' +
        '<label class="stawka">dni przypisania klienta<input type="number" min="1" max="3650" id="pk-dni" value="' + k.dni + '"></label>' +
        '<label class="stawka">podstawa naliczania<select id="pk-podstawa">' +
          '<option value="0"' + (k.podstawa ? '' : ' selected') + '>całość zlecenia netto</option>' +
          '<option value="1"' + (k.podstawa ? ' selected' : '') + '>materiał + prace (wkrótce — liczy jak całość)</option>' +
        '</select></label>' +
        '<button class="btn" type="button" id="pk-zapisz">Zapisz konfigurację</button></p>' +
      '<p class="mini" id="partnerzy-info"></p>' +
      '<h3>Rozliczenie miesięczne</h3>' +
      '<p><input type="month" id="pr-miesiac" value="' + new Date().toISOString().slice(0,7) + '"> ' +
      '<button class="btn cichy" type="button" id="pr-pokaz">Pokaż zestawienie</button></p>' +
      '<div id="pr-wynik"></div>' +
    '</div>';

  document.getElementById('pn-dodaj').onclick = dodajPartneraUI;
  document.getElementById('pk-zapisz').onclick = zapiszKonfigPartnerow;
  document.getElementById('pr-pokaz').onclick = pokazRozliczenie;
}


/*
 * Pole indywidualnej stawki partnera (29.10.2026) — jak edytowalne ceny
 * pozycji: wartość wpisana NADPISUJE globalną (złote obramowanie),
 * puste pole dziedziczy (placeholder pokazuje globalną). Zapis na change.
 */
function poleStawki(pp, pole, etykieta){
  var globalna = PARTNER_KONFIG ? PARTNER_KONFIG[pole] : '';
  var wlasna = pp[pole];
  var nadpisana = wlasna !== null && wlasna !== undefined;
  return etykieta + ' <input type="number" min="0" max="50" data-partner-stawka="' + pp.id + '"' +
    ' data-pole="' + pole + '" value="' + (nadpisana ? wlasna : '') + '"' +
    ' placeholder="' + globalna + '" title="Puste = globalna stawka ' + globalna + '%"' +
    ' style="width:54px;min-height:34px;padding:2px 6px;' +
    (nadpisana ? 'border:1px solid #c9a86a;background:#fdf6e9;font-weight:bold;' : '') + '">% · ';
}

document.addEventListener('change', async function(e){
  var pole = e.target.closest('[data-partner-stawka]');
  if(!pole) return;
  var wartosc = pole.value.trim();
  var dane = { id: Number(pole.dataset.partnerStawka) };
  dane[pole.dataset.pole] = wartosc === '' ? null : Number(wartosc);
  var odp = await partnerApi('/panel/api/partnerzy/zapisz', dane);
  if(!odp.ok){ partnerInfo(odp.blad || 'Nie udało się zapisać stawki.'); return; }
  partnerInfo(wartosc === '' ? 'Stawka wraca do globalnej.' : 'Indywidualna stawka zapisana.');
  await rysujPartnerzy();
  document.getElementById('partnerzy-tresc').hidden = false;
});

function partnerInfo(t){ var e = document.getElementById('partnerzy-info'); if(e) e.textContent = t; }

async function partnerApi(sciezka, dane){
  var r = await fetch(sciezka, {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(dane)});
  return r.json();
}

async function dodajPartneraUI(){
  var odp = await partnerApi('/panel/api/partnerzy/zapisz', {
    nazwa: document.getElementById('pn-nazwa').value,
    kod: document.getElementById('pn-kod').value.trim().toLowerCase(),
    typ: document.getElementById('pn-typ').value,
    telefon: document.getElementById('pn-telefon').value,
    email: document.getElementById('pn-email').value
  });
  if(!odp.ok){ partnerInfo(odp.blad || 'Nie udało się zapisać.'); return; }
  await rysujPartnerzy();
  document.getElementById('partnerzy-tresc').hidden = false;
  partnerInfo('Partner dodany — jego link stoi przy nazwie na liście.');
}

async function zapiszKonfigPartnerow(){
  var odp = await partnerApi('/panel/api/partnerzy/konfig', {
    procPierwsze: Number(document.getElementById('pk-pierwsze').value),
    procKolejne: Number(document.getElementById('pk-kolejne').value),
    procPremium: Number(document.getElementById('pk-premium').value),
    dni: Number(document.getElementById('pk-dni').value),
    podstawa: Number(document.getElementById('pk-podstawa').value)
  });
  if(!odp.ok){ partnerInfo(odp.blad || 'Nie udało się zapisać.'); return; }
  partnerInfo('Konfiguracja zapisana — działa od razu, także dla kodów zapisanych wcześniej.');
}

async function pokazRozliczenie(){
  var miesiac = document.getElementById('pr-miesiac').value;
  var odp = await partnerApi('/panel/api/partnerzy/rozliczenie', {miesiac: miesiac});
  var cel = document.getElementById('pr-wynik');
  if(!odp.ok){ cel.innerHTML = '<p class="mini">' + esc(odp.blad || 'Błąd.') + '</p>'; return; }
  if(!odp.partnerzy.length){ cel.innerHTML = '<p class="pusto">Brak wygranych zleceń partnerskich w ' + esc(miesiac) + '.</p>'; return; }
  cel.innerHTML = odp.partnerzy.map(function(pp){
    var wiersze = pp.pozycje.map(function(z){
      return '<li>' + esc(z.data) + ' · ' + esc(z.imie || 'klient #' + z.klientId) +
        ' · netto ' + zl(z.netto) + (z.zPodgladu ? ' <b>(sprawdź podstawę — brak wyceny z VAT)</b>' : '') +
        ' · ' + z.procent + '&#37; = <b>' + zl(z.prowizja) + '</b></li>';
    }).join('');
    return '<h3>' + esc(pp.nazwa) + ' (' + esc(pp.kod) + ')' + (pp.status === 'premium' ? ' ★' : '') + '</h3>' +
      '<ul class="log">' + wiersze + '</ul>' +
      '<p><b>Razem do FV: ' + zl(pp.suma) + '</b></p>';
  }).join('');
}

document.addEventListener('click', async function(e){
  var st = e.target.closest('[data-partner-status]');
  if(st){
    var pp = PARTNERZY.find(function(x){ return x.id === Number(st.dataset.partnerStatus); });
    if(!pp) return;
    await partnerApi('/panel/api/partnerzy/zapisz', {id: pp.id, status: pp.status === 'premium' ? 'standard' : 'premium'});
    await rysujPartnerzy();
    document.getElementById('partnerzy-tresc').hidden = false;
    return;
  }
  var ak = e.target.closest('[data-partner-aktywny]');
  if(ak){
    var pa = PARTNERZY.find(function(x){ return x.id === Number(ak.dataset.partnerAktywny); });
    if(!pa) return;
    await partnerApi('/panel/api/partnerzy/zapisz', {id: pa.id, aktywny: pa.aktywny ? 0 : 1});
    await rysujPartnerzy();
    document.getElementById('partnerzy-tresc').hidden = false;
  }
});

/**
 * WYPRZEDAZ PLYT (zlecenie Dawida, 30.08.2026) - panel.
 *
 * Jeden wiersz = jedna fizyczna plyta z placu. Dawid wpisuje GOTOWA cene
 * dla klienta (zl/m2 brutto) i sam pilnuje licznika sztuk - plyty schodza
 * tez przez telefon i na miejscu.
 *
 * SZKIC widac TYLKO tutaj i pod podpisanym linkiem "Podglad". Klient
 * zobaczy plyte dopiero po kliknieciu "Opublikuj" - to warunek Dawida.
 *
 * Ten sam formularz sluzy do dodawania i edycji; PLYTA_EDYTOWANA trzyma
 * id edytowanej pozycji albo 'nowa'.
 */
var WYPRZEDAZ = [], PLYTA_EDYTOWANA = null;

async function rysujWyprzedaz(){
  var d = await (await fetch('/panel/api/wyprzedaz')).json();
  WYPRZEDAZ = d.plyty || [];
  licznikNav('nav-ile-wyprzedaz', WYPRZEDAZ.length);

  var wiersze = WYPRZEDAZ.length
    ? WYPRZEDAZ.map(plytaWiersz).join('')
    : '<p class="pusto">Brak płyt. Dodaj pierwszą — zobaczysz podgląd, zanim trafi na stronę.</p>';

  document.getElementById('wyprzedaz').innerHTML =
    '<h2>Wyprzedaż płyt</h2>' +
    '<div class="lejek" id="wyprzedaz-tresc">' +
      '<p class="mini">Kategoria „NATURA WYPRZEDAŻ" w kalkulatorze i strona /wyprzedaz-plyt. ' +
      'Cena jest GOTOWA dla klienta (zł/m² brutto) — nic do niej nie doliczamy.</p>' +
      '<p><button class="btn" type="button" id="wyprzedaz-nowa">+ Dodaj płytę</button></p>' +
      '<div id="wyprzedaz-formularz"></div>' +
      '<div id="wyprzedaz-lista">' + wiersze + '</div>' +
    '</div>';

  document.getElementById('wyprzedaz-nowa').onclick = function(){
    document.getElementById('wyprzedaz-tresc').hidden = false;
    PLYTA_EDYTOWANA = 'nowa';
    rysujPlyteFormularz(null);
  };
  if (PLYTA_EDYTOWANA !== null) {
    document.getElementById('wyprzedaz-tresc').hidden = false;
    rysujPlyteFormularz(PLYTA_EDYTOWANA === 'nowa' ? null : PLYTA_EDYTOWANA);
  }
}

function plytaWiersz(p){
  var sprzedana = p.plytZostalo <= 0;
  var stan = sprzedana
    ? '<span class="znacznik">sprzedana</span>'
    : p.opublikowana
      ? '<span class="znacznik dobry">widoczna dla klientów</span>'
      : '<span class="znacznik">szkic — klient jej nie widzi</span>';

  var bylo = p.cenaNormalnaM2 > 0
    ? '<s>' + p.cenaNormalnaM2 + '</s> ' : '';

  /* W liscie panelu tez idzie MINIATURA, nie pelne zdjecie — przy
     kilkudziesieciu plytach panel ladowalby sie tak samo dlugo jak strona. */
  var mini = (p.zdjecieMini || p.zdjecie)
    ? '<img class="plyta-mini" src="' + esc(p.zdjecieMini || p.zdjecie) + '" alt="" loading="lazy" onerror="zdjecieZapasowe(this)">'
    : '<span class="plyta-mini pusta">bez zdjęcia</span>';

  /*
   * DO UZUPELNIENIA — kategoria i typ plyty (od 01.09.2026).
   *
   * Plyty wystawione wczesniej ich nie maja i to jest w porzadku: publikacja
   * dziala dalej, cena i wycena bez zmian. Ale bez kategorii plyta nie wpada
   * do zadnego filtra u klienta, wiec Dawid ma o tym wiedziec — brak jest
   * WIDOCZNY, a nie domyslny.
   */
  var braki = [];
  if (!p.kategoria) braki.push('kategoria');
  if (!p.typ) braki.push('typ płyty');
  var doUzup = braki.length
    ? ' <span class="znacznik uwaga">uzupełnij: ' + braki.join(' i ') + '</span>'
    : '';

  return '<div class="wiersz plyta-wiersz" data-id="' + p.id + '">' +
    mini +
    '<div class="plyta-tresc">' +
      '<b>' + esc(p.nazwa) + '</b> ' + stan + doUzup +
      (p.kodPlyty ? ' <span class="kod-plyty">' + esc(p.kodPlyty) + '</span>' : '') +
      '<div class="mini">' + p.plytaDlCm + ' x ' + p.plytaGlCm + ' cm, ' + p.gruboscMm + ' mm' +
        ' &middot; ' + bylo + '<b>' + p.cenaM2 + ' zł/m²</b>' +
        ' &middot; zostało ' + p.plytZostalo + ' z ' + p.plytRazem +
        (p.opis ? ' &middot; ' + esc(p.opis) : '') +
      '</div>' +
      '<div class="plyta-akcje">' +
        '<button class="btn cichy" type="button" data-akcja="edytuj">Edytuj</button> ' +
        '<a class="btn cichy" href="' + esc(p.linkPodgladu) + '" target="_blank" rel="noopener">Podgląd ↗</a> ' +
        '<button class="btn' + (p.opublikowana ? ' cichy' : '') + '" type="button" data-akcja="publikuj">' +
          (p.opublikowana ? 'Cofnij publikację' : 'Opublikuj') + '</button> ' +
        '<button class="btn cichy" type="button" data-akcja="dostepnosc">' +
          (sprzedana ? 'Wróciła na plac' : 'Sprzedana') + '</button> ' +
        '<button class="btn cichy" type="button" data-akcja="usun">Usuń</button>' +
      '</div>' +
    '</div>' +
  '</div>';
}

function rysujPlyteFormularz(id){
  var p = id ? WYPRZEDAZ.find(function(x){ return x.id === id; }) : null;
  var w = function(n, d){ return p && p[n] != null && p[n] !== '' ? p[n] : (d == null ? '' : d); };

  document.getElementById('wyprzedaz-formularz').innerHTML =
    '<div class="lejek plyta-form">' +
      '<h3>' + (p ? 'Edytujesz: ' + esc(p.nazwa) : 'Nowa płyta') + '</h3>' +
      '<label>Nazwa (widzi ją klient)<input id="pl-nazwa" value="' + esc(String(w('nazwa'))) + '" placeholder="np. Granit Star Galaxy"></label>' +
      '<label>Dopisek pod nazwą<input id="pl-opis" value="' + esc(String(w('opis'))) + '" placeholder="np. polerowany, ostatnia sztuka"></label>' +
      '<label>Numer płyty z magazynu<input id="pl-kod" value="' + esc(String(w('kodPlyty'))) + '" placeholder="dla Ciebie — trafia na kartę wyceny"></label>' +
      '<label>Rodzaj materiału' +
        '<select id="pl-firma">' +
          '<option value=""' + (w('firmaSlug') ? '' : ' selected') + '>Konglomerat / spiek</option>' +
          '<option value="interstone"' + (w('firmaSlug') === 'interstone' ? ' selected' : '') + '>Kamień naturalny (granit, marmur, kwarcyt)</option>' +
        '</select>' +
      '</label>' +
      '<div class="dwie">' +
        '<label>Długość płyty (cm)<input id="pl-dl" type="number" step="1" value="' + esc(String(w('plytaDlCm', 320))) + '"></label>' +
        '<label>Głębokość płyty (cm)<input id="pl-gl" type="number" step="1" value="' + esc(String(w('plytaGlCm', 160))) + '"></label>' +
      '</div>' +
      '<div class="dwie">' +
        '<label>Grubość (mm)<input id="pl-grubosc" type="number" step="1" value="' + esc(String(w('gruboscMm', 20))) + '"></label>' +
        '<label>Ile sztuk masz<input id="pl-razem" type="number" step="1" min="1" value="' + esc(String(w('plytRazem', 1))) + '"></label>' +
      '</div>' +
      '<div class="dwie">' +
        '<label>Cena dla klienta (zł/m² brutto)<input id="pl-cena" type="number" step="1" value="' + esc(String(w('cenaM2'))) + '"></label>' +
        '<label>Cena „było" (opcjonalnie)<input id="pl-cena-bylo" type="number" step="1" value="' + esc(String(w('cenaNormalnaM2', 0))) + '"></label>' +
      '</div>' +
      (p ? '<label>Zostało sztuk<input id="pl-zostalo" type="number" step="1" min="0" value="' + esc(String(w('plytZostalo', 1))) + '"></label>' : '') +
      /*
       * KATEGORIA i TYP (zlecenie Dawida, 01.09.2026) — po nich klient
       * filtruje ofere. Puste jest dozwolone: plyty wystawione wczesniej
       * dzialaja dalej, a lista w panelu prosi o uzupelnienie.
       */
      '<label>Kategoria materiału' + wybor('pl-kategoria', String(w('kategoria')), [
        ['', '— do uzupełnienia —'],
        ['spiek', 'Spiek'],
        ['naturalny', 'Kamień naturalny'],
        ['konglomerat', 'Konglomerat']
      ]) + '</label>' +
      '<label>Typ płyty' + wybor('pl-typ', String(w('typ')), [
        ['', '— do uzupełnienia —'],
        ['pelna', 'Pełna płyta'],
        ['poprodukcyjna', 'Pozostałość z produkcji (formatka)']
      ]) + '</label>' +
      '<p class="mini">Przy pozostałości z produkcji wpisz RZECZYWISTY wymiar formatki ' +
      'wyżej — rozliczenie i tak idzie za sztukę.</p>' +
      '<label>Zdjęcie — adres w internecie<input id="pl-zdjecie-url" value="' + esc(String(w('zdjecieUrl'))) + '" placeholder="https://..."></label>' +
      '<label>…albo wgraj plik z dysku<input id="pl-zdjecie-plik" type="file" accept="image/*"></label>' +
      '<p class="mini" id="pl-zdjecie-info">' +
        (p && p.zdjecie
          ? 'Teraz: <img class="plyta-mini" src="' + esc(p.zdjecie) + '" alt="" onerror="zdjecieZapasowe(this)">'
          : 'Bez zdjęcia karta pokaże samą nazwę.') +
      '</p>' +
      '<p><button class="btn" type="button" id="pl-zapisz">Zapisz</button> ' +
      '<button class="btn cichy" type="button" id="pl-anuluj">Anuluj</button></p>' +
      '<p class="mini" id="pl-info"></p>' +
    '</div>';

  document.getElementById('pl-anuluj').onclick = function(){
    PLYTA_EDYTOWANA = null;
    document.getElementById('wyprzedaz-formularz').innerHTML = '';
  };
  document.getElementById('pl-zdjecie-plik').onchange = wczytajZdjecie;
  document.getElementById('pl-zdjecie-url').onchange = sprawdzAdresZdjecia;
  document.getElementById('pl-zdjecie-url').onblur = sprawdzAdresZdjecia;
  document.getElementById('pl-zapisz').onclick = function(){ plytaZapisz(id); };
}

/*
 * ZDJECIE Z DYSKU - zmniejszamy je W PRZEGLADARCE, przed wyslaniem.
 *
 * Telefon Dawida robi zdjecia po kilka megabajtow. Wiersz D1 tego nie
 * uniesie, a i tak nikt nie oglada plyty w rozdzielczosci aparatu.
 *
 * ⚠ HISTORIA BLEDU (30-31.08.2026). Ta funkcja NIE DZIALALA W OGOLE —
 * dla zadnego pliku, nawet dla malego JPEG-a. Przyczyna nie byla tutaj,
 * tylko w naglowku CSP panelu: brakowalo 'img-src', wiec przegladarka
 * blokowala podglad z 'data:' URI i 'Image.onerror' odpalal sie zawsze.
 * Przy okazji naprawy wyszly trzy dalsze usterki, opisane nizej.
 */
/*
 * ZDJECIE, KTORE SIE NIE WCZYTALO — mowimy o tym wprost.
 *
 * ⚠ Z zycia (01.09.2026): adres zdjecia na kam24h.pl wracal 404, a w panelu
 * i na stronie zostawala pusta ramka bez slowa wyjasnienia. Dawid widzial
 * „nie ma zdjecia" i nie mial jak zgadnac, czy zapomnial je wgrac, czy cos
 * sie popsulo. Przyczyna jest naprawiona (proxy w netlify.toml), ale cicha
 * porazka zamieniona na widoczna zostaje.
 */
function zdjecieZapasowe(el) {
  var s = document.createElement('span');
  s.className = 'plyta-mini pusta';
  s.textContent = 'zdjecia nie da sie wczytac';
  el.replaceWith(s);
}

var ZDJECIE_DANE = '';
var ZDJECIE_MINI = '';
var ZDJECIE_MAKS_BOK = 1200;
/* Miniatura do listy kart. 300 px wystarcza na karcie i na siatce zdjec,
   a wazy kilkanascie kB zamiast dwustu. */
var ZDJECIE_MINI_BOK = 300;

/*
 * Limit z workera (wyprzedaz-baza.js) minus zapas na reszte pola.
 * Kompresujemy TAK DLUGO, az sie zmiescimy - patrz 'sprezuj'.
 */
var ZDJECIE_LIMIT = 680000;

/* Formaty, ktorych przegladarka nie zdekoduje - rozpoznajemy PO NAZWIE,
   bo typ MIME z systemu bywa pusty albo ogolny. */
var BEZ_DEKODERA = /\\.(heic|heif|avif|tiff?|raw|cr2|nef|arw|dng)$/i;

/**
 * Zmniejsza obraz i dobiera jakosc tak, zeby zmiescic sie w limicie.
 *
 * ⚠ Samo skalowanie do 1200 px NIE WYSTARCZA. Zdjecie o duzej ilosci
 * szczegolow (plyta z wyraznym rysunkiem kamienia) daje po kompresji
 * ponad 900 kB base64 - powyzej limitu workera. Dawid widzial wtedy
 * podglad, klikal „Zapisz" i DOPIERO wtedy dostawal blad. Teraz schodzimy
 * z jakoscia, a potem z rozmiarem, i problem nie dociera do uzytkownika.
 */
function sprezuj(obraz){
  var bok = ZDJECIE_MAKS_BOK;
  var jakosci = [0.82, 0.7, 0.6, 0.5];

  for (var proba = 0; proba < 3; proba++) {
    var skala = Math.min(1, bok / Math.max(obraz.width, obraz.height));
    var plotno = document.createElement('canvas');
    plotno.width = Math.max(1, Math.round(obraz.width * skala));
    plotno.height = Math.max(1, Math.round(obraz.height * skala));
    var ctx = plotno.getContext('2d');
    /* Bialy podklad: JPEG nie zna przezroczystosci, wiec PNG z alfa
       wyszedlby na CZARNYM tle. Zdjecie plyty na czarnym to nie zdjecie. */
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, plotno.width, plotno.height);
    ctx.drawImage(obraz, 0, 0, plotno.width, plotno.height);

    for (var i = 0; i < jakosci.length; i++) {
      var dane = plotno.toDataURL('image/jpeg', jakosci[i]);
      if (dane.length <= ZDJECIE_LIMIT) return dane;
    }
    bok = Math.round(bok * 0.75);   // dalej za duzo - mniejszy obrazek
  }
  return null;
}

/*
 * MINIATURA (~300 px) do listy kart.
 *
 * Pelne zdjecie potrafi wazic 200 kB. Przy dwudziestu plytach strona
 * wyprzedazy ciagnela 4 MB, zanim klient cokolwiek przeczytal. Miniature
 * robimy TU, w przegladarce, razem z pelnym zdjeciem — worker dostaje oba
 * i zapisuje w osobnych kolumnach.
 */
function miniaturka(obraz){
  var bok = ZDJECIE_MINI_BOK;
  var skala = Math.min(1, bok / Math.max(obraz.width, obraz.height));
  var plotno = document.createElement('canvas');
  plotno.width = Math.max(1, Math.round(obraz.width * skala));
  plotno.height = Math.max(1, Math.round(obraz.height * skala));
  var ctx = plotno.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, plotno.width, plotno.height);
  ctx.drawImage(obraz, 0, 0, plotno.width, plotno.height);
  var dane = plotno.toDataURL('image/jpeg', 0.72);
  /* Puste plotno (telefon bez pamieci) — lepiej brak miniatury niz bialy
     prostokat: lista cofnie sie wtedy do pelnego zdjecia. */
  return dane.length > 1200 ? dane : '';
}

function wczytajZdjecie(e){
  var plik = e.target.files && e.target.files[0];
  var info = document.getElementById('pl-zdjecie-info');
  ZDJECIE_DANE = '';
  ZDJECIE_MINI = '';
  if (!plik) return;

  var powiedz = function(tekst){ info.textContent = tekst; };
  powiedz('Przetwarzam zdjęcie…');

  /* Gotowy obraz -> kompresja -> podglad. Wspolne zakonczenie obu drog. */
  var zrob = function(obraz, zwolnij){
    var dane = sprezuj(obraz);
    if (zwolnij) zwolnij();

    if (!dane) {
      powiedz('Nie umiem zmniejszyc tego zdjecia na tyle, zeby je zapisac. '
        + 'Sprobuj zdjeciem o mniejszej rozdzielczosci.');
      return;
    }
    /*
     * Puste plotno: telefony maja limit pamieci na canvas i przy bardzo duzym
     * zdjeciu potrafia oddac obrazek CALKOWICIE PUSTY, bez zadnego bledu.
     * Zapisalibysmy wtedy bialy prostokat zamiast plyty. Kilkaset znakow
     * base64 to za malo na jakiekolwiek zdjecie - wtedy mowimy wprost.
     */
    if (dane.length < 2000) {
      powiedz('Telefonowi zabraklo pamieci na to zdjecie. Zrob zdjecie w nizszej '
        + 'rozdzielczosci albo wgraj je z komputera.');
      return;
    }
    ZDJECIE_DANE = dane;
    ZDJECIE_MINI = miniaturka(obraz);
    var kb = Math.round(dane.length * 0.75 / 1024);
    info.innerHTML = 'Wgrane (' + kb + ' kB): <img class="plyta-mini" src="' + dane + '" alt="">';
  };

  var niepowodzenie = function(){
    /*
     * Dopiero TERAZ, gdy dekodowanie naprawde sie nie udalo, sprawdzamy
     * rozszerzenie - zeby powiedziec konkretnie, co jest nie tak.
     *
     * ⚠ Kolejnosc ma znaczenie: Safari na iOS 17+ POTRAFI odczytac HEIC.
     * Gdybysmy odrzucali po samej nazwie pliku, Dawid dostawalby odmowe
     * na telefonie, na ktorym zdjecie zadzialaloby bez problemu.
     */
    if (BEZ_DEKODERA.test(plik.name)) {
      powiedz('Ten format (' + plik.name.split('.').pop().toUpperCase() + ') nie otwiera sie '
        + 'w tej przegladarce. Najprosciej: w telefonie ustaw Aparat na format zgodny '
        + '(iPhone: Ustawienia > Aparat > Formaty > Najbardziej zgodne) albo wyslij '
        + 'zdjecie jako JPG.');
    } else {
      powiedz('Nie umiem odczytac tego zdjecia. Uzyj pliku JPG albo PNG.');
    }
  };

  /*
   * DROGA PIERWSZA: createImageBitmap prosto z pliku.
   *
   * Na telefonie to jest istotne, nie kosmetyczne: stara droga robila
   * najpierw base64 CALEGO oryginalu (zdjecie 4 MB -> ~5,5 MB napisu
   * w pamieci), zanim cokolwiek zdekodowala. Tutaj przegladarka dekoduje
   * plik bezposrednio i sama zwalnia pamiec po 'close()'.
   */
  if (typeof createImageBitmap === 'function') {
    createImageBitmap(plik).then(
      function(bitmapa){ zrob(bitmapa, function(){ bitmapa.close && bitmapa.close(); }); },
      function(){ przezObrazek(); }
    );
    return;
  }
  przezObrazek();

  /* DROGA DRUGA (zapasowa): starsze przegladarki bez createImageBitmap. */
  function przezObrazek(){
    var czytnik = new FileReader();
    czytnik.onerror = function(){
      powiedz('Nie udalo sie odczytac pliku z dysku. Sprobuj ponownie albo wybierz inny.');
    };
    czytnik.onload = function(){
      var obraz = new Image();
      obraz.onload = function(){ zrob(obraz, null); };
      obraz.onerror = niepowodzenie;
      obraz.src = czytnik.result;
    };
    czytnik.readAsDataURL(plik);
  }
}

/*
 * ADRES ZDJECIA - sprawdzamy, czy pod tym adresem NAPRAWDE jest obrazek.
 *
 * ⚠ Z zycia (31.08.2026): Dawid wkleil tu link „share.google/..." - czyli
 * adres STRONY z Zdjeciami Google, nie samego pliku. Przegladarka nie ma
 * z czego zrobic obrazka, wiec na stronie wyprzedazy klient widzial pustą
 * ramkę, a panel milczał. Teraz mowimy od razu, zanim plyta trafi na strone.
 */
function sprawdzAdresZdjecia(){
  var pole = document.getElementById('pl-zdjecie-url');
  var info = document.getElementById('pl-zdjecie-info');
  var adres = (pole.value || '').trim();

  /* Wgrany plik ma pierwszenstwo - nie kasujemy jego podgladu. */
  if (!adres || ZDJECIE_DANE) return;

  if (!/^https:\\/\\//i.test(adres)) {
    info.textContent = 'Adres musi zaczynac sie od https://';
    return;
  }

  /*
   * ⚠ Adres MUSI byc z kam24h.pl.
   *
   * Strona wyprzedazy ma wlasne CSP (netlify.toml) i dopuszcza obrazki
   * tylko z naszej domeny. Zdjecie z obcego adresu zaladuje sie TU,
   * w panelu (ktory ma luzniejsze CSP), a u klienta bedzie pusta ramka —
   * czyli Dawid zobaczylby „adres dziala" i uwierzyl, ze jest dobrze.
   * Dlatego sprawdzamy domene, zanim cokolwiek pobierzemy.
   */
  var naszaDomena = /^https:\\/\\/(www\\.)?kam24h\\.pl\\//i.test(adres);
  if (!naszaDomena) {
    var udostepniony = /share\\.google|photos\\.app\\.goo|drive\\.google|dropbox\\.com\\/s\\//i.test(adres);
    info.textContent = udostepniony
      ? 'To link do STRONY ze zdjeciem, a nie do samego pliku — klient zobaczy pusta ramke. '
        + 'Wgraj zdjecie z dysku przyciskiem wyzej, to najpewniejsza droga.'
      : 'Zdjecia z obcych adresow nie wyswietla sie klientom (blokuje je zabezpieczenie '
        + 'strony). Wgraj plik z dysku przyciskiem wyzej.';
    return;
  }

  info.textContent = 'Sprawdzam adres...';
  var probny = new Image();

  probny.onload = function(){
    info.innerHTML = 'Adres dziala: <img class="plyta-mini" src="' + adres + '" alt="">';
  };

  probny.onerror = function(){
    info.textContent = 'Pod tym adresem nie ma zdjecia. Sprawdz link albo wgraj plik z dysku.';
  };

  probny.src = adres;
}

async function plytaZapisz(id){
  var info = document.getElementById('pl-info');
  var wart = function(x){ return document.getElementById(x).value; };
  var dane = {
    id: id || 0,
    nazwa: wart('pl-nazwa'),
    opis: wart('pl-opis'),
    kodPlyty: wart('pl-kod'),
    firmaSlug: wart('pl-firma'),
    gruboscMm: wart('pl-grubosc'),
    plytaDlCm: wart('pl-dl'),
    plytaGlCm: wart('pl-gl'),
    cenaM2: wart('pl-cena'),
    cenaNormalnaM2: wart('pl-cena-bylo'),
    plytRazem: wart('pl-razem'),
    zdjecieUrl: wart('pl-zdjecie-url')
  };
  if (id) dane.plytZostalo = wart('pl-zostalo');
  if (ZDJECIE_DANE) dane.zdjecieDane = ZDJECIE_DANE;
  if (ZDJECIE_MINI) dane.zdjecieMini = ZDJECIE_MINI;
  dane.kategoria = document.getElementById('pl-kategoria').value;
  dane.typ = document.getElementById('pl-typ').value;

  info.textContent = 'Zapisuje...';
  var odp = await (await fetch('/panel/api/wyprzedaz/zapisz', {method:'POST',
    headers:{'content-type':'application/json'}, body: JSON.stringify(dane)})).json();
  if (odp.error) { info.textContent = odp.error; return; }

  ZDJECIE_DANE = '';
  ZDJECIE_MINI = '';
  PLYTA_EDYTOWANA = null;
  document.getElementById('wyprzedaz-formularz').innerHTML = '';
  await rysujWyprzedaz();
  document.getElementById('wyprzedaz-tresc').hidden = false;
}

async function plytaPublikuj(id, opublikowana){
  await fetch('/panel/api/wyprzedaz/publikuj', {method:'POST', headers:{'content-type':'application/json'},
    body: JSON.stringify({id: id, opublikowana: opublikowana})});
  await rysujWyprzedaz();
  document.getElementById('wyprzedaz-tresc').hidden = false;
}

async function plytaDostepnosc(id){
  var p = WYPRZEDAZ.find(function(x){ return x.id === id; });
  if (!p) return;
  // "Sprzedana" zeruje licznik, "wrocila" przywraca pelen stan.
  await fetch('/panel/api/wyprzedaz/dostepnosc', {method:'POST', headers:{'content-type':'application/json'},
    body: JSON.stringify({id: id, plytZostalo: p.plytZostalo > 0 ? 0 : p.plytRazem})});
  await rysujWyprzedaz();
  document.getElementById('wyprzedaz-tresc').hidden = false;
}

async function plytaUsun(id){
  if (!confirm('Skasować tę płytę? Tego nie da się cofnąć.')) return;
  await fetch('/panel/api/wyprzedaz/usun', {method:'POST', headers:{'content-type':'application/json'},
    body: JSON.stringify({id: id})});
  await rysujWyprzedaz();
  document.getElementById('wyprzedaz-tresc').hidden = false;
}

/* Krotkie etykiety terminow - te same id, co w src/app/termin.js.
   Panel jest osobnym, samodzielnym skryptem w przegladarce, wiec nie
   moze zaimportowac tamtego modulu; lista jest tu przepisana swiadomie,
   a testy pilnuja, zeby oba zestawy id byly identyczne. */
var TERMINY_KROTKO = {
  pilne: 'do 2 tygodni',
  miesiac: 'w miesiąc',
  kwartal: '1–3 mies.',
  pol_roku: '3–6 mies.',
  pozniej: 'dopiero planuje'
};
function krotkiTermin(id){ return TERMINY_KROTKO[id] || ''; }

function znacznikFeedbacku(k){
  if(k.feedback === 'pasuje')
    return '<span class="znacznik dobry">✓ prosi o kontakt' + (k.pora ? ': ' + esc(k.pora.toLowerCase()) : '') + '</span>';
  if(k.feedback === 'za_drogo')
    return '<span class="znacznik">za drogo' + (k.budzet ? ' · budżet ' + esc(k.budzet) : '') + '</span>';
  if(k.feedback === 'zastanowi') return '<span class="znacznik">zastanawia się</span>';
  return '';
}

function reakcjeHtml(fb){
  var kategorie = Object.keys(fb || {});
  if(!kategorie.length) return '';
  var NAZWY = {konglomerat:'Konglomerat', spiek:'Spiek / gres', naturalny:'Kamień naturalny', inne:'Inne'};
  var wiersze = kategorie.map(function(kat){
    var w = fb[kat];
    var proc = function(x){ return w.razem ? Math.round(100 * (x||0) / w.razem) + '%' : '—'; };
    return '<tr><td>' + esc(NAZWY[kat] || kat) + '</td>' +
      '<td>' + proc(w.pasuje) + '</td><td>' + proc(w.za_drogo) + '</td>' +
      '<td>' + proc(w.zastanowi) + '</td><td class="mini">' + w.razem + '</td></tr>';
  }).join('');
  return '<h2>Reakcje na wycenę</h2><div class="lejek" style="margin-top:0;overflow-x:auto">' +
    '<table class="reakcje"><thead><tr><th>Materiał</th><th>Pasuje</th><th>Za drogo</th>' +
    '<th>Zastanawia się</th><th class="mini">odp.</th></tr></thead><tbody>' + wiersze + '</tbody></table></div>';
}

function opisFlagi(f){
  return f === 'test' ? 'mail testowy' : f === 'dubel' ? 'dubel w kwadrans' :
         f === 'telefon' ? 'numer nie ma 9 cyfr' : f;
}

/* Jednorazowy komunikat nad karta („Zapisane", „ten klient juz byl w bazie").
   Nie alert() - Dawid ma obie rece zajete klientem. */
var komunikatKarty = '';

async function pokazKarte(id){
  var boks = document.getElementById('karta');
  if(!boks) return;
  var k = await (await fetch('/panel/api/karta?id=' + id)).json();
  if(k.error){ boks.innerHTML = '<p class="pusto">' + esc(k.error) + '</p>'; return; }

  var opcje = STATUSY.map(function(s){
    return '<option value="' + s.id + '"' + (s.id === k.status ? ' selected' : '') + '>' + esc(s.nazwa) + '</option>';
  }).join('');

  var licznik = 0;
  var wyceny = k.wyceny.slice().reverse().map(function(w){
    licznik += 1;
    var naglowek = 'Wycena #' + licznik + (w.wersja === 'dawid' ? ' — od Dawida' : '');
    var obejrzenia = '';
    if (w.wersja === 'dawid') {
      obejrzenia = w.otwarcia
        ? '<br><span class="mini">👁 klient obejrzał ' + w.otwarcia + '×, ostatnio ' + godzina(w.ostatnie_otwarcie) + '</span>'
        : '<br><span class="mini">jeszcze nie otwarta przez klienta</span>';
    }
    var powtorz = w.powtorz
      ? ' · <a href="' + esc(w.powtorz) + '" target="_blank" rel="noopener">Powtórz wycenę ↗</a>'
      : '';
    // Każda wysłana wersja ma swój link — także te starsze, bo właśnie
    // po nie sięga się, gdy klient dzwoni „ale Pan mi wtedy pisał…".
    var podglad = w.podglad
      ? ' · <a href="' + esc(w.podglad) + '" target="_blank" rel="noopener">Zobacz ofertę klienta ↗</a>'
      : '';
    var aktualizuj = w.aktualizuj
      ? ' · <a href="' + esc(w.aktualizuj) + '" target="_blank" rel="noopener">Aktualizuj ofertę ↗</a>'
      : '';
    return '<li' + (w.wersja === 'dawid' ? ' class="od-dawida"' : '') + '>' +
      '<span class="kiedy">' + esc(naglowek) + ' · ' + godzina(w.utworzono) + '</span><br>' +
      esc([w.firma, w.dekor, w.grubosc ? w.grubosc + ' mm' : ''].filter(Boolean).join(' · ')) +
      ' — <b>' + zl(w.kwota) + '</b>' + (w.m2 ? ' · ' + String(w.m2).replace('.', ',') + ' m²' : '') +
      (w.odbior ? ' · odbiór własny' : '') + odcinkiHtml(w) + plytaHtml(w) +
      podglad + aktualizuj + powtorz + obejrzenia +
      watekHtml(w) + '</li>';
  }).reverse().join('') || (k.reczny
    /*
     * Karta z biura nie ma czego „powtorzyc" — pierwszej wyceny nie bylo.
     * Zamiast martwego przycisku dajemy link, ktory otwiera edytor wyceny
     * PODPISANY NA TE KARTE, wiec gotowa oferta wroci tutaj, a nie na nowa.
     */
    ? '<li class="mini">Klient wpisany ręcznie w biurze — wyceny jeszcze nie ma.'
      + (k.zrobWycene
          ? ' <a href="' + esc(k.zrobWycene) + '" target="_blank" rel="noopener">Zrób wycenę dla niego ↗</a>'
          : '')
      + '</li>'
    : '<li class="mini">Brak zapisanych wycen.</li>');

  var notatki = k.notatki.map(function(n){
    return '<li class="' + (n.autor === 'system' ? 'system' : '') + '"><span class="kiedy">' +
      godzina(n.utworzono) + '</span><br>' + esc(n.tresc) + '</li>';
  }).join('') || '<li class="mini">Brak notatek.</li>';

  var plakietki = plakietkiKarty(k);
  var komunikat = komunikatKarty
    ? '<p class="lejek mini karta-komunikat">' + esc(komunikatKarty) + '</p>' : '';
  komunikatKarty = '';

  boks.innerHTML =
    '<p class="karta-wroc"><button class="btn cichy" type="button" id="karta-wroc">← Wróć</button></p>' +
    '<div class="karta-tytul"><b>' + esc(k.imie || 'Klient') + '</b>' +
      '<span class="mini">' + esc(k.miejscowosc || '—') + '</span>' +
      '<span class="kwota">' +
        (k.wycen ? zl(k.kwota) : '<span class="mini">bez wyceny</span>') + '</span></div>' +
    '<p class="mini">' + esc(k.statusNazwa) + ' · zgłoszenie ' + dzien(k.utworzono) +
      (k.tematNazwa ? ' · ' + esc(k.tematNazwa) : '') +
      (k.termin ? ' · termin: ' + esc(krotkiTermin(k.termin)) : '') +
      (k.oddzwonic ? ' · oddzwonić ' + esc(k.oddzwonic) : '') + '</p>' +
    (plakietki ? '<div class="karta-plakietki">' + plakietki + '</div>' : '') +
    komunikat +
    /* Na telefonie ten pasek jest przyklejony nad dolnym menu (CSS) - karta
       to ekran, z ktorego sie dzwoni, wiec numer ma byc pod palcem zawsze. */
    '<div class="akcje karta-akcje">' +
      '<a class="dzwon' + (k.telefonZgoda === 'nie' ? ' dzwon-stop' : '') +
        '" href="tel:' + esc(tel(k.telefon)) + '"' +
        (k.telefonZgoda === 'nie' ? ' title="Klient prosił o kontakt mailem - nie dzwoń bez potrzeby"' : '') +
        '>Zadzwoń</a>' +
      '<a href="sms:' + esc(tel(k.telefon)) + '">SMS</a>' +
      (k.email ? '<a href="mailto:' + esc(k.email) + '">Mail</a>' : '') +
    '</div>' +
    '<div class="lejek">' +
      '<label for="karta-status">Status</label>' +
      '<select id="karta-status" data-pole="status">' + opcje + '</select>' +
      '<label for="karta-oddzwonic">Oddzwonić kiedy</label>' +
      '<input id="karta-oddzwonic" type="date" data-pole="oddzwonic" value="' + esc(k.oddzwonic || '') + '">' +
      '<label for="karta-notatka">Nowa notatka</label>' +
      '<textarea id="karta-notatka" placeholder="Co ustaliliście?"></textarea>' +
      '<p><button class="btn" type="button" data-zapisz="' + id + '">Zapisz zmiany</button></p>' +
    '</div>' +
    '<p class="mini">Telefon: ' + esc(k.telefon || '—') + ' · ' + esc(k.email || '—') +
    ' · źródło: ' + esc(zrodloOpis(k)) + '</p>' +
    '<p class="mini">Partner: ' + (k.partnerKod ? '<b>' + esc(k.partnerKod) + '</b>' : 'brak') +
    ' · <input data-pole="partner" data-oryginal="' + esc(k.partnerKod || '') + '" value="' + esc(k.partnerKod || '') +
    '" placeholder="kod partnera" style="max-width:150px"> (zmień i Zapisz; puste = odepnij)</p>' +
    '<h2>Wyceny</h2><ul class="log">' + wyceny + '</ul>' +
    '<h2>Notatki</h2><ul class="log">' + notatki + '</ul>' +
    '<p class="karta-kasuj"><button class="btn cichy niebezpieczny" type="button" data-kasuj="' + id + '">' +
      'Skasuj kartę…</button> <span class="mini">razem z wycenami i notatkami, bez cofnięcia</span></p>';
}

/**
 * PODPISANE ODCINKI (zlecenie Dawida, 16.09.2026).
 *
 * Pokazujemy wiersz tylko wtedy, gdy ktoś te elementy NAZWAŁ — przy gołych
 * wymiarach karta wyglądałaby jak dotąd, a wymiary i tak stoją wyżej.
 * Dzięki temu przy telefonie widać od razu, że „ta wyspa" to ten blat.
 */
function odcinkiHtml(w){
  var d = w.dane || {};
  var odc = d.odcinki || (d.parametry && d.parametry.odcinki) || [];
  var nazwane = odc.filter(function(o){ return o && String(o.etykieta || '').trim(); });
  if(!nazwane.length) return '';
  var opis = odc.map(function(o){
    var e = String(o.etykieta || '').trim();
    var ile = Math.floor(Number(o.szt)) || 1;
    var wym = Math.round(Number(o.gl) || 0) + '×' + Math.round(Number(o.dl) || 0) + (ile > 1 ? ' (' + ile + ' szt.)' : '');
    return e ? e + ': ' + wym : wym;
  }).join(' · ');
  return '<br><span class="mini">Elementy: ' + esc(opis) + ' cm</span>';
}

/**
 * KOD PŁYTY JAKO KLIK DO MAGAZYNU — tylko przy kamieniu naturalnym.
 *
 * Interstone nie daje karcie płyty własnego adresu, więc link prowadzi
 * do stanu magazynowego zawężonego do TEGO numeru płyty. Kod stoi obok
 * do przepisania — wyszukiwarka na nietrafiony numer oddaje kilka
 * przypadkowych płyt zamiast pustej listy, więc trzeba mieć po czym
 * poznać, że to właściwa.
 */
function plytaHtml(w){
  if (!w.kodPlyty) return '';
  var kod = '<code class="kod-plyty">' + esc(w.kodPlyty) + '</code>';
  return '<br><span class="mini">Płyta: ' + kod +
    (w.magazyn
      ? ' <a href="' + esc(w.magazyn) + '" target="_blank" rel="noopener">pokaż w magazynie ↗</a>'
      : '') + '</span>';
}

/**
 * ROZMOWA POD OFERTĄ — dymki plus okienko odpowiedzi.
 *
 * Pokazujemy wątek tylko przy wycenach OD DAWIDA: to one mają link,
 * który klient dostał, więc tylko pod nimi może cokolwiek napisać.
 */
function watekHtml(w){
  if(w.wersja !== 'dawid') return '';
  var rozmowa = w.rozmowa || [];
  var odKlienta = rozmowa.filter(function(m){ return m.autor === 'klient'; }).length;
  var dymki = rozmowa.map(function(m){
    var kto = m.autor === 'klient' ? 'Klient' : 'Ty';
    return '<li class="od-' + (m.autor === 'klient' ? 'klienta' : 'dawida') + '">' +
      '<span class="kiedy">' + kto + ' · ' + godzina(m.utworzono) + '</span>' + esc(m.tresc) + '</li>';
  }).join('');

  var naglowek = '<span class="mini">Rozmowa' +
    (odKlienta ? '<span class="nowa-wiad">' + odKlienta + ' od klienta</span>' : '') + '</span>';

  return '<div class="odpowiedz">' + naglowek +
    (dymki ? '<ul class="watek">' + dymki + '</ul>'
           : '<ul class="watek"><li class="pusto">Jeszcze nikt tu nie pisał.</li></ul>') +
    '<textarea id="ws-' + w.id + '" placeholder="Odpisz klientowi…"></textarea>' +
    '<p><button class="btn cichy" type="button" data-odpisz="' + w.id + '">Wyślij odpowiedź</button> ' +
    '<span class="mini" id="wsi-' + w.id + '"></span></p></div>';
}

async function odpisz(wycenaId){
  var pole = document.getElementById('ws-' + wycenaId);
  var info = document.getElementById('wsi-' + wycenaId);
  var tresc = (pole.value || '').trim();
  if(!tresc){ info.textContent = 'Pusta wiadomość.'; return; }

  info.textContent = 'Wysyłam…';
  var odp = await (await fetch('/panel/api/odpowiedz', {
    method: 'POST',
    headers: {'content-type':'application/json'},
    body: JSON.stringify({wycena: Number(wycenaId), tresc: tresc})
  })).json();

  if(odp.error){ info.textContent = odp.error; return; }
  pole.value = '';
  info.textContent = odp.mail ? 'Wysłane — klient dostał maila.'
                              : 'Zapisane, ale mail nie wyszedł (brak adresu?).';
  // Odświeżamy kartę, żeby dymek pojawił się w wątku od razu.
  await pokazKarte(otwarta);
}

function zrodloOpis(k){
  if(k.zrodlo === 'biuro') return 'biuro / ręcznie (wpisany w panelu)';
  if(k.zrodlo === 'partner-zgloszenie') return 'zgłoszenie do programu partnerskiego (/dla-partnerow)';
  var t = k.zrodlo === 'ads' ? 'Google Ads' : k.zrodlo === 'organiczne' ? 'organiczne' : 'nieznane';
  return k.zrodloSzczegol ? t + ' (' + k.zrodloSzczegol + ')' : t;
}

async function zapisz(id){
  var boks = document.getElementById('karta');
  var pNotatka = document.getElementById('karta-notatka');
  var notatka = pNotatka ? pNotatka.value.trim() : '';
  var zmiana = {
    id: Number(id),
    status: boks.querySelector('[data-pole="status"]').value,
    oddzwonic: boks.querySelector('[data-pole="oddzwonic"]').value || null
  };
  if(notatka) zmiana.notatka = notatka;
  var pk = boks.querySelector('[data-pole="partner"]');
  if(pk && pk.value.trim() !== pk.dataset.oryginal) zmiana.partnerKod = pk.value.trim().toLowerCase();
  await fetch('/panel/api/zmien', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(zmiana)});
  komunikatKarty = notatka ? 'Zapisane — notatka dopisana.' : 'Zapisane.';
  otwarta = Number(id);
  await wczytaj();
}

document.addEventListener('click', function(e){
  var odp = e.target.closest('[data-odpisz]');
  if(odp){ odpisz(odp.dataset.odpisz); return; }

  var doKarty = e.target.closest('[data-karta]');
  if(doKarty){ otworzKarte(Number(doKarty.dataset.karta)); return; }

  if(e.target.closest('#karta-wroc')){ pokaz(widokPoKarcie || 'zgloszenia'); return; }
  var zap = e.target.closest('[data-zapisz]');
  if(zap){ zapisz(zap.dataset.zapisz); return; }

  var kas = e.target.closest('[data-kasuj]');
  if(kas){
    if(!confirm('Skasować kartę razem z wycenami i notatkami? Tego nie da się cofnąć.')) return;
    fetch('/panel/api/zmien', {method:'POST', headers:{'content-type':'application/json'},
      body: JSON.stringify({id: Number(kas.dataset.kasuj), skasuj: true})}).then(function(){
        pokaz('zgloszenia');
        wczytaj();
      });
    return;
  }
  if(e.target.id === 'reczny-pokaz'){ recznyOtwarty = !recznyOtwarty; formularzReczny(); return; }
  if(e.target.id === 'rk-anuluj'){ recznyOtwarty = false; formularzReczny(); pokaz('dzis'); return; }
  if(e.target.id === 'rk-zapisz'){ zapiszRecznego(); return; }
  if(e.target.id === 'dy-start'){ przelaczMikrofon(); return; }
  if(e.target.id === 'stawki-zapisz'){
    var stawki = {};
    [].forEach.call(document.querySelectorAll('[data-stawka]'), function(i){ stawki[i.dataset.stawka] = i.value; });
    e.target.disabled = true;
    fetch('/panel/api/stawki', {method:'POST', headers:{'content-type':'application/json'},
      body: JSON.stringify({stawki: stawki})})
      .then(function(r){ return r.json(); })
      .then(function(d){
        STAWKI_WART = d.stawki || {};
        document.getElementById('stawki-info').textContent =
          'Zapisano ' + (d.zapisanych || 0) + ' stawek. Kalkulator liczy po nowemu od zaraz.';
        e.target.disabled = false;
      });
    return;
  }
  if(e.target.id === 'koszty-zapisz'){ zapiszKoszty(e.target); return; }
  if(e.target.id === 'stawki-test'){
    fetch('/panel/api/test').then(function(r){ return r.json(); }).then(function(d){
      if(d.link) window.open(d.link, '_blank', 'noopener');
    });
    return;
  }
  // Wyprzedaz plyt: kazdy wiersz niesie swoje id, a przycisk - nazwe akcji.
  // Jeden zestaw atrybutow zamiast szesciu osobnych data-* na kazda operacje.
  var przyciskPlyty = e.target.closest('.plyta-wiersz [data-akcja]');
  if(przyciskPlyty){
    var idPlyty = Number(przyciskPlyty.closest('.plyta-wiersz').dataset.id);
    var akcja = przyciskPlyty.dataset.akcja;
    if(akcja === 'edytuj'){ PLYTA_EDYTOWANA = idPlyty; rysujPlyteFormularz(idPlyty); return; }
    if(akcja === 'publikuj'){
      var plyta = WYPRZEDAZ.find(function(x){ return x.id === idPlyty; });
      plytaPublikuj(idPlyty, !(plyta && plyta.opublikowana)); return;
    }
    if(akcja === 'dostepnosc'){ plytaDostepnosc(idPlyty); return; }
    if(akcja === 'usun'){ plytaUsun(idPlyty); return; }
  }
  var chip = e.target.closest('[data-status]');
  if(chip){
    var sel = document.getElementById('f-status');
    sel.value = sel.value === chip.dataset.status ? '' : chip.dataset.status;
    /* Lejek stoi na „Dzis", a przefiltrowana lista na „Zgloszeniach" -
       bez tego skoku klikniecie w kafelek nie daje widocznego skutku. */
    pokaz('zgloszenia');
    wczytaj();
  }
});

/* Enter w polu tekstowym zapisuje klienta - formularz wypelnia sie przy
   kliencie, wiec siegniecie po mysz przy kazdym polu jest strata czasu.
   W notatce Enter zostaje Enterem (tam pisze sie kilka zdan). */
document.getElementById('reczny-formularz').addEventListener('keydown', function(e){
  if(e.key !== 'Enter') return;
  var t = e.target.tagName;
  if(t === 'TEXTAREA') return;
  e.preventDefault();
  zapiszRecznego();
});

['f-status','f-termin','f-kwota','f-od','f-do'].forEach(function(id){
  document.getElementById(id).addEventListener('change', wczytaj);
});
var czasomierz;
document.getElementById('f-szukaj').addEventListener('input', function(){
  var nav = document.getElementById('nav-szukaj');
  if(nav) nav.value = this.value;
  clearTimeout(czasomierz); czasomierz = setTimeout(wczytaj, 350);
});
document.getElementById('f-nieotwarte').addEventListener('change', function(){ rysuj(); });
document.getElementById('f-czysc').addEventListener('click', function(){
  ['f-status','f-termin','f-kwota','f-od','f-do','f-szukaj'].forEach(function(id){ document.getElementById(id).value = ''; });
  var nav = document.getElementById('nav-szukaj');
  if(nav) nav.value = '';
  wczytaj();
});

/* ═══════════════════════════════ ZAKUPY (Trello) ═══════════════════════
 *
 * UWAGA NA SKLADNIE: ten skrypt siedzi w szablonie JS po stronie workera.
 * Zadnych odwroconych apostrofow, zadnego dolara z klamra, a kazdy
 * ukosnik musi byc podwojony. Panel juz raz padl przez pojedynczy
 * ukosnik w wyrazeniu regularnym (01.09.2026) i przez dwa dni nie dalo
 * sie otworzyc bazy klientow.
 */
var zakupy = null, zakupyStatus = 'do_kupienia', zakupyRozwiniete = {};

function zakupyKonfigHtml(k){
  var gotowe = k.maKlucz && k.maToken;
  var h = '<h2>Zakupy — polaczenie z Trello</h2>';
  if(gotowe){
    h += '<p class="mini">Klucz i token zapisane (token konczy sie na ' + esc(k.koncowkaTokenu) + ').'
      + (k.tablicaNazwa ? ' Tablica: <b>' + esc(k.tablicaNazwa) + '</b>.' : ' Nie wybrano jeszcze tablicy.')
      + '</p>';
  } else {
    h += '<p class="mini">Zeby zobaczyc liste zakupow, wklej klucz i token z Trello. '
      + 'Instrukcja: <b>trello.com/power-ups/admin</b> → New → API key, '
      + 'potem link „Token" obok klucza i „Zezwol".</p>';
  }
  h += '<div class="filtry">'
    + '<input id="z-klucz" type="password" autocomplete="off" placeholder="' + (k.maKlucz ? 'Klucz API — zapisany, wpisz aby zmienic' : 'Klucz API z Trello') + '">'
    + '<input id="z-token" type="password" autocomplete="off" placeholder="' + (k.maToken ? 'Token — zapisany, wpisz aby zmienic' : 'Token z Trello') + '">'
    + '<button class="btn" id="z-zapisz" type="button">Zapisz i sprawdz</button>'
    + '</div>';
  if(gotowe){
    h += '<div class="filtry"><button class="btn cichy" id="z-tablice" type="button">Wybierz tablice</button>'
      + '<span id="z-tablice-lista"></span></div>';
  }
  return h;
}

function zakupyGrupaHtml(g){
  var naglowek = g.nieznany ? 'Bez przypisanego dostawcy' : g.dostawca;
  var h = '<div class="karta zakupy-grupa">'
    + '<h3>' + esc(naglowek) + ' <span class="mini">' + g.sztukRazem + ' szt. lacznie</span></h3>';
  if(g.nieznany){
    h += '<p class="mini">Dopisz w Trello „ — Nazwa firmy" na koncu pozycji albo przypisz dostawce tutaj. '
      + 'Zapamietamy go dla tego produktu.</p>';
  }
  g.produkty.forEach(function(p){
    var otwarty = zakupyRozwiniete[g.dostawca + '|' + p.klucz];
    var podpowiedz = p.pozycje.some(function(x){ return x.zrodloDostawcy === 'historia'; });
    h += '<div class="zakupy-produkt">'
      + '<b>' + esc(p.nazwa) + '</b> — <b>' + p.sztuk + ' szt.</b>'
      + (podpowiedz ? ' <span class="mini plakietka-podpowiedz">dostawca z historii — sprawdz</span>' : '')
      + ' <button class="btn cichy maly" data-zakupy-rozwin="' + esc(g.dostawca + '|' + p.klucz) + '" type="button">'
      + (otwarty ? 'zwin' : 'ktore groby (' + p.pozycje.length + ')') + '</button>';
    if(zakupyStatus === 'do_kupienia'){
      h += ' <button class="btn maly" data-zakupy-grupa="zamowione" data-klucz="' + esc(p.klucz) + '" data-dostawca="' + esc(g.dostawca) + '" type="button">Zamowione</button>';
    } else if(zakupyStatus === 'zamowione'){
      h += ' <button class="btn maly" data-zakupy-grupa="otrzymane" data-klucz="' + esc(p.klucz) + '" data-dostawca="' + esc(g.dostawca) + '" type="button">Otrzymane</button>';
      h += ' <button class="btn cichy maly" data-zakupy-grupa="do_kupienia" data-klucz="' + esc(p.klucz) + '" data-dostawca="' + esc(g.dostawca) + '" type="button">Cofnij</button>';
    }
    if(otwarty){
      h += '<ul class="zakupy-karty">';
      p.pozycje.forEach(function(poz){
        h += '<li><a href="' + esc(poz.url) + '" target="_blank" rel="noopener">' + esc(poz.karta) + '</a>'
          + (poz.ilosc > 1 ? ' <span class="mini">' + poz.ilosc + ' szt.</span>' : '')
          + (poz.zamowiono ? ' <span class="mini">zamowione ' + esc(poz.zamowiono) + '</span>' : '')
          + '</li>';
      });
      h += '</ul>';
    }
    h += '</div>';
  });
  h += '<div class="filtry"><button class="btn cichy" data-zakupy-kopiuj="' + esc(g.dostawca) + '" type="button">Kopiuj liste do maila</button></div>';
  return h + '</div>';
}

function rysujZakupy(){
  var el = document.getElementById('zakupy');
  if(!zakupy){ el.innerHTML = ''; return; }
  var k = zakupy.konfig;
  var h = zakupyKonfigHtml(k);

  if(k.maKlucz && k.maToken && k.tablica){
    h += '<div class="filtry">'
      + '<select id="z-status">'
      + '<option value="do_kupienia"' + (zakupyStatus === 'do_kupienia' ? ' selected' : '') + '>Do kupienia</option>'
      + '<option value="zamowione"' + (zakupyStatus === 'zamowione' ? ' selected' : '') + '>Zamowione</option>'
      + '<option value="otrzymane"' + (zakupyStatus === 'otrzymane' ? ' selected' : '') + '>Otrzymane</option>'
      + '<option value="wszystko"' + (zakupyStatus === 'wszystko' ? ' selected' : '') + '>Wszystko</option>'
      + '</select>'
      + '<button class="btn" id="z-sync" type="button">Odswiez z Trello</button>'
      + '<span class="mini" id="z-info">' + (zakupy.ostatniaSync ? 'ostatnio: ' + godzina(zakupy.ostatniaSync) : 'jeszcze nie synchronizowano') + '</span>'
      + '</div>';
    if(!zakupy.grupy.length){
      h += '<p class="mini">Nic tu nie ma. Sprawdz, czy na kartach w Trello jest checklista o nazwie '
        + '<b>Zakupy</b> — tylko z niej bierzemy pozycje.</p>';
    }
    zakupy.grupy.forEach(function(g){ h += zakupyGrupaHtml(g); });
  }
  el.innerHTML = h;
}

async function wczytajZakupy(){
  var odp = await fetch('/panel/api/zakupy?status=' + encodeURIComponent(zakupyStatus));
  if(odp.status === 401){ location.reload(); return; }
  zakupy = await odp.json();
  rysujZakupy();
}

async function zakupyPost(sciezka, dane){
  var odp = await fetch('/panel/api/zakupy/' + sciezka, {
    method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify(dane || {})
  });
  return await odp.json().catch(function(){ return {error:'Błąd odpowiedzi.'}; });
}

/* Tekst listy budujemy w przegladarce z tych samych danych, ktore widac
   na ekranie — Dawid kopiuje dokladnie to, co przed chwila zatwierdzil. */
function zakupyTekst(g){
  var linie = ['Zamowienie — ' + (g.dostawca || '(dostawca nieprzypisany)'), ''];
  g.produkty.forEach(function(p){
    linie.push(p.nazwa + ' — ' + p.sztuk + ' szt.');
    p.pozycje.forEach(function(poz){
      linie.push('    - ' + poz.karta + (poz.ilosc > 1 ? ' (' + poz.ilosc + ' szt.)' : ''));
    });
  });
  linie.push('', 'Kamieniarstwo 24h · Tarnobrzeg, ul. Szpitalna 8 · tel. 796 991 128');
  // Podwojony ukosnik jest KONIECZNY: ten skrypt siedzi w szablonie po
  // stronie workera, wiec pojedyncze „backslash n" stalo by sie prawdziwym
  // znakiem nowej linii i rozwalilo literal napisu.
  return linie.join('\\n');
}

document.addEventListener('click', async function(e){
  var zapisz = e.target.closest('#z-zapisz');
  if(zapisz){
    zapisz.disabled = true;
    var wynik = await zakupyPost('konfig', {
      klucz: document.getElementById('z-klucz').value,
      token: document.getElementById('z-token').value
    });
    zapisz.disabled = false;
    if(wynik.error){ alert(wynik.error); return; }
    if(wynik.test && !wynik.test.ok){ alert('Zapisane, ale Trello odpowiedzialo: ' + wynik.test.blad); }
    else if(wynik.test && wynik.test.uzytkownik){ alert('Polaczono z Trello jako ' + wynik.test.uzytkownik + '.'); }
    await wczytajZakupy();
    return;
  }

  var tablice = e.target.closest('#z-tablice');
  if(tablice){
    tablice.disabled = true;
    var lista = await zakupyPost('tablice', {});
    tablice.disabled = false;
    if(lista.error){ alert(lista.error); return; }
    var box = document.getElementById('z-tablice-lista');
    var opcje = lista.tablice.map(function(t){
      return '<option value="' + esc(t.id) + '" data-nazwa="' + esc(t.nazwa) + '">' + esc(t.nazwa) + '</option>';
    }).join('');
    box.innerHTML = '<select id="z-tablica">' + opcje + '</select> <button class="btn maly" id="z-tablica-ok" type="button">Uzyj tej tablicy</button>';
    return;
  }

  var wybierz = e.target.closest('#z-tablica-ok');
  if(wybierz){
    var sel = document.getElementById('z-tablica');
    var opt = sel.options[sel.selectedIndex];
    await zakupyPost('konfig', { tablica: sel.value, tablicaNazwa: opt.dataset.nazwa });
    await wczytajZakupy();
    return;
  }

  var sync = e.target.closest('#z-sync');
  if(sync){
    sync.disabled = true;
    document.getElementById('z-info').textContent = 'czytam Trello…';
    var w = await zakupyPost('sync', {});
    sync.disabled = false;
    if(w.error){ document.getElementById('z-info').textContent = w.error; return; }
    await wczytajZakupy();
    var info = document.getElementById('z-info');
    if(info) info.textContent = 'pobrano ' + w.pobrano + ' pozycji'
      + (w.sugestie && w.sugestie.length ? ' · ' + w.sugestie.length + ' kart z „zamowic" w nazwie' : '');
    return;
  }

  var rozwin = e.target.closest('[data-zakupy-rozwin]');
  if(rozwin){
    var kl = rozwin.dataset.zakupyRozwin;
    zakupyRozwiniete[kl] = !zakupyRozwiniete[kl];
    rysujZakupy();
    return;
  }

  var grupa = e.target.closest('[data-zakupy-grupa]');
  if(grupa){
    grupa.disabled = true;
    var odp = await zakupyPost('status', {
      klucz: grupa.dataset.klucz,
      dostawca: grupa.dataset.dostawca,
      status: grupa.dataset.zakupyGrupa
    });
    if(odp.bledyTrello && odp.bledyTrello.length){
      alert('Zapisane u nas, ale w Trello sie nie udalo: ' + odp.bledyTrello.join(' '));
    }
    await wczytajZakupy();
    return;
  }

  var kopiuj = e.target.closest('[data-zakupy-kopiuj]');
  if(kopiuj){
    var szukana = kopiuj.dataset.zakupyKopiuj;
    var g = (zakupy.grupy || []).filter(function(x){ return x.dostawca === szukana; })[0];
    if(!g) return;
    try {
      await navigator.clipboard.writeText(zakupyTekst(g));
      kopiuj.textContent = 'Skopiowane';
      setTimeout(function(){ kopiuj.textContent = 'Kopiuj listę do maila'; }, 2000);
    } catch(err){
      // Schowek bywa zablokowany (brak HTTPS, odmowa) — wtedy pokazujemy
      // tekst do recznego zaznaczenia, zamiast udawac, ze sie udalo.
      var okno = window.open('', '_blank');
      if(okno) okno.document.write('<pre>' + esc(zakupyTekst(g)) + '</pre>');
    }
    return;
  }
});

/* Przelicznik pod polem stawki ma nadazac za wpisywaniem, a nie za zapisem. */
document.addEventListener('input', function(e){
  if(e.target && e.target.id === 'stawki-szukaj'){ filtrujStawki(e.target.value); return; }
  var pole = e.target.closest ? e.target.closest('[data-stawka]') : null;
  if(!pole) return;
  var nota = pole.parentElement.querySelector('.przelicznik');
  if(!nota) return;
  var k = Number(pole.value) || 0;
  nota.textContent = '= ' + (k / 1.23).toFixed(2).replace('.', ',') + ' z\u0142 netto · '
    + ((k / 1.23) * 1.08).toFixed(2).replace('.', ',') + ' z\u0142 brutto (8%)';
});

document.addEventListener('change', function(e){
  if(e.target && e.target.id === 'z-status'){
    zakupyStatus = e.target.value;
    wczytajZakupy();
  }
});

startNawigacji();
wczytajZakupy();
wczytaj();
</script></body></html>`;
