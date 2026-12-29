import { h, liczba } from './dom.js';
import { FIRMY, firmaWgSlug, gruboscDomyslna, grubosciDekoru } from '../firms/index.js';
import {
  SLUG as WYPRZEDAZ_SLUG,
  doPokazania,
  firmaDlaPlyty,
  plytaWgDekoru,
  kluczDekoru,
  ostrzezenieOWyprzedazy,
  resztkaNaParapet,
  plytaZTekstu,
} from './wyprzedaz.js';
import { zaladowane as plytyWyprzedazy } from './wyprzedaz-dane.js';
import { pasekWyprzedazy } from './pasek-wyprzedazy.js';
import { wycen } from '../engine/wycena.js';
import { czyParapet, slowa } from '../engine/slowa.js';
import { bramkaWyceny, bramkaKontaktu } from './bramka.js';
import { zapytajKonsultanta, sprawdzMagazyn } from '../api.js';
import { wybierzWariant, wycenZMagazynu } from './wycena-naturalny.js';
import { normalizujKodPlyty, wariantZPlyty } from './plyta-kod.js';
import { zdarzenie } from '../analytics/zdarzenia.js';
import {
  odcinkiZParametrow,
  odczytajSzczegoly,
  odczytajWymiary,
  opcjeZParametrow,
  opcjeZeSzczegolow,
  przelozParametry,
  slugMaterialu,
  toParapet,
  rozdziel,
} from './parametry.js';
import {
  jestGranit,
  granitZWyprzedazy,
  notaParapetu,
  tylkoGranit,
  uzgodnijRodzaj,
  ODMOWA_NIEGRANITU,
  POPULARNE_GRANITY,
} from './parapet-materialy.js';
import {
  pomocnikPomieszczenie,
  pomocnikTypParapetu,
  pomocnikRodzaj,
  pomocnikMaterial,
  pomocnikDekor,
  pomocnikWymiary,
  pomocnikSzczegoly,
  pomocnikPlyty,
  pomocnikKamien,
  kartaWybranejPlyty,
} from './pomocnicy.js';
import { rodzajMaterialu } from '../engine/alternatywy.js';

/**
 * ROZMOWA Z KONSULTANTEM
 *
 * Podział pracy:
 *   • konsultant (Cloudflare Worker) — prowadzi rozmowę, dobiera materiał
 *     i dekor, zbiera wymiary. Nie zna cen i nie podaje kwot.
 *   • kalkulator (tutaj) — liczy wycenę tym samym silnikiem co kreator.
 *   • bramka — kwota odsłania się dopiero po zostawieniu kontaktu.
 *
 * Konsultant odpowiada zwykłym tekstem, a gdy ma komplet danych, dokłada
 * polecenie w JSON-ie: {"action":"quote","params":{…},"message":"…"}
 * albo {"action":"lead","message":"…"} — wtedy pokazujemy formularz.
 */

const TEL = '796 991 128';

// Ogólny adres magazynu — do komunikatów, gdy nie znamy jeszcze wzoru.
const LINK_MAGAZYNU = 'https://www.interstone.pl/stan-magazynowy';

// Numer telefonu stoi tuż nad powitaniem (w wizytówce) i w nagłówku strony —
// powtarzanie go trzeci raz w pierwszym zdaniu rozmowy tylko rozpraszało.
const POWITANIE =
  'Dzień dobry, jestem asystentem Dawida Ząbka — pomogę dobrać materiał ' +
  'i policzyć orientacyjny koszt blatu albo parapetu. Co wyceniamy?';

/** Nazwy kolekcji z promptu → pliki firm w aplikacji. */
/**
 * Firma dla materiału wybranego w rozmowie.
 *
 * ⚠ Kategoria „NATURA WYPRZEDAŻ" NIE JEST plikiem w `src/firms/` — powstaje
 * w locie z płyt, które Dawid ma dziś na placu (patrz app/wyprzedaz.js).
 * `firmaWgSlug` jej nie znajdzie, więc każde miejsce, które chce policzyć
 * wycenę, musi przechodzić przez tę funkcję. Inaczej rozmowa mówi „przy tym
 * materiale wycenę przygotowuje Dawid" i klient nie dostaje kwoty.
 */
function dopiszOstrzezenie(w) {
  const uwaga = ostrzezenieOWyprzedazy(w, plytyWyprzedazy());
  if (uwaga && !w.ostrzezenia.includes(uwaga)) w.ostrzezenia.push(uwaga);
  // Parapet: tańsza resztka z placu, jeśli te same parapety w niej wejdą.
  const resztka = resztkaNaParapet(w, plytyWyprzedazy());
  if (resztka && !w.ostrzezenia.includes(resztka)) w.ostrzezenia.push(resztka);
  return dopiszNoteParapetu(w);
}

/** Parapet zewnętrzny: klient ma na wycenie przeczytać, dlaczego granit. */
function dopiszNoteParapetu(w) {
  const nota = notaParapetu(w);
  if (nota && !w.ostrzezenia.includes(nota)) w.ostrzezenia = [...w.ostrzezenia, nota];
  return w;
}

function firmaMaterialu(slug, dekor) {
  if (slug === WYPRZEDAZ_SLUG) return firmaDlaPlyty(plytyWyprzedazy(), dekor);
  return firmaWgSlug(slug);
}

export function uruchomCzat(root, akcje = {}) {
  const historia = [];
  let zajety = false;

  // Na jakim etapie jest klient — po tym wiemy, co mu podsunąć pod odpowiedzią.
  const stan = {
    pomieszczenie: null,
    // Tylko przy parapecie: 'wewnetrzny' | 'zewnetrzny' (na zewnątrz sam granit).
    parapet: null,
    rodzaj: null,
    material: null,
    dekor: null,
    wymiary: false,
    szczegoly: false,
    odcinki: [],
    opcje: {},
    // Ustawiane, gdy kamień naturalny czeka na wskazanie konkretnej płyty.
    wyborPlyty: null,
    kodPlyty: null,
    nazwaKamienia: null,
    // Kod podany, zanim znaliśmy nazwę wzoru — czeka na sprawdzenie.
    kodOczekujacy: null,
    szukamPlyt: false,
    /*
     * Grubość kliknięta w kroku szczegółów (8.12.2026) — razem z materiałem
     * i dekorem, dla których ją wybrano. Po zmianie materiału przestaje
     * pasować i po prostu nie jest używana: nikt nie musi jej kasować.
     */
    gruboscWybrana: null,
  };

  /** Kliknięta grubość, o ile dotyczy tego samego materiału i dekoru. */
  const kliknietaGrubosc = (slug, dekor) => {
    const g = stan.gruboscWybrana;
    return g && g.material === slug && g.dekor === dekor ? g.grubosc : null;
  };

  /** Parapet zewnętrzny — materiał ograniczony do granitu. */
  const granit = () => tylkoGranit(stan.pomieszczenie, stan.parapet);

  /** Płyty wyprzedaży, które wolno teraz podsunąć. */
  const plytyDoWyboru = () => {
    const plyty = plytyWyprzedazy() || [];
    return granit() ? plyty.filter(granitZWyprzedazy) : plyty;
  };

  /** Czyści wybrany materiał. Wymiary i szczegóły zostają. */
  function zapomnijMaterial() {
    stan.rodzaj = null;
    stan.material = null;
    stan.dekor = null;
    stan.kodPlyty = null;
    stan.nazwaKamienia = null;
    stan.wyborPlyty = null;
  }

  /**
   * Parapet zewnętrzny: rodzaj kamienia jest przesądzony, więc o niego nie
   * pytamy. Gdy na wyprzedaży nie ma granitu, kolekcja też jest jedna.
   */
  function ustawGranit() {
    const plyta = stan.material === WYPRZEDAZ_SLUG ? plytaWgDekoru(plytyWyprzedazy(), stan.dekor) : null;
    // Klient przyszedł z konkretną granitową płytą z wyprzedaży — zostaje.
    if (plyta && granitZWyprzedazy(plyta)) return;
    zapomnijMaterial();
    stan.rodzaj = 'naturalny';
    if (!doPokazania(plytyDoWyboru()).length) {
      stan.material = 'interstone';
      stan.dekor = '(kamień naturalny)';
    }
  }

  /** Materiał nie na zewnątrz: zasada zamiast kwoty i od razu wybór granitu. */
  function odmowNiegranitu() {
    dodajWiadomosc('konsultant', ODMOWA_NIEGRANITU);
    historia.push({ rola: 'assistant', tresc: ODMOWA_NIEGRANITU });
    zapomnijMaterial();
    ustawGranit();
  }

  const rozmowa = h('div', { class: 'czat', 'aria-live': 'polite' });
  const pole = h('textarea', {
    class: 'czat-pole',
    rows: '1',
    placeholder: 'Napisz wiadomość…',
    'aria-label': 'Twoja wiadomość',
  });
  const wyslijBtn = h('button', { class: 'btn czat-wyslij', type: 'submit' }, 'Wyślij');
  const formularz = h('form', { class: 'czat-wejscie' }, pole, wyslijBtn);

  formularz.addEventListener('submit', (e) => {
    e.preventDefault();
    wyslij(pole.value);
  });
  pole.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      wyslij(pole.value);
    }
  });
  pole.addEventListener('input', () => {
    pole.style.height = 'auto';
    pole.style.height = Math.min(pole.scrollHeight, 140) + 'px';
  });

  /*
   * PASEK WYPRZEDAŻY stoi POD wizytówką Dawida (poprawka z 01.09.2026,
   * po zrzucie z telefonu). Kolejność: nagłówek → kto z Tobą rozmawia
   * i pod jaki numer dzwonić → wyprzedaż → sama rozmowa.
   *
   * Wcześniej pasek wchodził NAD wizytówkę i pierwszą rzeczą po nagłówku
   * „Policz swój blat" była promocja, a dopiero potem człowiek i telefon.
   * Odwrotnie niż powinno: najpierw kto, potem oferta.
   *
   * Nie pokazujemy go temu, kto przyszedł już z konkretną płytą ze strony
   * wyprzedaży: reklamowanie komuś czegoś, co właśnie wybrał, to hałas.
   */
  const pasek = akcje.plyta ? null : pasekWyprzedazy(plytyWyprzedazy(), {
    miejsce: 'czat',
    onKlik: pokazWyprzedaz,
  });

  root.replaceChildren(...[wizytowka(), pasek, rozmowa, formularz].filter(Boolean));
  dodajWiadomosc('konsultant', POWITANIE);
  historia.push({ rola: 'assistant', tresc: POWITANIE });

  /*
   * WEJŚCIE Z WYPRZEDAŻY — „Policz blat z tej płyty".
   *
   * Klient przyszedł ze strony wyprzedaży z konkretną płytą, więc materiał
   * i wzór są już wybrane. Zaczyna rozmowę od potwierdzenia wyboru — dalej
   * idzie normalnie: pomieszczenie, wymiary, szczegóły.
   *
   * ⚠ Do 31.08.2026 ten link prowadził do KLASYCZNEGO kreatora, czyli do
   * ścieżki awaryjnej, którą klient normalnie widzi tylko przy awarii
   * asystenta. Zlecenie Dawida: liczenie ma się odbywać w tym samym
   * miejscu, co na stronie głównej.
   */
  if (akcje.plyta) zacznijOdPlyty(akcje.plyta);

  odswiezPomocnika();

  /*
   * Klik w pasek — klient chce zobaczyć płyty, a nie przejść trzech kroków,
   * żeby do nich dotrzeć. Ustawiamy materiał na wyprzedaż i CZYŚCIMY wzór,
   * bo pasek bywa klikany też w środku rozmowy, gdy coś już było wybrane.
   * O pomieszczenie dopytamy zaraz potem — kolejność pilnuje
   * `odswiezPomocnika`.
   */
  function pokazWyprzedaz() {
    if (granit() && !doPokazania(plytyDoWyboru()).length) {
      dodajWiadomosc(
        'konsultant',
        'Na wyprzedaży nie ma teraz granitu, a parapety zewnętrzne robimy wyłącznie z niego. ' +
          'Proszę wybrać płytę granitu z magazynu.'
      );
      odswiezPomocnika();
      return;
    }
    stan.rodzaj = 'naturalny';
    stan.material = WYPRZEDAZ_SLUG;
    stan.dekor = null;
    stan.wyborPlyty = null;
    stan.kodPlyty = null;
    wyslij('Chcę zobaczyć płyty z wyprzedaży.');
  }

  function zacznijOdPlyty(plyta) {
    stan.material = WYPRZEDAZ_SLUG;
    stan.dekor = kluczDekoru(plyta);
    // Wyprzedaż to zawsze konkretna płyta, więc rodzaj mamy z góry —
    // bez tego rozmowa pytałaby o materiał, który klient już wybrał.
    stan.rodzaj = 'naturalny';

    const wiadomosc =
      `Wybrałem płytę z wyprzedaży: ${plyta.nazwa}` +
      (plyta.kodPlyty ? ` (nr ${plyta.kodPlyty})` : '') +
      `, ${liczba(plyta.plytaDlCm)} × ${liczba(plyta.plytaGlCm)} cm, ${plyta.gruboscMm} mm.`;
    dodajWiadomosc('klient', wiadomosc);
    historia.push({ rola: 'user', tresc: wiadomosc });
    zdarzenie('wyprzedaz_czat', { plyta: plyta.nazwa });
  }

  /* --------------------------------------------------------------- ruch */

  async function wyslij(tekst) {
    const tresc = String(tekst || '').trim();
    if (!tresc || zajety) return;

    rozmowa.querySelector('.pomocnik')?.remove();
    pole.value = '';
    pole.style.height = 'auto';

    dodajWiadomosc('klient', tresc);
    historia.push({ rola: 'user', tresc });
    if (historia.filter((w) => w.rola === 'user').length === 1) zdarzenie('czat_start');

    await odpowiedzKonsultanta();
  }

  async function odpowiedzKonsultanta() {
    zajety = true;
    wyslijBtn.disabled = true;
    const pisze = wskaznikPisania();
    rozmowa.append(pisze);
    przewin();

    try {
      const surowa = await zapytajKonsultanta(
        historia.map((w) => ({ role: w.rola === 'assistant' ? 'assistant' : 'user', content: w.tresc }))
      );
      pisze.remove();

      const { tekst, akcja } = rozdziel(surowa);
      if (tekst) {
        dodajWiadomosc('konsultant', tekst);
        historia.push({ rola: 'assistant', tresc: tekst });
      }

      // `await` jest tu istotne: wycena kamienia naturalnego dopytuje magazyn,
      // a bez czekania `finally` zdążyłoby podsunąć pomocnika przed bramką.
      if (akcja?.action === 'quote') await policzWycene(akcja.params);
      else if (akcja?.action === 'lead') pokazBramke(null);
    } catch (e) {
      pisze.remove();
      // Konsultant nie odpowiada — jeśli klient zdążył wszystko wyklikać,
      // liczymy sami. Nikt nie może utknąć w połowie drogi.
      if (!zapasowaWycena()) dodajBlad(e?.status);
    } finally {
      zajety = false;
      wyslijBtn.disabled = false;
      odswiezPomocnika();
      przewin();
    }
  }

  /* ------------------------------------------------------------- wycena */

  async function policzWycene(params) {
    // Pomieszczenie decyduje o płycie grzewczej i o tym, czy odbiór własny
    // jest w ogóle możliwy. Konsultant ma je podawać, ale gdy zapomni —
    // a klient przeszedł kreatorem — bierzemy je stąd, zamiast zgadywać.
    params = { ...(params || {}) };
    // Parapet klient WYKLIKAŁ — to fakt, nie domysł modelu. Gdyby konsultant
    // podał „kuchnia", doliczyłby zlew, płytę i pomiar do zwykłego parapetu.
    if (stan.pomieszczenie === 'parapet') params.pomieszczenie = 'parapet';
    else if (!params.pomieszczenie && stan.pomieszczenie) params.pomieszczenie = stan.pomieszczenie;
    else if (params.pomieszczenie && !stan.pomieszczenie) stan.pomieszczenie = params.pomieszczenie;

    /*
     * WEWNĘTRZNY CZY ZEWNĘTRZNY (29.12.2026) — od tego zależy i montaż,
     * i to, czy materiał w ogóle wchodzi w grę. Bez odpowiedzi pytamy:
     * domyślny „wewnętrzny" policzyłby konglomerat na elewację.
     */
    if (toParapet(params.pomieszczenie)) {
      stan.pomieszczenie = 'parapet';
      stan.parapet = uzgodnijRodzaj(stan.parapet, params);
      if (!stan.parapet) {
        dodajWiadomosc('konsultant', 'Jeszcze jedno: parapet ma być wewnętrzny czy zewnętrzny?');
        historia.push({ rola: 'assistant', tresc: 'Parapet ma być wewnętrzny czy zewnętrzny?' });
        return;
      }
      params.parapet = stan.parapet;
      delete params.parapet_zewnetrzny;
    }

    /*
     * ⚠ PŁYTA Z WYPRZEDAŻY WYGRYWA Z MODELEM (błąd zgłoszony 01.09.2026).
     *
     * Objaw u Dawida: asystent pisał „wycena blatu z płyty wyprzedażowej
     * Taj Mahal Light jest gotowa", a w następnym dymku „NIE ZNAM DEKORU
     * »Taj Mahal Light Konglomerat Kwarcowy«". Model podawał w `quote`
     * materiał, którego wyprzedaż nie dotyczy, albo nazwę płyty bez numeru
     * sztuki — a kalkulator szukał dokładnego klucza i odmawiał.
     *
     * Płyta w `stan` nie wzięła się z rozmowy: klient WYBRAŁ ją kliknięciem
     * (z paska, z listy albo linkiem ze strony wyprzedaży). To fakt, a nie
     * hipoteza modelu — więc ma pierwszeństwo. Model może się mylić co do
     * nazwy; kliknięcie nie.
     *
     * Gdy klient sam nie wybrał płyty, ale model wskazał wyprzedaż,
     * rozpoznajemy ją tolerancyjnie po tym, co napisał (`plytaZTekstu`).
     */
    const wybranaPlyta =
      stan.material === WYPRZEDAZ_SLUG && stan.dekor
        ? plytaWgDekoru(plytyWyprzedazy(), stan.dekor)
        : null;

    if (wybranaPlyta) {
      params.material = WYPRZEDAZ_SLUG;
      params.dekor = kluczDekoru(wybranaPlyta);
      params.grubosc = params.grubosc || String(wybranaPlyta.gruboscMm);
    } else if (slugMaterialu(params?.material) === WYPRZEDAZ_SLUG) {
      const zTekstu = plytaZTekstu(plytyWyprzedazy(), params?.dekor);
      if (zTekstu) {
        params.dekor = kluczDekoru(zTekstu);
        params.grubosc = params.grubosc || String(zTekstu.gruboscMm);
      } else {
        // Model mówi „wyprzedaż", ale nie wiemy o którą płytę chodzi.
        // Lepiej pokazać listę niż wycenić losową sztukę.
        dodajWiadomosc(
          'konsultant',
          slowa(params?.pomieszczenie || stan.pomieszczenie)(
            'Chętnie policzę blat z wyprzedaży — proszę tylko wskazać, o którą płytę chodzi.'
          )
        );
        stan.dekor = null;
        return;
      }
    }

    /*
     * Parapet zewnętrzny wyłącznie z granitu. Pilnuje tego kod, nie prompt:
     * model bywa nieprecyzyjny, a klient dostałby kwotę za parapet, którego
     * nie zrobimy. Płytę z magazynu sprawdza `wycenaZMagazynu`, bo dopiero
     * magazyn mówi, czy to granit.
     */
    if (granit()) {
      const slug = slugMaterialu(params.material);
      const zPlacu = slug === WYPRZEDAZ_SLUG ? plytaWgDekoru(plytyWyprzedazy(), params.dekor) : null;
      if (slug !== 'interstone' && !granitZWyprzedazy(zPlacu)) return odmowNiegranitu();
    }

    // Kamień naturalny: cenę i wymiar płyty bierzemy z magazynu na żywo.
    if (slugMaterialu(params?.material) === 'interstone') {
      if (await wycenaZMagazynu(params)) return;
      dodajWiadomosc(
        'konsultant',
        'Tej płyty nie widzę teraz w magazynie, więc wolę nie podawać ceny na wyrost. ' +
          `Dawid sprawdzi dostępność i wyceni osobiście — proszę o kontakt albo telefon: ${TEL}.`
      );
      pokazBramke(null);
      return;
    }

    const wybor = przelozParametry(params);
    /*
     * Kliknięcie ma pierwszeństwo przed tym, co model odczytał z rozmowy —
     * ta sama zasada co przy płycie z wyprzedaży wyżej.
     */
    const gruboscKlik = wybor && kliknietaGrubosc(wybor.slug, wybor.dane?.dekor);
    if (gruboscKlik) wybor.dane.grubosc = gruboscKlik;
    if (!wybor) {
      dodajWiadomosc(
        'konsultant',
        `Przy tym materiale wycenę przygotowuje osobiście Dawid Ząbek — proszę o telefon: ${TEL}.`
      );
      pokazBramke(null);
      return;
    }

    const firma = firmaMaterialu(wybor.slug, wybor.dane?.dekor);
    if (!firma) {
      // Marka spoza naszych cenników (Dekton, Neolith…). Kalkulator jej nie
      // policzy, ale klient ma usłyszeć konkret, a nie zobaczyć samego formularza.
      dodajWiadomosc(
        'konsultant',
        `Przy tym materiale wycenę przygotowuje osobiście Dawid Ząbek — proszę o telefon: ${TEL}.`
      );
      return pokazBramke(null);
    }

    const w = wycen(firma, wybor.dane);
    if (w.ok) dopiszOstrzezenie(w);
    if (!w.ok) {
      // Wzór po wygasłej promocji: nie ma czego doprecyzowywać, jest za to
      // konkretna sprawa dla Dawida — pokazujemy formularz kontaktowy.
      if (w.wycenaIndywidualna) {
        dodajWiadomosc('konsultant', `${w.blad} Proszę zostawić kontakt — odezwiemy się z ceną.`);
        pokazBramke(null);
        return;
      }
      dodajWiadomosc('konsultant', 'Potrzebuję jeszcze doprecyzować wymiary. ' + w.blad);
      return;
    }

    // Kwota NIE pojawia się w rozmowie — odsłania ją bramka po kontakcie.
    stan.szczegoly = true;
    rozmowa.querySelector('.pomocnik')?.remove();
    rozmowa.append(bramkaWyceny(w, { transkrypcja }));
    przewin();
  }

  /**
   * Wstępna wycena kamienia naturalnego.
   *
   * Konsultant podaje wyłącznie NAZWĘ kamienia — cenę m² i wymiar płyty
   * pobieramy sami z magazynu. Gdyby liczby przepisywał model, wystarczyłaby
   * jedna pomyłka w cyfrze, żeby klient dostał mailem złą kwotę.
   *
   * Zwraca true, gdy udało się policzyć i pokazać bramkę.
   */
  async function wycenaZMagazynu(params) {
    const nazwa = String(params?.kamien || params?.dekor || '').trim();
    const odcinki = odcinkiZParametrow(params);
    if (!nazwa || !odcinki.length) return false;

    /*
     * Kamień naturalny liczymy WYŁĄCZNIE ze wskazanej płyty (decyzja Dawida,
     * 17.08.2026). Każdy blok ma własną cenę i wymiar, więc „wstępna" wycena
     * z metra systematycznie zaniżała kwotę. Bez kodu pokazujemy klientowi
     * listę płyt do wyboru zamiast liczyć cokolwiek.
     */
    const kod = normalizujKodPlyty(params?.kod_plyty || stan.kodPlyty);
    const odp = await sprawdzMagazyn(nazwa, kod || undefined);
    if (!odp.ok) return false;

    if (granit()) {
      if (odp.plyta && !jestGranit(odp.plyta)) {
        odmowNiegranitu();
        return true;
      }
      if (!kod) {
        odp.plyty = (odp.plyty || []).filter(jestGranit);
        if (!odp.plyty.length) {
          odmowNiegranitu();
          return true;
        }
      }
    }

    if (!kod || !odp.plyta) {
      pokazWyborPlyty(nazwa, odp, params, kod);
      return true;
    }

    stan.kodPlyty = kod;
    stan.wyborPlyty = null;
    // Klient podał kod w rozmowie — pokazujemy, którą płytę tak naprawdę
    // wskazał, zanim zobaczy kwotę.
    rozmowa.append(kartaWybranejPlyty(odp.plyta, kod));
    // `/magazyn` oddaje surową płytę (formatCm) — wycena pracuje na wariancie
    // z `plytaCm`, gdzie dłuższy bok stoi pierwszy.
    const wariant = wariantZPlyty(odp.plyta);
    if (!wariant) return false;

    const w = wycenZMagazynu(wariant, {
      odcinki,
      opcje: opcjeZParametrow(params),
      grubosc: params.grubosc,
    });
    if (!w.ok) return false;
    dopiszNoteParapetu(w);

    stan.szczegoly = true;
    rozmowa.querySelector('.pomocnik')?.remove();
    rozmowa.append(bramkaWyceny(w, { transkrypcja }));
    zdarzenie('wycena_naturalny', { kamien: wariant.nazwa, kod });
    przewin();
    return true;
  }

  /**
   * Wybór płyty: lista konkretnych bloków z magazynu albo pole na kod.
   * Pokazujemy ją zamiast wyceny — świadomie, bo bez płyty nie ma ceny.
   */
  function pokazWyborPlyty(nazwa, odp, params, kod) {
    dodajWiadomosc('konsultant', komunikatKodu(odp.powodKodu, kod, odp));
    // Wybór płyty trzymamy w STANIE, a nie doklejamy do rozmowy: `finally`
    // w odpowiedzKonsultanta i tak odświeża pomocnika, więc doklejony element
    // zniknąłby ułamek sekundy po dodaniu.
    stan.wyborPlyty = { nazwa, plyty: odp.plyty };
  }

  /**
   * Krok kreatora: klient podał nazwę kamienia — odpytujemy magazyn
   * i pokazujemy konkretne płyty do wskazania.
   *
   * To jedyna droga do wyceny kamienia naturalnego, więc musi działać także
   * wtedy, gdy konsultant milczy albo prowadzi rozmowę własnym torem.
   */
  async function szukajPlyt(nazwa) {
    if (!nazwa) {
      // „Nie wiem jeszcze" — oddajemy pałeczkę konsultantowi.
      wyslij('Nie wiem jeszcze, jaki kamień naturalny — proszę o pomoc w doborze.');
      return;
    }

    stan.szukamPlyt = true;
    rozmowa.querySelector('.pomocnik')?.remove();
    dodajWiadomosc('klient', `Interesuje mnie ${nazwa}.`);
    historia.push({ rola: 'user', tresc: `Interesuje mnie ${nazwa}.` });
    const pisze = wskaznikPisania();
    rozmowa.append(pisze);
    przewin();

    let odp = { ok: false, plyty: [] };
    try {
      odp = await sprawdzMagazyn(nazwa);
    } catch {
      /* obsłużone niżej — brak płyt zachowuje się tak samo jak awaria */
    }
    pisze.remove();
    stan.szukamPlyt = false;

    const zKodem = (odp.plyty || []).filter(
      (p) => p.kod && p.dostepneM2 > 0 && p.cenaBruttoM2 > 0 && p.formatCm
    );
    /*
     * Pod jedną nazwą (np. „Calacatta") magazyn ma i naturalny marmur,
     * i spiek Laminam, i konglomerat InterQ. Klient jest tu, bo wybrał
     * KAMIEŃ NATURALNY, więc pokazujemy tylko jego — inaczej wskazałby
     * spiek i dostał wycenę materiału, o który nie prosił.
     */
    const naturalne = zKodem.filter((p) => /kamie/i.test(String(p.rodzaj || '')));
    // Na parapet zewnętrzny zostaje sam granit — bez zapasowego „pokaż inne".
    const dostepne = granit() ? zKodem.filter(jestGranit) : naturalne.length ? naturalne : zKodem;

    if (granit() && !dostepne.length) {
      const brak =
        `Pod nazwą „${nazwa}" nie widzę teraz wolnych płyt granitu, a parapety zewnętrzne robimy wyłącznie z niego. ` +
        `Proszę spróbować innej nazwy, np. ${POPULARNE_GRANITY.slice(0, 3).join(', ')}, albo zadzwonić: ${TEL}.`;
      dodajWiadomosc('konsultant', brak);
      historia.push({ rola: 'assistant', tresc: brak });
      odswiezPomocnika();
      przewin();
      return;
    }

    if (!dostepne.length) {
      dodajWiadomosc(
        'konsultant',
        `Nie widzę teraz wolnych płyt pod nazwą „${nazwa}". Proszę spróbować samą nazwą własną wzoru ` +
          `albo napisać, jaki efekt ma dać ${slowa(stan.pomieszczenie)('blat')} — dobierzemy kamień. Można też zadzwonić: ${TEL}.`
      );
      historia.push({ rola: 'assistant', tresc: `Brak wolnych płyt „${nazwa}".` });
      odswiezPomocnika();
      przewin();
      return;
    }

    // Klient podał wcześniej kod bez nazwy — teraz mamy czego szukać.
    if (stan.kodOczekujacy) {
      const kod = stan.kodOczekujacy;
      const trafiona = dostepne.find((p) => normalizujKodPlyty(p.kod) === kod);
      stan.kodOczekujacy = null;
      if (trafiona) {
        stan.nazwaKamienia = nazwa;
        stan.dekor = nazwa;
        stan.kodPlyty = kod;
        rozmowa.append(kartaWybranejPlyty(trafiona, kod));
        wyslij(`Wybieram płytę ${kod} — ${nazwa}.`);
        return;
      }
      dodajWiadomosc(
        'konsultant',
        `Kodu ${kod} nie ma wśród wolnych płyt tego wzoru — mógł zostać sprzedany. ` +
          'Proszę wybrać inną płytę z listy poniżej.'
      );
    }

    // Lista w pomocniku jest ucięta — mówimy o tylu płytach, ile realnie widać,
    // żeby liczba w zdaniu zgadzała się z tym, co klient ma przed oczami.
    const POKAZUJEMY = 24;
    const widocznych = Math.min(dostepne.length, POKAZUJEMY);
    dodajWiadomosc(
      'konsultant',
      (widocznych === 1
        ? 'Mam jedną taką płytę w magazynie.'
        : `Mam ${dostepne.length} płyt tego wzoru` +
          (dostepne.length > POKAZUJEMY ? `, pokazuję ${POKAZUJEMY} największych.` : ' w magazynie.')) +
        ' Każdy blok ma własną cenę i wymiar, więc proszę wskazać konkretną płytę — z niej policzę wycenę.'
    );
    historia.push({ rola: 'assistant', tresc: `Pokazuję dostępne płyty „${nazwa}" do wyboru.` });
    stan.nazwaKamienia = nazwa;
    stan.wyborPlyty = { nazwa, plyty: dostepne };
    odswiezPomocnika();
    przewin();
  }

  /**
   * Klient przepisał kod ze strony magazynu, zanim podał nazwę kamienia.
   *
   * Kodu nie da się sprawdzić samego z siebie — wyszukiwarka Interstone go
   * nie zna. Ale kod niesie numer bloku (STON000596), a magazyn wyszukuje
   * po nazwie, więc pytamy klienta o nazwę tylko wtedy, gdy naprawdę musimy:
   * najpierw próbujemy z nazwą, którą już znamy z rozmowy.
   */
  async function podajKodRecznie(kod) {
    /*
     * Kod wystarcza — magazyn indeksuje matnr, więc szukamy po samym kodzie
     * i nie musimy pytać klienta o nazwę wzoru. (Przez chwilę było odwrotnie:
     * wydawało się, że wyszukiwarka kodów nie zna, ale to nasz własny filtr
     * trafień kasował wynik, bo porównywał frazę tylko z nazwą kamienia.)
     */
    stan.szukamPlyt = true;
    rozmowa.querySelector('.pomocnik')?.remove();
    dodajWiadomosc('klient', `Wybieram płytę o kodzie ${kod}.`);
    const pisze = wskaznikPisania();
    rozmowa.append(pisze);
    przewin();

    let odp = { ok: false };
    try {
      odp = await sprawdzMagazyn(kod, kod);
    } catch {
      /* obsłużone niżej */
    }
    pisze.remove();
    stan.szukamPlyt = false;

    if (!odp.ok || !odp.plyta) {
      historia.push({ rola: 'user', tresc: `Wybieram płytę o kodzie ${kod}.` });
      dodajWiadomosc('konsultant', komunikatKodu(odp.powodKodu, kod, odp));
      historia.push({ rola: 'assistant', tresc: komunikatKodu(odp.powodKodu, kod, odp) });
      odswiezPomocnika();
      przewin();
      return;
    }

    // Kod marmuru albo kwarcytu na parapet zewnętrzny: zasada, nie wycena.
    if (granit() && !jestGranit(odp.plyta)) {
      historia.push({ rola: 'user', tresc: `Wybieram płytę o kodzie ${kod}.` });
      odmowNiegranitu();
      odswiezPomocnika();
      przewin();
      return;
    }

    // Wejściem mógł być sam numer albo adres — właściwy kod znamy dopiero
    // z odpowiedzi magazynu.
    const kodPlyty = odp.kod || kod;
    stan.kodPlyty = kodPlyty;
    stan.nazwaKamienia = odp.plyta.nazwa || stan.nazwaKamienia;
    if (odp.plyta.nazwa) stan.dekor = odp.plyta.nazwa;
    stan.wyborPlyty = null;
    rozmowa.append(kartaWybranejPlyty(odp.plyta, kodPlyty));
    przewin();

    /*
     * Dane płyty wkładamy do wiadomości KLIENTA, a nie jako osobną turę
     * asystenta — rozmowa musi kończyć się turą użytkownika, inaczej
     * zapytanie do modelu jest odrzucane i klient widzi „brak połączenia".
     * Dzięki temu konsultant zna nazwę i cenę i nie szuka płyty po raz drugi.
     */
    historia.push({
      rola: 'user',
      tresc:
        `Wybieram płytę ${kodPlyty} — ${odp.plyta.nazwa || 'kamień naturalny'}` +
        (odp.plyta.cenaBruttoM2 ? `, ${odp.plyta.cenaBruttoM2} zł/m² brutto` : '') +
        (odp.plyta.dostepneM2 ? `, wolne ${odp.plyta.dostepneM2} m²` : '') +
        '. Płyta jest dostępna, sprawdziłem ją w magazynie — nie sprawdzaj ponownie.',
    });

    await odpowiedzKonsultanta();
  }

  /**
   * Co powiedzieć, gdy kod nie doprowadził do płyty.
   *
   * Każdy powód to inna rada dla klienta — i do każdego dokładamy adres
   * magazynu, żeby miał gdzie kliknąć, zamiast utknąć na komunikacie.
   */
  function komunikatKodu(powod, kod, odp) {
    const gdzie = ' Płyty obejrzy Pan/Pani w magazynie: ' + (odp?.link || LINK_MAGAZYNU) + '.';

    if (powod === 'zly-format')
      return (
        `„${kod}" nie wygląda na kod płyty. Kod stoi przy zdjęciu i ma postać ` +
        'STON000334-84224 — można też wkleić sam numer z końca albo adres zdjęcia.' + gdzie
      );
    if (powod === 'niejednoznaczny')
      return (
        'Ten numer pasuje do kilku płyt: ' + (odp?.kody || []).join(', ') +
        '. Proszę podać pełny kod, żebym wiedział, o którą chodzi.'
      );
    if (powod === 'niedostepna')
      return (
        `Płyta ${kod}${odp?.plyta?.nazwa ? ` (${odp.plyta.nazwa})` : ''} jest już w całości ` +
        'zarezerwowana — nie zostało z niej wolnych metrów. Proszę wybrać inną.' + gdzie
      );
    if (powod === 'brak-ceny')
      return (
        `Przy płycie ${kod} magazyn nie podaje ceny. Proszę wybrać inną albo zadzwonić: ${TEL} — ` +
        'potwierdzimy cenę u dostawcy.'
      );
    if (powod === 'brak-wymiaru')
      return (
        `Przy płycie ${kod} magazyn nie podaje wymiaru, więc nie policzę rozkroju. ` +
        `Proszę wybrać inną albo zadzwonić: ${TEL}.`
      );
    if (powod === 'magazyn-niedostepny')
      return (
        'Nie mogę teraz połączyć się z magazynem, więc wolę nie podawać ceny na wyrost. ' +
        `Proszę spróbować za chwilę albo zadzwonić: ${TEL}.`
      );
    // 'nie-znaleziono' i wszystko, czego nie przewidzieliśmy
    return (
      `Nie znajduję płyty o kodzie ${kod}. Proszę sprawdzić zapis — kod stoi przy zdjęciu płyty ` +
      'i wygląda tak: STON000334-84224.' + gdzie
    );
  }

  function pokazBramke(w) {
    rozmowa.append(w ? bramkaWyceny(w, { transkrypcja }) : bramkaKontaktu({ transkrypcja, pomieszczenie: stan.pomieszczenie }));
    przewin();
  }

  /**
   * Wycena bez udziału konsultanta — z tego, co klient wyklikał.
   * Uruchamia się tylko wtedy, gdy rozmowa jest niedostępna.
   */
  function zapasowaWycena() {
    if (!stan.material || !stan.dekor || !stan.odcinki.length) return false;
    if (rozmowa.querySelector('.bramka')) return true;

    // O zlew, indukcję i liczbę otworów pytamy ZAWSZE — także wtedy, gdy
    // konsultant milczy i liczymy sami. Zwracamy true, żeby nie pokazywać
    // komunikatu o błędzie: zaraz pojawi się pytanie o szczegóły.
    if (!stan.szczegoly) return true;

    const firma = firmaMaterialu(stan.material, stan.dekor);
    if (!firma || firma.trybCeny === 'reczna') return false;
    if (granit() && !granitZWyprzedazy(plytaWgDekoru(plytyWyprzedazy(), stan.dekor))) return false;

    const w = wycen(firma, {
      dekor: stan.dekor,
      grubosc: kliknietaGrubosc(stan.material, stan.dekor) || gruboscDomyslna(firma, stan.dekor),
      odcinki: stan.odcinki,
      opcje: opcjeZeSzczegolow(
        { ...stan.opcje, ...(stan.parapet ? { zewnetrzny: stan.parapet === 'zewnetrzny' } : {}) },
        stan.pomieszczenie
      ),
    });
    if (!w.ok) return false;
    dopiszOstrzezenie(w);

    dodajWiadomosc(
      'konsultant',
      'Wycena jest gotowa. Proszę podać dane poniżej — od razu ją pokażę i wyślę na e-mail.'
    );
    stan.szczegoly = true;
    rozmowa.querySelector('.pomocnik')?.remove();
    rozmowa.append(bramkaWyceny(w, { transkrypcja }));
    zdarzenie('wycena_lokalna');
    przewin();
    return true;
  }

  function transkrypcja() {
    return historia
      .map((w) => (w.rola === 'assistant' ? 'Konsultant: ' : 'Klient: ') + w.tresc)
      .join('\n\n');
  }

  /* --------------------------------------------------- kreator w rozmowie */

  /**
   * Podsuwa dokładnie jeden element: ten, którego teraz brakuje.
   * Dzięki temu klient klika zamiast pisać i szybciej dochodzi do wyceny.
   */
  function odswiezPomocnika() {
    // Nagłówek nad rozmową stoi klientowi przed oczami przez całą wycenę.
    const naglowek = document.getElementById('kreator-tytul');
    if (naglowek) naglowek.textContent = czyParapet(stan.pomieszczenie) ? 'Policz swój parapet' : 'Policz swój blat';
    // Pasek wyprzedaży też; oryginał trzymamy, bo klient może cofnąć wybór.
    const nota = pasek?.querySelector('.pw-nota');
    if (nota) {
      nota.dataset.tekst ||= nota.textContent;
      nota.textContent = slowa(stan.pomieszczenie)(nota.dataset.tekst);
    }
    rozmowa.querySelector('.pomocnik')?.remove();
    if (zajety) return;
    // Gdy klient jest już przy formularzu, nic więcej mu nie podsuwamy.
    if (rozmowa.querySelector('.bramka')) return;

    let el = null;
    // Trwa odpytywanie magazynu — nie podsuwamy w tym czasie innego kroku.
    if (stan.szukamPlyt) return;
    // Kamień naturalny czeka na wskazanie płyty — nic innego nie ma wtedy sensu.
    if (stan.wyborPlyty)
      el = pomocnikPlyty(stan.wyborPlyty.plyty, stan.wyborPlyty.nazwa, (wybrany, plyta) => {
        const nazwa = stan.wyborPlyty?.nazwa || stan.nazwaKamienia || '';
        // Potwierdzenie ze zdjęciem zostaje w rozmowie — pomocnik zaraz zniknie.
        if (plyta) rozmowa.append(kartaWybranejPlyty(plyta, wybrany));
        stan.kodPlyty = wybrany;
        stan.nazwaKamienia = nazwa || stan.nazwaKamienia;
        // Dekor przy kamieniu naturalnym to nazwa kamienia — bez tego kreator
        // utknąłby na kroku wzoru, którego dla naturalnego nie ma.
        if (nazwa) stan.dekor = nazwa;
        stan.wyborPlyty = null;
        // Wiadomość niesie nazwę I kod, żeby konsultant miał komplet
        // do `kamien` oraz `kod_plyty` — bez tego dopytywałby o wzór.
        wyslij(
          nazwa
            ? `Wybieram płytę ${wybrany} — ${nazwa}.`
            : `Wybieram płytę ${wybrany}.`
        );
      });
    /*
     * Klient kliknął w pasek wyprzedaży — najpierw pokazujemy PŁYTY,
     * dopiero potem pytamy o pomieszczenie. Inaczej klik w „Zobacz płyty"
     * kończył się pytaniem „kuchnia czy łazienka?", a płyt jak nie było,
     * tak nie ma. Zwykłą ścieżką (pomieszczenie → rodzaj → materiał)
     * ten warunek nie rusza, bo pomieszczenie jest wtedy dawno ustawione.
     */
    else if (stan.material === WYPRZEDAZ_SLUG && !stan.dekor && doPokazania(plytyDoWyboru()).length)
      el = pomocnikDekor(WYPRZEDAZ_SLUG, wybrano, plytyDoWyboru());
    else if (!stan.pomieszczenie) el = pomocnikPomieszczenie(wybrano);
    else if (toParapet(stan.pomieszczenie) && !stan.parapet) el = pomocnikTypParapetu(wybrano);
    else if (!stan.rodzaj) el = pomocnikRodzaj(wybrano, stan.pomieszczenie);
    else if (!stan.material)
      el = pomocnikMaterial(wybrano, stan.rodzaj, { granit: granit(), plyty: plytyDoWyboru(), pomieszczenie: stan.pomieszczenie });
    // Kamień naturalny nie ma listy wzorów — zamiast niej pytamy o nazwę
    // kamienia i pokazujemy konkretne płyty z magazynu.
    else if (stan.material === 'interstone' && !stan.kodPlyty)
      el = pomocnikKamien(szukajPlyt, podajKodRecznie, wybrano, granit());
    else if (!stan.dekor) el = pomocnikDekor(stan.material, wybrano);
    else if (!stan.wymiary) el = pomocnikWymiary(wybrano, stan.pomieszczenie);
    else if (!stan.szczegoly) el = pomocnikSzczegoly(wybrano, stan.pomieszczenie, gruboscDoWyboru(), stan.parapet);

    if (el) {
      rozmowa.append(el);
      przewin();
    }
  }

  /**
   * Grubości do pokazania jako przyciski. Pusta lista (jedna grubość,
   * wyprzedaż, kamień naturalny, cena ręczna) = krok wygląda jak dotąd.
   */
  function gruboscDoWyboru() {
    const firma = stan.material && stan.dekor ? firmaMaterialu(stan.material, stan.dekor) : null;
    if (!firma || firma.trybCeny === 'reczna' || !firma.dekory?.[stan.dekor]) return {};
    const grubosci = grubosciDekoru(firma, stan.dekor);
    if (grubosci.length < 2) return {};
    return { grubosci, domyslna: gruboscDomyslna(firma, stan.dekor), opisy: firma.opisGrubosci || {}, rodzaj: rodzajMaterialu(firma) };
  }

  /** Kliknięcie w pomocniku = wysłana wiadomość + przejście do kolejnego kroku. */
  function wybrano(wartosc, wiadomosc, dodatki = {}) {
    /*
     * Powrót do pierwszego pytania stoi PRZED `startsWith('pomieszczenie:')`.
     * Do 29.12.2026 stał niżej i nigdy się nie wykonał: „wstecz" zapisywało
     * się jako nazwa pomieszczenia i przycisk nie cofał.
     */
    if (wartosc === 'pomieszczenie:wstecz') {
      if (granit()) zapomnijMaterial(); // granit był przymusem, nie wyborem klienta
      stan.pomieszczenie = null;
      stan.parapet = null;
      wyslij(wiadomosc);
      return;
    }

    if (wartosc === 'parapet:wstecz') {
      if (granit()) zapomnijMaterial();
      stan.parapet = null;
      wyslij(wiadomosc);
      return;
    }

    // Krok „wewnętrzny czy zewnętrzny" — na zewnątrz zostaje sam granit.
    if (typeof wartosc === 'string' && wartosc.startsWith('parapet:')) {
      stan.parapet = wartosc.slice(8);
      zdarzenie('wybor_parapetu', { parapet: stan.parapet });
      if (granit()) ustawGranit();
      wyslij(wiadomosc);
      return;
    }

    // Krok „kuchnia czy łazienka" — od tego zależy zestaw dalszych pytań.
    if (typeof wartosc === 'string' && wartosc.startsWith('pomieszczenie:')) {
      stan.pomieszczenie = wartosc.slice(14);
      zdarzenie('wybor_pomieszczenia', { pomieszczenie: stan.pomieszczenie });
      wyslij(wiadomosc);
      return;
    }

    // Krok „rodzaj kamienia" — najpierw grupa, potem dopiero nazwy kolekcji.
    if (typeof wartosc === 'string' && wartosc.startsWith('rodzaj:')) {
      const rodzaj = wartosc.slice(7);
      if (rodzaj === 'wstecz') {
        stan.rodzaj = null;
        stan.material = null;
      } else {
        stan.rodzaj = rodzaj;
        zdarzenie('wybor_rodzaju', { rodzaj });
        /*
         * Jest tylko jedna kolekcja w tej grupie? Nie każemy klikać drugi raz.
         *
         * ⚠ ALE: przy kamieniu naturalnym kolekcja jest jedna (Interstone),
         * więc ten skrót przeskakiwał WYBÓR MATERIAŁU — a razem z nim
         * kategorię wyprzedaży, która też jest kamieniem. Klient szedł
         * prosto do wyszukiwarki płyt z magazynu i o wyprzedaży się nie
         * dowiadywał. Skrót ma sens tylko wtedy, gdy naprawdę nie ma z czego
         * wybierać.
         */
        const wGrupie = FIRMY.filter((f) => rodzajMaterialu(f) === rodzaj);
        // Od 01.09.2026 kafelek wyprzedaży pokazuje się przy KAŻDYM rodzaju,
        // więc skrót musi go omijać niezależnie od wybranej grupy.
        const jestWyprzedaz = doPokazania(plytyWyprzedazy()).length > 0;
        if (wGrupie.length === 1 && !jestWyprzedaz) {
          stan.material = wGrupie[0].slug;
          zdarzenie('wybor_materialu', { material: stan.material });
          if (stan.material === 'interstone') stan.dekor = '(kamień naturalny)';
        }
      }
      wyslij(wiadomosc);
      return;
    }

    /*
     * NAWIGACJA WSTECZ W DRZEWKU MATERIAŁU (zlecenie Dawida, 26.10.2026):
     * cofnięcie o poziom bez zaczynania wyceny od nowa. Kasujemy WYŁĄCZNIE
     * to, co unieważnia cofnięcie — wymiary, odcinki i szczegóły zostają,
     * więc po ponownym wyborze dekoru rozmowa idzie od razu dalej.
     */
    if (wartosc === 'material:wstecz') {
      stan.material = null;
      stan.dekor = null;
      // Kamień naturalny: wskazana płyta i jej nazwa idą w parze z kolekcją.
      stan.kodPlyty = null;
      stan.nazwaKamienia = null;
      stan.wyborPlyty = null;
      wyslij(wiadomosc);
      return;
    }

    if (!stan.material && wartosc) {
      stan.material = wartosc;
      zdarzenie('wybor_materialu', { material: wartosc });
      // Kamień naturalny nie ma listy dekorów — od razu idziemy dalej.
      if (wartosc === 'interstone') stan.dekor = '(kamień naturalny)';
    } else if (stan.material && !stan.dekor) {
      stan.dekor = wartosc || '(do doradzenia)';
    } else if (!stan.wymiary && wartosc === 'wymiary') {
      stan.wymiary = true;
      stan.odcinki = odczytajWymiary(wiadomosc);
    } else if (wartosc === 'szczegoly') {
      stan.szczegoly = true;
      stan.opcje = odczytajSzczegoly(wiadomosc);
      stan.gruboscWybrana = dodatki?.grubosc
        ? { material: stan.material, dekor: stan.dekor, grubosc: String(dodatki.grubosc) }
        : null;
    }
    wyslij(wiadomosc);
  }

  /* -------------------------------------------------------------- widok */

  function dodajWiadomosc(kto, tresc) {
    const konsultant = kto !== 'klient';
    rozmowa.append(
      h(
        'div',
        { class: 'wiad ' + (konsultant ? 'wiad-konsultant' : 'wiad-klient') },
        h(
          'div',
          { class: 'wiad-kto' },
          konsultant
            ? [
                h('img', {
                  class: 'wiad-awatar',
                  src: '/dawid-awatar-maly.webp',
                  width: '40',
                  height: '40',
                  alt: '',
                  loading: 'lazy',
                }),
                h('span', {}, 'Asystent Dawida'),
              ]
            : 'Ty'
        ),
        h('div', { class: 'wiad-tresc' }, akapity(tresc))
      )
    );
    przewin();
  }

  /**
   * Wizytówka nad rozmową.
   *
   * Dawid jest twarzą tej strony i to jego zakład stoi za każdą wyceną —
   * dlatego zdjęcie, imię i nazwisko. Jednocześnie mówimy wprost, że pisze
   * asystent, a nie człowiek: tego wymaga uczciwość wobec klienta
   * (i przepisy o przejrzystości systemów AI). Jedno drugiego nie wyklucza.
   */
  function wizytowka() {
    return h(
      'div',
      { class: 'wizytowka' },
      h('img', {
        class: 'wiz-foto',
        src: '/dawid-awatar.webp',
        width: '96',
        height: '96',
        alt: 'Dawid Ząbek — właściciel Kamieniarstwa 24h',
        fetchpriority: 'high',
      }),
      h(
        'div',
        { class: 'wiz-tekst' },
        h(
          'div',
          { class: 'wiz-imie' },
          'Dawid Ząbek',
          h('span', { class: 'wiz-tag' }, h('i', { 'aria-hidden': 'true' }), 'asystent online')
        ),
        // Informacja, że pisze asystent, a nie człowiek, ZOSTAJE — to wymóg
        // uczciwości wobec klienta. Skrócona do jednej linijki razem z rolą.
        h(
          'div',
          { class: 'wiz-rola' },
          'Piszesz z moim asystentem — czytam każde zgłoszenie. ',
          h('a', { href: '/o-mnie' }, 'Poznaj mnie →')
        )
      ),
      h(
        'a',
        { class: 'wiz-tel', href: 'tel:+48796991128', 'data-miejsce': 'wizytowka' },
        '☎ ' + TEL
      )
    );
  }

  function dodajBlad(status) {
    const tekst =
      status === 429
        ? 'Za dużo wiadomości naraz — proszę chwilę odczekać. Szybciej będzie telefonicznie: '
        : 'Nie mam teraz połączenia z konsultantem. Wycenę policzy kreator, a najszybciej pomożemy telefonicznie: ';
    rozmowa.append(
      h(
        'div',
        { class: 'wiad wiad-konsultant' },
        // Ta sama etykieta, co przy zwykłych wiadomościach — klient rozmawia
        // z jedną postacią, a nie z „Konsultantem" raz i „Asystentem" potem.
        h('div', { class: 'wiad-kto' }, 'Asystent Dawida'),
        h(
          'div',
          { class: 'wiad-tresc czat-blad' },
          tekst,
          h('a', { href: 'tel:+48796991128', 'data-miejsce': 'czat-blad' }, TEL),
          akcje.pokazKreator
            ? h(
                'div',
                { style: 'margin-top:12px' },
                h('button', { class: 'btn', type: 'button', onclick: () => akcje.pokazKreator() }, 'Policz kreatorem →')
              )
            : null
        )
      )
    );
    przewin();
  }

  function wskaznikPisania() {
    return h(
      'div',
      { class: 'wiad wiad-konsultant' },
      // Jak wyżej: wskaźnik pisania podpisujemy tak samo, jak wiadomości.
      h('div', { class: 'wiad-kto' }, 'Asystent Dawida'),
      h('div', { class: 'wiad-tresc' }, h('span', { class: 'pisze' }, h('i'), h('i'), h('i')))
    );
  }

  function przewin() {
    requestAnimationFrame(() => rozmowa.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }
}

/* ------------------------------------------------------------ tłumaczenia */


function akapity(tekst) {
  return String(tekst)
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => h('p', {}, ...linkuj(l)));
}

function linkuj(linia) {
  const czesci = [];
  const wzor = /https?:\/\/[^\s<>"')]+/g;
  let ostatni = 0;
  let m;
  while ((m = wzor.exec(linia)) !== null) {
    if (m.index > ostatni) czesci.push(...pogrubienia(linia.slice(ostatni, m.index)));
    czesci.push(h('a', { href: m[0], target: '_blank', rel: 'noopener nofollow' }, m[0]));
    ostatni = m.index + m[0].length;
  }
  if (ostatni < linia.length) czesci.push(...pogrubienia(linia.slice(ostatni)));
  return czesci;
}

/* Model potrafi odpowiedzieć z markdownowym **pogrubieniem** (np. listą
   kolekcji), a klient widział surowe gwiazdki w rozmowie. Zamieniamy je na
   <strong> tylko w tekście POZA linkami — URL z gwiazdkami zostawiamy
   w spokoju, bo linkuj() tnie linię wcześniej. Czysta prezentacja: treść
   wiadomości i przebieg rozmowy bez zmian. */
function pogrubienia(fragment) {
  const czesci = [];
  const wzor = /\*\*([^*\n]+)\*\*/g;
  let ostatni = 0;
  let m;
  while ((m = wzor.exec(fragment)) !== null) {
    if (m.index > ostatni) czesci.push(fragment.slice(ostatni, m.index));
    czesci.push(h('strong', {}, m[1]));
    ostatni = m.index + m[0].length;
  }
  if (ostatni < fragment.length) czesci.push(fragment.slice(ostatni));
  return czesci;
}
