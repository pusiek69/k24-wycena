/**
 * SŁOWA WYCENY — „blat" czy „parapet" (zlecenie Dawida, 29.12.2026).
 *
 * „Zmień na parapety, bo wyceniamy parapety, a nie blaty." Parapet idzie tym
 * samym silnikiem, kartą, ofertą i mailem co blat, więc teksty mamy jedne,
 * pisane o blacie. Zamiast trzymać drugi komplet zdań (i pamiętać o nim przy
 * każdej poprawce), zamieniamy samo słowo: oba rzeczowniki są rodzaju
 * męskiego i odmieniają się tak samo, więc zdanie zostaje poprawne.
 *
 * Kuchnia i łazienka dostają tekst CO DO ZNAKU taki, jaki był.
 *
 * Moduł jest czysty — używa go silnik, przeglądarka i worker.
 * ⚠ Nie przepuszczaj przez niego całego HTML-a ani tekstów klienta: w środku
 * bywają adresy zdjęć i nazwy, które klient wpisał sam.
 */

export const czyParapet = (pomieszczenie) =>
  String(pomieszczenie || '').trim().toLowerCase().startsWith('parapet');

/*
 * Bez lookbehind (`(?<!…)`): starsze Safari wywraca się na nim już przy
 * wczytaniu pliku i klient z iPhone'em nie zobaczyłby całej strony.
 * „Kuchenny" i „łazienkowy" odpadają razem z blatem — „parapet kuchenny"
 * byłby nieprawdą.
 */
const BLAT = /(^|[^\p{L}])(blacie|blat(?:ach|ami|em|om|ów|u|y)?)(?: (?:kuchenn|łazienkow)\p{L}+)?(?!\p{L})/giu;

export function slowaParapetu(tekst) {
  return String(tekst ?? '')
    .replace(BLAT, (_, przed, slowo) => {
      const male = slowo.toLowerCase();
      const nowe = male === 'blacie' ? 'parapecie' : 'parapet' + male.slice(4);
      if (slowo === slowo.toUpperCase()) return przed + nowe.toUpperCase();
      return przed + (slowo[0] === slowo[0].toUpperCase() ? 'P' + nowe.slice(1) : nowe);
    })
    // Opisy grubości mówią też o wyspach, a parapet wchodzi w okno, nie w zabudowę.
    .replace(/pod wyspy i grube krawędzie/g, 'pod grube krawędzie')
    .replace(/pod duże wyspy/g, 'na szerokie parapety')
    .replace(/do zabudowy$/g, 'do wnęki okiennej')
    .replace(/dopasowanie do zabudowy/g, 'dopasowanie do okna');
}

/** Funkcja, przez którą przechodzi zdanie: przy parapecie zamienia słowa, inaczej nic nie robi. */
export const slowa = (pomieszczenie) => (czyParapet(pomieszczenie) ? slowaParapetu : (tekst) => tekst);
