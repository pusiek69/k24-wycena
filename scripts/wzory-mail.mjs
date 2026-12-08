/**
 * ZDJĘCIA DEKORÓW DO MAILI — <klucz>-mail.jpg obok <klucz>-slab.webp
 *
 *   node scripts/wzory-mail.mjs            — dorabia brakujące
 *   node scripts/wzory-mail.mjs --od-nowa  — wszystkie od nowa
 *
 * Zlecenie Dawida z 8.12.2026: mail z wyceną i oferta pokazują zdjęcie
 * wybranego dekoru, jeśli mamy je w bazie.
 *
 * Dlaczego osobny JPG, a nie gotowy -slab.webp: Outlook na Windowsie
 * nie wyświetla WebP (zostaje pusta ramka), a pełna płyta waży kilkaset
 * kB. Do maila idzie 600 px szerokości, ~30–60 kB; link pod zdjęciem
 * prowadzi do pełnej płyty w WebP, którą otworzy każda przeglądarka.
 *
 * Uruchamiać po każdym dociągnięciu nowych zdjęć (pobierz-wzory*.mjs).
 * Test scripts/test-zdjecie-dekoru.mjs pilnuje, żeby żadnego nie brakło.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { WZORY } from '../src/generated/wzory-dekorow.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KATALOG = path.join(ROOT, 'public', 'wzory');
const ODNOWA = process.argv.includes('--od-nowa');

let zrobione = 0;
let juzByly = 0;
const bledy = [];
const klucze = new Set();
for (const [marka, dekory] of Object.entries(WZORY)) {
  for (const w of Object.values(dekory)) if (w.slab) klucze.add(`${marka}/${w.k}`);
}

for (const mk of klucze) {
  const zrodlo = path.join(KATALOG, `${mk}-slab.webp`);
  const cel = path.join(KATALOG, `${mk}-mail.jpg`);
  if (fs.existsSync(cel) && !ODNOWA) {
    juzByly++;
    continue;
  }
  try {
    await sharp(zrodlo)
      .resize({ width: 600, withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 76, mozjpeg: true })
      .toFile(cel);
    zrobione++;
  } catch (e) {
    bledy.push(`${mk}: ${e.message}`);
  }
}

console.log(`✓ zdjęcia do maili: nowe ${zrobione}, już były ${juzByly}`);
if (bledy.length) {
  for (const b of bledy) console.log('  ✗', b);
  process.exitCode = 1;
}
