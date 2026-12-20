// Upravljanje lokalnega govornega modela (Whisper base, slovenščina) v Web Workerju.
// Model (~105 MB) se prenese enkrat s strežnika aplikacije in shrani v predpomnilnik
// naprave (service worker). Prepoznava teče na telefonu; zvok ne zapusti naprave.

export const MODEL_CACHE = 'myfinance-models-whisper-base-sl-v1';
export const MODEL_SIZE_MB = 105;
const MODEL_BASE = new URL('../models/whisper-base-sl/', import.meta.url).href;
const MODEL_CHECK_FILE = `${MODEL_BASE}onnx/decoder_model_merged_quantized.onnx`;

let worker = null;
let readyPromise = null;
let nextId = 1;
const pending = new Map();
const progressListeners = new Set();
const fileProgress = new Map();

export function isLocalSpeechSupported() {
  return typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && window.isSecureContext
    && Boolean(navigator.mediaDevices?.getUserMedia);
}

/** Ali je model že shranjen na napravi. */
export async function isModelDownloaded() {
  try {
    const cache = await caches.open(MODEL_CACHE);
    return Boolean(await cache.match(MODEL_CHECK_FILE));
  } catch {
    return false;
  }
}

export async function deleteModel() {
  if (worker) { worker.terminate(); worker = null; readyPromise = null; }
  await caches.delete(MODEL_CACHE);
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
      if (data.type === 'result') p.resolve(data.text);
      else p.reject(new Error(data.message));
    } else if (data.type === 'error' && !data.id) {
      progressListeners.forEach((fn) => fn({ error: data.message }));
    }
  };
  worker.onerror = (e) => {
    const err = new Error(`Govorni model se je ustavil: ${e.message || 'neznana napaka'}`);
    for (const p of pending.values()) p.reject(err);
    pending.clear();
    worker = null;
    readyPromise = null;
  };
  return worker;
}

function request(type, payload = {}, transfer = []) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ type, id, ...payload }, transfer);
  });
}

/**
 * Naloži model (prvič: prenos ~105 MB; pozneje iz predpomnilnika).
 * onProgress({ loaded, total }) v bajtih.
 */
export function loadModel(onProgress) {
  if (onProgress) progressListeners.add(onProgress);
  if (!readyPromise) {
    fileProgress.clear();
    const w = getWorker();
    readyPromise = new Promise((resolve, reject) => {
      const onMsg = ({ data }) => {
        if (data.type === 'ready') { w.removeEventListener('message', onMsg); resolve(); }
        if (data.type === 'error' && !data.id) {
          w.removeEventListener('message', onMsg);
          readyPromise = null;
          reject(new Error(data.message));
        }
      };
      w.addEventListener('message', onMsg);
      w.postMessage({ type: 'load' });
    });
  }
  return readyPromise.finally(() => { if (onProgress) progressListeners.delete(onProgress); });
}

/** Prepozna govor iz Float32Array (16 kHz). Vrne besedilo. */
export async function transcribe(audio) {
  await loadModel();
  return request('transcribe', { audio }, [audio.buffer]);
}
