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

/**
 * Začne poslušati. Vrne funkcijo stop().
 * callbacks: onPartial(text), onFinal(text), onError(message), onEnd()
 */
export function startListening(lang, { onPartial, onFinal, onError, onEnd }) {
  const rec = new Recognition();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;

  let finalText = '';
  rec.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const r = event.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    onPartial?.((finalText + ' ' + interim).trim());
  };
  rec.onerror = (event) => {
    const msg = ERRORS[event.error] ?? `Napaka pri prepoznavi govora (${event.error}).`;
    if (msg) onError?.(msg, event.error);
  };
  rec.onend = () => {
    if (finalText.trim()) onFinal?.(finalText.trim());
    onEnd?.();
  };
  try {
    rec.start();
  } catch (e) {
    onError?.(`Prepoznave govora ni bilo mogoče začeti: ${e.message}`, 'start-failed');
    onEnd?.();
  }
  return () => {
    try { rec.stop(); } catch { /* že ustavljeno */ }
  };
}
