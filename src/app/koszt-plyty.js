/**
 * KOSZT PŁYTY — ile Dawid sam płaci dostawcy (zlecenie z 23.12.2026).
 *
 * „Chciałbym widzieć rzeczywisty koszt płyty, którą kupuję, jak robię
 * wycenę". Kwotę widać WYŁĄCZNIE w edytorze właściciela.
 *
 * ⚠ TAJEMNICA HANDLOWA. Ten plik jest w publicznym repozytorium i w paczce
 * strony, więc nie ma w nim żadnych przeliczników — są tylko wzory. Liczby
 * wpisuje Dawid w panelu, leżą w bazie, a worker oddaje je tylko za ważnym
 * podpisem właściciela (trasa /koszt-plyty). Nie dopisuj tu wartości
 * domyślnych „na start" i nie wkładaj wyniku do oferty ani do `parametry`:
 * jedno i drugie dociera do klienta.
 *
 * Cenę dla klienta silnik już zna, więc zamiast drugiego cennika wystarczy
 * jeden procent na materiał, w jednym z dwóch kierunków:
 *   • 'dodaje'  — Dawid dokłada X% do tego, co płaci:  koszt = cena / (1 + X)
 *   • 'upust'   — sprzedaje po cenniku, a sam ma X% taniej: koszt = cena × (1 − X)
 *
 * Moduł jest czysty (bez DOM-u i sieci) — korzysta z niego edytor, worker
 * i testy.
 */

/** Materiały do uzupełnienia w panelu. Zgodności z src/firms pilnuje test. */
export const MATERIALY = [
  ['atlas-plan', 'Atlas Plan'],
  ['avant-quartz', 'Avant Quartz'],
  ['caesarstone', 'Caesarstone'],
  ['dekton', 'Dekton'],
  ['florim-stone', 'Florim Stone'],
  ['interq', 'InterQ'],
  ['interstone', 'Kamień naturalny'],
  ['keralini', 'Keralini'],
  ['laminam', 'Laminam'],
  ['marazzi', 'Marazzi'],
  ['pacific', 'Pacific'],
  ['silestone', 'Silestone'],
  ['technistone', 'Technistone'],
];

export const SPOSOBY = ['dodaje', 'upust'];

/** VAT na fakturze od dostawcy — niezależny od 8% w wycenie z montażem. */
const VAT_ZAKUPU = 0.23;

/** Pusty tekst to „nie wiem", a nie zero — zero znaczyłoby „bez zarobku". */
function procent(wartosc, sposob) {
  if (wartosc === null || wartosc === undefined || String(wartosc).trim() === '') return null;
  const n = Number(String(wartosc).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) return null;
  if (n > (sposob === 'upust' ? 99 : 500)) return null;
  return n;
}

/** Porządkuje wpisy z formularza i z bazy: znane materiały, sensowne liczby. */
export function oczyscKoszty(surowe) {
  const wynik = {};
  for (const [slug] of MATERIALY) {
    const r = surowe?.[slug];
    if (!r || typeof r !== 'object') continue;
    const sposob = SPOSOBY.includes(r.sposob) ? r.sposob : 'dodaje';
    const zwykly = procent(r.procent, sposob);
    const promo = procent(r.promo, sposob);
    if (zwykly === null && promo === null) continue;
    wynik[slug] = { sposob, procent: zwykly, promo };
  }
  return wynik;
}

/**
 * Koszt materiału dla policzonej wyceny.
 *
 * `slug` podaje edytor (przy płycie z wyprzedaży i spoza cenników nie ma
 * reguły, więc przekazuje null). `recznaM2` to cena netto za m² wpisana dla
 * tej jednej wyceny — wygrywa z regułą z panelu.
 *
 * Zwraca null, gdy kosztu NIE ZNAMY. Ekran ma to wtedy powiedzieć wprost;
 * żadnego zgadywania, bo na tej liczbie opierają się negocjacje.
 */
export function policzKosztPlyty(w, { koszty = {}, slug = null, recznaM2 = 0 } = {}) {
  if (!w?.ok || !(w.m2Platne > 0) || w.materialDoUstalenia) return null;

  // Dopłata dostawcy za wykończenie (suede, volcano) stoi w wycenie wśród
  // usług, ale Dawid płaci ją razem z płytą.
  const doplaty = (w.pozycje || []).filter((p) => p.odDostawcy).reduce((a, p) => a + p.brutto, 0);
  const klientNetto = (w.materialBrutto + doplaty) / (1 + (w.stawkaVat ?? 0));

  let netto;
  let zrodlo;
  if (recznaM2 > 0) {
    netto = recznaM2 * w.m2Platne;
    zrodlo = 'reczna';
  } else {
    const r = koszty?.[slug];
    if (!r) return null;
    const p = w.promo && r.promo !== null ? r.promo : r.procent;
    if (p === null || p === undefined) return null;
    netto = r.sposob === 'upust' ? klientNetto * (1 - p / 100) : klientNetto / (1 + p / 100);
    // Promocja bez własnego procentu: liczymy zwykłym, ale to trzeba pokazać.
    zrodlo = w.promo && r.promo === null ? 'panel-bez-promocji' : 'panel';
  }

  return {
    netto,
    brutto: netto * (1 + VAT_ZAKUPU),
    nettoM2: netto / w.m2Platne,
    m2: w.m2Platne,
    klientNetto,
    zrodlo,
  };
}
