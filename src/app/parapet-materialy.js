/**
 * Z CZEGO WOLNO ZROBIĆ PARAPET (zlecenie Dawida, 29.12.2026).
 *
 * „Przy parapetach tylko na zewnątrz to granit, a do wewnątrz cała reszta",
 * doprecyzowane: „wewnątrz też granit". Czyli: parapet ZEWNĘTRZNY wyłącznie
 * z granitu, WEWNĘTRZNY z każdego naszego materiału.
 *
 * Reguła, jej teksty dla klienta i rozpoznawanie granitu mieszkają tutaj,
 * razem — kreator, wycena i podpowiedź resztek pytają o to samo miejsce.
 * Moduł jest CZYSTY (bez DOM-u, sieci i rejestru firm), żeby testował się
 * w gołym node.
 *
 * ⚠ Edytor Dawida (oferta-dawida.js) celowo tej reguły NIE używa: Dawid ma
 * tam wolną rękę.
 */
import { toParapet } from './parametry.js';

/** `null` = każdy materiał. Zmiana zasady to zmiana jednej linii. */
export const MATERIALY_PARAPETU = {
  zewnetrzny: ['granit'],
  wewnetrzny: null,
};

export const ZASADA_PARAPETU =
  'Parapety zewnętrzne robimy wyłącznie z granitu — jest mrozoodporny i prawie nie chłonie wody. ' +
  'Wewnętrzne można zamówić z każdego naszego materiału, także z granitu.';

export const TYLKO_GRANIT =
  'Parapety zewnętrzne robimy wyłącznie z granitu — jest mrozoodporny i prawie nie chłonie wody.';

export const NOTA_ZEWNETRZNEGO =
  'Parapet zewnętrzny z granitu — kamień mrozoodporny, który prawie nie chłonie wody. ' +
  'Innych materiałów na zewnątrz nie stosujemy.';

export const ODMOWA_NIEGRANITU =
  `${TYLKO_GRANIT} Z tego materiału policzę parapet wewnętrzny, a na zewnątrz proszę wybrać płytę granitu.`;

/** Nazwy sprawdzone w magazynie 29.12.2026 — każda ma wolne płyty granitu. */
export const POPULARNE_GRANITY = ['Star Galaxy', 'Steel Grey', 'Black Pearl', 'Viscount', 'Impala'];

/**
 * Rodzaj parapetu z parametrów konsultanta. `null`, gdy go nie podał —
 * wtedy pytamy klienta, zamiast po cichu liczyć tańszy wewnętrzny.
 */
export function rodzajZParametrow(params) {
  const t = String(params?.parapet || '').toLowerCase();
  if (params?.parapet_zewnetrzny === true || t.startsWith('zewn')) return 'zewnetrzny';
  if (params?.parapet_zewnetrzny === false || t.startsWith('wewn')) return 'wewnetrzny';
  return null;
}

/**
 * Kliknięcie klienta i parametry modelu razem. Gdy się różnią, wygrywa
 * ZEWNĘTRZNY, bo ma ostrzejszą regułę: pomyłka modelu nie przemyci
 * konglomeratu na elewację, a klient, który po kliknięciu „wewnętrzny"
 * dopytuje w rozmowie o zewnętrzny, dostaje to, o co pyta.
 */
export function uzgodnijRodzaj(klikniety, params) {
  const zModelu = rodzajZParametrow(params);
  if (klikniety === 'zewnetrzny' || zModelu === 'zewnetrzny') return 'zewnetrzny';
  return klikniety || zModelu;
}

/** Czy obowiązuje ograniczenie do granitu. Kuchnia i łazienka: nigdy. */
export function tylkoGranit(pomieszczenie, rodzaj) {
  return toParapet(pomieszczenie) && !!MATERIALY_PARAPETU[rodzaj]?.includes('granit');
}

/**
 * Płyta z magazynu Interstone. Grupa („Granit", „Marmur", „Kwarcyt") stoi
 * w polu `marka`. Nazwa nic nie mówi: „Patagonia" bywa tam kwarcytem,
 * dolomitem i granitem jednocześnie.
 */
export function jestGranit(plyta) {
  return String(plyta?.marka || '').trim().toLowerCase() === 'granit';
}

/**
 * Płyta z wyprzedaży. Baza zna tylko kategorię „naturalny", bez gatunku,
 * więc granit poznajemy po słowie w NAZWIE (opis bywa porównaniem: „twardy
 * jak granit"). Bez tego słowa płyta
 * na zewnątrz się nie pokaże: lepiej nie pokazać granitu, niż obiecać
 * marmur na mróz. „Kwarco-granit" to konglomerat i nie przechodzi.
 */
export function granitZWyprzedazy(p) {
  if (!p || (p.kategoria && p.kategoria !== 'naturalny')) return false;
  const nazwa = String(p.nazwa || '').toLowerCase();
  return /(^|[^\p{L}])granit/u.test(nazwa) && !nazwa.includes('kwarco');
}

/**
 * STANDARDOWA GRUBOŚĆ PARAPETU (Dawid, 29.12.2026): konglomerat i kamień
 * naturalny 2–3 cm, spiek 12 lub 20 mm. To opis pod przyciskiem grubości —
 * cennik i grubość domyślna się od tego nie zmieniają.
 */
const STANDARD_GRUBOSCI = {
  konglomerat: { mm: [20, 30], opis: '20 lub 30 mm (2–3 cm)' },
  naturalny: { mm: [20, 30], opis: '20 lub 30 mm (2–3 cm)' },
  spiek: { mm: [12, 20], opis: '12 lub 20 mm' },
};

export function opisGrubosciParapetu(rodzaj, grubosc) {
  const s = STANDARD_GRUBOSCI[rodzaj];
  if (!s) return '';
  return s.mm.includes(Number(grubosc))
    ? `${s.opis} — standard na parapet`
    : `${grubosc} mm to grubość niestandardowa. Standard na parapet: ${s.opis}`;
}

/** Zdanie do `w.ostrzezenia` gotowej wyceny albo null. */
export function notaParapetu(w) {
  const o = w?.opcje || {};
  return w?.ok && tylkoGranit(o.pomieszczenie, o.parapet) ? NOTA_ZEWNETRZNEGO : null;
}
