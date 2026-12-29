/**
 * TEKST WIDOKÓW I MAILI W GOŁYM NODE — do testów słów, które widzi klient.
 *
 * Kreator, karta wyceny, formularz i strona oferty budują się przez `h()`,
 * a maile siedzą w szablonie workera jako funkcje nieeksportowane. Testy
 * źródeł („czy w pliku jest napis X") nie widzą, co z tego składa się na
 * ekranie — tu renderujemy naprawdę, na najmniejszej atrapie DOM-u, jaka
 * wystarcza dla `h()`.
 *
 * `korzen` pozwala wyrenderować inną kopię repo (np. main) i porównać.
 */
import esbuild from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TU = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

class Wezel {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.attrs = {};
    this.style = {};
    this.dataset = {};
    this.sluchacze = {};
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(typ, f) { this.sluchacze[typ] = f; }
  append(...d) { this.childNodes.push(...d); }
  appendChild(d) { this.childNodes.push(d); return d; }
  replaceChildren(...d) { this.childNodes = d; }
  remove() {}
  focus() {}
  scrollIntoView() {}
  querySelector() { return null; }
  querySelectorAll() { return []; }
  get children() { return this.childNodes.filter((d) => d instanceof Wezel); }
  set textContent(t) { this.childNodes = t === '' ? [] : [String(t)]; }
  get textContent() { return this.childNodes.map((d) => (d instanceof Wezel ? d.textContent : String(d?.tekst ?? d))).join(''); }
}

/** Wszystko, co klient przeczyta albo usłyszy z czytnika: treść + podpisy pól. */
export function tekst(wezel) {
  const out = [];
  const idz = (w) => {
    if (w == null) return;
    if (!(w instanceof Wezel)) return void out.push(String(w?.tekst ?? w));
    for (const a of ['placeholder', 'aria-label', 'title', 'alt']) {
      const v = w.attrs[a] ?? w[a];
      if (v) out.push(`[${v}]`);
    }
    w.childNodes.forEach(idz);
  };
  idz(wezel);
  return out.join('\n');
}

export function podstawDom() {
  globalThis.document = {
    createElement: (t) => new Wezel(t),
    createElementNS: (_, t) => new Wezel(t),
    createTextNode: (t) => ({ tekst: String(t) }),
    createDocumentFragment: () => new Wezel('fragment'),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    body: new Wezel('body'),
    documentElement: new Wezel('html'),
    referrer: '',
    cookie: '',
  };
  globalThis.Node = Wezel;
  globalThis.HTMLElement = Wezel;
  globalThis.window = globalThis;
  globalThis.location = { search: '', hash: '', pathname: '/', href: 'http://localhost/' };
  const pamiec = () => ({ getItem: () => null, setItem() {}, removeItem() {} });
  Object.defineProperty(globalThis, 'localStorage', { value: pamiec(), configurable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: pamiec(), configurable: true });
  globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
}

export async function wczytajWidoki(korzen = TU) {
  const kat = fs.mkdtempSync(path.join(os.tmpdir(), 'k24-widoki-'));
  const firmy = fs
    .readdirSync(path.join(korzen, 'src/firms'))
    .filter((f) => f.endsWith('.js') && !f.startsWith('_') && f !== 'index.js')
    .sort();
  const z = (p) => JSON.stringify(path.join(korzen, p));
  const paczka = async (wejscie, nazwa) => {
    const wyjscie = path.join(kat, nazwa);
    await esbuild.build({
      stdin: { contents: wejscie, resolveDir: path.join(korzen, 'worker'), loader: 'js' },
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: wyjscie,
      logLevel: 'silent',
      nodePaths: [path.join(TU, 'node_modules')],
      loader: { '.css': 'empty' },
      define: { 'import.meta.env': '{}' },
      plugins: [
        {
          // `import.meta.glob` zna tylko Vite — podstawiamy jawną listę firm.
          name: 'firmy',
          setup(b) {
            b.onLoad({ filter: /[\\/]firms[\\/]index\.js$/ }, async (a) => ({
              contents:
                firmy.map((f, i) => `import f${i} from ${z('src/firms/' + f)};`).join('\n') +
                '\n' +
                (await fs.promises.readFile(a.path, 'utf8')).replace(
                  /import\.meta\.glob\([^)]*\)/,
                  `{${firmy.map((f, i) => `'./${f}': { default: f${i} }`).join(',')}}`
                ),
              loader: 'js',
              resolveDir: path.dirname(a.path),
            }));
          },
        },
      ],
    });
    return import(pathToFileURL(wyjscie).href);
  };

  const widoki = await paczka(
    [
      `export { wycen } from ${z('src/engine/wycena.js')};`,
      `export { FIRMY } from ${z('src/firms/index.js')};`,
      `export { kartaWyceny } from ${z('src/app/wynik-widok.js')};`,
      `export { bramkaWyceny, bramkaKontaktu, szczegolyWyceny, opisWyceny } from ${z('src/app/bramka.js')};`,
      `export { kartaOferty } from ${z('src/app/oferta-widok.js')};`,
      `export { pomocnikRodzaj, pomocnikMaterial, pomocnikWymiary, pomocnikSzczegoly } from ${z('src/app/pomocnicy.js')};`,
      `export { elementyZOdcinkow } from ${z('src/app/rozrys.js')};`,
      `export { opisGrubosciParapetu } from ${z('src/app/parapet-materialy.js')};`,
      `export { odczytajWymiary } from ${z('src/app/parametry.js')};`,
      `export { rozrysuj } from ${z('src/engine/nesting.js')};`,
      `export { brakuje } from ${z('src/app/wyprzedaz.js')};`,
      `export { mailOferty } from ${z('worker/mail-oferty.js')};`,
    ].join('\n'),
    'widoki.mjs'
  );
  const szablon = fs.readFileSync(path.join(korzen, 'worker/worker.template.js'), 'utf8');
  const maile = await paczka(szablon + '\nexport { mailDoKlienta, mailDoFirmy, leadTekstem };\n', 'maile.mjs');
  return { ...widoki, ...maile };
}
