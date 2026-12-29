import { firmaWgSlug } from '../firms/index.js';
import { wycen } from '../engine/wycena.js';
import { slowa } from '../engine/slowa.js';
import promocjaNaturalna from '../generated/naturalny.promocje.json';
// Czyste funkcje kodu płyty siedzą osobno, żeby dało się je testować
// bez ciągnięcia firms/index.js (import.meta.glob Vite).
export { normalizujKodPlyty, wariantZPlyty } from './plyta-kod.js';
import { normalizujKodPlyty } from './plyta-kod.js';

/**
 * WSTĘPNA WYCENA Z MAGAZYNU INTERSTONE
 *
 * Do sierpnia 2026 kamień naturalny nie miał automatycznej wyceny: klient
 * dostawał tylko „zapraszamy obejrzeć płytę". Odkąd konsultant widzi stan
 * magazynowy na żywo, da się policzyć całość — bo z magazynu znamy trzy
 * rzeczy, których wcześniej brakowało: cenę m², wymiar płyty i to, czy
 * materiał w ogóle jest.
 *
 * ZASADY (ustalone z Dawidem, sierpień 2026)
 *
 * 1. CENA MATERIAŁU — prosto z magazynu, w złotych brutto za m².
 *    Ceny na interstone.pl są już z marżą Dawida (strona sama pisze
 *    „zł/m² brutto", a każda kwota dzieli się przez 1,23 na równe złote).
 *
 * 2. CAŁE PŁYTY, nie metraż. Kamień naturalny to unikatowe płyty z bloku —
 *    nie da się kupić „półtora metra" z konkretnego rysunku, a stan
 *    magazynowy Interstone potwierdza to liczbami: dostępne metry są
 *    zawsze wielokrotnością powierzchni jednej płyty (np. 160 × 320 cm
 *    = 5,12 m², a dostępne bywa 5,12 / 10,24 / 15,36 m²).
 *    Dlatego pakujemy odcinki w PRAWDZIWY wymiar płyty z magazynu
 *    i płacimy za całe płyty — połówek nie dopuszczamy.
 *
 * 3. OBRÓBKA, MONTAŻ, ZLEW, INDUKCJA, OTWORY — z tego samego silnika
 *    co wszystkie inne materiały. Nic tu nie jest osobne.
 *
 * 4. WYCENA JEST WSTĘPNA. Płyty naturalne są unikatowe i schodzą
 *    z magazynu — dlatego na karcie i w rozmowie zawsze stoi zastrzeżenie,
 *    że ostateczna cena zapada po obejrzeniu i rezerwacji konkretnej płyty.
 */

export const ZASTRZEZENIE =
  'Wycena wstępna, na podstawie aktualnej dostępności magazynowej. Płyty kamienia ' +
  'naturalnego są niepowtarzalne i schodzą z magazynu — ostateczną cenę potwierdzamy ' +
  'po obejrzeniu i rezerwacji konkretnej płyty oraz po pomiarze.';

/**
 * To samo zastrzeżenie dla płyt z magazynu, które kamieniem naturalnym nie są
 * (Interstone ma też konglomerat InterQ i spiek Laminam). Bez zdania
 * o niepowtarzalności — bo konglomerat jest powtarzalny i byłoby to nieprawdą.
 */
export const ZASTRZEZENIE_INNE =
  'Wycena wstępna, na podstawie aktualnej dostępności magazynowej — ostateczną cenę ' +
  'potwierdzamy po rezerwacji płyty i pomiarze.';

/** „Kamień Naturalny" → „kamien naturalny" — do porównywania nazw. */
function uprosc(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}

/** Czy wariant z magazynu to kamień naturalny (a nie konglomerat/spiek). */
export function jestNaturalny(wariant) {
  return /kamie/i.test(uprosc(wariant?.rodzaj || ''));
}

/**
 * Wybór płyty spośród wariantów z magazynu.
 *
 * Kolejność ważności jest celowo taka, a nie „najtaniej":
 * najpierw ma się NADAWAĆ (gatunek, grubość, długość płyty), a dopiero
 * potem ma być tanio. Klientowi, który poprosił o blat 300 cm, nie pomaga
 * najtańsza płyta, z której trzeba go składać z dwóch kawałków.
 */
export function wybierzWariant(warianty, opcje = {}) {
  const {
    grubosc,
    najdluzszyOdcinek = 0,
    m2Potrzebne = 0,
    wykonczenie,
    tylkoNaturalny = false,
    preferujNaturalny = true,
  } = opcje;

  const kandydaci = (warianty || []).filter(
    (w) => w?.cenaBruttoM2 > 0 && w?.plytaCm?.dl > 0 && w?.dostepneM2 > 0
  );

  const naturalne = kandydaci.filter(jestNaturalny);
  if (tylkoNaturalny) {
    if (!naturalne.length) return null;
  }

  /**
   * Gdy klient prosi o kamień naturalny, a magazyn ma i naturalny, i wersję
   * z konglomeratu pod tą samą nazwą (Taj Mahal występuje jako naturalny
   * kwarcyt ORAZ jako InterQ), wybieramy naturalny — twardo, nie punktami.
   * Wcześniej decydowała różnica kilkudziesięciu punktów i przy odrobinie
   * innej ofercie konglomerat wygrałby przypadkiem.
   */
  const pula = (tylkoNaturalny || preferujNaturalny) && naturalne.length ? naturalne : kandydaci;
  if (!pula.length) return null;

  const punkty = (w) => {
    let p = 0;
    if (/gat\.?\s*i\b/i.test(w.jakosc || '')) p += 1000; // I gatunek przed II
    if (w.plytaCm.dl + 0.1 >= najdluzszyOdcinek) p += 500; // odcinek bez łączenia
    // Blok musi mieć dość materiału. Kamień naturalny bywa rozdrobniony:
    // ta sama nazwa to kilkanaście bloków, z których część ma jedną płytę.
    if (m2Potrzebne > 0 && w.dostepneM2 + 0.01 >= m2Potrzebne) p += 400;
    if (grubosc && String(w.gruboscMm) === String(grubosc)) p += 250;
    else if (!grubosc && w.gruboscMm >= 20) p += 200; // na blat domyślnie 20 mm
    if (wykonczenie && uprosc(w.wykonczenie).includes(uprosc(wykonczenie))) p += 100;
    // Przy równych warunkach — tańsza płyta i większy zapas.
    p -= w.cenaBruttoM2 / 1000;
    p += Math.min(w.dostepneM2, 100) / 1000;
    return p;
  };

  return [...pula].sort((a, b) => punkty(b) - punkty(a))[0];
}

/**
 * Wariant z magazynu → konfiguracja „firmy" dla silnika wyceny.
 *
 * Silnika nie ruszamy: on już umie liczyć cenę ręczną i pakować w płyty.
 * Podajemy mu tylko prawdziwy wymiar płyty i cenę z magazynu.
 */
export function firmaZWariantu(wariant) {
  const baza = firmaWgSlug('interstone');
  if (!baza || !wariant?.plytaCm) return null;

  const naturalny = jestNaturalny(wariant);

  return {
    ...baza,
    nazwa: wariant.rodzaj || baza.nazwa,
    trybCeny: 'reczna',
    // Strona Interstone podaje „zł/m² brutto" — nie doliczamy do tego VAT-u.
    cenaRecznaJest: 'brutto',
    // Płacimy za całe płyty (patrz zasada 2 na górze pliku).
    rozliczenieMaterialu: 'plyty',
    plyta: {
      w: wariant.plytaCm.dl,
      h: wariant.plytaCm.gl,
      polowkaDozwolona: false,
      // Magazyn podaje wymiar SUROWEJ płyty — krawędzie kamienia naturalnego
      // są nierówne i schodzą przy obróbce. W cennikach producentów formaty
      // są już użytkowe, a płytę własną Dawid podaje w wymiarze użytkowym
      // („ja już podaję wymiary bez marginesów", 25.08.2026) — dlatego
      // obrzeże dokładamy WYŁĄCZNIE kamieniowi naturalnemu.
      obrzeze: naturalny ? 1 : 0,
    },
    // Kamień naturalny ma większy odpad — rysunek trzeba dobrać, zdarzają się
    // pęknięcia. Konglomerat i spiek z Interstone tną się jak każde inne.
    narzutOdpad: naturalny ? 0.15 : 0.1,

    // Kamień naturalny wyceniamy WYŁĄCZNIE ze wskazanej płyty — silnik
    // odmówi wyceny bez kodu. Konglomerat InterQ i spieki Laminam sprzedaje
    // się z katalogu, więc ich ten wymóg nie dotyczy.
    wymagaKoduPlyty: naturalny,

    // Dodatek za trudność obróbki dotyczy WYŁĄCZNIE kamienia naturalnego.
    // Interstone sprzedaje też konglomerat InterQ i spieki Laminam — te tną
    // się jak każdy inny materiał płytowy, więc nic do nich nie doliczamy.
    obrobkaNaturalnaZaM2: naturalny ? (baza.obrobkaNaturalnaZaM2 ?? 0) : 0,

    notaKlient: naturalny ? ZASTRZEZENIE : ZASTRZEZENIE_INNE,

    // Klient ogląda i wybiera płytę sam — na stronie magazynu widzi zdjęcia
    // konkretnych bloków, ich wymiary i ceny. Adres przychodzi gotowy
    // z Workera (z filtrem na właściwy kamień i grupę), więc nikt go tutaj
    // nie skleja z parametrów.
    wyborPlyty: wariant.link
      ? { url: wariant.link, nazwa: wariant.nazwa, naturalny }
      : null,
    linkDekory: wariant.link
      ? { url: wariant.link, label: 'Zobacz płyty w magazynie' }
      : baza.linkDekory,
  };
}

/**
 * Pełna wstępna wycena blatu z płyty magazynowej.
 * Zwraca wynik silnika (`w.ok`) wzbogacony o `wariant`.
 */
/**
 * PROMOCJA NA KAMIEŃ NATURALNY (np. „Sezon Letnich Okazji").
 *
 * Naturalny liczy się z ceny płyty magazynowej — promocja podmienia CENĘ
 * MATERIAŁU, gdy nazwa, wykończenie i grubość (a przy Patagonii także BLOK)
 * pasują do wskazanej płyty. Ceny w generated są KOŃCOWE netto/m²;
 * obowiązuje tańsza z dwóch — gdy magazyn i tak jest tańszy, zostaje magazyn.
 */
export function znajdzPromocjeNaturalna(wariant, dataISO) {
  const k = promocjaNaturalna?.kampania;
  if (!k) return null;
  const dzis = dataISO || new Date().toISOString().slice(0, 10);
  if (dzis < k.od || dzis > k.do) return null;

  const nazwa = uprosc(wariant?.nazwa || '');
  const wykonczenie = uprosc(wariant?.wykonczenie || '');
  const grubosc = Number(wariant?.gruboscMm) || 0;
  const blok = String(wariant?.blok ?? '').trim();

  for (const poz of promocjaNaturalna.pozycje || []) {
    if (uprosc(poz.nazwa) !== nazwa) continue;
    if (Number(poz.gruboscMm) !== grubosc) continue;
    // „poler" łapie „Polerowana", „szczotka" → „Szczotkowana" itd.
    if (!wykonczenie.includes(uprosc(poz.wykonczenie).slice(0, 6))) continue;
    // Patagonia jest wyceniona per blok — bez zgodności bloku nie ma promocji.
    if (poz.blok && String(poz.blok) !== blok) continue;
    return { cenaNettoM2: poz.cenaNettoM2, nazwa: k.nazwa, do: k.do };
  }
  return null;
}

export const NOTA_PROMOCJI_NATURALNEJ =
  'Cena promocyjna „Sezon Letnich Okazji" — obowiązuje do 30.09.2026 ' +
  'lub do wyczerpania zapasów; dostępność płyty potwierdzimy u opiekuna ' +
  'handlowego przed rezerwacją.';

export function wycenZMagazynu(wariant, { odcinki, opcje = {}, grubosc }, dzien) {
  const firma = firmaZWariantu(wariant);
  if (!firma) return { ok: false, blad: 'Brak danych płyty.' };

  /*
   * Cena i wymiar MUSZĄ pochodzić ze wskazanej sztuki — nie z konfiguracji
   * firmy ani z „typowego" formatu. Przy kamieniu naturalnym różnica między
   * blokami sięga kilkuset złotych za m², a płyty tego samego wzoru bywają
   * o 20 cm krótsze, co decyduje o łączeniu blatu. Gdyby ceny zabrakło,
   * silnik policzyłby materiał „do ustalenia" i wyszłaby cicho zaniżona
   * kwota — dlatego wolimy odmówić.
   */
  if (firma.wymagaKoduPlyty && !(wariant.cenaBruttoM2 > 0)) {
    return {
      ok: false,
      blad: 'Magazyn nie podaje ceny tej płyty — prosimy wybrać inną albo zadzwonić.',
      brakCenyPlyty: true,
    };
  }

  /*
   * Promocja podmienia cenę materiału, ale tylko gdy wychodzi TANIEJ niż
   * cena magazynowa (ceny promocyjne są netto, magazynowe brutto przy 23%).
   * Reszta wyceny — obróbka naturalnego, całe płyty, montaż — bez zmian.
   */
  // `dzien` podają testy; w aplikacji zostaje puste i liczy się dzień dzisiejszy.
  const promo = znajdzPromocjeNaturalna(wariant, dzien);
  const magazynNettoM2 = wariant.cenaBruttoM2 / 1.23;
  const zPromocja = promo && promo.cenaNettoM2 < magazynNettoM2 - 0.005;

  const w = wycen(
    zPromocja ? { ...firma, cenaRecznaJest: 'netto' } : firma,
    {
      dekor: wariant.nazwa,
      grubosc: String(grubosc || wariant.gruboscMm || 20),
      odcinki,
      opcje,
      cenaRecznaM2: zPromocja ? promo.cenaNettoM2 : wariant.cenaBruttoM2,
      // Kod wskazanej płyty. Przy kamieniu naturalnym silnik bez niego
      // odmówi wyceny — patrz `wymagaKoduPlyty`.
      kodPlyty: normalizujKodPlyty(wariant.kod),
    }
  );
  if (!w.ok) return w;

  if (zPromocja) {
    // Plakietka promocji na karcie + dopisek o potwierdzeniu dostępności.
    w.promo = { nazwa: promo.nazwa, do: promo.do };
    w.ostrzezenia = [...w.ostrzezenia, NOTA_PROMOCJI_NATURALNEJ];
  }

  /*
   * DOSTĘPNOŚĆ LICZYMY BLOKIEM, nie pojedynczą płytą. Blok to jeden kamień
   * przecięty na płyty — identyczny wzór i usłojenie. Przy blacie na więcej
   * niż jedną płytę wolno dobierać WYŁĄCZNIE płyty z tabeli „produkty o tym
   * samym bloku" (pozycje zarezerwowane i „w drodze" parser odrzuca już
   * w workerze). Klient ma to wiedzieć ZANIM zadzwoni — i to w obie strony:
   * że materiału starczy i że wzór będzie spójny, albo że bloku nie starcza.
   */
  const s = slowa(w.opcje?.pomieszczenie);
  const blok = dostepnoscBloku(wariant);
  if (w.pak.m2Kupione > blok.razemM2 + 0.01) {
    w.ostrzezenia = [
      ...w.ostrzezenia,
      `W magazynie jest teraz ${liczba(blok.razemM2)} m² z tego bloku` +
        `${blok.plyty.length > 1 ? ` (${blok.plyty.length} płyt)` : ''}, a ten ${s('blat')} ` +
        `wymaga ${liczba(w.pak.m2Kupione)} m². Sprawdzimy termin dostawy kolejnych płyt.`,
    ];
  } else if (w.pak.plytyPelne > 1 || w.pak.m2Kupione > wariant.dostepneM2 + 0.01) {
    const symbole = dobierzSymbole(blok, wariant, w.pak.m2Kupione);
    w.ostrzezenia = [
      ...w.ostrzezenia,
      `${s('Blat')} wymaga ${w.pak.plytyPelne} płyt — wszystkie z TEGO SAMEGO bloku` +
        `${symbole.length ? ` (nr ${symbole.join(', ')})` : ''}, więc wzór i usłojenie będą spójne.`,
    ];
  }

  w.wariant = wariant;
  return w;
}

/** Łączna dostępność bloku: wskazana płyta + reszta z tabeli bloku. */
function dostepnoscBloku(wariant) {
  const wlasnySymbol = (String(wariant.kod || '').match(/(\d+)\s*$/) || [])[1] || null;
  const zTabeli = (wariant.blokPlyty?.plyty || []).filter((p) => p.dostepneM2 > 0);
  const inne = zTabeli.filter((p) => String(p.symbol) !== wlasnySymbol);
  return {
    wlasnySymbol,
    plyty: zTabeli.length ? zTabeli : [{ symbol: wlasnySymbol, dostepneM2: wariant.dostepneM2 }],
    razemM2: wariant.dostepneM2 + inne.reduce((suma, p) => suma + p.dostepneM2, 0),
  };
}

/** Które symbole z bloku pokrywają potrzebny metraż — wskazana płyta pierwsza. */
function dobierzSymbole(blok, wariant, m2Potrzebne) {
  const wybrane = [];
  let suma = 0;
  const kolejnosc = [
    { symbol: blok.wlasnySymbol, dostepneM2: wariant.dostepneM2 },
    ...blok.plyty
      .filter((p) => String(p.symbol) !== blok.wlasnySymbol)
      .sort((a, b) => b.dostepneM2 - a.dostepneM2),
  ];
  for (const p of kolejnosc) {
    if (!p.symbol) continue;
    wybrane.push(p.symbol);
    suma += p.dostepneM2;
    if (suma + 0.01 >= m2Potrzebne) break;
  }
  return wybrane;
}

function liczba(n) {
  return (Math.round(n * 10) / 10).toLocaleString('pl-PL');
}

/* ─────────────────────────────────────── tryb właściciela („Powtórz wycenę") */

/**
 * Pseudo-wariant dla płyty podanej RĘCZNIE przez Dawida — spoza magazynu
 * Interstone albo z inną ceną. Liczy się identycznie jak płyta magazynowa:
 * całe płyty, obrzeże, odpad 15%, dodatek za obróbkę naturalnego.
 */
export function wariantReczny({ nazwa, kod = '', cenaBruttoM2, plytaCm, gruboscMm, rodzaj }) {
  return {
    nazwa: String(nazwa || 'Kamień naturalny').trim(),
    // `rodzaj` decyduje o dodatkach: po słowie „kamień" silnik rozpoznaje
    // kamień naturalny i dolicza dodatek za trudność obróbki oraz większy
    // odpad. Płyta własna (app/plyta-wlasna.js) podaje tu własny rodzaj,
    // żeby liczyła się jak zwykły materiał płytowy.
    rodzaj: String(rodzaj || 'Kamień naturalny'),
    kod: String(kod || ''),
    cenaBruttoM2: Number(cenaBruttoM2) || 0,
    plytaCm: { dl: Number(plytaCm?.dl) || 0, gl: Number(plytaCm?.gl) || 0 },
    gruboscMm: Number(gruboscMm) || 20,
    // Płyta spoza magazynu — dostępności nie znamy, więc nie straszymy
    // ostrzeżeniem o brakujących metrach.
    dostepneM2: Infinity,
    jakosc: '',
    wykonczenie: '',
    link: null,
  };
}

/**
 * Wycena dla TRYBU WŁAŚCICIELA: jak `wycenZMagazynu`, ale bez wymogu kodu
 * płyty. Wymóg kodu chroni wyceny robione KLIENTOM (żeby kwota brała się
 * z konkretnej, istniejącej sztuki) — Dawid, wpisując cenę ręcznie, sam
 * jest źródłem prawdy. Ekran właściciela jest osiągalny wyłącznie
 * z podpisanego linku z panelu, więc klient tędy nie przejdzie.
 */
export function wycenWlasciciela(wariant, { odcinki, opcje = {}, grubosc }) {
  const firma = firmaZWariantu(wariant);
  if (!firma) return { ok: false, blad: 'Brak danych płyty.' };
  if (!(wariant.cenaBruttoM2 > 0)) {
    return { ok: false, blad: 'Podaj cenę materiału za m².' };
  }
  if (!(wariant.plytaCm?.dl > 0) || !(wariant.plytaCm?.gl > 0)) {
    return { ok: false, blad: 'Podaj wymiar płyty.' };
  }

  const kod = normalizujKodPlyty(wariant.kod || '');
  return wycen(
    { ...firma, wymagaKoduPlyty: false },
    {
      dekor: wariant.nazwa,
      grubosc: String(grubosc || wariant.gruboscMm || 20),
      odcinki,
      opcje,
      cenaRecznaM2: wariant.cenaBruttoM2,
      kodPlyty: kod || null,
    }
  );
}
