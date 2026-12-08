/**
 * ZDJĘCIA PŁYT TECHNISTONE — pobranie i przygotowanie plików
 *
 *   node scripts/pobierz-wzory-technistone.mjs            — pobiera brakujące
 *   node scripts/pobierz-wzory-technistone.mjs --od-nowa  — wszystko od nowa
 *   node scripts/pobierz-wzory.mjs                        — potem: mapa dekorów
 *
 * Prośba Dawida z 8.12.2026: „zdjęcia wszystkich dekorów Technistone
 * w pełnej płycie, tak jak w Avant".
 *
 * Technistone, podobnie jak Cosentino, ma porządek: każdy kolor ma stronę
 * technistone.com/pol/kolor/<slug>, a na niej zdjęcie CAŁEJ PŁYTY pod
 * adresem wyliczanym z numeru koloru:
 *
 *   www.technistone.com/cache/color-detail-fullslab/detail/_color-<ID>.jpg
 *
 * Przypisanie „dekor z cennika → slug i ID" leży w kolory-technistone.json.
 * Zebrane 8.12.2026 ze stron kolorów (63 z listy wzorów + 5 wycofanych
 * z listy, których strony nadal działają; Taurus Terazzo Grey tylko
 * w czeskiej wersji serwisu). Nowy dekor w cenniku = jedna linijka w JSON.
 *
 * Z każdego zdjęcia powstają trzy pliki, jak przy pozostałych markach:
 *   <slug>-slab.webp  cała płyta (podgląd dla klienta),
 *   <slug>.webp       zbliżenie w kwadracie (tekstura na bryle 3D),
 *   <slug>-mini.webp  kropka przy nazwie dekoru.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KOLORY = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'kolory-technistone.json'), 'utf8'));
const CEL = path.join(ROOT, 'public', 'wzory', 'technistone');
const ODNOWA = process.argv.includes('--od-nowa');
const naglowki = { 'user-agent': 'k24h-kalkulator/1.0 (strona kamieniarstwa)' };

const ROZMIARY = [
  { sufiks: '-slab', szer: 1770, jakosc: 82, limitKB: 400 },
  { sufiks: '', szer: 640, wys: 640, jakosc: 80, limitKB: 120 },
  { sufiks: '-mini', szer: 96, wys: 96, jakosc: 72, limitKB: 8 },
];

async function zapisz(buf, plik, r) {
  let jakosc = r.jakosc;
  for (let i = 0; i < 4; i++) {
    const obraz = sharp(buf);
    const wyjscie = await (r.wys
      ? obraz.resize(r.szer, r.wys, { fit: 'cover', position: 'centre' })
      : obraz.resize({ width: r.szer, withoutEnlargement: true })
    )
      .webp({ quality: jakosc })
      .toBuffer();
    if (wyjscie.length / 1024 <= r.limitKB || jakosc <= 55) {
      fs.writeFileSync(plik, wyjscie);
      return;
    }
    jakosc -= 8;
  }
}

fs.mkdirSync(CEL, { recursive: true });
let pobrane = 0;
let juzByly = 0;
const bledy = [];

for (const [nazwa, v] of Object.entries(KOLORY)) {
  const jest = ROZMIARY.every((r) => fs.existsSync(path.join(CEL, `${v.slug}${r.sufiks}.webp`)));
  if (jest && !ODNOWA) {
    juzByly++;
    continue;
  }
  try {
    const url = `https://www.technistone.com/cache/color-detail-fullslab/detail/_color-${v.id}.jpg`;
    const odp = await fetch(url, { headers: naglowki });
    if (!odp.ok) throw new Error(`HTTP ${odp.status}`);
    const buf = Buffer.from(await odp.arrayBuffer());
    for (const r of ROZMIARY) await zapisz(buf, path.join(CEL, `${v.slug}${r.sufiks}.webp`), r);
    pobrane++;
    process.stdout.write('.');
  } catch (e) {
    bledy.push(`${nazwa} — ${e.message}`);
    process.stdout.write('x');
  }
}

console.log(`\n✓ pobrane: ${pobrane}, już były: ${juzByly}`);
if (bledy.length) {
  console.log(`\nBEZ ZDJĘCIA — ${bledy.length}:`);
  for (const b of bledy) console.log('  ·', b);
  process.exitCode = 1;
}
