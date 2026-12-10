/**
 * KALKULATOR UMYWALEK — strona `/umywalka-na-wymiar`.
 *
 * Układ, sterowanie i podgląd 3D pochodzą z projektu Dawida (23.11.2026).
 * Zmienione jest jedno, za to najważniejsze: CENA. U niego liczyła się jako
 * pole formatek + 25% odpadu × stawka za metr; tutaj liczy ją silnik wyceny
 * blatów — ten sam katalog, te same promocje i, co decyduje o kwocie,
 * prawdziwe pakowanie na płytę z możliwością kupienia POŁÓWKI.
 *
 * Druga różnica: stawki robocizny nie są edytowalne na stronie. Klient nie
 * ma po co ich widzieć ani tym bardziej zmieniać — przychodzą z panelu Dawida.
 *
 * BRAMKA: `CENA_PO_FORMULARZU` decyduje, czy kwota jest widoczna od razu,
 * czy dopiero po zostawieniu kontaktu. Jeden warunek, do przestawienia
 * w sekundę, gdy Dawid podejmie decyzję.
 */
import './umywalka.css';

import keralini from '../firms/keralini.js';
import avantQuartz from '../firms/avant-quartz.js';
import silestone from '../firms/silestone.js';
import dekton from '../firms/dekton.js';
import { grubosciDekoru } from '../firms/index.js';
import { kolorDekoru } from '../app/kolory-dekorow.js';
import { inicjujZgody, zmienZgody } from '../analytics/zgody.js';
import { sledzTelefony } from '../analytics/zdarzenia.js';
import { zapamietajZrodlo } from '../app/zrodlo.js';
import { pobierzUstawienia } from '../api.js';
import { scalUstawienia, zastosujUstawienia } from '../app/ustawienia.js';

import {
  STAN_DOMYSLNY,
  zacisnij,
  limity,
  formatki,
  szerokoscWyciecia,
  szerokoscPoZmianieTypu,
  maksUmywalek,
  zOtworem,
  iloscBokow,
  ranty,
  plytaCm,
  grube,
  granicePozycji,
  pozycjaSrodek,
  maksOtworowKran,
  moznaWieszak,
  miejsceWyzlobienia,
  opisPersonalizacji,
  iloscNog,
  DLUGOSCI_WIESZAKA,
  WIESZAK_MIN_H,
  MAKS_WIESZAKOW,
  WYZLOBIENIE,
} from './model.js';
import { wycenUmywalke, stawkaUstawiona } from './wycena-umywalki.js';
import { znacznikPolowki, podpowiedzPolowki, ostrzezeniaWykonawcze } from './podpowiedzi.js';
import { POLECANE, ODCIENIE, fakturaDekoru, probkaDekoru } from './dekory-polecane.js';
import { plikWzoru } from '../generated/wzory-dekorow.js';
import { podlaczPodglad } from '../app/podglad-wzoru.js';
import { zrobWizualizacje, nazwaPliku, pobierz, udostepnij } from './wizualizacja.js';
import { uruchomPodglad } from './scena3d.js';
import { formularzUmywalki, potwierdzenieWyslania } from './formularz.js';
import { znanyKlient, imieKlienta, zapomnijKlienta } from './pamiec-klienta.js';
import * as ga from './zdarzenia.js';

/** Czy kwota pojawia się dopiero po zostawieniu kontaktu. */
const CENA_PO_FORMULARZU = true;

/*
 * Marki dostępne na umywalkę.
 *
 * Keralini i Avant Quartz były od początku — pozwalają kupić POŁOWĘ płyty,
 * a przy umywalce to potrafi zbić cenę o jakieś dwa tysiące, więc stąd
 * podpowiedź „Ustaw X cm".
 *
 * Silestone i Dekton (Cosentino) doszły 27.11.2026. Połówek u nich nie ma
 * [DOMYŚLNE do potwierdzenia u przedstawiciela], więc podpowiedź połówki
 * po prostu się nie pokaże — reszta liczy się tak samo. Dekton wnosi
 * płyty do 330 × 163 cm, czyli większe niż standardowe 320 × 160: długa
 * umywalka wychodzi z jednej płyty tam, gdzie indziej trzeba by ją łączyć.
 */
const WSZYSTKIE_FIRMY = [keralini, avantQuartz, silestone, dekton];

/*
 * PRZEŁĄCZNIK MAREK (decyzja Dawida, 10.12.2026: „umywalki robione na
 * podstawie Avanta i Keralini"). Silestone i Dekton zostają podpięte,
 * ale wyłączone — żeby je przywrócić, wystarczy dopisać ich slugi tutaj.
 * Nic innego nie trzeba ruszać: lista wzorów, liczniki i adresy biorą
 * marki z `FIRMY`, a stary link z wyłączoną marką wraca do domyślnego wzoru.
 */
const MARKI_UMYWALEK = ['keralini', 'avant-quartz'];
const FIRMY = WSZYSTKIE_FIRMY.filter((f) => MARKI_UMYWALEK.includes(f.slug));
const nazwaMarki = (slugMarki) => FIRMY.find((f) => f.slug === slugMarki)?.nazwa || slugMarki;
const $ = (s) => document.querySelector(s);
const fd = (v) => (Math.round(v * 10) / 10).toLocaleString('pl-PL');
const f2 = (v) => v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const zl = (v) => Math.round(v).toLocaleString('pl-PL') + ' zł';
const liczba = (s) => parseFloat(String(s).replace(',', '.').replace(/\s/g, ''));

const DIM = {
  L: 'Długość blatu',
  W: 'Głębokość blatu',
  H: 'Wysokość listwy',
  sL: 'Szerokość zlewu',
  gap: 'Mostek między zlewami',
  sW: 'Głębokość zlewu (od przodu)',
  ins: 'Wstawka',
  hb: 'Wysokość blatu od podłogi',
};
const PRESETY = [
  [80, 46],
  [100, 50],
  [120, 50],
  [160, 50],
];
/*
 * Paski udziału w cenie — odcienie kamienia i złota, jak reszta strony.
 * (Do 24.11.2026 siedział tu pomarańcz #ff4f00 z artefaktu: przeoczenie
 * przy zmianie palety, widoczne w legendzie pod kwotą.)
 */
const KOLORY_POZYCJI = {
  material: 'var(--acc-hi)',
  pogrubienie: 'var(--acc)',
  niecka: '#8a7244',
  otwory: '#6b6257',
  otworyDod: '#6b6257',
  wieszaki: '#9c8a66',
  nogi: '#7d6c4e',
  wyzlobienie: '#5d554a',
  montaz: '#b6ad9d',
};

let S = { ...STAN_DOMYSLNY };
let stawki = scalUstawienia(null);
let W = null; // ostatnia wycena
let FORMATKI = [];
let podglad = null;
let odcienFiltr = null;
let pelnyKatalog = false;
let szukanyWzor = '';
let wyslane = null;
let przypiete = null;
let zakladkaZlewu = 'wym';
let wlasnaWysokosc = false;
let notaZaleznosci = ''; // jednorazowa informacja, gdy jedna opcja zmieniła drugą

/** Standardowe wysokości listwy — zlew w kamieniu potrzebuje głębokości. */
const wysokosciStd = () => (S.mode === 'int' ? [15, 20, 25] : [10, 15, 20]);

const firma = () => FIRMY.find((f) => f.slug === S.marka) || FIRMY[0];

/**
 * Wygląd kamienia na bryle: najpierw prawdziwe zdjęcie wzoru z katalogu
 * Architype, a gdy danego wzoru nie mamy w zdjęciach — tekstura rysowana
 * w zbliżonym kolorze.
 */
const wyglad = () => ({
  plik: plikWzoru(S.marka, S.dekor),
  faktura: fakturaDekoru(S.marka, S.dekor, kolorDekoru(S.dekor, S.marka)),
});

/* ═════════════════════════════════════════════════════ adres */

const slug = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function czytajURL() {
  const p = new URLSearchParams(location.search);
  if (!p.toString()) return;
  const liczby = ['L', 'W', 'H', 'sL', 'gap', 'sW', 'ins', 'n', 'holes'];
  for (const k of liczby) {
    const v = liczba(p.get(k));
    if (Number.isFinite(v)) S[k] = v;
  }
  const tryb = p.get('mode');
  if (tryb === 'top' || tryb === 'under' || tryb === 'int') S.mode = tryb;
  if (p.get('mont')) S.mont = p.get('mont') === '1';
  if (p.get('reuse')) S.reuse = p.get('reuse') === '1';
  if (p.get('left')) S.left = p.get('left') === '1';
  if (p.get('right')) S.right = p.get('right') === '1';

  // Personalizacja (10.12.2026) — każdy parametr opcjonalny w adresie.
  for (const k of ['px', 'pz']) {
    const v = liczba(p.get(k));
    if (Number.isFinite(v)) S[k] = v;
  }
  for (const k of ['tx', 'oo', 'hb']) {
    const v = liczba(p.get(k));
    if (Number.isFinite(v)) S[k] = v;
  }
  if (p.get('legL')) S.legL = p.get('legL') === '1';
  if (p.get('legR')) S.legR = p.get('legR') === '1';
  if (p.get('chus') === 'L' || p.get('chus') === 'P') S.chus = p.get('chus');
  // Wieszaki: „60.40@25" = 60 cm na środku i 40 cm 25 cm od lewej krawędzi.
  if (p.get('rails')) {
    S.rails = p
      .get('rails')
      .split('.')
      .map((t) => {
        const [d, x] = t.split('@');
        return { d: Number(d), x: x === undefined ? null : Number(d) / 2 - S.L / 2 + liczba(x) };
      });
  }

  const d = (p.get('d') || '').split(':');
  if (d.length === 3) {
    const f = FIRMY.find((x) => x.slug === d[0]);
    const nazwa = f && Object.keys(f.dekory || {}).find((n) => slug(n) === d[1]);
    if (nazwa) {
      S.marka = d[0];
      S.dekor = nazwa;
      S.grubosc = d[2];
    }
  }
}

function zapiszURL() {
  const p = new URLSearchParams({
    mode: S.mode,
    L: String(S.L),
    W: String(S.W),
    H: String(S.H),
    n: String(S.n),
    sL: String(S.sL),
    gap: String(S.gap),
    sW: String(S.sW),
    ins: String(S.ins),
    holes: String(S.holes),
    mont: S.mont ? '1' : '0',
    reuse: S.reuse ? '1' : '0',
    left: S.left ? '1' : '0',
    right: S.right ? '1' : '0',
    d: `${S.marka}:${slug(S.dekor)}:${S.grubosc}`,
  });
  if (S.px !== null) p.set('px', String(S.px));
  if (S.pz !== null) p.set('pz', String(S.pz));
  if (S.tx) p.set('tx', String(S.tx));
  if (S.oo) p.set('oo', String(S.oo));
  if (S.rails.length) {
    p.set('rails', S.rails.map((r) => (r.x === null ? String(r.d) : `${r.d}@${odLewejWieszaka(r)}`)).join('.'));
  }
  if (S.legL) p.set('legL', '1');
  if (S.legR) p.set('legR', '1');
  if (iloscNog(S)) p.set('hb', String(S.hb));
  if (S.chus) p.set('chus', S.chus);
  history.replaceState(null, '', `${location.pathname}?${p}`);
}

/* ═════════════════════════════════════════════════════ przeliczanie */

/** Wieszak: odległość jego lewego końca od lewej krawędzi blatu (cm). */
const odLewejWieszaka = (r) => Math.round((S.L / 2 + (r.x ?? 0) - r.d / 2) * 2) / 2;

/*
 * ZALEŻNOŚCI MIĘDZY OPCJAMI — rozwiązywane SAMODZIELNIE, z krótką notką,
 * zamiast okna, które blokuje stronę i każe klientowi coś poprawiać.
 *   • wieszak to szczelina w listwie: bez listwy (albo przy zbyt niskiej)
 *     wieszaki znikają,
 *   • noga boczna zamyka swoją stronę — pogrubienie tego boku wyłączamy.
 */
function pilnujZaleznosci() {
  if (S.rails.length && !moznaWieszak(S)) {
    S.rails = [];
    notaZaleznosci = `Wieszaki zdjęte — potrzebują listwy z przodu o wysokości co najmniej ${WIESZAK_MIN_H} cm.`;
  }
  if (S.legL && S.left) S.left = false;
  if (S.legR && S.right) S.right = false;
}

function przelicz(przebuduj = true) {
  zacisnij(S);
  pilnujZaleznosci();
  FORMATKI = formatki(S);
  W = wycenUmywalke({ firma: firma(), stan: S, stawki });
  zapiszURL();
  if (podglad && przebuduj) podglad.build(FORMATKI);
  rysuj();
  kontrolki();
}

/* ═════════════════════════════════════════════════════ rysowanie */

function rysuj() {
  rysujCene();
  rysujFormatki();
  rysujRozbicie();
  rysujOdczyt();
  rysujOstrzezenia();
  rysujPolowke();
  rysujPodsumowanie();
}

/*
 * PODSUMOWANIE (wzorzec konfiguratorów, 10.12.2026) — wszystkie wybory
 * w jednym miejscu, przed formularzem. Każdy wiersz ma „Zmień", który
 * przenosi do swojej sekcji. Kwoty tu nie ma: cena jest po kontakcie.
 */
function rysujPodsumowanie() {
  const box = $('#podsum');
  if (!box) return;
  const rodzaj = S.mode === 'int' ? 'Zlew wycięty w kamieniu' : S.mode === 'under' ? 'Blat pod umywalkę podblatową' : 'Blat pod umywalkę nablatową';
  const ile =
    S.mode === 'int'
      ? S.n === 2 ? 'dwa zlewy' : 'jeden zlew'
      : `${S.n} ${S.n === 1 ? 'umywalka' : 'umywalki'}`;
  const wyciecie = S.mode === 'top' ? '' : ` · ${S.mode === 'int' ? 'zlew' : 'otwór'} ${fd(S.sL)} × ${fd(S.sW)} cm`;
  const boki = S.left && S.right ? 'oba boki' : S.left ? 'lewy bok' : S.right ? 'prawy bok' : 'bez boków';
  const pozycja =
    S.px === null && S.pz === null
      ? 'na środku'
      : `${fd(ranty(S).lewy)} cm od lewej, ${fd(ranty(S).zPrzodu)} cm od przodu`;
  const kran = S.holes ? `otwory na kran: ${S.holes}` : 'bez otworu na kran';
  const dodatki = [
    ...(S.rails.length ? [S.rails.map((r) => `wieszak ${r.d} cm`).join(', ')] : []),
    ...(iloscNog(S) ? [iloscNog(S) > 1 ? 'nogi boczne' : S.legL ? 'noga lewa' : 'noga prawa'] : []),
    ...(S.oo ? [`otwory dodatkowe: ${S.oo}`] : []),
    ...(S.chus ? ['wyżłobienie na chusteczki'] : []),
    S.mont ? 'z montażem u klienta' : 'odbiór w zakładzie',
  ];
  const wiersze = [
    ['Rodzaj', rodzaj, 's-wymiary'],
    ['Blat', `${fd(S.L)} × ${fd(S.W)} cm`, 's-wymiary'],
    ['Obrzeże', grube(S) ? `listwa ${fd(S.H)} cm (${boki})` : 'krawędź — sama płyta', 's-obrzeze'],
    ['Umywalka', `${ile}${wyciecie} · ${pozycja} · ${kran}`, 'sinkCard'],
    ['Kamień', `${nazwaMarki(S.marka)} · ${S.dekor}, płyta ${fd(Number(S.grubosc) / 10)} cm`, 's-kamien'],
    ['Dodatki', dodatki.join(' · '), 's-dodatki'],
  ];
  if (W?.ok && W.indywidualne.length) {
    wiersze.push(['Wycena indywidualna', W.indywidualne.map((x) => x.nazwa.toLowerCase()).join(', ') + ' — doliczymy po ustaleniu szczegółów', 's-dodatki']);
  }
  const esc = (t) => String(t).replace(/[<>&"]/g, (z) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[z]));
  box.innerHTML = wiersze
    .map(([e, w, sek]) => `<div><dt>${e}</dt><dd>${esc(w)}</dd><dd class="zmien"><a href="#${sek}" data-sekcja="${sek}">Zmień</a></dd></div>`)
    .join('');
  $('#podsumAkcja').innerHTML = !W?.ok || wyslane
    ? ''
    : `<button class="btn acc" id="doFormP" style="width:100%;margin-top:12px">${cenaUkryta() ? 'Pokaż cenę i wyślij zapytanie' : 'Wyślij zapytanie'}</button>`;
}

/*
 * JEDNO miejsce, które decyduje o tym, czy klient widzi kwoty.
 *
 * Kto już raz zostawił kontakt, widzi ceny od razu — także przy kolejnej
 * wizycie i po każdej zmianie konfiguracji (zlecenie Dawida, 23.11.2026).
 * Bramka ma zebrać kontakt RAZ, a nie męczyć tego samego człowieka przy
 * każdym ruchu suwaka.
 *
 * Warunek siedzi w funkcji, a nie w dwóch kopiach, bo przy dwóch kopiach
 * karta ceny i rozbicie potrafią pokazywać co innego — tak właśnie było
 * przez chwilę przy pierwszym podejściu.
 */
const cenaUkryta = () => CENA_PO_FORMULARZU && !wyslane && !znanyKlient();

function rysujCene() {
  const box = $('#total');
  const mbar = $('#mbar');
  if (!W?.ok) {
    box.innerHTML = `<div class="tl">Cena</div><p class="info">${W?.blad || 'Policzymy tę konfigurację indywidualnie — proszę zadzwonić.'}</p>`;
    mbar.innerHTML = '';
    return;
  }

  const ukryta = cenaUkryta();

  if (ukryta) {
    box.innerHTML =
      `<div class="tl">Cena orientacyjna</div>` +
      `<div class="zamek">` +
      `<div class="big">— — —<small> zł brutto</small></div>` +
      `<p>Wycena jest gotowa. Zostaw kontakt, a pokażemy kwotę od razu i wyślemy całe zestawienie na e-mail.</p>` +
      `<button class="btn acc" id="doForm">Pokaż cenę i wyślij zapytanie</button>` +
      `</div>`;
    // Zamknięta cena: bez wielkiej cyfry, więc i bez ozdobnego kroju —
    // inaczej „Wycena gotowa" łamało się na dwie linie i nachodziło na przycisk.
    mbar.innerHTML =
      `<div class="mbar-info"><b>Wycena gotowa</b><span>zostaw kontakt, pokażemy kwotę</span></div>` +
      `<button class="btn acc" id="doFormM">Pokaż cenę</button>`;
    return;
  }

  const udzialy = W.udzialy;
  box.innerHTML =
    `<div class="tl">Cena orientacyjna</div>` +
    `<div class="big">${Math.round(W.razemZaokr).toLocaleString('pl-PL')} zł <small>brutto</small></div>` +
    `<div class="sub">netto ${zl(W.razemNetto)} · VAT ${Math.round(W.stawkaVat * 100)}% · ` +
    `${f2(W.m2Formatek)} m² kamienia w ${FORMATKI.length} ${FORMATKI.length === 1 ? 'formatce' : 'formatkach'}</div>` +
    `<div class="split">${udzialy
      .map((u) => `<i style="width:${u.procent.toFixed(2)}%;background:${KOLORY_POZYCJI[u.id] || 'var(--mute)'}" title="${u.nazwa}"></i>`)
      .join('')}</div>` +
    `<div class="legend">${udzialy
      .map((u) => `<span><i class="key" style="background:${KOLORY_POZYCJI[u.id] || 'var(--mute)'}"></i>${krotko(u.id)} ${Math.round(u.procent)}%</span>`)
      .join('')}</div>` +
    (W.indywidualne.length
      ? `<p class="info">+ wycena indywidualna: ${W.indywidualne.map((x) => x.nazwa.toLowerCase()).join(', ')}.</p>`
      : '') +
    // Powitanie dla kogoś, kto zostawił kontakt wcześniej — razem z wyjściem
    // z pamięci, bo telefon bywa wspólny i nie zawsze patrzy ta sama osoba.
    (!wyslane && znanyKlient()
      ? `<p class="znany-klient">` +
        (imieKlienta() ? `Witamy ponownie, ${imieKlienta()}. ` : 'Witamy ponownie. ') +
        `Kwoty widać od razu — kontakt już mamy. ` +
        `<button type="button" class="link-zmien" id="toNieJa">to nie ja</button></p>`
      : '') +
    (wyslane
      ? `<div class="row"><a class="btn" href="tel:+48796991128" data-miejsce="umywalka-cena">Zadzwoń 796 991 128</a></div>`
      : `<div class="row"><button class="btn acc" id="doForm">Wyślij zapytanie</button></div>`);

  mbar.innerHTML =
    `<div><b>${zl(W.razemZaokr)}</b> <span>brutto</span></div>` +
    (wyslane
      ? `<a class="btn" href="tel:+48796991128" data-miejsce="umywalka-pasek">Zadzwoń</a>`
      : `<button class="btn acc" id="doFormM">Wyślij zapytanie</button>`);
}

const krotko = (id) =>
  ({
    material: 'Kamień',
    pogrubienie: 'Krawędź',
    niecka: 'Zlew',
    podblatowa: 'Wycięcie',
    otwory: 'Otwory',
    otworyDod: 'Otwory dod.',
    wieszaki: 'Wieszaki',
    nogi: 'Nogi',
    wyzlobienie: 'Wyżłobienie',
    montaz: 'Montaż',
  })[id] || id;

function rysujFormatki() {
  $('#cut').innerHTML = FORMATKI.map(
    (x) =>
      `<tr data-k="${x.k}"><td><span class="no">${x.i}</span></td><td>${x.n}${x.cut ? ' <em>z wycinki</em>' : ''}</td>` +
      `<td class="r nw">${fd(x.a)} × ${fd(x.b)}</td><td class="r">${x.q}</td><td class="r nw">${f2(x.m)}</td></tr>`
  ).join('');

  const sztuk = FORMATKI.reduce((s, x) => s + x.q, 0);
  const plyta = W?.ok ? W.plyta : null;
  $('#cutF').innerHTML =
    `<tr><td></td><td>Razem</td><td></td><td class="r">${sztuk}</td><td class="r nw">${f2(W?.m2Formatek || 0)}</td></tr>` +
    (W?.ok
      ? `<tr><td></td><td colspan="3">Materiał do kupienia: ${opisPlyty(W)}${plyta ? ` (${fd(plyta.w)} × ${fd(plyta.h)} cm)` : ''}</td>` +
        `<td class="r nw">${f2(W.m2Platne)}</td></tr>`
      : '');
}

/** „pół płyty" zamiast „2,56 m² materiału" — tak to widzi kamieniarz. */
function opisPlyty(w) {
  const p = w.pak || {};
  if (p.polowka && !p.plytyPelne) return 'pół płyty';
  if (p.polowka) return `${p.plytyPelne} i pół płyty`;
  return `${p.plytyPelne} ${p.plytyPelne === 1 ? 'płyta' : p.plytyPelne < 5 ? 'płyty' : 'płyt'}`;
}

function rysujRozbicie() {
  const karta = $('#brkCard');
  if (!W?.ok) return (karta.hidden = true);

  if (cenaUkryta()) {
    karta.hidden = false;
    $('#brk').innerHTML =
      `<p class="info">Rozbicie ceny pokażemy razem z kwotą — po zostawieniu kontaktu. ` +
      `Zawsze widać, za co dokładnie się płaci: kamień, wykonanie, montaż.</p>`;
    return;
  }

  karta.hidden = false;
  $('#brk').innerHTML =
    W.pozycje
      .filter((p) => p.brutto > 0 || p.wCenie)
      .map(
        (p) =>
          `<div class="bi"><i class="key" style="background:${KOLORY_POZYCJI[p.id] || 'var(--mute)'}"></i>` +
          `<div><b>${p.nazwa}</b><small>${opisPozycji(p)}</small></div>` +
          `<span class="v">${p.wCenie ? 'w cenie' : zl(p.brutto)}</span></div>`
      )
      .join('') +
    W.indywidualne
      .map(
        (x) =>
          `<div class="bi"><i class="key" style="background:var(--line)"></i>` +
          `<div><b>${x.nazwa}</b><small>${x.ilosc} szt. · cenę podamy po ustaleniu szczegółów</small></div>` +
          `<span class="v">wycena indywidualna</span></div>`
      )
      .join('') +
    `<div class="bi tot"><span></span><div><b>Razem brutto</b>` +
    `<small>w tym VAT ${Math.round(W.stawkaVat * 100)}%: ${zl(W.razem - W.razemNetto)} · netto ${zl(W.razemNetto)}</small></div>` +
    `<span class="v">${zl(W.razemZaokr)}</span></div>`;
}

/**
 * Opis pozycji BEZ stawek warsztatu — klient widzi ilość i czego dotyczy,
 * a nie po ile liczymy metr bieżący.
 */
function opisPozycji(p) {
  if (p.id === 'material') return `${opisPlyty(W)} · ${f2(W.m2Platne)} m²`;
  if (p.id === 'pogrubienie') return `cięcie pod kątem, klejenie i poler: ${f2(p.ilosc)} m krawędzi`;
  if (p.id === 'niecka') return p.ilosc > 1 ? 'dwa zlewy: ścianki, spadek, poler wnętrza' : 'ścianki, dno ze spadkiem, poler wnętrza';
  if (p.id === 'otwory' || p.id === 'otworyDod' || p.id === 'wieszaki' || p.id === 'nogi') return `${p.ilosc} szt.`;
  if (p.id === 'wyzlobienie') return `${WYZLOBIENIE.a} × ${WYZLOBIENIE.b} cm`;
  if (p.id === 'montaz') return 'dojazd, wniesienie, poziomowanie, silikonowanie';
  if (p.id === 'projekt') return 'projekt do zatwierdzenia i pomiar przed wykonaniem';
  return '';
}

function rysujOdczyt() {
  $('#rd1').textContent = `${fd(S.L)} × ${fd(S.W)} × ${fd(S.H)} cm`;
  const opisKamienia = `${firma().nazwa} ${S.dekor}, płyta ${fd(plytaCm(S))} cm`;
  const opisRodzaju =
    S.mode === 'int'
      ? S.n > 1
        ? `${S.n} zlewy ${fd(S.sL)} × ${fd(S.sW)}, mostek ${fd(S.gap)} · `
        : `zlew ${fd(S.sL)} × ${fd(S.sW)} · `
      : S.mode === 'under'
        ? `${S.n > 1 ? `${S.n} otwory` : 'otwór'} pod podblatową ${fd(S.sL)} × ${fd(S.sW)} · `
        : `pod ${S.n > 1 ? `${S.n} umywalki nablatowe` : 'umywalkę nablatową'} · `;
  $('#rd2').textContent = opisRodzaju + opisKamienia;

  $('#hint').textContent =
    $('#ex').getAttribute('aria-pressed') === 'true' ? 'Numery jak na liście formatek' : 'Przeciągnij, aby obrócić';
}

function rysujOstrzezenia() {
  const r = ranty(S);
  // Przy przesuniętej umywalce ranty po bokach (i z przodu/z tyłu) są różne.
  const boki = r.lewy === r.prawy ? `${fd(r.bok)} cm po bokach` : `${fd(r.lewy)} cm z lewej, ${fd(r.prawy)} cm z prawej`;
  const przodTyl = r.zPrzodu === r.tyl ? `${fd(r.przod)} cm z przodu i z tyłu` : `${fd(r.zPrzodu)} cm z przodu, ${fd(r.tyl)} cm z tyłu`;
  if (zOtworem(S)) {
    $('#sinkInfo').textContent =
      S.mode === 'under'
        ? `Otwór ${fd(S.sL)} × ${fd(S.sW)} cm z wypolerowaną krawędzią. ` +
          `Rant: ${boki}${S.n > 1 ? `, ${fd(S.gap)} cm między otworami` : ''}, ${przodTyl}.`
        : `Dno${S.n > 1 ? ' każdego zlewu' : ''}: płyta spadkowa ${fd(S.sL)} × ${fd(S.sW - S.ins)}` +
          `${S.ins > 0 ? ` + wstawka ${fd(S.sL)} × ${fd(S.ins)}` : ''}. ` +
          `Rant: ${boki}${S.n > 1 ? `, mostek ${fd(S.gap)} cm` : ''}, ${przodTyl}.`;
  }

  const lista = ostrzezeniaWykonawcze(S);

  $('#warnTop').innerHTML = lista
    .map((x) => `<p class="${x.rodzaj === 'info' ? 'info' : 'warn'}">${x.tekst}</p>`)
    .join('');
}

/**
 * Połówka płyty — jedyne miejsce, gdzie kalkulator sam coś radzi.
 * Bez kwot przed formularzem: „o połowę mniej kamienia", nie „mniej o 2 000 zł".
 */
function rysujPolowke() {
  const box = $('#polowka');
  if (!W?.ok) return (box.innerHTML = '');

  const znak = znacznikPolowki(W.pak);
  if (znak) {
    box.innerHTML = `<p class="ok-znak">✓ ${znak.tekst} — kamień w najtańszym wariancie zakupu.</p>`;
    return;
  }

  const rada = podpowiedzPolowki({ stan: S, pak: W.pak, plyta: W.plyta });
  if (!rada) return (box.innerHTML = '');

  box.innerHTML =
    `<div class="polowka"><p>${rada.tekst}</p>` +
    (rada.akcja ? `<button class="btn acc" id="ustawPolowke">${rada.akcja.etykieta}</button>` : '') +
    `</div>`;
  if (rada.akcja) {
    $('#ustawPolowke').addEventListener('click', () => {
      S.L = rada.akcja.zmiana.L;
      S.sL = Math.min(S.sL, S.L - 10);
      ga.start(S.mode);
      przelicz();
    });
  }
}

/* ═════════════════════════════════════════════════════ kontrolki */

function wierszWymiaru(k) {
  return (
    `<div class="dim" id="d-${k}"><div class="dl"><label for="n-${k}">${DIM[k]}</label>` +
    `<span class="num"><input id="n-${k}" data-k="${k}" type="text" inputmode="decimal" autocomplete="off"><i>cm</i></span></div>` +
    `<input id="r-${k}" data-k="${k}" type="range" step="0.5" aria-label="${DIM[k]}">` +
    // Zakres pod suwakiem — klient widzi od razu, ile wolno, zamiast
    // zgadywać, dlaczego suwak nie idzie dalej.
    `<div class="mm" aria-hidden="true"><span id="mn-${k}"></span><span id="mx-${k}"></span></div></div>`
  );
}

function kontrolki() {
  const l = limity(S);
  const int = S.mode === 'int';

  // Najpierw sekcje rysowane z HTML-a — suwaki w nich ustawia pętla niżej.
  rysujObrzeze();
  rysujPozycje();
  rysujDodatki();

  $('#d-gap').hidden = S.n < 2 || S.mode === 'top';
  $('label[for=n-sL]').textContent =
    (S.n > 1 ? 'Szerokość każdego ' : 'Szerokość ') + (int ? 'zlewu' : 'otworu');
  $('label[for=n-sW]').textContent = int ? 'Głębokość zlewu (od przodu)' : 'Głębokość otworu (od przodu)';
  $('label[for=n-gap]').textContent = int ? 'Mostek między zlewami' : 'Odstęp między umywalkami';

  for (const k of ['L', 'W', 'H', 'sL', 'gap', 'sW', 'ins', 'hb']) {
    const n = $('#n-' + k);
    const r = $('#r-' + k);
    if (!n || !r) continue;
    if (document.activeElement !== n) n.value = String(S[k]).replace('.', ',');
    r.min = l[k][0];
    r.max = l[k][1];
    $('#mn-' + k).textContent = `min. ${fd(l[k][0])} cm`;
    $('#mx-' + k).textContent = `maks. ${fd(l[k][1])} cm`;
    r.value = S[k];
    r.style.setProperty('--p', ((S[k] - l[k][0]) / Math.max(0.001, l[k][1] - l[k][0])) * 100 + '%');
  }

  /*
   * Karta „zlew" obsługuje teraz trzy rodzaje: zlew wycięty w kamieniu,
   * otwór pod umywalkę podblatową i miski nablatowe. Przy nablatowej nie
   * ma czego wycinać, więc zostaje sam wybór liczby umywalek.
   */
  $('#sinkCard').hidden = false;
  $('#reuseRow').hidden = !int;
  $('#sinkTytul').textContent = int ? 'Zlew w kamieniu' : S.mode === 'under' ? 'Umywalki podblatowe' : 'Umywalki nablatowe';
  $('#d-sL').hidden = S.mode === 'top';
  $('#d-sW').hidden = S.mode === 'top';
  $('#d-ins').hidden = !int;
  rysujLiczbeUmywalek();
  document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === S.mode)));
  document.querySelectorAll('[data-side]').forEach((b) => b.setAttribute('aria-pressed', String(!!S[b.dataset.side])));
  document.querySelectorAll('[data-pre]').forEach((b) => {
    const [a, c] = b.dataset.pre.split(',').map(Number);
    b.setAttribute('aria-pressed', String(a === S.L && c === S.W));
  });

  $('#hn').textContent = S.holes;
  $('#mont').checked = !!S.mont;
  $('#reuse').checked = !!S.reuse;
  $('#holeHint').textContent =
    S.n > 1 ? `bateria Ø35 przy każdej umywalce — do ${maksOtworowKran(S)} szt.` : 'bateria Ø35, osobne kurki — do 3 szt.';

  rysujKamienie();
  rysujGrubosci();
}

/* ─────────────── personalizacja (10.12.2026) ─────────────── */

function rysujObrzeze() {
  const listwa = grube(S);
  document.querySelectorAll('[data-obrz]').forEach((b) => {
    b.setAttribute('aria-pressed', String((b.dataset.obrz === 'listwa') === listwa));
    // Zlew wycięty w kamieniu potrzebuje ścianek — bez listwy nie ma niecki.
    if (b.dataset.obrz === 'krawedz') b.disabled = S.mode === 'int';
  });
  $('#obrzNota').innerHTML =
    (S.mode === 'int' ? `<p class="info">Przy zlewie w kamieniu listwa jest konieczna — z niej są ścianki zlewu.</p>` : '') +
    (notaZaleznosci ? `<p class="info nota-zal">${notaZaleznosci}</p>` : '');
  $('#wysBlok').hidden = !listwa;
  $('#bokiBlok').hidden = !listwa;
  const std = wysokosciStd();
  const wlasna = wlasnaWysokosc || !std.includes(S.H);
  $('#wysokosci').innerHTML =
    std.map((h) => `<button class="chip" data-wys="${h}" aria-pressed="${String(!wlasna && S.H === h)}">${h} cm</button>`).join('') +
    `<button class="chip" data-wys="wlasna" aria-pressed="${String(wlasna)}">Personalizacja</button>`;
  $('#dimsH').hidden = !wlasna;
}

/** Wiersz suwaka pozycji: liczba + suwak + zakres + „Na środek". */
function wierszPozycji(id, etykieta) {
  return (
    `<div class="dim" id="d-${id}"><div class="dl"><label for="n-${id}">${etykieta}</label>` +
    `<span class="num"><input id="n-${id}" data-poz="${id}" type="text" inputmode="decimal" autocomplete="off"><i>cm</i></span></div>` +
    `<input id="r-${id}" data-poz="${id}" type="range" step="0.5" aria-label="${etykieta}">` +
    `<div class="mm"><span id="mn-${id}"></span><button type="button" class="na-srodek" data-srodek="${id}">Na środek</button><span id="mx-${id}"></span></div></div>`
  );
}

/** Wartość i granice pozycji — wspólne dla suwaków umywalki, kranu i wieszaków. */
function pozycja(id) {
  const gp = granicePozycji(S);
  const sr = pozycjaSrodek(S);
  if (id === 'px') return { v: S.px ?? sr.px, min: gp.px[0], max: gp.px[1], srodek: S.px === null };
  if (id === 'pz') return { v: S.pz ?? sr.pz, min: gp.pz[0], max: gp.pz[1], srodek: S.pz === null };
  if (id === 'tx') {
    const m = Math.max(0, S.sL / 2 - 3);
    return { v: S.tx, min: -m, max: m, srodek: !S.tx };
  }
  const i = Number(id.replace('rail', ''));
  const r = S.rails[i];
  if (!r) return null;
  return { v: odLewejWieszaka(r), min: 5, max: Math.max(5, S.L - r.d - 5), srodek: r.x === null };
}

function ustawPozycje(id, v) {
  if (id === 'px' || id === 'pz') S[id] = v;
  else if (id === 'tx') S.tx = v;
  else {
    const r = S.rails[Number(id.replace('rail', ''))];
    if (r) r.x = v + r.d / 2 - S.L / 2;
  }
}

function odswiezSuwakPozycji(id) {
  const n = $('#n-' + id);
  const r = $('#r-' + id);
  const p = pozycja(id);
  if (!n || !r || !p) return;
  if (document.activeElement !== n) n.value = String(Math.round(p.v * 2) / 2).replace('.', ',');
  r.min = p.min;
  r.max = p.max;
  r.value = p.v;
  r.style.setProperty('--p', ((p.v - p.min) / Math.max(0.001, p.max - p.min)) * 100 + '%');
  $('#mn-' + id).textContent = `min. ${fd(p.min)} cm`;
  $('#mx-' + id).textContent = `maks. ${fd(p.max)} cm`;
  const sr = r.parentElement.querySelector('[data-srodek]');
  if (sr) sr.setAttribute('aria-pressed', String(p.srodek));
}

function rysujPozycje() {
  document.querySelectorAll('[data-sinktab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.sinktab === zakladkaZlewu)));
  document.querySelectorAll('#sinkCard [data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== zakladkaZlewu));
  ['px', 'pz', 'tx'].forEach(odswiezSuwakPozycji);
  $('#d-tx').hidden = !S.holes;
}

/** Karta jednej opcji dodatkowej: rysunek, nazwa, przełącznik, treść po włączeniu. */
function kartaOpcji({ id, rysunek, tytul, opis, wlaczona, klucz, tresc = '' }) {
  const bezStawki = klucz && !stawkaUstawiona(stawki[klucz]);
  return (
    `<div class="opcja${wlaczona ? ' on' : ''}" id="op-${id}">` +
    `<div class="opcja-gl"><span class="rys" aria-hidden="true">${rysunek}</span>` +
    `<span class="opcja-tx"><b>${tytul}</b><small>${opis}</small>` +
    (bezStawki ? `<em class="indyw">wycena indywidualna</em>` : '') +
    `</span><button class="przelacz" data-dodaj="${id}" aria-pressed="${String(wlaczona)}">${wlaczona ? 'Dodane' : 'Dodaj'}</button></div>` +
    (wlaczona && tresc ? `<div class="opcja-tresc">${tresc}</div>` : '') +
    `</div>`
  );
}

const RYS = {
  rails: `<svg viewBox="0 0 60 40"><path d="M4 12 L40 4 L56 10 L20 18 Z M4 12 L4 24 L20 30 L20 18 M20 30 L56 22 L56 10"/><path d="M26 24 L48 19" stroke-width="2.4"/></svg>`,
  legs: `<svg viewBox="0 0 60 40"><path d="M4 10 L40 4 L56 9 L20 15 Z M4 10 L4 13 L20 18 L56 12 L56 9"/><path d="M8 13 L8 38 M14 15 L14 38 M50 13 L50 34 M56 12 L56 32"/></svg>`,
  oo: `<svg viewBox="0 0 60 40"><path d="M4 18 L40 8 L56 14 L20 24 Z"/><ellipse cx="30" cy="15" rx="3" ry="1.6"/><ellipse cx="40" cy="13" rx="3" ry="1.6"/><path d="M30 15 L30 6 L34 5"/></svg>`,
  chus: `<svg viewBox="0 0 60 40"><path d="M4 18 L40 8 L56 14 L20 24 Z"/><path d="M30 14 L42 11 L46 13 L34 16 Z" stroke-width="1.6"/></svg>`,
};

let podpisDodatkow = '';
function rysujDodatki() {
  const wz = miejsceWyzlobienia(S);
  // Przerysowujemy tylko przy zmianie UKŁADU — inaczej suwak wieszaka
  // gubiłby palec w połowie przeciągania.
  const podpis = JSON.stringify([
    S.rails.map((r) => [r.d, r.x === null]),
    S.legL, S.legR, S.oo, S.chus, wz?.miesci, S.L, moznaWieszak(S), notaZaleznosci,
    ['umywalkaWieszak', 'umywalkaNoga', 'umywalkaWyzlobienie', 'otwor'].map((k) => stawkaUstawiona(stawki[k])),
  ]);
  if (podpis !== podpisDodatkow) {
    podpisDodatkow = podpis;
    const wieszaki = S.rails
      .map((r, i) => {
        const dlug = DLUGOSCI_WIESZAKA.filter((d) => d <= S.L - 10)
          .map((d) => `<button class="chip" data-rail-d="${i}:${d}" aria-pressed="${String(r.d === d)}">${d} cm</button>`)
          .join('');
        return (
          `<div class="wieszak"><div class="dl"><b>Wieszak ${i + 1}</b>` +
          `<button type="button" class="usun" data-rail-del="${i}" aria-label="Usuń wieszak ${i + 1}">Usuń</button></div>` +
          `<div class="lbl">Długość</div><div class="chips">${dlug}</div>` +
          `<div class="lbl">Pozycja</div><div class="chips">` +
          `<button class="chip" data-rail-poz="${i}:c" aria-pressed="${String(r.x === null)}">Wyśrodkowany</button>` +
          `<button class="chip" data-rail-poz="${i}:w" aria-pressed="${String(r.x !== null)}">Personalizacja</button></div>` +
          (r.x !== null ? wierszPozycji('rail' + i, 'Od lewej krawędzi blatu') : '') +
          `</div>`
        );
      })
      .join('');
    const nogiTresc =
      `<div class="chips"><button class="chip" data-leg="L" aria-pressed="${String(S.legL)}">Lewa</button>` +
      `<button class="chip" data-leg="P" aria-pressed="${String(S.legR)}">Prawa</button></div>` +
      `<div class="lbl">Wysokość blatu od podłogi</div><div class="chips">` +
      [80, 85, 90].map((h) => `<button class="chip" data-hb="${h}" aria-pressed="${String(S.hb === h)}">${h} cm</button>`).join('') +
      `</div>${wierszWymiaru('hb')}` +
      `<p class="info">Noga zamyka bok blatu, więc pogrubienie tego boku wyłączamy. Kamień na nogę liczymy z tego samego wzoru.</p>`;
    $('#dodatki').innerHTML =
      kartaOpcji({
        id: 'rails',
        rysunek: RYS.rails,
        tytul: 'Wieszaki na ręczniki',
        opis: 'szczelina we froncie listwy',
        wlaczona: S.rails.length > 0,
        klucz: 'umywalkaWieszak',
        tresc:
          wieszaki +
          (S.rails.length < MAKS_WIESZAKOW
            ? `<button type="button" class="btn dodaj-kolejny" data-rail-add="1">+ Dodaj kolejny wieszak</button>`
            : ''),
      }) +
      kartaOpcji({
        id: 'legs',
        rysunek: RYS.legs,
        tytul: 'Nogi boczne',
        opis: 'z tego samego kamienia, lewa i/lub prawa',
        wlaczona: iloscNog(S) > 0,
        klucz: 'umywalkaNoga',
        tresc: nogiTresc,
      }) +
      kartaOpcji({
        id: 'oo',
        rysunek: RYS.oo,
        tytul: 'Otwory dodatkowe',
        opis: 'na dozownik mydła, mydelniczkę, kurek',
        wlaczona: S.oo > 0,
        klucz: 'otwor',
        tresc:
          `<div class="dl" style="min-height:48px"><span>Ile otworów</span>` +
          `<span class="step"><button data-oo="-1" aria-label="Mniej otworów dodatkowych">−</button><output>${S.oo}</output>` +
          `<button data-oo="1" aria-label="Więcej otworów dodatkowych">+</button></span></div>`,
      }) +
      kartaOpcji({
        id: 'chus',
        rysunek: RYS.chus,
        tytul: 'Wyżłobienie na pudełko chusteczek',
        opis: `zagłębienie ${WYZLOBIENIE.a} × ${WYZLOBIENIE.b} cm w blacie`,
        wlaczona: !!S.chus,
        klucz: 'umywalkaWyzlobienie',
        tresc:
          `<div class="lbl">Po której stronie umywalki</div><div class="chips">` +
          `<button class="chip" data-chus="L" aria-pressed="${String(S.chus === 'L')}">Z lewej</button>` +
          `<button class="chip" data-chus="P" aria-pressed="${String(S.chus === 'P')}">Z prawej</button></div>` +
          (wz && !wz.miesci
            ? `<p class="info">Obok umywalki zostaje tylko ${fd(Math.max(0, wz.pas))} cm — dokładne miejsce ustalimy na projekcie albo przesuniemy umywalkę.</p>`
            : ''),
      });
  }
  S.rails.forEach((r, i) => r.x !== null && odswiezSuwakPozycji('rail' + i));
}

/**
 * Wybór liczby umywalek. Ile się da, zależy od długości blatu — przy
 * krótkim nie ma gdzie postawić trzech, więc nie udajemy, że się da.
 */
function rysujLiczbeUmywalek() {
  const maks = maksUmywalek(S);
  const slowo = S.mode === 'int' ? ['Jeden zlew', 'Dwa zlewy'] : ['Jedna', 'Dwie', 'Trzy'];
  const opis = (i) =>
    S.mode === 'int'
      ? slowo[i - 1]
      : `${slowo[i - 1]} umywalk${i === 1 ? 'a' : i === 2 ? 'i' : 'i'}`;

  $('#nsink').innerHTML = [1, 2, 3]
    .slice(0, Math.max(1, maks))
    .map((i) => `<button data-n="${i}" aria-pressed="${String(i === S.n)}">${opis(i)}</button>`)
    .join('');

  const nota = $('#sinkInfo');
  if (S.mode === 'top' && nota) {
    nota.textContent =
      S.n > 1
        ? `${S.n} miski na blacie, odstęp ${fd(S.gap)} cm. Same umywalki kupuje Pan/Pani osobno.`
        : 'Miska stoi na blacie. Samą umywalkę kupuje Pan/Pani osobno.';
  }
}

function rysujKamienie() {
  $('#odcienie').innerHTML = ODCIENIE.map(
    (o) => `<button class="chip" data-odcien="${o.id}" aria-pressed="${String(odcienFiltr === o.id)}">${o.nazwa}</button>`
  ).join('');

  const szukaj = $('#szukajWzoru');
  szukaj.hidden = !pelnyKatalog;
  const fraza = slug(szukanyWzor);
  const lista = pelnyKatalog
    ? wszystkieDekory().filter((p) => !fraza || slug(p.dekor).includes(fraza))
    : POLECANE.filter((p) => FIRMY.some((f) => f.slug === p.marka) && (!odcienFiltr || p.odcien === odcienFiltr));
  $('#mats').innerHTML = lista
    .map((p) => {
      const f = fakturaDekoru(p.marka, p.dekor, kolorDekoru(p.dekor, p.marka));
      const wybrany = p.marka === S.marka && p.dekor === S.dekor;
      // Kropka pokazuje PRAWDZIWY wzór, jeśli mamy zdjęcie z katalogu.
      const mini = plikWzoru(p.marka, p.dekor, 'mini');
      const tlo = mini
        ? `background-image:url('${mini}');background-size:cover;background-position:center`
        : `background:radial-gradient(circle at 32% 30%,${f.sp[1] || f.sp[0]},${f.base} 45%,${f.vein} 150%)`;
      // Lupka otwiera całą płytę — w kropce 28 px wzoru nie widać.
      const lupa = mini
        ? `<span class="wzor-lupa" role="button" tabindex="-1" title="Zobacz całą płytę" aria-label="Zobacz całą płytę ${p.dekor}">⌕</span>`
        : '';
      return (
        `<button class="mat" data-dekor="${p.dekor}" data-marka="${p.marka}" data-grubosc="${p.grubosc}" aria-pressed="${String(wybrany)}">` +
        `<span class="dot" style="${tlo}"></span>` +
        `<span><b>${p.dekor}</b><small>${nazwaMarki(p.marka)}</small></span>${lupa}</button>`
      );
    })
    .join('') || (pelnyKatalog ? `<p class="info">Nie ma wzoru „${szukanyWzor.replace(/[<>&"]/g, '')}”. Proszę spróbować inną nazwę.</p>` : '');

  // Podgląd całej płyty: najechanie myszą, lupka albo przytrzymanie palca.
  for (const kafelek of $('#mats').querySelectorAll('.mat')) {
    podlaczPodglad(kafelek, {
      marka: kafelek.dataset.marka,
      dekor: kafelek.dataset.dekor,
      nazwaMarki: nazwaMarki(kafelek.dataset.marka),
    });
  }

  const ile = FIRMY.reduce((s, f) => s + Object.keys(f.dekory || {}).length, 0);
  $('#wszystkie').textContent = pelnyKatalog ? 'Pokaż krótką listę' : `Pokaż wszystkie wzory (${ile})`;
}

function wszystkieDekory() {
  const out = [];
  for (const f of FIRMY) {
    for (const nazwa of Object.keys(f.dekory || {})) {
      const g = grubosciDekoru(f, nazwa);
      if (!g.length) continue;
      out.push({ marka: f.slug, dekor: nazwa, grubosc: g[0], probka: probkaDekoru(f.slug, nazwa, kolorDekoru(nazwa, f.slug)) });
    }
  }
  return out.sort((a, b) => a.dekor.localeCompare(b.dekor, 'pl'));
}

function rysujGrubosci() {
  const dostepne = grubosciDekoru(firma(), S.dekor);
  $('#thick').innerHTML = dostepne
    .map(
      (g) =>
        `<button data-grubosc="${g}" aria-pressed="${String(g === S.grubosc)}">${fd(Number(g) / 10)} cm</button>`
    )
    .join('');
}

/* ═════════════════════════════════════════════════════ formularz */

function rysujFormularz() {
  const box = $('#leadBox');
  if (!W?.ok) {
    box.innerHTML = '';
    return;
  }

  if (wyslane) return rysujFinal(box);

  box.replaceChildren(
    formularzUmywalki({
      wycena: W,
      link: location.href,
      wizualizacja: () => zrobWizualizacje({ podglad, wycena: W }),
      poWyslaniu: (dane) => {
        wyslane = dane;
        $('#lead').scrollIntoView({ behavior: 'smooth', block: 'start' });
        rysuj();
        rysujFormularz();
      },
    })
  );

  // Zdarzenie „zobaczył formularz" dopiero przy pierwszym dotknięciu pola —
  // sam fakt, że formularz jest na stronie, niczego jeszcze nie mówi.
  box.addEventListener('focusin', () => ga.formularz(W?.razemZaokr), { once: true });
}

/**
 * FINAŁ — to, po co klient tu przyszedł.
 *
 * Ładny obrazek jego umywalki, kwota, co jest w cenie i co dalej. Obrazek
 * da się pobrać albo wysłać dalej jednym tapnięciem: pierwsze, co robi
 * człowiek z taką wyceną, to pokazuje ją drugiej osobie w domu.
 */
function rysujFinal(box) {
  const obraz = wyslane.obraz;
  // Po wysłaniu nagłówek „Zapytanie o tę umywalkę" przestaje być prawdą.
  const tytul = document.querySelector('#lead h2');
  if (tytul) tytul.textContent = 'Twoja umywalka';
  box.replaceChildren();
  box.append(potwierdzenieWyslania({ ...wyslane, mailWyslany: wyslane.mailWyslany }));

  const final = document.createElement('div');
  final.className = 'final';
  final.innerHTML =
    (obraz?.dataURL
      ? `<figure class="final-obraz">` +
        `<img src="${obraz.dataURL}" id="obrazFinal" alt="Wizualizacja Twojej umywalki ${W.stan.L} × ${W.stan.W} cm, ${W.dekor}">` +
        `<figcaption>Dotknij obrazka, żeby zapisać go w telefonie.</figcaption>` +
        `</figure>`
      : '') +
    `<div class="final-cena">` +
    `<div class="tl">Twoja umywalka</div>` +
    `<div class="big">${Math.round(W.razemZaokr).toLocaleString('pl-PL')} zł <small>brutto</small></div>` +
    `<div class="sub">${W.stan.mont ? 'z montażem (VAT 8% — lokal mieszkalny)' : 'odbiór własny z zakładu (VAT 23%)'}</div>` +
    `<ul class="final-linie">` +
    W.linieKlienta
      .map(
        (l) =>
          `<li><span>${l.nazwa}</span><b>${l.wCenie ? 'w cenie' : zl(Math.round(l.brutto))}</b></li>`
      )
      .join('') +
    `</ul>` +
    (W.tanszaWersja && W.tanszaWersja < W.razemZaokr
      ? `<p class="info">Tańsza wersja: ten sam kamień jako blat pod umywalkę nablatową — około <b>${zl(W.tanszaWersja)}</b>.</p>`
      : '') +
    `</div>` +
    `<div class="final-dalej">` +
    `<h3>Co dalej</h3>` +
    `<ol>` +
    `<li><b>Pomiar u klienta</b> — przyjeżdżamy z Prolinerem i mierzymy co do milimetra. W cenie.</li>` +
    `<li><b>Projekt 3D do zatwierdzenia</b> — widzi Pan/Pani dokładnie tę umywalkę przed cięciem. W cenie.</li>` +
    `<li><b>Wykonanie i montaż</b> — termin ustalamy przy zamówieniu.</li>` +
    `</ol>` +
    `<div class="row">` +
    (obraz?.dataURL ? `<button class="btn acc" id="pobierzObraz">Pobierz wizualizację</button>` : '') +
    (obraz?.blob ? `<button class="btn" id="udostepnijObraz" hidden>Wyślij dalej</button>` : '') +
    `<a class="btn" href="tel:+48796991128" data-miejsce="umywalka-final">Zadzwoń 796 991 128</a>` +
    `</div>` +
    `<p class="info">Wycena orientacyjna — wiążąca cena po pomiarze. Zestawienie poszło na podany adres e-mail.</p>` +
    `</div>`;
  box.append(final);

  if (obraz?.dataURL) {
    const zapisz = () => pobierz(obraz.dataURL, nazwaPliku(W));
    $('#pobierzObraz').addEventListener('click', zapisz);
    // Na telefonie obrazek jest mały — dotknięcie go zapisuje plik,
    // bo właśnie po to klient tam patrzy.
    $('#obrazFinal')?.addEventListener('click', zapisz);
  }
  const przyciskUdostepnij = $('#udostepnijObraz');
  if (przyciskUdostepnij && obraz?.blob && navigator.canShare) {
    // Pokazujemy tylko tam, gdzie system naprawdę to umie (telefony).
    try {
      const plik = new File([obraz.blob], nazwaPliku(W), { type: 'image/jpeg' });
      if (navigator.canShare({ files: [plik] })) {
        przyciskUdostepnij.hidden = false;
        przyciskUdostepnij.addEventListener('click', () =>
          udostepnij(obraz.blob, nazwaPliku(W), `Moja umywalka z kamienia — ${W.opis}`)
        );
      }
    } catch {
      /* brak obsługi — zostaje samo pobieranie */
    }
  }
}

/* ═════════════════════════════════════════════════════ zdarzenia UI */

const panel = $('#panel');

panel.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'szukajWzoru') {
    szukanyWzor = t.value;
    rysujKamienie();
    return;
  }
  if (t.dataset.poz) {
    const id = t.dataset.poz;
    const p = pozycja(id);
    const v = t.type === 'range' ? +t.value : liczba(t.value);
    if (p && Number.isFinite(v) && v >= p.min && v <= p.max) {
      ustawPozycje(id, v);
      przelicz();
    }
    return;
  }
  const k = t.dataset.k;
  if (!k) return;
  ga.start(S.mode);
  if (t.type === 'range') {
    S[k] = +t.value;
    przelicz();
  } else {
    const v = liczba(t.value);
    const l = limity(S)[k];
    if (Number.isFinite(v) && v >= l[0] && v <= l[1]) {
      S[k] = v;
      przelicz();
    }
  }
});

panel.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'mont' || t.id === 'reuse') {
    S[t.id] = t.checked;
    ga.start(S.mode);
    przelicz(t.id !== 'reuse');
    return;
  }
  const k = t.dataset.k;
  if (!k || t.type === 'range') return;
  const v = liczba(t.value);
  if (Number.isFinite(v)) S[k] = v;
  przelicz();
  t.value = String(S[k]).replace('.', ',');
});

panel.addEventListener('keydown', (e) => {
  const t = e.target;
  const k = t.dataset.k;
  if (!k || t.type === 'range' || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  e.preventDefault();
  S[k] = +S[k] + (e.key === 'ArrowUp' ? 0.5 : -0.5);
  przelicz();
  t.value = String(S[k]).replace('.', ',');
});

document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  notaZaleznosci = '';

  if (d.obrz) {
    if (d.obrz === 'krawedz' && S.mode !== 'int') {
      S.H = plytaCm(S);
      wlasnaWysokosc = false;
    } else if (d.obrz === 'listwa' && !grube(S)) {
      S.H = 15;
    }
    przelicz();
    return;
  }
  if (d.wys) {
    if (d.wys === 'wlasna') wlasnaWysokosc = true;
    else {
      wlasnaWysokosc = false;
      S.H = Number(d.wys);
    }
    przelicz();
    return;
  }
  if (d.sinktab) {
    zakladkaZlewu = d.sinktab;
    rysujPozycje();
    return;
  }
  if (d.srodek) {
    if (d.srodek === 'px' || d.srodek === 'pz') S[d.srodek] = null;
    else if (d.srodek === 'tx') S.tx = 0;
    else {
      const r = S.rails[Number(d.srodek.replace('rail', ''))];
      if (r) r.x = null;
    }
    przelicz();
    return;
  }
  if (d.dodaj) {
    const on = b.getAttribute('aria-pressed') === 'true';
    if (d.dodaj === 'rails') {
      if (on) S.rails = [];
      else {
        // Wieszak potrzebuje listwy — zamiast okna z błędem po prostu ją
        // dokładamy (albo podnosimy) i mówimy o tym jednym zdaniem.
        if (!moznaWieszak(S)) {
          S.H = Math.max(12, S.H);
          notaZaleznosci = `Dodaliśmy listwę ${fd(S.H)} cm — wieszak to szczelina w niej.`;
        }
        S.rails = [{ d: S.L >= 70 ? 60 : 40, x: null }];
      }
    } else if (d.dodaj === 'legs') {
      S.legL = S.legR = !on;
      if (!on && (S.left || S.right)) notaZaleznosci = 'Nogi zamykają boki blatu — pogrubienie boków wyłączyliśmy.';
    } else if (d.dodaj === 'oo') S.oo = on ? 0 : 1;
    else if (d.dodaj === 'chus') S.chus = on ? null : 'P';
    ga.start(S.mode);
    przelicz();
    return;
  }
  if (d.railD) {
    const [i, dl] = d.railD.split(':').map(Number);
    if (S.rails[i]) S.rails[i].d = dl;
    przelicz();
    return;
  }
  if (d.railPoz) {
    const [i, tryb] = d.railPoz.split(':');
    const r = S.rails[Number(i)];
    if (r) r.x = tryb === 'c' ? null : (r.x ?? 0);
    przelicz();
    return;
  }
  if (d.railDel) {
    S.rails.splice(Number(d.railDel), 1);
    przelicz();
    return;
  }
  if (d.railAdd) {
    if (S.rails.length < MAKS_WIESZAKOW) S.rails.push({ d: 40, x: null });
    przelicz();
    return;
  }
  if (d.leg) {
    const k = d.leg === 'L' ? 'legL' : 'legR';
    S[k] = !S[k];
    przelicz();
    return;
  }
  if (d.hb) {
    S.hb = Number(d.hb);
    przelicz();
    return;
  }
  if (d.oo) {
    S.oo = Math.max(0, Math.min(4, S.oo + Number(d.oo)));
    przelicz();
    return;
  }
  if (d.chus) {
    S.chus = d.chus;
    przelicz();
    return;
  }

  if (d.mode) {
    S.mode = d.mode;
    // Z dwóch zlewów w kamieniu na trzy umywalki nablatowe da się przejść
    // tylko wtedy, gdy blat jest dość długi — `zacisnij` to przytnie.
    S.sL = szerokoscPoZmianieTypu(S);
    ga.start(S.mode);
    przelicz();
  } else if (d.side) {
    S[d.side] = !S[d.side];
    przelicz();
  } else if (d.pre) {
    const [a, c] = d.pre.split(',').map(Number);
    Object.assign(S, { L: a, W: c, sL: szerokoscWyciecia(S, a), sW: c - 15 });
    ga.start(S.mode);
    przelicz();
  } else if (d.n) {
    const v = +d.n;
    if (v !== S.n) {
      const poprzednie = S.n;
      S.n = v;
      S.sL = szerokoscWyciecia(S, S.L);
      // Liczba otworów podpowiada się z liczby umywalek: jedna bateria
      // (albo jeden odpływ) na miskę. Klient może to potem zmienić.
      if (S.holes === poprzednie) S.holes = v;
    }
    przelicz();
  } else if (d.dekor) {
    S.marka = d.marka;
    S.dekor = d.dekor;
    const g = grubosciDekoru(firma(), S.dekor);
    if (!g.includes(S.grubosc)) S.grubosc = d.grubosc || g[0];
    ga.start(S.mode);
    przelicz();
  } else if (d.grubosc) {
    S.grubosc = d.grubosc;
    przelicz();
  } else if (d.odcien) {
    odcienFiltr = odcienFiltr === d.odcien ? null : d.odcien;
    pelnyKatalog = false;
    rysujKamienie();
  } else if (d.view) {
    document.querySelectorAll('#views button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    podglad && podglad.widok(d.view);
  } else if (b.id === 'wszystkie') {
    pelnyKatalog = !pelnyKatalog;
    odcienFiltr = null;
    szukanyWzor = '';
    $('#szukajWzoru').value = '';
    rysujKamienie();
  } else if (b.id === 'wym') {
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', String(on));
    podglad && podglad.pokazWymiary(on);
  } else if (b.id === 'ex') {
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', String(on));
    // Na telefonie dłuższa część etykiety jest ukryta w CSS — dzięki temu
    // przyciski mieszczą się w jednym rzędzie i nie zjadają sceny.
    b.innerHTML = on ? 'Złóż<span class="dlugie"> z powrotem</span>' : 'Rozłóż<span class="dlugie"> na formatki</span>';
    podglad && podglad.rozloz(on);
    rysujOdczyt();
  } else if (b.id === 'hm' || b.id === 'hp') {
    S.holes = Math.max(0, Math.min(maksOtworowKran(S), S.holes + (b.id === 'hp' ? 1 : -1)));
    przelicz();
  } else if (b.id === 'toNieJa') {
    // Wspólny telefon albo komputer w salonie — da się wyjść z pamięci.
    zapomnijKlienta();
    rysuj();
    rysujFormularz();
  } else if (b.id === 'doForm' || b.id === 'doFormM' || b.id === 'doFormP') {
    $('#lead').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('#leadBox').querySelector('input')?.focus({ preventScroll: true });
  }
});

// Najechanie na wiersz formatki podświetla element na podglądzie.
const tabela = $('#cut');
tabela.addEventListener('mouseover', (e) => {
  const r = e.target.closest('tr');
  if (r && podglad) podglad.podswietl(r.dataset.k);
});
tabela.addEventListener('mouseleave', () => podglad && podglad.podswietl(przypiete));
tabela.addEventListener('click', (e) => {
  const r = e.target.closest('tr');
  if (!r) return;
  przypiete = przypiete === r.dataset.k ? null : r.dataset.k;
  tabela.querySelectorAll('tr').forEach((x) => x.classList.toggle('hl', x.dataset.k === przypiete));
  podglad && podglad.podswietl(przypiete);
});

$('#cookies')?.addEventListener('click', (e) => {
  e.preventDefault();
  zmienZgody();
});

// Dolny pasek chowa się, gdy karta z ceną i tak jest na ekranie.
try {
  const mb = $('#mbar');
  new IntersectionObserver((wpisy) => wpisy.forEach((x) => mb.classList.toggle('off', x.isIntersecting)), {
    threshold: 0.3,
  }).observe($('#total'));
} catch {
  /* bez obserwatora pasek po prostu zostaje */
}

/*
 * NAWIGACJA SEKCJI — klik w zakładkę albo „Zmień" w podsumowaniu przewija
 * do sekcji (przesunięcie pod przyklejone elementy robi CSS: scroll-margin),
 * a podświetlenie idzie za tym, co klient ma właśnie na ekranie.
 */
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-sekcja]');
  if (!a) return;
  const cel = document.getElementById(a.dataset.sekcja);
  if (!cel) return;
  e.preventDefault();
  cel.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
try {
  const zakladki = [...document.querySelectorAll('#kroki a')];
  const widoczne = new Map();
  const obs = new IntersectionObserver(
    (wpisy) => {
      for (const w of wpisy) widoczne.set(w.target.id, w.isIntersecting);
      const aktywna = zakladki.find((z) => widoczne.get(z.dataset.sekcja));
      zakladki.forEach((z) => z.classList.toggle('on', z === aktywna));
      // Na telefonie pasek zakładek jest przewijany w bok — aktywna ma być
      // widoczna. Przewijamy SAM pasek: scrollIntoView ruszałby całą stronę
      // i przerywał płynny przeskok do sekcji.
      const pasek = aktywna?.parentElement;
      if (pasek && pasek.scrollWidth > pasek.clientWidth) {
        pasek.scrollTo({ left: Math.max(0, aktywna.offsetLeft - 12), behavior: 'smooth' });
      }
    },
    { rootMargin: '-45% 0px -45% 0px' }
  );
  for (const z of zakladki) {
    const sek = document.getElementById(z.dataset.sekcja);
    if (sek) obs.observe(sek);
  }
} catch {
  /* bez obserwatora zakładki działają, tylko się nie podświetlają */
}

/* ═════════════════════════════════════════════════════ start */

inicjujZgody();
sledzTelefony();
zapamietajZrodlo();

$('#dimsTop').innerHTML = ['L', 'W'].map(wierszWymiaru).join('');
$('#dimsH').innerHTML = wierszWymiaru('H');
$('#pozycje').innerHTML = wierszPozycji('px', 'Od lewej krawędzi blatu') + wierszPozycji('pz', 'Od przedniej krawędzi blatu');
$('#kranPoz').innerHTML = wierszPozycji('tx', 'Przesunięcie kranu w bok');
$('#dimsSink').innerHTML = ['sL', 'gap', 'sW', 'ins'].map(wierszWymiaru).join('');
$('#presets').innerHTML = PRESETY.map((p) => `<button class="chip" data-pre="${p}">${p[0]} × ${p[1]}</button>`).join('');

czytajURL();
przelicz(false);
rysujFormularz();

// Stawki z panelu Dawida dochodzą po chwili — do tego czasu liczymy
// domyślnymi, więc nic nie mruga i nic nie czeka na sieć.
pobierzUstawienia()
  .then((zBazy) => {
    stawki = scalUstawienia(zBazy);
    zastosujUstawienia(FIRMY, zBazy);
    przelicz(false);
    rysujFormularz();
  })
  .catch(() => {});

// Podgląd 3D dociąga się osobno: strona i wycena działają, zanim wczyta się
// biblioteka — a gdy WebGL jest niedostępny, zostaje komunikat zastępczy.
uruchomPodglad({
  scena: $('#stage'),
  etykiety: $('#lab'),
  stan: () => S,
  wyglad,
})
  .then((p) => {
    podglad = p;
    if (!p) return brakPodgladu();
    // Podgląd gotowy — komunikat „przygotowuję" znika dopiero teraz,
    // żeby kadr nie stał pusty i nie wyglądał na zepsuty.
    $('#nogl').hidden = true;
    podglad.build(FORMATKI);
  })
  .catch(brakPodgladu);

function brakPodgladu() {
  const box = $('#nogl');
  if (!box) return;
  box.hidden = false;
  box.textContent =
    'Podgląd 3D jest niedostępny w tej przeglądarce. Wycena i lista formatek liczą się normalnie.';
}
