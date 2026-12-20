// OCR računov z Tesseract.js – v celoti LOKALNO v brskalniku (WebAssembly).
// Fotografija ne zapusti naprave; knjižnica in slovenski jezikovni model sta
// del aplikacije (mapa vendor/tesseract), zato ni klicev na zunanje strežnike.
// Po obdelavi se slika zavrže (canvas se počisti, URL se sprosti, worker se ustavi).

const BASE = new URL('../vendor/tesseract/', import.meta.url).href;
let scriptPromise = null;

function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `${BASE}tesseract.min.js`;
      s.onload = () => resolve(window.Tesseract);
      s.onerror = () => { scriptPromise = null; reject(new Error('OCR knjižnice ni bilo mogoče naložiti.')); };
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

/** Naloži sliko, jo pomanjša, pretvori v sivine in poveča kontrast (boljši OCR, manj pomnilnika). */
async function preprocess(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Slike ni bilo mogoče odpreti. Poskusi JPEG ali PNG.'));
      i.src = url;
    });
    const MAX = 2000;
    const scale = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      const g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      const c = Math.max(0, Math.min(255, (g - 128) * 1.4 + 128)); // kontrast
      px[i] = px[i + 1] = px[i + 2] = c;
    }
    ctx.putImageData(data, 0, 0);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Prebere besedilo s slike računa.
 * onProgress(0..1, opis)
 * Vrne surovo besedilo.
 */
export async function recognizeReceipt(file, onProgress = () => {}) {
  onProgress(0.02, 'Pripravljam sliko …');
  const canvas = await preprocess(file);
  onProgress(0.08, 'Nalagam OCR …');
  const Tesseract = await loadTesseract();
  let worker;
  try {
    worker = await Tesseract.createWorker('slv', 1 /* LSTM */, {
      workerPath: `${BASE}worker.min.js`,
      corePath: `${BASE}core`,
      langPath: `${BASE}lang`,
      gzip: true,
      cacheMethod: 'none', // datoteke predpomni service worker
      logger: (m) => {
        if (m.status === 'recognizing text') onProgress(0.3 + m.progress * 0.68, 'Berem račun …');
        else if (m.status?.startsWith('loading')) onProgress(0.08 + (m.progress || 0) * 0.2, 'Nalagam OCR …');
      },
    });
    await worker.setParameters({ preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(canvas);
    onProgress(1, 'Končano');
    return data.text || '';
  } finally {
    // Zavrzi sliko in sprosti pomnilnik
    canvas.width = 0;
    canvas.height = 0;
    if (worker) await worker.terminate().catch(() => {});
  }
}
