// Web Worker: lokalna prepoznava govora z Whisper (Transformers.js + ONNX Runtime WASM).
// Vse datoteke (knjižnica, WASM, model) so del aplikacije – ni klicev na zunanje strežnike.
// Zvok ne zapusti naprave.
import { pipeline, env } from '../vendor/transformers/transformers.min.js';

// Model se nalaga s strežnika aplikacije (mapa models/), NE s Hugging Face.
// Transformers.js v4 preverja obstoj datotek le pri "oddaljenem" viru, zato strežnik
// aplikacije nastavimo kot oddaljeni vir.
env.allowLocalModels = false;
env.allowRemoteModels = true;
env.remoteHost = new URL('../models/', import.meta.url).href;
env.remotePathTemplate = '{model}/';
env.useBrowserCache = false; // predpomnjenje ureja service worker (sw.js)
env.backends.onnx.wasm.wasmPaths = new URL('../vendor/transformers/', import.meta.url).href;
// Večnitnost deluje le, če je stran "cross-origin isolated" (glave doda sw.js).
const THREADS = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)) : 1;
env.backends.onnx.wasm.numThreads = THREADS;
env.backends.onnx.wasm.proxy = false;

// Navodilo (prompt) modelu poda besedišče stroškov, da ga lažje prepozna.
// Uporabi se samo pri modelu small – base se z navodilom začne ponavljati.
const PROMPT = 'Stroški: jedel sem v restavraciji, za kavo sem dal, tankal sem bencin, kupil sem hrano '
  + 'v Mercatorju, Sparu, Hoferju, Lidlu. Plačal sem kosilo, elektriko, najemnino, v lekarni. Evrov, evra.';
const MODELS = {
  'whisper-small-sl': { prompt: true, language: 'slovenian' },
  'whisper-base-sl': { prompt: false, language: 'slovenian' },
  'whisper-base-en': { prompt: false, language: null }, // samo angleški model: brez jezika/naloge
};

let asr = null;
let currentModel = null;
let loading = null;
let warming = null;

function load(model) {
  if (asr && currentModel === model) return Promise.resolve(asr);
  if (loading && currentModel === model) return loading;
  const previous = asr;
  asr = null;
  currentModel = model;
  loading = (async () => {
    if (previous) await previous.dispose?.().catch(() => {});
    const p = await pipeline('automatic-speech-recognition', model, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (ev) => {
        postMessage({
          type: 'progress', status: ev.status, file: ev.file, loaded: ev.loaded, total: ev.total, progress: ev.progress,
        });
      },
    });
    if (currentModel !== model) { await p.dispose?.().catch(() => {}); throw new Error('Model je bil zamenjan.'); }
    asr = p;
    postMessage({ type: 'ready', model, threads: THREADS });
    // Ogrevanje: prvo izvajanje je počasnejše (rezervacija pomnilnika) – opravi ga zdaj na tišini.
    warming = transcribePlain(p, new Float32Array(16000), MODELS[model]?.language).catch(() => {}).finally(() => { warming = null; });
    return p;
  })().catch((err) => {
    loading = null;
    if (currentModel === model) currentModel = null;
    throw err;
  });
  return loading;
}

/** Ali je rezultat videti kot "halucinacija" (ponavljanje, besedilo iz navodila). */
function looksBroken(text) {
  if (!text) return true;
  if (/(.)\1{6,}/.test(text)) return true; // npr. "oooooooo"
  if (text.length > 220) return true;
  if (/restavraciji, za kavo|Mercatorju, Sparu|Stroški:/i.test(text)) return true;
  const words = text.toLowerCase().split(/\s+/);
  const seen = new Map();
  for (let i = 0; i + 2 < words.length; i++) {
    const k = words.slice(i, i + 3).join(' ');
    seen.set(k, (seen.get(k) || 0) + 1);
    if (seen.get(k) >= 3) return true;
  }
  return false;
}

async function transcribeWithPrompt(p, audio) {
  const gc = p.model.generation_config;
  const promptIds = p.tokenizer.encode(` ${PROMPT}`, { add_special_tokens: false });
  const init = [
    gc.prev_sot_token_id, ...promptIds,
    gc.decoder_start_token_id, gc.lang_to_id['<|sl|>'], gc.task_to_id.transcribe, gc.no_timestamps_token_id,
  ];
  const { input_features } = await p.processor(audio);
  const out = await p.model.generate({ inputs: input_features, decoder_input_ids: init, max_new_tokens: 64 });
  const ids = (out.tolist ? out.tolist()[0] : out[0]).map(Number);
  return p.tokenizer.decode(ids.slice(init.length), { skip_special_tokens: true }).trim();
}

async function transcribePlain(p, audio, language) {
  const out = await p(audio, language ? { language, task: 'transcribe' } : {});
  const text = (out.text || '').trim();
  return looksBroken(text) ? '' : text;
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      await load(data.model);
    } else if (data.type === 'transcribe') {
      const p = await load(data.model);
      if (warming) await warming;
      const t0 = performance.now();
      let text = '';
      const cfg = MODELS[data.model] || {};
      if (cfg.prompt) {
        text = await transcribeWithPrompt(p, data.audio);
        if (looksBroken(text)) text = await transcribePlain(p, data.audio, cfg.language);
      } else {
        text = await transcribePlain(p, data.audio, cfg.language);
      }
      postMessage({ type: 'result', id: data.id, text, ms: Math.round(performance.now() - t0), threads: THREADS });
    }
  } catch (err) {
    postMessage({ type: 'error', id: data.id, message: err?.message || String(err) });
  }
};
