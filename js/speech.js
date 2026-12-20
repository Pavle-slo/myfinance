// Prepoznavanje govora prek Web Speech API v brskalniku.
//
// POMEMBNO (zasebnost): to ni lokalni model aplikacije. Brskalnik uporabi svojo
// storitev za prepoznavo govora – v Safariju/iOS je to Applova prepoznava govora,
// ki lahko zvok obdela na Applovih strežnikih (odvisno od jezika in naprave).
// Storitev je brezplačna, aplikacija sama zvoka nikamor ne pošilja in ga ne shranjuje.

export const SPEECH_LANGS = [
  { code: 'sl-SI', label: 'Slovenščina' },
  { code: 'bs-BA', label: 'Bosanščina' },
  { code: 'hr-HR', label: 'Hrvaščina (rezerva za bosanščino)' },
  { code: 'sr-Latn-RS', label: 'Srbščina (latinica)' },
];

const Recognition = typeof window !== 'undefined'
  ? (window.SpeechRecognition || window.webkitSpeechRecognition)
  : undefined;

export function isSpeechSupported() {
  return Boolean(Recognition) && window.isSecureContext;
}

export function speechUnsupportedReason() {
  if (!Recognition) return 'Ta brskalnik ne podpira prepoznavanja govora.';
  if (!window.isSecureContext) return 'Prepoznavanje govora deluje samo prek HTTPS (ali na localhost).';
  return '';
}

const ERRORS = {
  'not-allowed': 'Dostop do mikrofona ali prepoznave govora ni dovoljen. Preveri dovoljenja v Nastavitvah iPhona (Safari → Mikrofon in Prepoznavanje govora).',
  'service-not-allowed': 'iPhone je zavrnil prepoznavo govora. Najpogosteje izbrani jezik ni podprt (slovenščina običajno ni) – poskusi hrvaščino. Preveri tudi, da je Siri vklopljena (Nastavitve → Siri) in da prepoznava govora ni omejena v Času uporabe zaslona.',
  'language-not-supported': 'Izbrani jezik ni podprt za prepoznavanje govora. Poskusi drug jezik (npr. hrvaščino) ali uporabi narekovanje na tipkovnici.',
  'no-speech': 'Nisem zaznal govora. Poskusi znova.',
  'audio-capture': 'Mikrofona ni mogoče uporabiti.',
  network: 'Za prepoznavo govora je potrebna internetna povezava.',
  aborted: '',
};

// En sam primerek prepoznavalnika za celotno sejo: Safari na iOS po prvi uporabi
// pogosto ne dovoli novega primerka (prepoznava deluje le enkrat na nalaganje strani).
let shared = null;
let active = null; // { finish } trenutne seje

function getRecognizer() {
  if (!shared) shared = new Recognition();
  return shared;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Začne poslušati. Vrne funkcijo stop().
 * callbacks: onPartial(text), onFinal(text), onError(message, code), onEnd()
 * Posebni kodi napak: 'stuck' (Safari ne začne poslušati), 'ended-empty' (konec brez besedila).
 */
export function startListening(lang, { onPartial, onFinal, onError, onEnd }) {
  let finished = false;
  let started = false;
  let gotSpeech = false;
  let errored = false;
  let userStopped = false;
  let finalText = '';
  let lastText = '';
  const timers = [];
  let rec = null;

  const finish = () => {
    if (finished) return;
    finished = true;
    timers.forEach(clearTimeout);
    if (rec) { rec.onresult = rec.onerror = rec.onend = rec.onstart = rec.onaudiostart = null; }
    active = null;
    const text = (finalText || lastText).trim();
    if (text) onFinal?.(text);
    else if (!errored && !userStopped) {
      onError?.(started
        ? 'Safari je končal poslušanje brez besedila. To je znana napaka Safarija na iPhonu – tapni »Osveži in poskusi znova«.'
        : 'Safari ni začel poslušati. To je znana napaka Safarija na iPhonu – tapni »Osveži in poskusi znova«.',
      started ? 'ended-empty' : 'stuck');
    }
    onEnd?.();
  };

  const fail = (msg, code) => {
    if (finished) return;
    if (!errored) { errored = true; onError?.(msg, code); }
    try { rec?.abort(); } catch { /* */ }
    finish();
  };

  (async () => {
    // Če prejšnja seja še teče, jo prekini in počakaj, da se sprosti
    if (active) { active.abort(); await sleep(300); }
    rec = getRecognizer();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    rec.onstart = () => { started = true; };
    rec.onaudiostart = () => { started = true; };
    rec.onresult = (event) => {
      gotSpeech = true;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      lastText = `${finalText} ${interim}`.trim();
      onPartial?.(lastText);
    };
    rec.onerror = (event) => {
      if (event.error === 'aborted' && userStopped) return;
      const msg = ERRORS[event.error] ?? `Napaka pri prepoznavi govora (${event.error}).`;
      errored = true;
      if (msg) onError?.(msg, event.error);
    };
    rec.onend = finish;

    active = { abort: () => { userStopped = true; try { rec.abort(); } catch { /* */ } finish(); } };

    try {
      rec.start();
    } catch (e) {
      // Primerek je lahko "zataknjen" – zavrzi ga in poskusi z novim
      shared = null;
      try {
        rec = getRecognizer();
        rec.lang = lang;
        rec.interimResults = true;
        rec.onstart = () => { started = true; };
        rec.onaudiostart = () => { started = true; };
        rec.onresult = (ev) => { gotSpeech = true; lastText = [...ev.results].map((r) => r[0].transcript).join(' '); onPartial?.(lastText); };
        rec.onerror = (ev) => { errored = true; onError?.(ERRORS[ev.error] ?? `Napaka (${ev.error}).`, ev.error); };
        rec.onend = finish;
        rec.start();
      } catch (e2) {
        fail(`Prepoznave govora ni bilo mogoče začeti (${e2.message}). Tapni »Osveži in poskusi znova«.`, 'stuck');
        return;
      }
    }

    // Varovalki: Safari ne začne poslušati / posluša, a nič ne vrne
    timers.push(setTimeout(() => { if (!started && !finished) fail('Safari ni začel poslušati. To je znana napaka Safarija na iPhonu – tapni »Osveži in poskusi znova«.', 'stuck'); }, 4000));
    timers.push(setTimeout(() => {
      if (!finished && !gotSpeech) fail('V 12 sekundah nisem dobil besedila. Če si govoril, je to napaka Safarija – tapni »Osveži in poskusi znova«.', 'stuck');
    }, 12000));
    timers.push(setTimeout(() => { if (!finished) { try { rec.stop(); } catch { /* */ } } }, 20000));
  })();

  return () => {
    userStopped = true;
    try { rec?.stop(); } catch { /* že ustavljeno */ }
    // Če Safari po stop() ne pošlje onend, zaključi sami
    setTimeout(finish, 1500);
  };
}
