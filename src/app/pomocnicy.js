import { poprzednieWymiary, zapomnijWymiary, opisWymiarow } from './pamiec-wymiarow.js';
import { h, uprosc } from './dom.js';
import { postep } from './kroki-postep.js';
import { FIRMY, firmaWgSlug, grubosciDekoru } from '../firms/index.js';
import { rodzajMaterialu } from '../engine/alternatywy.js';
import {
  SLUG as WYPRZEDAZ_SLUG,
  NAZWA as WYPRZEDAZ_NAZWA,
  doPokazania,
  filtruj,
  kluczDekoru,
  formaPlyty,
  hasloWyprzedazy,
} from './wyprzedaz.js';
import { zaladowane as plytyWyprzedazy } from './wyprzedaz-dane.js';
import { filtryWyprzedazy, przywrocFokus } from './wyprzedaz-filtry.js';
import { kartaPlyty } from './wyprzedaz-karta.js';
import { normalizujKodPlyty, doWyszukania } from './plyta-kod.js';
import { RODZAJE_KAMIENIA, linkRodzaju } from './magazyn-linki.js';
import { MAKS_ETYKIETA, PODPOWIEDZI_ETYKIET, PODPOWIEDZI_PARAPETU, czystaEtykieta } from './etykiety-odcinkow.js';
import { czyParapet, slowa } from '../engine/slowa.js';
import { podlaczPodglad, elementyWzoru } from './podglad-wzoru.js';
import { grupujPoKolorze } from './kolory-dekorow.js';
import { sztuki, MAKS_SZTUK } from '../engine/pakowanie.js';
import { ZASADA_PARAPETU, TYLKO_GRANIT, POPULARNE_GRANITY, opisGrubosciParapetu } from './parapet-materialy.js';

/**
 * POMOCNICY — kreator wtopiony w rozmowę.
 *
 * Klient nie musi nic wymyślać ani wypisywać: pod wiadomością konsultanta
 * pojawia się dokładnie ten jeden element, którego teraz potrzeba —
 * karty materiałów, lista dekorów albo pola na wymiary. Kliknięcie wysyła
 * gotową odpowiedź, tak jakby klient ją napisał.
 *
 * Pisać nadal można normalnie — to skrót, nie przymus.
 *
 * ⚠ Żadnych cen: kwota pojawia się dopiero po zostawieniu kontaktu.
 */

/**
 * Rodzaje kamienia w kolejności, w jakiej pokazujemy je klientowi.
 * Opisy są po ludzku — klient rzadko wie, czym spiek różni się od konglomeratu.
 */
const RODZAJE = [
  {
    id: 'konglomerat',
    nazwa: 'Konglomerat kwarcowy',
    krotki: 'Najczęstszy wybór na blat kuchenny.',
    opis: 'Równy, powtarzalny wzór, nie chłonie plam. Nie stawiamy na nim gorących garnków.',
  },
  {
    id: 'spiek',
    nazwa: 'Spiek / gres wielkoformatowy',
    krotki: 'Wytrzyma gorący garnek prosto z palnika.',
    opis: 'Najbardziej odporny na temperaturę i zarysowania. Cieńszy, w dużych płytach.',
  },
  {
    id: 'naturalny',
    nazwa: 'Kamień naturalny',
    krotki: 'Granit, marmur, kwarcyt.',
    opis: 'Każda płyta inna — wzór robi natura. Wycena po obejrzeniu konkretnego bloku.',
  },
];

/*
 * Te same kamienie opisane pod parapet (29.12.2026): garnki i kuchnia nic
 * nie mówią komuś, kto wycenia parapety. Kamień naturalny zostaje bez zmian.
 */
const RODZAJE_PARAPETU = {
  konglomerat: {
    krotki: 'Równy, powtarzalny wzór na każdym parapecie.',
    opis: 'Nie chłonie plam, łatwo go utrzymać w czystości.',
  },
  spiek: {
    krotki: 'Najbardziej odporny na zarysowania i temperaturę.',
    opis: 'Cieńszy, w dużych płytach.',
  },
};

const doCzegoPasuje = (pomieszczenie) =>
  czyParapet(pomieszczenie) ? 'co pasuje na Pana/Pani parapety.' : 'co pasuje do Pana/Pani kuchni.';

/**
 * 0. Pomieszczenie — o co w ogóle chodzi.
 *
 * Kuchnia i łazienka różnią się na tyle, że dalsze pytania nie mogą być te
 * same: w łazience nie ma płyty indukcyjnej, bywają dwie umywalki, a klient
 * częściej ma już gotowy blat pod wymiar i chce go tylko odebrać. Pytanie jest
 * pierwsze, bo od odpowiedzi zależy cała reszta kreatora.
 */
export function pomocnikPomieszczenie(wyslij) {
  const wybory = [
    {
      id: 'kuchnia',
      nazwa: 'Blat kuchenny',
      krotki: 'Zabudowa kuchenna, wyspa, parapet przy oknie.',
      opis: 'Pytamy o zlew, płytę indukcyjną i otwory. Zawsze z pomiarem i montażem.',
      wiadomosc: 'Potrzebuję blatu kuchennego.',
    },
    {
      id: 'lazienka',
      nazwa: 'Blat łazienkowy',
      krotki: 'Pod umywalkę, nablatową lub podwieszaną.',
      opis: 'Pytamy o umywalki i otwory. Można też odebrać blat samemu, bez montażu.',
      wiadomosc: 'Potrzebuję blatu łazienkowego.',
    },
    /*
     * PARAPET (zlecenie Dawida, 21.12.2026): trzecia karta zamiast osobnej
     * strony — ten sam materiał, katalog i promocje co blaty. Dalej pytamy
     * tylko o wymiary, sztuki i montaż: zlewu, płyty ani otworów tu nie ma.
     */
    {
      id: 'parapet',
      nazwa: 'Parapet',
      krotki: 'Wewnętrzny albo zewnętrzny, jeden lub kilka.',
      opis: 'Pytamy tylko o wymiary, liczbę sztuk i montaż. Można odebrać samemu.',
      wiadomosc: 'Potrzebuję parapetu.',
    },
  ];

  return ramka(
    { tytul: 'Co wyceniamy: blat do kuchni, do łazienki czy parapet?', krok: 'pomieszczenie' },
    h(
      'div',
      { class: 'pom-karty' },
      wybory.map((p) =>
        h(
          'button',
          {
            class: 'pom-karta',
            type: 'button',
            onclick: () => wyslij('pomieszczenie:' + p.id, p.wiadomosc),
          },
          h('span', { class: 'pom-karta-nazwa' }, p.nazwa),
          h('span', { class: 'pom-karta-typ' }, p.krotki),
          h('span', { class: 'pom-karta-opis' }, p.opis)
        )
      )
    )
  );
}

/**
 * 0a. Wewnętrzny czy zewnętrzny — tylko po karcie „Parapet".
 *
 * Do 29.12.2026 to pytanie stało na końcu, w szczegółach. Od rodzaju zależy
 * jednak materiał (na zewnątrz wyłącznie granit), więc musi paść PRZED nim —
 * inaczej klient wybrałby konglomerat i dopiero na końcu usłyszał, że nie wolno.
 */
export function pomocnikTypParapetu(wyslij) {
  const wybory = [
    {
      id: 'wewnetrzny',
      nazwa: 'Wewnętrzny',
      krotki: 'Z każdego naszego materiału.',
      opis: 'Od strony pokoju: konglomerat, spiek, granit, marmur albo kwarcyt.',
      wiadomosc: 'Parapet wewnętrzny.',
    },
    {
      id: 'zewnetrzny',
      nazwa: 'Zewnętrzny',
      krotki: 'Wyłącznie z granitu.',
      opis: 'Na elewacji, od strony ulicy. Granit znosi mróz i deszcz.',
      wiadomosc: 'Parapet zewnętrzny, z granitu.',
    },
  ];

  return ramka(
    // Dopytanie do pierwszego kroku, nie krok siódmy — licznik stoi na 1.
    { tytul: 'Parapet wewnętrzny czy zewnętrzny?', krok: 'pomieszczenie' },
    h('p', { class: 'pom-podpowiedz' }, ZASADA_PARAPETU),
    h(
      'div',
      { class: 'pom-karty' },
      wybory.map((p) =>
        h(
          'button',
          { class: 'pom-karta', type: 'button', onclick: () => wyslij('parapet:' + p.id, p.wiadomosc) },
          h('span', { class: 'pom-karta-nazwa' }, p.nazwa),
          h('span', { class: 'pom-karta-typ' }, p.krotki),
          h('span', { class: 'pom-karta-opis' }, p.opis)
        )
      )
    ),
    h(
      'button',
      {
        class: 'pom-pomin',
        type: 'button',
        onclick: () => wyslij('pomieszczenie:wstecz', 'Chcę jeszcze raz wybrać: kuchnia, łazienka czy parapet.'),
      },
      '← Kuchnia, łazienka czy parapet?'
    )
  );
}

/**
 * Powrót z wyboru materiału. Przy parapecie zewnętrznym „inny rodzaj
 * kamienia" nie istnieje, więc wracamy do pytania, które to ograniczyło.
 */
const wsteczZMaterialu = (wyslij, granit) =>
  h(
    'button',
    {
      class: 'pom-pomin',
      type: 'button',
      onclick: () =>
        granit
          ? wyslij('parapet:wstecz', 'Chcę jeszcze raz wybrać: parapet wewnętrzny czy zewnętrzny.')
          : wyslij('rodzaj:wstecz', 'Jednak wolę zobaczyć inny rodzaj kamienia.'),
    },
    granit ? '← Wewnętrzny czy zewnętrzny?' : '← Inny rodzaj kamienia'
  );

/**
 * 1. Rodzaj kamienia — drugi krok.
 *
 * Wcześniej od razu leciała lista wszystkich firm i przy sześciu dostawcach
 * robiła się z tego ściana nazw, z których klient i tak nic nie rozumie.
 * Najpierw pytamy więc o rodzaj materiału (to klient rozumie), a dopiero
 * potem pokazujemy kolekcje z tej jednej grupy.
 */
export function pomocnikRodzaj(wyslij, pomieszczenie) {
  const dostepne = RODZAJE.filter((r) => FIRMY.some((f) => rodzajMaterialu(f) === r.id)).map((r) =>
    czyParapet(pomieszczenie) ? { ...r, ...RODZAJE_PARAPETU[r.id] } : r
  );

  return ramka(
    { tytul: 'Jaki rodzaj kamienia?', krok: 'rodzaj' },
    h(
      'div',
      { class: 'pom-karty' },
      dostepne.map((r) =>
        h(
          'button',
          {
            class: 'pom-karta',
            type: 'button',
            onclick: () => wyslij('rodzaj:' + r.id, `Interesuje mnie ${r.nazwa.toLowerCase()}.`),
          },
          h('span', { class: 'pom-karta-nazwa' }, r.nazwa),
          h('span', { class: 'pom-karta-typ' }, r.krotki),
          h('span', { class: 'pom-karta-opis' }, r.opis)
        )
      ),
      h(
        'button',
        {
          class: 'pom-karta pom-karta-pomoc',
          type: 'button',
          onclick: () => wyslij(null, 'Nie wiem, jaki kamień wybrać — proszę doradzić.'),
        },
        h('span', { class: 'pom-karta-nazwa' }, 'Nie wiem, proszę doradzić'),
        h('span', { class: 'pom-karta-opis' }, `Kilka pytań i podpowiemy, ${doCzegoPasuje(pomieszczenie)}`)
      )
    ),
    // Wstecz z kategorii (26.10.2026): pomyłka na pierwszym pytaniu nie
    // może oznaczać odświeżania strony.
    h(
      'button',
      {
        class: 'pom-pomin',
        type: 'button',
        onclick: () => wyslij('pomieszczenie:wstecz', 'Chcę jeszcze raz wybrać: kuchnia, łazienka czy parapet.'),
      },
      '← Kuchnia, łazienka czy parapet?'
    )
  );
}

/**
 * 2. Kolekcja — firmy z wybranego rodzaju kamienia.
 *
 * `granit` = parapet zewnętrzny; `plyty` są wtedy już przesiane do granitu.
 */
export function pomocnikMaterial(wyslij, rodzaj, { granit = false, plyty = plytyWyprzedazy(), pomieszczenie } = {}) {
  const firmy = rodzaj ? FIRMY.filter((f) => rodzajMaterialu(f) === rodzaj) : FIRMY;
  const opisRodzaju = RODZAJE.find((r) => r.id === rodzaj);

  /*
   * Wyprzedaż dokładamy TU, a nie do `FIRMY` — kategoria powstaje z płyt
   * w bazie i zmienia się bez wdrożenia strony. Bez tego klient w rozmowie
   * w ogóle by jej nie zobaczył, choć w kreatorze awaryjnym jest.
   *
   * ⚠ Do 01.09.2026 kafelek pokazywał się WYŁĄCZNIE przy kamieniu naturalnym.
   * Wyglądało to logicznie („resztki z placu to najczęściej kamień"), ale
   * pierwsza płyta, którą Dawid wystawił, to konglomerat kwarcowy — więc
   * klient szukający konglomeratu nie widział jej wcale. Wyprzedaż to okazja
   * cenowa, a nie kategoria materiału: pokazujemy ją przy każdym rodzaju.
   *
   * Kafelek stoi PIERWSZY w siatce i jest wyróżniony żarem — razem z paskiem
   * nad rozmową to odpowiedź na „ciężko znaleźć wyprzedaż" (zlecenie Dawida).
   */
  const haslo = hasloWyprzedazy(plyty);
  const zWyprzedazy = haslo
    ? h(
        'button',
        {
          class: 'pom-karta pom-karta-wyprzedaz',
          type: 'button',
          onclick: () => wyslij(WYPRZEDAZ_SLUG, 'Chcę zobaczyć płyty z wyprzedaży.'),
        },
        // Plakietka z upustem tylko wtedy, gdy Dawid podał ceny „było".
        // Płomień jest ozdobą — czytnik ekranu ma przeczytać sam upust,
        // a nie „ogień minus czterdzieści trzy procent".
        h(
          'span',
          { class: 'pom-karta-plakietka' },
          h('span', { 'aria-hidden': 'true' }, '🔥 '),
          haslo.upust ? `−${haslo.upust}%` : 'OKAZJA'
        ),
        h('span', { class: 'pom-karta-nazwa' }, WYPRZEDAZ_NAZWA),
        h(
          'span',
          { class: 'pom-karta-typ' },
          `${haslo.sztuk} ${formaPlyty(haslo.sztuk)} z placu`
        ),
        h(
          'span',
          { class: 'pom-karta-opis' },
          'Konkretne płyty z magazynu w niższej cenie — rozliczenie za całą sztukę.'
        )
      )
    : null;

  return ramka(
    {
      tytul: opisRodzaju ? `Kolekcje — ${opisRodzaju.nazwa.toLowerCase()}` : 'Wybierz materiał',
      krok: 'material',
    },
    granit ? h('p', { class: 'pom-podpowiedz' }, TYLKO_GRANIT) : null,
    h(
      'div',
      { class: 'pom-karty' },
      zWyprzedazy,
      firmy.map((f) =>
        h(
          'button',
          {
            class: 'pom-karta',
            type: 'button',
            onclick: () => wyslij(f.slug, `Interesuje mnie ${f.nazwa}.`),
          },
          h('span', { class: 'pom-karta-nazwa' }, f.nazwa),
          h('span', { class: 'pom-karta-typ' }, granit ? 'granit' : f.typ),
          h('span', { class: 'pom-karta-opis' }, granit ? 'Konkretna płyta granitu z magazynu.' : slowa(pomieszczenie)(f.krotki))
        )
      ),
      h(
        'button',
        {
          class: 'pom-karta pom-karta-pomoc',
          type: 'button',
          onclick: () => wyslij(null, 'Nie wiem, którą kolekcję wybrać — proszę doradzić.'),
        },
        h('span', { class: 'pom-karta-nazwa' }, 'Nie wiem, proszę doradzić'),
        h('span', { class: 'pom-karta-opis' }, `Podpowiemy, ${doCzegoPasuje(pomieszczenie)}`)
      )
    ),
    wsteczZMaterialu(wyslij, granit)
  );
}

/** 3. Dekor — lista wzorów wybranej kolekcji, z wyszukiwarką. */
/**
 * Płyty z wyprzedaży w rozmowie — te same karty, co w kreatorze i na stronie.
 *
 * Filtry i limit działają tu tak samo, jak na `/wyprzedaz-plyt` (wspólny
 * `wyprzedaz-filtry.js`). Gdyby klient filtrował w dwóch miejscach na dwa
 * różne sposoby, szybko przestałby ufać, że widzi całą ofertę.
 *
 * ⚠ Ten pomocnik jest PRZERYSOWYWANY w miejscu, bez ruszania rozmowy.
 * `odswiezPomocnika` w czat.js usuwa i buduje go od nowa przy zmianie kroku,
 * ale zmiana filtra to nie zmiana kroku — klient nadal wybiera płytę.
 */
const NA_RAZ_W_ROZMOWIE = 12;

function pomocnikPlytWyprzedazy(wyslij, lista) {
  const plyty = doPokazania(lista);
  if (!plyty.length) return null;

  const stan = { kategoria: null, typ: null, szukaj: '', ile: NA_RAZ_W_ROZMOWIE };
  const korzen = h('div', { class: 'pom-plyty-box' });
  rysuj();
  return ramka(
    'Płyty z wyprzedaży',
    korzen,
    // Wstecz do listy marek (26.10.2026) — wyprzedaż to kolekcja jak inne.
    h(
      'button',
      {
        class: 'pom-pomin',
        type: 'button',
        onclick: () => wyslij('material:wstecz', 'Chcę wybrać inną kolekcję.'),
      },
      '← Inne kolekcje'
    )
  );

  function rysuj(opcje = {}) {
    korzen.replaceChildren();

    const filtry = filtryWyprzedazy(plyty, stan, (o) => rysuj(o));
    if (filtry) korzen.append(filtry);

    const wybrane = filtruj(plyty, stan);

    if (!wybrane.length) {
      korzen.append(
        h(
          'p',
          { class: 'pom-podpowiedz' },
          'Nic nie pasuje do tego wyboru — proszę zmienić filtr.'
        )
      );
      przywrocFokus(korzen, opcje.zachowajFokus);
      return;
    }

    const widoczne = wybrane.slice(0, stan.ile);
    korzen.append(
      h(
        'div',
        { class: 'pom-plyty' },
        widoczne.map((p) =>
          kartaPlyty(p, {
            onWybierz: () =>
              wyslij(
                kluczDekoru(p),
                `Wybieram płytę ${p.nazwa}${p.kodPlyty ? ` (nr ${p.kodPlyty})` : ''}.`
              ),
          })
        )
      )
    );

    if (wybrane.length > widoczne.length) {
      const zostalo = wybrane.length - widoczne.length;
      korzen.append(
        h(
          'button',
          {
            class: 'pom-pomin',
            type: 'button',
            onclick: () => {
              stan.ile += NA_RAZ_W_ROZMOWIE;
              rysuj();
            },
          },
          `Pokaż kolejne płyty (zostało ${zostalo} ${formaPlyty(zostalo)}) →`
        )
      );
    }

    przywrocFokus(korzen, opcje.zachowajFokus);
  }
}

export function pomocnikDekor(slug, wyslij, plyty = plytyWyprzedazy()) {
  // Przy wyprzedaży klient wybiera KONKRETNĄ PŁYTĘ ze zdjęciem, nie nazwę
  // wzoru z listy — tak samo jak w kreatorze (kroki.js#krokWyprzedaz).
  if (slug === WYPRZEDAZ_SLUG) return pomocnikPlytWyprzedazy(wyslij, plyty);

  const firma = firmaWgSlug(slug);
  if (!firma || firma.trybCeny === 'reczna') return null;

  const nazwy = Object.keys(firma.dekory || {}).sort((a, b) => a.localeCompare(b, 'pl'));
  const siatka = h('div', { class: 'pom-dekory' });

  // Przy 143 wzorach (Atlas Plan) nie wysypujemy wszystkiego na ekran —
  // pokazujemy pierwsze 60, reszta jest pod wyszukiwarką. Ucięcie MUSI być
  // widoczne: bez tej informacji wzory z końca alfabetu (np. White Quartz)
  // po prostu znikały i klient nie miał skąd wiedzieć, że istnieją.
  const LIMIT = 60;

  const rysuj = (fraza = '') => {
    const q = uprosc(fraza);
    const pasujace = q ? nazwy.filter((n) => uprosc(n).includes(q)) : nazwy;
    const widoczne = pasujace.slice(0, LIMIT);
    const ukryte = pasujace.length - widoczne.length;

    /*
     * ZDJĘCIE WZORU przy nazwie (zlecenie Dawida, 23.11.2026: „dolacz tez
     * te zdjecia do głównego kalkulatora do avant i keralini"). Mamy je
     * lokalnie dla Keralini i Avant Quartz — przy pozostałych kolekcjach
     * kafelek zostaje dokładnie taki, jaki był.
     *
     * To WYŁĄCZNIE warstwa wyświetlania: kliknięcie kafelka nadal robi to
     * samo `wyslij(...)`, co przedtem. Podgląd otwiera się z lupki albo
     * z przytrzymania i wtedy wyboru nie ma — patrz podglad-wzoru.js.
     */
    const przycisk = (n) => {
      const [kropka, lupa] = elementyWzoru(slug, n);
      const el = h(
        'button',
        {
          class: kropka ? 'pom-dekor pom-dekor-wzor' : 'pom-dekor',
          type: 'button',
          onclick: () => wyslij(n, `Wybieram dekor ${n}.`),
        },
        kropka || null,
        kropka ? h('span', { class: 'pom-dekor-nazwa' }, n) : n,
        lupa || null
      );
      if (kropka) podlaczPodglad(el, { marka: slug, dekor: n, nazwaMarki: firma.nazwa });
      return el;
    };

    /*
     * Bez frazy lista dostaje nagłówki grup kolorystycznych (flow 3/4,
     * 14.10.2026): klient szuka „czegoś jasnego", nie nazwy handlowej.
     * Przy wpisanej frazie grupy znikają — kilka trafień nie potrzebuje
     * nagłówków, a wynik wygląda jak zwykłe wyszukiwanie.
     */
    const kafelki = q
      ? widoczne.map(przycisk)
      : grupujPoKolorze(widoczne.map((n) => ({ nazwa: n, firmaSlug: slug }))).flatMap((g) => [
          h('div', { class: 'pom-dekory-grupa' }, g.etykieta),
          ...g.pozycje.map((p) => przycisk(p.nazwa)),
        ]);

    siatka.replaceChildren(
      ...(widoczne.length
        ? [
            ...kafelki,
            ...(ukryte > 0
              ? [
                  h(
                    'p',
                    { class: 'pom-dekory-wiecej' },
                    `…i jeszcze ${ukryte} ${ukryte === 1 ? 'wzór' : ukryte < 5 ? 'wzory' : 'wzorów'} — proszę wpisać nazwę w wyszukiwarce powyżej.`
                  ),
                ]
              : []),
          ]
        : [h('p', { class: 'pusto' }, 'Nie ma takiego wzoru w tej kolekcji — proszę napisać, jak ma wyglądać.')])
    );
  };
  rysuj();

  return ramka(
    { tytul: `Wybierz dekor — ${firma.nazwa}`, krok: 'dekor' },
    h(
      'div',
      { class: 'pom-narzedzia' },
      h('input', {
        class: 'search',
        type: 'search',
        placeholder: 'Szukaj, np. Calacatta…',
        oninput: (e) => rysuj(e.target.value),
      }),
      firma.linkDekory
        ? h(
            'a',
            { class: 'link-btn', href: firma.linkDekory.url, target: '_blank', rel: 'noopener' },
            '↗ Zobacz wzory'
          )
        : null
    ),
    siatka,
    // Wstecz z dekoru do listy marek (26.10.2026) — dotąd jedyna droga
    // to było odświeżenie strony i cała wycena od nowa.
    h(
      'button',
      {
        class: 'pom-pomin',
        type: 'button',
        onclick: () => wyslij('material:wstecz', 'Chcę wybrać inną kolekcję.'),
      },
      '← Inne kolekcje'
    ),
    h(
      'button',
      {
        class: 'pom-pomin',
        type: 'button',
        onclick: () => wyslij(null, 'Jeszcze nie wybrałem/wybrałam wzoru — proszę o pomoc w doborze.'),
      },
      'Nie wiem jeszcze — proszę doradzić'
    )
  );
}

/**
 * Jak element brzmi w rozmowie i w mailu: „Wyspa 60\u00d7250 cm \u2014 2 szt.".
 * Ilo\u015b\u0107 dopisujemy dopiero od dw\u00f3ch sztuk \u2014 przy jednej zdanie wygl\u0105da
 * dok\u0142adnie tak, jak przed 7.12.2026.
 */
const zdanieOdcinka = (o) => {
  const ile = sztuki(o?.szt);
  return `${o.etykieta ? `${o.etykieta} ` : ''}${o.gl}\u00d7${o.dl} cm${ile > 1 ? ` \u2014 ${ile} szt.` : ''}`;
};

/*
 * Kropka na końcu dopiero wtedy, gdy zdania nie zamknęło już „szt." —
 * inaczej ostatni element wychodził jako „2 szt..".
 */
const zdanieWymiarow = (lista, parapet = false) => {
  const tresc = lista.map(zdanieOdcinka).join(', ');
  return `Wymiary ${parapet ? 'parapetu' : 'blatu'}: ${tresc}${tresc.endsWith('.') ? '' : '.'}`;
};

/** Teksty kroku wymiarów dla parapetu (21.12.2026): płytsza głębokość i podpis od razu. */
const WYMIARY_PARAPETU = {
  tytul: 'Podaj wymiary parapetu',
  dodaj: '+ Dodaj parapet o innym wymiarze',
  podpowiedz: 'Głębokość z wysunięciem przed ścianę. Kilka takich samych? Ustaw liczbę sztuk.',
};

/** 4. Wymiary — tyle element\u00f3w, ile trzeba; g\u0142\u0119boko\u015b\u0107 podpowiedziana. */
export function pomocnikWymiary(wyslij, pomieszczenie = 'kuchnia') {
  const parapet = pomieszczenie === 'parapet';
  const GL = parapet ? 25 : 60;
  const ET = parapet ? 'Parapet' : '';
  const odcinki = [{ gl: GL, dl: '', etykieta: ET, szt: 1 }];
  const lista = h('div', { class: 'pom-odcinki' });

  /*
   * PAMIĘĆ WYMIARÓW (zlecenie Dawida, 2.11.2026): klient, który już raz
   * policzył blat, nie wpisuje wymiarów od nowa. Jedno jasne pytanie,
   * trzy duże przyciski: te same (wysyła od razu), edytuj (ładuje do pól),
   * od nowa (czyści pamięć). Dane tylko w JEGO przeglądarce, 90 dni.
   */
  const pamiec = poprzednieWymiary();
  let pytanie = null;
  if (pamiec) {
    const uzyj = () =>
      wyslij('wymiary', zdanieWymiarow(pamiec.odcinki, parapet));
    const edytuj = () => {
      odcinki.length = 0;
      for (const o of pamiec.odcinki)
        odcinki.push({ gl: o.gl, dl: o.dl, etykieta: o.etykieta || '', szt: sztuki(o.szt) });
      pytanie?.remove();
      pytanie = null;
      rysuj();
    };
    const odNowa = () => {
      zapomnijWymiary();
      pytanie?.remove();
      pytanie = null;
    };
    pytanie = h(
      'div',
      { class: 'pom-pamiec' },
      h('p', { class: 'pom-podpowiedz' }, 'Użyć poprzednich wymiarów? ' + opisWymiarow(pamiec.odcinki)),
      h('div', { class: 'pom-pamiec-przyciski' },
        h('button', { class: 'btn', type: 'button', onclick: uzyj }, 'Tak, te same'),
        h('button', { class: 'pom-pomin', type: 'button', onclick: edytuj }, 'Edytuj'),
        h('button', { class: 'pom-pomin', type: 'button', onclick: odNowa }, 'Zacznij od nowa'))
    );
  }

  /*
   * PRZEBUDOWA WIDOKU 21.10.2026 (zlecenie Dawida): na telefonie wiersz
   * „1. [60] × [długość] cm" zlewał się w jedną linijkę drobnych pól.
   * Każdy odcinek jest teraz OSOBNĄ KARTĄ z nagłówkiem („Odcinek 1"),
   * widocznymi etykietami NAD polami (nie tylko placeholder) i jednostką
   * przy każdym polu. Logika bez zmian: te same pola, ten sam stan,
   * ta sama wiadomość na końcu.
   */
  /*
   * §2.4/§2.5: jednostka siedzi WEWNATRZ ramki pola (dotad wisiala luzem
   * obok i na waskim ekranie odjezdzala od liczby), etykieta jest drobna
   * i rozstrzelona, a wartosc duza - zeby na pierwszy rzut oka bylo widac,
   * co jest podpisem, a co liczba do wpisania.
   */
  const pole = (etykieta, przyklad, wartosc, ustaw, autofokus, podpowiedz) =>
    h(
      'label',
      { class: 'pom-wymiar' },
      h('span', { class: 'pom-wymiar-etykieta' }, etykieta),
      h(
        'span',
        { class: 'pom-pole-ramka' },
        polePom(etykieta, wartosc, ustaw, autofokus, przyklad),
        h('span', { class: 'pom-cm', 'aria-hidden': 'true' }, 'cm')
      ),
      podpowiedz ? h('span', { class: 'pom-hint' }, podpowiedz) : null
    );

  /*
   * §1: stepper ilosci. Bez pola tekstowego - dwa przyciski i licznik,
   * zakres 1-9 (MAKS_SZTUK z silnika). Zmiana ilosci NIE dotyka wpisanych
   * wymiarow, a przy krancach przycisk po prostu nic nie robi.
   */
  const stepper = (o) => {
    const licznik = h('b', { class: 'pom-szt-licznik' }, String(sztuki(o.szt)));
    const zmien = (krok) => () => {
      const nowa = sztuki(o.szt) + krok;
      if (nowa < 1 || nowa > MAKS_SZTUK) return;
      o.szt = nowa;
      licznik.textContent = String(nowa);
    };
    return h(
      'div',
      { class: 'pom-szt' },
      h('button', { type: 'button', 'aria-label': 'Mniej sztuk', onclick: zmien(-1) }, '\u2212'),
      licznik,
      h('button', { type: 'button', 'aria-label': 'Wi\u0119cej sztuk', onclick: zmien(1) }, '+'),
      h('span', { class: 'pom-szt-et', 'aria-hidden': 'true' }, 'szt.')
    );
  };

  const rysuj = () => {
    lista.replaceChildren(
      ...odcinki.map((o, i) =>
        h(
          'div',
          { class: 'pom-odcinek' },
          h(
            'div',
            { class: 'pom-odcinek-glowa' },
            h('span', { class: 'pom-odcinek-tytul' }, `Element ${i + 1}`),
            stepper(o),
            odcinki.length > 1
              ? h(
                  'button',
                  {
                    class: 'icon-btn pom-usun',
                    type: 'button',
                    'aria-label': `Usu\u0144 element ${i + 1}`,
                    onclick: () => {
                      odcinki.splice(i, 1);
                      rysuj();
                    },
                  },
                  '\u00d7'
                )
              : null
          ),
          h(
            'div',
            { class: 'pom-wymiary' },
            /* Podpowiedz o parapecie pod glebokoscia usunieta 8.12 na prosbe Dawida. */
            pole('G\u0142\u0119boko\u015b\u0107', String(GL), o.gl, (v) => (o.gl = v), false),
            h('span', { class: 'pom-x', 'aria-hidden': 'true' }, '\u00d7'),
            pole('D\u0142ugo\u015b\u0107', 'np. 300', o.dl, (v) => (o.dl = v), true)
          ),
          poleNazwy(o, i, parapet)
        )
      ),
      h(
        'button',
        {
          class: 'pom-dodaj',
          type: 'button',
          onclick: () => {
            odcinki.push({ gl: odcinki[odcinki.length - 1]?.gl || GL, dl: '', etykieta: ET, szt: 1 });
            rysuj();
          },
        },
        parapet ? WYMIARY_PARAPETU.dodaj : '+ Dodaj kolejny element \u2014 np. drugi blat przy kuchni w L, wyspa'
      )
    );
  };
  rysuj();

  const gotowe = () => {
    const wazne = odcinki
      .map((o) => ({
        gl: Number(o.gl) || GL,
        dl: Number(o.dl) || 0,
        etykieta: czystaEtykieta(o.etykieta),
        szt: sztuki(o.szt),
      }))
      .filter((o) => o.dl > 0);
    if (!wazne.length) return;
    /*
     * Podpisy jadą w treści wiadomości do konsultanta („Wyspa 90×200 cm"),
     * bo to on buduje parametry wyceny. Gdy klient niczego nie nazwał,
     * zdanie wygląda dokładnie jak dotąd.
     */
    wyslij('wymiary', zdanieWymiarow(wazne, parapet));
  };

  return ramka(
    { tytul: parapet ? WYMIARY_PARAPETU.tytul : 'Podaj wymiary blatu', krok: 'wymiary' },
    pytanie,
    h(
      'p',
      { class: 'pom-podpowiedz' },
      parapet ? WYMIARY_PARAPETU.podpowiedz : 'G\u0142\u0119boko\u015b\u0107 zwykle 60 cm \u2014 wystarczy wpisa\u0107 d\u0142ugo\u015b\u0107. '
          + 'Przy kuchni w L lub U podaj ka\u017cd\u0105 \u015bcian\u0119 jako osobny element.'
    ),
    lista,
    /* §2.8: na telefonie „Gotowe" idzie na pelna szerokosc, a link zmiany
       materialu LADUJE POD NIM - dotad potrafily sie scisnac w jednej linii. */
    h('button', { class: 'btn pom-gotowe', type: 'button', onclick: gotowe }, 'Gotowe \u2192'),
    /*
     * Zmiana materiału bez restartu (26.10.2026): kasuje tylko kolekcję
     * i wzór — wpisane tu wymiary zostają w stanie rozmowy, więc po nowym
     * wyborze dekoru klient nie wpisuje ich drugi raz. Komunikat mówi to
     * modelowi wprost, żeby nie dopytywał o wymiary od nowa.
     */
    h(
      'button',
      {
        class: 'pom-pomin',
        type: 'button',
        onclick: () => wyslij('material:wstecz', 'Chcę zmienić materiał — wymiary zostają te same.'),
      },
      '← Zmień materiał (wymiary zostają)'
    )
  );
}

/**
 * 5. Szczegóły — kilka pytań na jednym ekranie.
 *
 * Każde z nich realnie zmienia cenę i każde ma podstawioną typową wartość,
 * więc klient, któremu się spieszy, klika jeden przycisk — ale pytanie i tak
 * zobaczył i świadomie je zaakceptował.
 *
 * Zestaw pytań zależy od pomieszczenia:
 *   • kuchnia  — zlew, płyta indukcyjna, otwory. Zawsze z montażem.
 *   • łazienka — umywalka (rodzaj i liczba), otwory, montaż albo odbiór własny.
 *     O płytę indukcyjną nie pytamy, bo w łazience jej nie ma.
 *
 * GRUBOŚĆ (8.12.2026): gdy wybrany dekor jest w cenniku w kilku grubościach
 * (Dekton 8/12/20, Silestone 12/20/30, Laminam 12/20…), pokazujemy ją tu
 * jako zwykłe przyciski, z zaznaczoną grubością domyślną. Dotąd o grubość
 * dopytywał asystent w czacie i klient musiał sam odpisać — przy spieku
 * wyglądało to tak, jakby kalkulator stanął. Asystent zostaje jako zapas:
 * gdy przycisków nie było (jedna grubość, wyprzedaż, kamień naturalny),
 * wszystko idzie jak dotąd.
 *
 * @param {{grubosci?: string[], domyslna?: string, opisy?: Record<string,string>}} [grubosc]
 * @param {string} [rodzajParapetu]  odpowiedź z `pomocnikTypParapetu` — tu już nie pytamy
 */
export function pomocnikSzczegoly(wyslij, pomieszczenie = 'kuchnia', grubosc = {}, rodzajParapetu = 'wewnetrzny') {
  const parapet = pomieszczenie === 'parapet';
  const lazienka = pomieszczenie === 'lazienka';
  const grubosci = Array.isArray(grubosc.grubosci) ? grubosc.grubosci.map(String) : [];
  const zGruboscia = grubosci.length > 1;
  const wybor = {
    zlew: lazienka ? 'podwieszana' : 'podwieszany',
    zlewy: 1,
    indukcja: 'nakładana',
    otwory: 1,
    dostawa: 'montaz',
    parapet: rodzajParapetu === 'zewnetrzny' ? 'zewnętrzny' : 'wewnętrzny',
    grubosc: grubosci.includes(String(grubosc.domyslna)) ? String(grubosc.domyslna) : grubosci[0],
  };

  /** Grupa przycisków, gdzie wartością jest sama etykieta. */
  const grupa = (etykieta, klucz, opcje, podpowiedz) =>
    grupaOgolna(
      etykieta,
      opcje.map((o) => [o, o]),
      () => wybor[klucz],
      (v) => (wybor[klucz] = v),
      podpowiedz
    );

  /** Grupa przycisków, gdzie wartość i etykieta są różne. */
  const grupaOgolna = (etykieta, pary, czytaj, ustaw, podpowiedz) =>
    h(
      'div',
      { class: 'pom-grupa' },
      h('span', { class: 'pom-grupa-label' }, etykieta),
      h(
        'div',
        { class: 'o-warianty' },
        pary.map(([wartosc, opis]) =>
          h(
            'button',
            {
              class: 'wariant' + (czytaj() === wartosc ? ' sel' : ''),
              type: 'button',
              onclick: (e) => {
                ustaw(wartosc);
                [...e.target.parentElement.children].forEach((b) => b.classList.remove('sel'));
                e.target.classList.add('sel');
              },
            },
            opis
          )
        )
      ),
      podpowiedz ? h('span', { class: 'pom-podpowiedz' }, podpowiedz) : null
    );

  const liczby = (od, ile) => Array.from({ length: ile }, (_, i) => od + i);

  // Otwory: bateria, dozownik, gniazdko blatowe, przelew…
  const otwory = grupaOgolna(
    'Otwory w blacie',
    liczby(0, 7).map((n) => [n, n === 0 ? 'brak' : String(n)]),
    () => wybor.otwory,
    (v) => (wybor.otwory = v),
    lazienka
      ? 'Bateria, dozownik, przelew — każdy otwór liczymy osobno.'
      : 'Bateria, dozownik do płynu, gniazdko blatowe, przelew — każdy otwór liczymy osobno.'
  );

  // Odbiór własny zdejmuje z wyceny montaż i transport, ale przenosi na
  // klienta odpowiedzialność za wymiary — dlatego podpowiedź mówi o tym
  // wprost już przy wyborze, a nie dopiero na karcie z ceną. W kuchni tego
  // wyboru nie ma: blat kuchenny montujemy zawsze, po własnym pomiarze.
  const montaz = grupaOgolna(
    'Montaż',
    [
      ['montaz', 'z montażem u klienta'],
      ['odbior', 'bez montażu — odbiór własny'],
    ],
    () => wybor.dostawa,
    (v) => (wybor.dostawa = v),
    (parapet
      ? 'Przy odbiorze własnym nie robimy pomiaru — parapet tniemy ściśle wg podanych wymiarów, '
      : 'Przy odbiorze własnym nie robimy pomiaru — blat tniemy ściśle wg podanych wymiarów, ') +
      'a odbiór jest w zakładzie przy ul. Szpitalnej 8 w Tarnobrzegu.'
  );

  /*
   * Grubość — tylko przy kilku do wyboru. Podpowiedź pod przyciskami mówi
   * słowami z cennika, czym się różnią (np. „12 mm — standard na blat").
   */
  const opisGrubosci = (g) => (parapet ? opisGrubosciParapetu(grubosc.rodzaj, g) : (grubosc.opisy || {})[g] || '');
  const podpowiedzGrubosci = h('span', { class: 'pom-podpowiedz' }, opisGrubosci(wybor.grubosc));
  const gruboscGrupa = zGruboscia
    ? h(
        'div',
        { class: 'pom-grupa' },
        h('span', { class: 'pom-grupa-label' }, parapet ? 'Grubość parapetu' : 'Grubość blatu'),
        h(
          'div',
          { class: 'o-warianty' },
          grubosci.map((g) =>
            h(
              'button',
              {
                class: 'wariant' + (wybor.grubosc === g ? ' sel' : ''),
                type: 'button',
                onclick: (e) => {
                  wybor.grubosc = g;
                  [...e.target.parentElement.children].forEach((b) => b.classList.remove('sel'));
                  e.target.classList.add('sel');
                  podpowiedzGrubosci.textContent = opisGrubosci(g);
                },
              },
              `${g} mm`
            )
          )
        ),
        podpowiedzGrubosci
      )
    : null;

  // Bez wyboru grubości zdanie jest co do znaku takie jak przed 8.12.2026.
  const zdanieGrubosci = () => (zGruboscia ? `Grubość blatu: ${wybor.grubosc} mm. ` : '');
  const zdanieGrubosciParapetu = () => (zGruboscia ? `Grubość parapetu: ${wybor.grubosc} mm. ` : '');

  const opis = () =>
    parapet
      ? `Parapet ${wybor.parapet}, ${wybor.dostawa === 'odbior' ? 'bez montażu — odbiór własny z zakładu' : 'z montażem u klienta'}` +
        `. ${zdanieGrubosciParapetu()}Proszę o wycenę parapetu.`
      : lazienka
      ? `Umywalka ${wybor.zlew}, liczba umywalek: ${wybor.zlewy}, ` +
        `otwory w blacie: ${wybor.otwory}, ` +
        (wybor.dostawa === 'odbior'
          ? 'bez montażu — odbiór własny z zakładu'
          : 'z montażem u klienta') +
        `. ${zdanieGrubosci()}Proszę o wycenę blatu łazienkowego.`
      : `Zlew ${wybor.zlew}, płyta indukcyjna ${wybor.indukcja}, ` +
        `otwory w blacie: ${wybor.otwory}, z montażem u klienta. ` +
        `${zdanieGrubosci()}Proszę o wycenę blatu kuchennego.`;

  return ramka(
    { tytul: 'Kilka szczegółów i liczymy', krok: 'szczegoly' },
    gruboscGrupa,
    ...(parapet
      ? [montaz]
      : lazienka
      ? [
          grupa('Umywalka', 'zlew', ['podwieszana', 'nablatowa']),
          grupaOgolna(
            'Liczba umywalek',
            liczby(1, 3).map((n) => [n, String(n)]),
            () => wybor.zlewy,
            (v) => (wybor.zlewy = v),
            'Każde wycięcie to osobna robota — przy dwóch umywalkach liczymy dwa.'
          ),
          otwory,
          montaz,
        ]
      : [
          grupa('Zlew', 'zlew', ['podwieszany', 'nablatowy']),
          // „Licowana" to żargon — klient-laik nie wie, co klika. Jedno
          // zdanie podpowiedzi w tym samym miejscu, co przy otworach.
          grupa(
            'Płyta indukcyjna',
            'indukcja',
            ['nakładana', 'licowana z blatem'],
            'Nakładana stoi na blacie; licowana jest wpuszczona równo z powierzchnią (głębsze frezowanie).'
          ),
          otwory,
        ]),
    h(
      'div',
      { class: 'nav' },
      h('button', { class: 'btn', type: 'button', onclick: () => wyslij('szczegoly', opis(), zGruboscia ? { grubosc: wybor.grubosc } : {}) }, 'Policz wycenę →')
    ),
    // Jak przy wymiarach: zmiana materiału nie kasuje tego, co już podane.
    h(
      'button',
      {
        class: 'pom-pomin',
        type: 'button',
        onclick: () => wyslij('material:wstecz', 'Chcę zmienić materiał — wymiary zostają te same.'),
      },
      '← Zmień materiał (wymiary zostają)'
    )
  );
}

/**
 * 3a. Jaki kamień naturalny — krok zamiast listy dekorów.
 *
 * Kamień naturalny nie ma cennika wzorów: to, co jest, leży na placu i zmienia
 * się z tygodnia na tydzień. Kreator musi więc zapytać o nazwę, żeby odpytać
 * magazyn i pokazać konkretne płyty. Bez tego kroku klient, który kliknął
 * „kamień naturalny", szedł prosto do wymiarów i nie miał jak wskazać płyty —
 * a bez wskazanej płyty nie policzymy wyceny.
 */
export function pomocnikKamien(szukaj, podajKod, wyslij, granit = false) {
  const POPULARNE = granit
    ? POPULARNE_GRANITY
    : ['Calacatta', 'Taj Mahal', 'Verde Guatemala', 'Nero Assoluto', 'Patagonia'];

  const poleKod = h('input', {
    class: 'pom-pole pom-pole-kod',
    type: 'text',
    placeholder: 'STON000334-84224',
    'aria-label': 'Kod płyty z magazynu',
    autocapitalize: 'characters',
    spellcheck: 'false',
  });
  const bladKod = h('span', { class: 'pom-podpowiedz pom-blad' }, '');
  const zKodu = () => {
    // Przyjmujemy pełny kod, sam numer płyty i adres zdjęcia ze strony
    // magazynu — dokładnie to samo, co rozumie wyszukiwanie po stronie serwera.
    const szukane = doWyszukania(poleKod.value);
    if (!szukane) {
      bladKod.textContent =
        'To nie wygląda na kod płyty. Kod stoi przy zdjęciu (STON000334-84224) — ' +
        'można też wkleić sam numer z końca albo adres zdjęcia.';
      poleKod.focus();
      return;
    }
    bladKod.textContent = '';
    podajKod(szukane);
  };
  poleKod.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      zKodu();
    }
  });

  const poleNazwa = h('input', {
    class: 'pom-pole pom-pole-kamien',
    type: 'search',
    placeholder: granit ? 'np. Star Galaxy' : 'np. Calacatta',
    'aria-label': 'Nazwa kamienia',
  });
  const zNazwy = () => {
    const nazwa = poleNazwa.value.trim();
    if (nazwa.length >= 2) szukaj(nazwa);
    else poleNazwa.focus();
  };
  poleNazwa.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      zNazwy();
    }
  });

  return ramka(
    granit ? 'Wybierz płytę granitu w magazynie' : 'Wybierz płytę w magazynie',
    granit ? h('p', { class: 'pom-podpowiedz' }, TYLKO_GRANIT) : null,
    /*
     * Instrukcja idzie PIERWSZA i mówi wprost, skąd wziąć kod. Wcześniej krok
     * pytał od razu o nazwę kamienia, a klient nie miał skąd wiedzieć, że
     * gdziekolwiek jest jakiś kod ani gdzie go szukać (zgłoszenie Dawida).
     */
    h(
      'ol',
      { class: 'pom-kroki' },
      h('li', {}, granit ? 'Wejdź na magazyn i obejrzyj płyty granitu.' : 'Wejdź na magazyn i obejrzyj płyty — poniżej wybierz rodzaj kamienia.'),
      h('li', {}, 'Znajdź płytę, która Ci się podoba.'),
      h(
        'li',
        {},
        'Przepisz jej kod — stoi przy zdjęciu płyty i wygląda tak: ',
        h('b', {}, 'STON000334-84224'),
        '.'
      )
    ),
    h(
      'div',
      { class: 'pom-magazyn' },
      RODZAJE_KAMIENIA.filter((r) => !granit || r.id === 'granit').map((r) =>
        h(
          'a',
          {
            class: 'pom-magazyn-link',
            href: linkRodzaju(r.id),
            target: '_blank',
            rel: 'noopener',
          },
          h('span', { class: 'pom-magazyn-nazwa' }, '↗ ' + r.nazwa),
          h('span', { class: 'pom-magazyn-opis' }, r.opis)
        )
      )
    ),
    h(
      'div',
      { class: 'pom-grupa' },
      h('span', { class: 'pom-grupa-label' }, 'Masz już kod płyty? Wpisz go tutaj'),
      h(
        'div',
        { class: 'pom-narzedzia' },
        poleKod,
        h('button', { class: 'btn', type: 'button', onclick: zKodu }, 'Policz z tej płyty')
      ),
      bladKod
    ),
    h(
      'div',
      { class: 'pom-grupa' },
      h('span', { class: 'pom-grupa-label' }, 'Albo podaj nazwę — pokażę dostępne płyty'),
      h(
        'div',
        { class: 'pom-narzedzia' },
        poleNazwa,
        h('button', { class: 'link-btn', type: 'button', onclick: zNazwy }, 'Szukaj')
      ),
      h(
        'div',
        { class: 'o-warianty' },
        POPULARNE.map((n) => h('button', { class: 'wariant', type: 'button', onclick: () => szukaj(n) }, n))
      )
    ),
    // Wstecz z wyszukiwarki kamienia (26.10.2026): przy naturalnym kolekcja
    // ustawia się skrótem, więc powrót idzie od razu na rodzaj kamienia.
    wyslij ? wsteczZMaterialu(wyslij, granit) : null,
    h(
      'button',
      {
        class: 'pom-pomin',
        type: 'button',
        onclick: () => szukaj(null),
      },
      'Nie wiem jeszcze — proszę doradzić'
    )
  );
}

/**
 * WYBÓR KONKRETNEJ PŁYTY — kamień naturalny.
 *
 * Kamienia naturalnego nie da się wycenić „ogólnie": ten sam wzór to
 * kilkanaście bloków o różnej cenie, wymiarze i dostępności. Klient wskazuje
 * więc jedną płytę — klikając w liście albo wpisując kod ze strony magazynu.
 *
 * Lista pokazuje to, co realnie decyduje o wyborze: wymiar (czy odcinek
 * zmieści się bez łączenia), cenę za m² i ile metrów zostało.
 */
export function pomocnikPlyty(plyty, nazwa, wybierz) {
  // Najdłuższe płyty na górze: to długość decyduje, czy blat da się wyciąć
  // bez łączenia, a dopiero potem cena. Przy równej długości — tańsza wyżej.
  const dlugosc = (p) => Math.max(p.formatCm.wys, p.formatCm.szer);
  const dostepne = (plyty || [])
    .filter((p) => p.kod && p.dostepneM2 > 0 && p.cenaBruttoM2 > 0 && p.formatCm)
    .sort((a, b) => dlugosc(b) - dlugosc(a) || a.cenaBruttoM2 - b.cenaBruttoM2)
    .slice(0, 24);

  const pole = h('input', {
    class: 'pom-pole pom-pole-kod',
    type: 'text',
    placeholder: 'STON000334-84224',
    'aria-label': 'Kod płyty z magazynu',
    autocapitalize: 'characters',
    spellcheck: 'false',
  });
  const blad = h('span', { class: 'pom-podpowiedz pom-blad' }, '');

  const zPola = () => {
    const szukane = doWyszukania(pole.value);
    if (!szukane) {
      blad.textContent =
        'To nie wygląda na kod płyty. Kod stoi przy zdjęciu (STON000334-84224) — ' +
        'można też wkleić sam numer albo adres zdjęcia.';
      pole.focus();
      return;
    }
    blad.textContent = '';
    wybierz(szukane);
  };

  const wiersz = (p) => {
    const dl = Math.max(p.formatCm.wys, p.formatCm.szer);
    const gl = Math.min(p.formatCm.wys, p.formatCm.szer);
    const kod = normalizujKodPlyty(p.kod) || p.kod;
    return h(
      'button',
      { class: 'pom-plyta', type: 'button', onclick: () => wybierz(kod, p) },
      // Zdjęcie jest najważniejszą informacją przy kamieniu naturalnym —
      // rysunku bloku nie da się opisać liczbami. Ładujemy leniwie, bo
      // przy 24 płytach to 24 osobne obrazki.
      p.zdjecia?.miniatura
        ? h('img', {
            class: 'pom-plyta-foto',
            src: p.zdjecia.miniatura,
            alt: `Płyta ${p.nazwa}, kod ${kod}`,
            loading: 'lazy',
            decoding: 'async',
          })
        : h('span', { class: 'pom-plyta-foto pom-plyta-foto-brak' }, 'bez zdjęcia'),
      h('span', { class: 'pom-plyta-nazwa' }, p.nazwa),
      h(
        'span',
        { class: 'pom-plyta-dane' },
        `${liczbaPL(dl)} × ${liczbaPL(gl)} cm` +
          (p.gruboscMm ? ` · ${liczbaPL(p.gruboscMm)} mm` : '') +
          ` · ${liczbaPL(p.cenaBruttoM2)} zł/m²` +
          ` · wolne ${liczbaPL(p.dostepneM2)} m²`
      ),
      h('span', { class: 'pom-plyta-kod' }, kod)
    );
  };

  const link = plyty?.find((p) => p.link)?.link;

  return ramka(
    nazwa ? `Wybierz płytę — ${nazwa}` : 'Wybierz konkretną płytę',
    h(
      'p',
      { class: 'pom-podpowiedz' },
      'Każdy blok kamienia naturalnego ma własną cenę i wymiar, dlatego wycenę ' +
        'liczymy z konkretnej płyty.'
    ),
    dostepne.length
      ? h('div', { class: 'pom-plyty' }, dostepne.map(wiersz))
      : h(
          'p',
          { class: 'pusto' },
          'Nie widzę teraz wolnych płyt tego wzoru. Proszę wpisać kod ze strony magazynu albo zadzwonić.'
        ),
    h(
      'div',
      { class: 'pom-grupa' },
      h('span', { class: 'pom-grupa-label' }, 'Albo wpisz kod płyty'),
      h('div', { class: 'pom-narzedzia' }, pole, h('button', { class: 'btn', type: 'button', onclick: zPola }, 'Sprawdź')),
      blad
    ),
    link
      ? h('a', { class: 'link-btn', href: link, target: '_blank', rel: 'noopener' }, '↗ Zobacz płyty w magazynie')
      : null
  );
}

/**
 * POTWIERDZENIE WYBORU PŁYTY — zdjęcie, wymiar, cena, kod.
 *
 * Wchodzi do rozmowy jak wiadomość, a nie do pomocnika: pomocnik jest
 * odświeżany po każdej odpowiedzi konsultanta i potwierdzenie by zniknęło.
 * Klient ma tu zobaczyć, CO dokładnie wybrał — przy kamieniu naturalnym
 * to jedyny moment, w którym widzi swoją płytę w całości.
 */
export function kartaWybranejPlyty(plyta, kod) {
  const dl = plyta?.formatCm
    ? Math.max(plyta.formatCm.wys, plyta.formatCm.szer)
    : plyta?.plytaCm?.dl;
  const gl = plyta?.formatCm
    ? Math.min(plyta.formatCm.wys, plyta.formatCm.szer)
    : plyta?.plytaCm?.gl;

  return h(
    'div',
    { class: 'plyta-wybrana' },
    plyta?.zdjecia?.plyta
      ? h('img', {
          class: 'plyta-wybrana-foto',
          src: plyta.zdjecia.plyta,
          alt: `Wybrana płyta ${plyta.nazwa || ''}, kod ${kod}`,
          // Bez `lazy`: to zdjęcie jest sednem potwierdzenia i pojawia się
          // dokładnie tam, gdzie klient właśnie patrzy.
          decoding: 'async',
        })
      : null,
    h(
      'div',
      { class: 'plyta-wybrana-opis' },
      h('span', { class: 'plyta-wybrana-etykieta' }, 'Wybrana płyta'),
      h('span', { class: 'plyta-wybrana-nazwa' }, plyta?.nazwa || 'Kamień naturalny'),
      h(
        'span',
        { class: 'plyta-wybrana-dane' },
        [
          dl && gl ? `${liczbaPL(dl)} × ${liczbaPL(gl)} cm` : null,
          plyta?.gruboscMm ? `${liczbaPL(plyta.gruboscMm)} mm` : null,
          plyta?.cenaBruttoM2 ? `${liczbaPL(plyta.cenaBruttoM2)} zł/m²` : null,
          plyta?.dostepneM2 ? `wolne ${liczbaPL(plyta.dostepneM2)} m²` : null,
        ]
          .filter(Boolean)
          .join(' · ')
      ),
      h('span', { class: 'plyta-wybrana-kod' }, kod)
    )
  );
}

/* ------------------------------------------------------------ pomocnicze */

/** Liczba po polsku, bez zbędnych zer po przecinku. */
function liczbaPL(n) {
  return (Math.round(Number(n) * 10) / 10).toLocaleString('pl-PL');
}

/**
 * Rama pomocnika. Pierwszy argument może być obiektem
 * `{ tytul, krok }` — wtedy nad tytułem staje licznik „KROK X Z 5”
 * i cienki pasek postępu. Sam tekst znaczy „pomocnik spoza ścieżki
 * klikanej” i nie dostaje licznika (patrz app/kroki-postep.js).
 */
function ramka(tytulLubOpis, ...tresc) {
  const { tytul, krok } =
    typeof tytulLubOpis === 'string' ? { tytul: tytulLubOpis, krok: null } : tytulLubOpis;
  const p = postep(krok);
  return h(
    'div',
    { class: 'pomocnik' },
    p
      ? h(
          'div',
          { class: 'pom-krok' },
          h('span', {}, p.etykieta),
          h('span', { class: 'pom-pasek' }, h('i', { style: `width:${p.udzial}%` }))
        )
      : null,
    h('div', { class: 'pom-tytul' }, tytul),
    tresc
  );
}

/**
 * Nazwa odcinka w rozmowie (zlecenie Dawida, 16.09.2026). Pole jest
 * opcjonalne i wąskie — stoi w tym samym wierszu co wymiary, bo pomocnik
 * ma zostać jednoekranowy. Chipy wpisują gotowy tekst jednym kliknięciem.
 */
/*
 * §2.2: „fartuch" i „parapet" to zargon warsztatu, nie klienta - po wybraniu
 * takiego podpisu tlumaczymy jednym zdaniem, co to w ogole jest. Reszta
 * chipow („Blat 1", „Wyspa") nie potrzebuje tlumaczenia.
 */
const WYJASNIENIA_ETYKIET = {
  Fartuch: 'fartuch = p\u0142yta z kamienia na \u015bcian\u0119 nad blatem',
  Parapet: 'parapet = kamienna p\u00f3\u0142ka w oknie, cz\u0119sto przed\u0142u\u017cenie blatu',
};

function poleNazwy(o, i, parapet = false) {
  const wpis = h('input', {
    type: 'text',
    class: 'pom-nazwa',
    maxlength: String(MAKS_ETYKIETA),
    value: o.etykieta || '',
    placeholder: parapet ? 'np. Parapet w salonie' : 'np. Wyspa, fartuch…',
    'aria-label': `Nazwa elementu ${i + 1} (opcjonalnie)`,
    oninput: (e) => {
      o.etykieta = e.target.value;
      pokazWyjasnienie(e.target.value);
    },
  });
  const wyjasnienie = h('p', { class: 'pom-hint pom-wyjasnienie', hidden: true });
  const pokazWyjasnienie = (nazwa) => {
    const tekst = parapet ? '' : WYJASNIENIA_ETYKIET[String(nazwa || '').trim()];
    wyjasnienie.textContent = tekst || '';
    wyjasnienie.hidden = !tekst;
  };
  pokazWyjasnienie(o.etykieta);
  return h(
    'div',
    { class: 'pom-nazwa-blok' },
    wpis,
    h(
      'div',
      { class: 'etykieta-chipy' },
      ...(parapet ? PODPOWIEDZI_PARAPETU : PODPOWIEDZI_ETYKIET).map((t) =>
        h(
          'button',
          {
            class: 'chip-etykieta',
            type: 'button',
            onclick: () => {
              o.etykieta = t;
              wpis.value = t;
              pokazWyjasnienie(t);
            },
          },
          t
        )
      )
    ),
    wyjasnienie
  );
}

function polePom(etykieta, wartosc, ustaw, autofokus, przyklad) {
  return h('input', {
    class: 'pom-pole',
    type: 'number',
    inputmode: 'numeric',
    // §2.4: „dalej" na klawiaturze telefonu skacze do kolejnego pola,
    // zamiast chowac klawiature po pierwszej liczbie.
    enterkeyhint: 'next',
    min: '1',
    step: '1',
    value: wartosc,
    // Etykieta stoi teraz NAD polem (pom-wymiar-etykieta) — placeholder
    // pokazuje przykładową wartość, zamiast dublować etykietę.
    placeholder: przyklad ?? etykieta,
    'aria-label': etykieta + ' w centymetrach',
    autofocus: autofokus || null,
    oninput: (e) => ustaw(e.target.value),
  });
}

export { grubosciDekoru };
