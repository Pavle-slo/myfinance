// Upravljanje lokalnega govornega modela (Whisper, slovenščina) v Web Workerju.
// Model se prenese enkrat s strežnika aplikacije in shrani v predpomnilnik naprave
// (service worker). Prepoznava teče na telefonu; zvok ne zapusti naprave.

export const SPEECH_MODELS = {
  small: {
    id: 'whisper-small-sl',
    label: 'Slovenščina – natančnejši (small)',
    lang: 'sl',
    sizeMB: 290,
    checkFile: 'onnx/decoder_model_merged_quantized.onnx_data_2',
  },
  en: {
    id: 'whisper-base-en',
    label: 'Angleščina (base.en)',
    sizeMB: 78,
    lang: 'en',
    checkFile: 'onnx/decoder_model_merged_quantized.onnx',
  },
  base: {
    id: 'whisper-base-sl',
    label: 'Slovenščina – manjši (base)',
    lang: 'sl',
    sizeMB: 105,
    checkFile: 'onnx/decoder_model_merged_quantized.onnx',
  },
};
export const DEFAULT_SPEECH_MODEL = 'small';

/** Ime predpomnilnika za model – mora se ujemati s sw.js ("myfinance-models-<ime mape>-v1"). */
export const modelCacheName = (key) => `myfinance-models-${SPEECH_MODELS[key].id}-v1`;
const modelUrl = (key, file) => new URL(`../models/${SPEECH_MODELS[key].id}/${file}`, import.meta.url).href;

let worker = null;
let readyModel = null;
let readyPromise = null;
let readyReject = null;
let nextId = 1;
const pending = new Map();
const progressListeners = new Set();
const fileProgress = new Map();

export function isLocalSpeechSupported() {
  return typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && window.isSecureContext
    && Boolean(navigator.mediaDevices?.getUserMedia);
}

/** Ali je model že shranjen na napravi. */
export async function isModelDownloaded(key) {
  try {
    const cache = await caches.open(modelCacheName(key));
    return Boolean(await cache.match(modelUrl(key, SPEECH_MODELS[key].checkFile)));
  } catch {
    return false;
  }
}

export async function deleteModel(key) {
  if (worker && readyModel === key) { worker.terminate(); worker = null; readyPromise = null; readyModel = null; }
  await caches.delete(modelCacheName(key));
}

function resetWorker(message) {
  const err = new Error(message);
  for (const p of pending.values()) p.reject(err);
  pending.clear();
  readyReject?.(err);
  readyReject = null;
  worker = null;
  readyPromise = null;
  readyModel = null;
}

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./whisper-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') {
      if (data.file && data.total) fileProgress.set(data.file, { loaded: data.loaded || 0, total: data.total });
      let loaded = 0;
      let total = 0;
      for (const f of fileProgress.values()) { loaded += f.loaded; total += f.total; }
      progressListeners.forEach((fn) => fn({ loaded, total, status: data.status, file: data.file }));
    } else if (data.type === 'result' || (data.type === 'error' && data.id)) {
      const p = pending.get(data.id);
      if (!p) return;
      pending.delete(data.id);
      if (data.type === 'result') {
        console.info(`Prepoznava govora: ${data.ms} ms, niti: ${data.threads}`);
        p.resolve(data.text);
      }
      else p.reject(new Error(data.message));
    }
  };
  worker.onerror = (e) => {
    resetWorker(`Govorni model se je ustavil (${e.message || 'verjetno je zmanjkalo pomnilnika'}). `
      + 'Poskusi znova ali v Nastavitvah izberi manjši model.');
  };
  return worker;
}

/**
 * Naloži model (prvič: prenos; pozneje iz predpomnilnika).
 * onProgress({ loaded, total }) v bajtih.
 */
export function loadModel(key, onProgress) {
  if (onProgress) progressListeners.add(onProgress);
  if (!readyPromise || readyModel !== key) {
    fileProgress.clear();
    readyModel = key;
    const w = getWorker();
    const id = nextId++;
    readyPromise = new Promise((resolve, reject) => {
      readyReject = reject;
      const onMsg = ({ data }) => {
        if (data.type === 'ready' && data.model === SPEECH_MODELS[key].id) {
          w.removeEventListener('message', onMsg);
          resolve();
        }
        if (data.type === 'error' && data.id === id) {
          w.removeEventListener('message', onMsg);
          if (readyModel === key) { readyPromise = null; readyModel = null; }
          reject(new Error(data.message));
        }
      };
      w.addEventListener('message', onMsg);
      w.postMessage({ type: 'load', id, model: SPEECH_MODELS[key].id });
    });
  }
  return readyPromise.finally(() => { if (onProgress) progressListeners.delete(onProgress); });
}

/** Prepozna govor iz Float32Array (16 kHz). Vrne besedilo. */
export async function transcribe(key, audio) {
  await loadModel(key);
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ type: 'transcribe', id, model: SPEECH_MODELS[key].id, audio }, [audio.buffer]);
  });
}
