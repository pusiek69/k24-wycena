import { h, zl, liczba } from './dom.js';
import { kartaWyceny, opisOdcinkow } from './wynik-widok.js';
import { wyslijLead, wyslijLeadZapasowo } from '../api.js';
import { zdarzenie, zdarzenieWycena, konwersjaLead } from '../analytics/zdarzenia.js';
import { zrodloLeada } from './zrodlo.js';
import { partnerDoLeada } from './partner.js';
import { zapamietajWymiary } from './pamiec-wymiarow.js';
import { panelFeedbacku } from './feedback.js';
import { rodzajMaterialu } from '../engine/alternatywy.js';
import { TERMINY } from './termin.js';
import { KANALY, potwierdzenie } from './kontakt-telefon.js';
import { odcinekDoZapisu } from './etykiety-odcinkow.js';
import { opisWCenie, toParapet } from './parametry.js';
import { slowa } from '../engine/slowa.js';

/**
 * BRAMKA KONTAKTOWA
 *
 * Kwota nie pojawia się od razu. Klient najpierw zostawia telefon, e-mail
 * i miejscowość — dopiero wtedy karta się odsłania, a wycena leci do niego
 * mailem. Taka jest zasada firmy: wycena jest wartościowa, więc wymieniamy
 * ją na kontakt, zamiast rozdawać anonimowo.
 *
 * Jedno miejsce dla obu ścieżek — rozmowy i kreatora — żeby zachowanie
 * było identyczne niezależnie od tego, jak klient doszedł do wyceny.
 */

const MAX_PLIK = 8 * 1024 * 1024; // 8 MB
const TEL = '796 991 128';

/** Sam kontakt — bez wyceny (kamień naturalny, sprawy nietypowe). */
export function bramkaKontaktu(opcje = {}) {
  return bramkaWyceny(null, { ...opcje, tylkoKontakt: true });
}

export function bramkaWyceny(w, opcje = {}) {
  const box = h('div', { class: 'bramka' });
  if (w) {
    zdarzenieWycena(w);
    zdarzenie('bramka_pokazana', { value: Math.round(w.razemZaokr || 0), currency: 'PLN' });
  } else {
    zdarzenie('bramka_kontakt');
  }

  box.append(formularzBramki(w, box, opcje));
  return box;
}

function formularzBramki(w, box, opcje) {
  // Bez wyceny (sam kontakt) o parapecie wiemy tylko z rozmowy.
  const pomieszczenie = w?.opcje?.pomieszczenie || opcje.pomieszczenie || '';
  const s = slowa(pomieszczenie);
  const bledy = h('div', { class: 'form-blad', hidden: true, role: 'alert' });
  // Bez wyceny (kamień naturalny bez płyty, wzór po skończonej promocji)
  // nie ma czego pokazywać — przycisk nie może obiecywać kwoty.
  const przycisk = h(
    'button',
    { class: 'btn', type: 'submit' },
    w ? 'Pokaż wycenę i wyślij mailem' : 'Wyślij zapytanie'
  );
  const plikOpis = h('span', { class: 'plik-opis' }, `${toParapet(pomieszczenie) ? 'Zdjęcie okna lub projekt' : 'Projekt kuchni lub zdjęcie'} (opcjonalnie, do 8 MB)`);
  const plik = h('input', { type: 'file', accept: 'image/*,application/pdf,.pdf', hidden: true, id: 'b-plik' });

  plik.addEventListener('change', () => {
    const f = plik.files?.[0];
    if (!f) return (plikOpis.textContent = `${toParapet(pomieszczenie) ? 'Zdjęcie okna lub projekt' : 'Projekt kuchni lub zdjęcie'} (opcjonalnie, do 8 MB)`);
    if (f.size > MAX_PLIK) {
      plik.value = '';
      plikOpis.textContent = '⚠ Plik za duży (max 8 MB) — proszę wybrać mniejszy.';
      return;
    }
    plikOpis.textContent = `✓ ${f.name} (${(f.size / 1048576).toFixed(1)} MB)`;
  });

  const form = h(
    'form',
    { class: 'lead-form', novalidate: true },
    h(
      'div',
      { class: 'form-siatka' },
      pole('imie', 'Imię', { type: 'text', autocomplete: 'given-name', placeholder: 'Jak się zwracać?' }),
      pole('telefon', 'Telefon *', { type: 'tel', inputmode: 'tel', autocomplete: 'tel', placeholder: '600 100 200' }),
      pole('email', 'E-mail *', { type: 'email', inputmode: 'email', autocomplete: 'email', placeholder: 'na ten adres wyślemy wycenę' }),
      pole('miejscowosc', 'Miejscowość *', { type: 'text', autocomplete: 'address-level2', placeholder: 'ustalimy rejon pomiaru' }),
      /*
       * PLANOWANY TERMIN (zlecenie Dawida, 30.08.2026) — jedno kliknięcie,
       * a mówi więcej niż cała rozmowa: kto chce blat za dwa tygodnie,
       * a kto dopiero rysuje kuchnię. Po tym Dawid ustawia kolejność
       * obdzwaniania. Pole jest wymagane, ale lekkie — lista, nie pytanie
       * otwarte, więc nie wydłuża formularza o myślenie.
       */
      wybor('termin', s('Kiedy planujesz blat? *'), TERMINY)
    ),

    h('label', { class: 'plik-pick', for: 'b-plik' }, plikOpis),
    plik,

    /*
     * CZY MAMY ZADZWONIĆ — pytanie, o które prosił Dawid (01.09.2026).
     *
     * Jego słowami: „nie będę od razu dzwonił do każdego, kto skorzysta
     * z kalkulatora, tylko chcę dzwonić do osób faktycznie tych, co chcą
     * rozmawiać. Bo miałem tak, że Pani odebrała telefon i nie bardzo
     * była zadowolona, że dzwonię."
     *
     * ⚠ To NIE jest zgoda RODO — tę klient daje checkboxem niżej. To wybór
     * KANAŁU. Dwie różne rzeczy i celowo nie mieszamy ich w jedno pole:
     * ktoś może zgodzić się na kontakt w sprawie wyceny i jednocześnie
     * nie chcieć telefonu.
     *
     * Wyróżnione wizualnie i BEZ podpowiedzianej odpowiedzi. Gdyby „tak"
     * było zaznaczone z góry, wracalibyśmy do punktu wyjścia: Dawid
     * dzwoniłby do ludzi, którzy o telefon nie prosili, tylko nie ruszyli
     * pola. Brak wyboru nie jest zgodą — patrz `dzwonic()` w module.
     */
    h(
      'fieldset',
      { class: 'tel-wybor' },
      h('legend', {}, 'Czy mamy zadzwonić? *'),
      h(
        'p',
        { class: 'tel-nota' },
        'Dzwonimy tylko do osób, które o to proszą. Wycena i tak pójdzie na e-mail.'
      ),
      h(
        'div',
        { class: 'tel-opcje' },
        KANALY.map((k) =>
          h(
            'label',
            { class: 'tel-opcja' },
            h('input', { type: 'radio', name: 'telefonZgoda', value: k.id }),
            h('span', { class: 'tel-znak' }, k.id === 'tak' ? '☎' : '✉'),
            h('span', { class: 'tel-tekst' }, k.label)
          )
        )
      )
    ),

    h(
      'label',
      { class: 'switch zgoda' },
      h('input', { type: 'checkbox', name: 'zgoda' }),
      h('span', { class: 'box' }, '✓'),
      h(
        'span',
        { class: 'zgoda-txt' },
        'Zgadzam się na kontakt w sprawie tej wyceny. Administratorem danych jest ' +
          'Aaron sp. z o.o. (Kamieniarstwo 24h) — szczegóły w ',
        h('a', { href: '/polityka-prywatnosci', target: '_blank', rel: 'noopener' }, 'polityce prywatności'),
        '.'
      )
    ),

    bledy,
    h(
      'div',
      { class: 'nav' },
      przycisk,
      h(
        'span',
        { class: 'form-nota' },
        w
          ? 'Wycena trafi na Pana/Pani e-mail. Oddzwaniamy w godzinach 8–18.'
          : 'Odezwiemy się z ceną. Oddzwaniamy w godzinach 8–18.'
      )
    )
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    bledy.hidden = true;

    const dane = {
      name: wartosc(form, 'imie'),
      phone: wartosc(form, 'telefon'),
      email: wartosc(form, 'email'),
      city: wartosc(form, 'miejscowosc'),
      termin: wartosc(form, 'termin'),
      zgoda: form.querySelector('[name="zgoda"]').checked,
      // Preferencja kanału — do maila leadowego i na kartę klienta.
      telefonZgoda: form.querySelector('[name="telefonZgoda"]:checked')?.value || '',
    };

    const problem = sprawdz(dane);
    if (problem) {
      bledy.textContent = s(problem.komunikat);
      bledy.hidden = false;
      form.querySelector(`[name="${problem.pole}"]`)?.focus();
      return;
    }

    przycisk.disabled = true;
    przycisk.textContent = 'Wysyłam…';

    const zgloszenie = {
      ...dane,
      quote: w ? opisWyceny(w) : 'Zapytanie z rozmowy — wycena do przygotowania',
      kwota: w ? Math.round(w.razemZaokr || 0) : 0,
      // Zastrzeżenie materiału (np. „wycena wstępna, płyta może zejść
      // z magazynu") musi dojechać do maila, nie zostać na karcie —
      // klient wraca do wyceny właśnie w skrzynce.
      uwaga: s(w?.firma?.notaKlient || ''),
      // Link do wyboru płyty ma sens głównie w mailu: klient wraca do wyceny
      // po kilku dniach i wtedy dopiero siada do wybierania kamienia.
      linkPlyty: w?.firma?.wyborPlyty?.url || '',
      // Pełne rozbicie dla Dawida. Do maila leadowego trafia to samo,
      // co klient widzi na karcie — bez tego trzeba było odtwarzać wycenę
      // z jednozdaniowego podsumowania i transkryptu rozmowy.
      szczegoly: w?.ok ? szczegolyWyceny(w) : null,
      // Osobno, bo zgłoszenie bez wyceny nie ma `szczegoly`, a mail i tak ma
      // wiedzieć, czy pisać o blacie, czy o parapecie.
      pomieszczenie,
      // Do bazy klientów: skąd klient przyszedł. Bez zgody marketingowej
      // leci samo „nieznane" — patrz app/zrodlo.js.
      zrodlo: zrodloLeada(),
      // Kod partnera z linku ?p=KOD — o ważności (365 dni, konfigurowalne)
      // decyduje worker; tu tylko przekazujemy, co pamięta przeglądarka.
      partner: partnerDoLeada(),
      transcript: typeof opcje.transkrypcja === 'function' ? opcje.transkrypcja() : '',
    };

    /*
     * PAMIĘĆ WYMIARÓW (2.11.2026): zapis dopiero przy wysłaniu zgłoszenia
     * i TYLKO lokalnie (localStorage klienta, 90 dni) — gdy klient wróci
     * policzyć inny materiał, rozmowa i kreator zaproponują te same
     * odcinki zamiast kazać wpisywać od nowa. Nic nie idzie na serwer
     * poza normalnym leadem.
     */
    zapamietajWymiary(zgloszenie.szczegoly?.odcinki);

    const zalacznik = plik.files?.[0];
    if (zalacznik && zalacznik.size <= MAX_PLIK) {
      try {
        zgloszenie.filename = zalacznik.name;
        zgloszenie.file = await naBase64(zalacznik);
      } catch {
        delete zgloszenie.file;
        delete zgloszenie.filename;
      }
    }

    try {
      await wyslijLead(zgloszenie);
      odsloniecie(w, box, { mailWyslany: true, dane });
    } catch {
      // Worker nie odpowiada — nie tracimy kontaktu, próbujemy formularzem Netlify.
      try {
        await wyslijLeadZapasowo(zgloszenie);
        odsloniecie(w, box, { mailWyslany: false, dane });
      } catch {
        przycisk.disabled = false;
        przycisk.textContent = 'Spróbuj ponownie';
        bledy.innerHTML =
          'Nie udało się wysłać zgłoszenia. Proszę zadzwonić: ' +
          '<a href="tel:+48796991128" data-miejsce="blad-bramki">796 991 128</a> — podamy wycenę od ręki.';
        bledy.hidden = false;
      }
    }
  });

  if (!w) {
    return h(
      'div',
      { class: 'bramka-karta' },
      h('div', { class: 'q-kicker' }, 'Kontakt'),
      h('h3', { class: 'q-title' }, 'Przygotujemy wycenę indywidualnie'),
      h(
        'p',
        { class: 'q-hint' },
        'Proszę zostawić kontakt — dobierzemy materiał i podamy cenę. ' +
          'Można też od razu zadzwonić: ' + TEL + ' (8:00–18:00).'
      ),
      form
    );
  }

  return h(
    'div',
    { class: 'bramka-karta' },
    h('div', { class: 'q-kicker' }, 'Wycena gotowa'),
    h('h3', { class: 'q-title' }, 'Twoja wycena jest gotowa'),
    h(
      'p',
      { class: 'q-hint' },
      `Policzyliśmy ${etykietaWyceny(w)}. Proszę zostawić kontakt — pokażemy kwotę od razu ` +
        'i wyślemy całe zestawienie na e-mail.'
    ),
    h(
      'ul',
      { class: 'bramka-lista' },
      h('li', {}, `Materiał: ${w.firma.nazwa}${w.dekor ? ' · ' + w.dekor : ''}`),
      h('li', {}, `Wymiary: ${opisOdcinkow(w)} (${liczba(w.pak.mb)} m.b.)`),
      h('li', {}, opisWCenie(w))
    ),
    form
  );
}

/** Po wysłaniu: karta z ceną + potwierdzenie. */
function odsloniecie(w, box, { mailWyslany, dane = {} }) {
  konwersjaLead(Math.round(w?.razemZaokr || 0));
  box.replaceChildren(
    h(
      'div',
      { class: 'bramka-ok' },
      h('span', { class: 'ptak' }, '✓'),
      h(
        'span',
        {},
        h('b', {}, 'Zgłoszenie przyjęte. '),
        mailWyslany
          ? 'Wycena poszła na podany adres e-mail.'
          : 'Wycenę prześlemy mailem.'
      )
    ),
    /*
     * ⚠ Do 01.09.2026 stało tu „Oddzwonimy w godzinach 8–18" — dla KAŻDEGO,
     * niezależnie od tego, czy ktoś o telefon prosił. Dokładnie ta obietnica
     * kończyła się rozmową, której klient sobie nie życzył.
     *
     * Teraz potwierdzamy to, co klient sam wybrał: zadzwonimy albo nie
     * zadzwonimy. Dawid prosił, żeby po wysłaniu było to widoczne — więc
     * stoi osobno, nad wyceną, a nie w drobnym druku.
     */
    potwierdzenie(dane.telefonZgoda, dane.phone)
      ? h(
          'p',
          {
            class:
              'tel-potwierdzenie' + (dane.telefonZgoda === 'tak' ? ' tel-tak' : ' tel-nie'),
          },
          h('span', { class: 'tel-znak', 'aria-hidden': 'true' },
            dane.telefonZgoda === 'tak' ? '☎' : '✉'),
          potwierdzenie(dane.telefonZgoda, dane.phone)
        )
      : null,
    // Jedno dotknięcie zamiast czekania na telefon: pasuje / za drogo /
    // zastanowię się. Rysuje się tylko przy pokazanej wycenie.
    w ? panelFeedbacku(w, dane) : null,
    w ? kartaWyceny(w) : null
  );
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ------------------------------------------------------------ pomocnicze */

/** Lista rozwijana — ten sam kształt co `pole`, żeby siatka się nie łamała. */
function wybor(nazwa, etykieta, opcje) {
  return h(
    'div',
    { class: 'pole' },
    h('label', { for: 'b-' + nazwa }, etykieta),
    h(
      'select',
      { id: 'b-' + nazwa, name: nazwa },
      // Pusta pozycja na starcie: nie zgadujemy za klienta. Gdyby lista
      // startowała od „jak najszybciej", połowa leadów byłaby oznaczona
      // jako pilne tylko dlatego, że nikt nie ruszył pola.
      h('option', { value: '' }, 'wybierz…'),
      opcje.map((o) => h('option', { value: o.id }, o.label))
    )
  );
}

function pole(nazwa, etykieta, atrybuty) {
  return h(
    'div',
    { class: 'pole' },
    h('label', { for: 'b-' + nazwa }, etykieta),
    h('input', { id: 'b-' + nazwa, name: nazwa, ...atrybuty })
  );
}

function wartosc(form, nazwa) {
  return String(form.querySelector(`[name="${nazwa}"]`)?.value || '').trim();
}

function sprawdz(d) {
  const cyfry = d.phone.replace(/\D/g, '');
  if (cyfry.length < 9) return { pole: 'telefon', komunikat: 'Proszę podać numer telefonu (min. 9 cyfr).' };
  if (!/^[^@\s]+@[^@\s.]+\.[^@\s]{2,}$/.test(d.email))
    return { pole: 'email', komunikat: 'Proszę podać poprawny adres e-mail — na niego wyślemy wycenę.' };
  if (!d.city) return { pole: 'miejscowosc', komunikat: 'Proszę podać miejscowość — ustalamy rejon pomiaru.' };
  // Termin jest wymagany, ale to jedno kliknięcie — komunikat ma o tym
  // przypominać, a nie brzmieć jak wyrzut.
  if (!d.termin)
    return { pole: 'termin', komunikat: 'Proszę zaznaczyć, kiedy planuje Pan/Pani blat — to jedno kliknięcie.' };
  /*
   * Pytanie o telefon jest WYMAGANE i celowo bez domyślnej odpowiedzi.
   * Gdyby dało się je pominąć, większość zgłoszeń wracałaby pusta —
   * a wtedy Dawid nadal nie wiedziałby, do kogo wolno zadzwonić.
   */
  if (!d.telefonZgoda)
    return {
      pole: 'telefonZgoda',
      komunikat: 'Proszę zaznaczyć, czy mamy zadzwonić — to jedno kliknięcie.',
    };
  if (!d.zgoda) return { pole: 'zgoda', komunikat: 'Potrzebujemy zgody na kontakt, żeby móc odpowiedzieć.' };
  return null;
}

function naBase64(plik) {
  return new Promise((ok, nie) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1]);
    r.onerror = () => nie(new Error('odczyt pliku'));
    r.readAsDataURL(plik);
  });
}

function etykietaWyceny(w) {
  return w.materialDoUstalenia
    ? 'koszt obróbki i montażu'
    : `${toParapet(w.opcje?.pomieszczenie) ? 'parapet' : 'blat'} ${w.firma.nazwa}${w.dekor ? ' ' + w.dekor : ''}`;
}

/**
 * Wycena rozłożona na czynniki — jedzie do Workera i stamtąd w mail do firmy.
 *
 * Świadomie NIE wysyłamy całego obiektu wyceny: siedzi w nim konfiguracja
 * firmy z cennikiem wszystkich dekorów. Do maila potrzeba tylko tego,
 * co widać na karcie klienta.
 */
export function szczegolyWyceny(w) {
  /*
   * ⚠ `w.plyta` — format, Z KTÓREGO SILNIK NAPRAWDĘ LICZYŁ, nie domyślny
   * format firmy. Ta liczba idzie w mail leadowy do Dawida, więc pomyłka
   * tutaj nie jest kosmetyczna: Dawid dostaje na maila wymiar płyty,
   * której nie ma na placu. Przy wyprzedaży schodziło do stałej 300×180
   * zamiast rzeczywistych 320×160 (zgłoszenie z 01.09.2026).
   */
  const plyta = w.plyta || w.firma?.plyta || {};
  return {
    firma: w.firma?.nazwa || '',
    // Rodzaj materiału (konglomerat/spiek/naturalny) — baza klientów grupuje
    // po nim statystykę odpowiedzi na wycenę.
    rodzaj: rodzajMaterialu(w.firma),
    dekor: w.dekor || '',
    grubosc: w.grubosc || '',
    // Etykiety odcinków jadą razem z wymiarami — mail do Dawida podpisuje
    // nimi rozkrój zamiast pisać „odcinek 2".
    odcinki: (w.odcinki || []).map(odcinekDoZapisu),
    plyta: { w: plyta.w, h: plyta.h },
    plytyPelne: w.pak?.plytyPelne ?? 0,
    polowka: !!w.pak?.polowka,
    laczenia: w.pak?.laczenia ?? 0,
    uklad: w.pak?.uklad || [],
    m2Blatu: w.pak?.m2Blatu ?? 0,
    m2Platne: w.m2Platne ?? 0,
    mb: w.pak?.mb ?? 0,
    wgMetrazu: !!w.wgMetrazu,
    // Zamówienie bez montażu — Dawid musi to zobaczyć od razu, bo zmienia
    // sposób obsługi (brak pomiaru, brak wyjazdu, odbiór w zakładzie).
    odbiorWlasny: !!w.odbiorWlasny,
    // Kuchnia czy łazienka — w mailu widać to po pozycjach, ale baza
    // klientów zapisuje to wprost, żeby dało się filtrować.
    pomieszczenie: (w.opcje || {}).pomieszczenie || 'kuchnia',
    // Komplet parametrów wejściowych — z nich „Powtórz wycenę" w panelu
    // Dawida odtwarza kalkulator z dokładnie tą konfiguracją klienta.
    parametry: {
      firma: w.firma?.slug || '',
      dekor: w.dekor || '',
      grubosc: w.grubosc || '',
      // Z etykietami — dzięki temu „Powtórz wycenę" wraca z podpisami,
      // a nie z gołymi wymiarami.
      odcinki: (w.odcinki || []).map(odcinekDoZapisu),
      opcje: w.opcje || {},
      // Kamień naturalny: kod i dane wskazanej płyty — bez nich „Powtórz
      // wycenę" nie miałoby z czego odtworzyć ceny (cennika tu nie ma).
      ...(w.kodPlyty ? { kodPlyty: w.kodPlyty } : {}),
      ...(w.wariant
        ? {
            nazwa: w.wariant.nazwa || '',
            cenaM2: w.wariant.cenaBruttoM2 || 0,
            plytaCm: w.wariant.plytaCm || null,
            gruboscMm: w.wariant.gruboscMm || 20,
          }
        : {}),
    },
    // Kod wskazanej płyty kamienia naturalnego — trafia też w temat maila.
    kodPlyty: w.kodPlyty || null,
    pozycje: (w.pozycje || []).map((p) => ({
      grupa: p.grupa,
      nazwa: p.nazwa,
      detal: p.detal || '',
      // Szczegół widoczny WYŁĄCZNIE w mailu do firmy — np. z jakiej stawki
      // wyszedł dodatek za obróbkę kamienia naturalnego. Klient tego nie widzi
      // ani na karcie, ani w swoim mailu.
      detalFirmowy: p.detalFirmowy || '',
      brutto: Math.round(p.brutto),
    })),
    materialBrutto: Math.round(w.materialBrutto || 0),
    uslugiBrutto: Math.round(w.uslugiBrutto || 0),
    razem: Math.round(w.razem || 0),
    // Rozbicie podatkowe — do maila firmowego. Stawka zależy od wariantu:
    // 8% przy montażu w lokalu mieszkalnym, 23% przy odbiorze własnym.
    stawkaVat: w.stawkaVat ?? 0.23,
    razemNetto: Math.round(w.razemNetto || 0),
    kwotaVat: Math.round(w.kwotaVat || 0),
    widelki: { od: Math.round(w.widelki?.od || 0), do: Math.round(w.widelki?.do || 0) },
    promo: w.promo ? { nazwa: w.promo.nazwa, do: w.promo.do } : null,
    oszczednosc: Math.round(w.oszczednosc || 0),
    ostrzezenia: w.ostrzezenia || [],
  };
}

/** Wycena jednym zdaniem — trafia do maila i do zgłoszenia. */
export function opisWyceny(w) {
  if (!w?.ok) return 'Bez wyceny';
  return [
    w.firma.nazwa,
    w.dekor,
    w.grubosc ? `${w.grubosc} mm` : null,
    opisOdcinkow(w),
    `${liczba(w.pak.mb)} m.b.`,
    w.promo ? `promocja „${w.promo.nazwa}"` : null,
    w.materialDoUstalenia
      ? `obróbka i montaż ${zl(w.razemZaokr)} (materiał do ustalenia)`
      : `RAZEM ${zl(w.widelki.od)}–${zl(w.widelki.do)} brutto`,
  ]
    .filter(Boolean)
    .join(' · ');
}
