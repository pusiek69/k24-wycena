/**
 * ZDJĘCIE DEKORU W MAILU (zlecenie Dawida, 8.12.2026: „żeby po wysłaniu
 * oferty też wysyłał zdjęcie dekoru, jeśli jest w bazie").
 *
 * Źródło to TA SAMA mapa, z której kalkulator pokazuje podgląd płyty
 * (src/generated/wzory-dekorow.js) — zdjęcie w mailu jest dokładnie tym,
 * które klient oglądał na stronie. Marka i dekor przychodzą z parametrów
 * wyceny, a adres składamy sami z mapy: nic z przeglądarki nie trafia
 * wprost do atrybutu src.
 *
 * Do maila idzie lekki JPG 600 px (<klucz>-mail.jpg, ~10 kB) — Outlook nie
 * pokazuje WebP. Kliknięcie otwiera pełną płytę (<klucz>-slab.webp).
 * Brak zdjęcia w bazie = pusty string: mail wygląda jak dotąd, bez ramek.
 */
import { WZORY } from '../src/generated/wzory-dekorow.js';

const STRONA = 'https://kam24h.pl';

const esc = (t) =>
  String(t ?? '').replace(/[&<>"']/g, (z) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[z]));

/**
 * @param {{firma?: string, dekor?: string}|null|undefined} parametry
 * @returns {{dekor: string, mail: string, plyta: string}|null}
 */
export function zdjecieDekoru(parametry) {
  const marka = String(parametry?.firma || '');
  const dekor = String(parametry?.dekor || '');
  if (!marka || !dekor || !Object.hasOwn(WZORY, marka)) return null;
  const wpis = Object.hasOwn(WZORY[marka], dekor) ? WZORY[marka][dekor] : null;
  // Tylko pełne płyty — zbliżenie wyglądałoby w mailu jak przypadkowa plama.
  if (!wpis?.slab || !/^[a-z0-9-]+$/.test(wpis.k)) return null;
  return {
    dekor,
    mail: `${STRONA}/wzory/${marka}/${wpis.k}-mail.jpg`,
    plyta: `${STRONA}/wzory/${marka}/${wpis.k}-slab.webp`,
  };
}

/**
 * Blok HTML do maila. `jasny` — mail oferty (białe tło), domyślnie ciemny
 * jak mail z wyceną z kalkulatora.
 */
export function blokDekoru(parametry, { jasny = false } = {}) {
  const z = zdjecieDekoru(parametry);
  if (!z) return '';
  const kolor = jasny
    ? { tlo: '#f7f5f1', ramka: '#e4e0d6', etykieta: '#8a8578', tekst: '#2b2823', link: '#8a6a2f' }
    : { tlo: '#1b1815', ramka: 'rgba(201,168,106,.25)', etykieta: '#c9a86a', tekst: '#ece6da', link: '#c9a86a' };
  return `<div style="margin:18px 0 0;padding:14px;background:${kolor.tlo};border:1px solid ${kolor.ramka};border-radius:6px">
      <div style="font-family:Arial,sans-serif;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:${kolor.etykieta};margin-bottom:10px">Wybrany dekor</div>
      <a href="${esc(z.plyta)}" style="display:block;text-decoration:none">
        <img src="${esc(z.mail)}" width="560" alt="Płyta ${esc(z.dekor)}" style="display:block;width:100%;max-width:560px;height:auto;border:0;border-radius:4px">
      </a>
      <div style="margin:10px 0 0;font-family:Georgia,serif;font-size:16px;color:${kolor.tekst}">${esc(z.dekor)}</div>
      <a href="${esc(z.plyta)}" style="font-family:Arial,sans-serif;font-size:13px;color:${kolor.link}">Zobacz całą płytę w pełnym rozmiarze →</a>
    </div>`;
}
