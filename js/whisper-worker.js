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
env.backends.onnx.wasm.numThreads = 1; // GitHub Pages ne omogoča večnitnosti (crossOriginIsolated)
env.backends.onnx.wasm.proxy = false;

const MODEL = 'whisper-base-sl';
let asr = null;
let loading = null;

function load() {
  if (asr) return Promise.resolve(asr);
  if (!loading) {
    loading = pipeline('automatic-speech-recognition', MODEL, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (p) => {
        postMessage({
          type: 'progress', status: p.status, file: p.file, loaded: p.loaded, total: p.total, progress: p.progress,
        });
      },
    }).then((p) => {
      asr = p;
      postMessage({ type: 'ready' });
      return p;
    }).catch((err) => {
      loading = null;
      throw err;
    });
  }
  return loading;
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      await load();
    } else if (data.type === 'transcribe') {
      const p = await load();
      const t0 = performance.now();
      const out = await p(data.audio, { language: 'slovenian', task: 'transcribe' });
      postMessage({ type: 'result', id: data.id, text: (out.text || '').trim(), ms: Math.round(performance.now() - t0) });
    }
  } catch (err) {
    postMessage({ type: 'error', id: data.id, message: err?.message || String(err) });
  }
};
