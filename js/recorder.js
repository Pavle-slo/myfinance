// Snemanje ene izjave z mikrofona kot surov zvok (PCM), primeren za Whisper (16 kHz, mono).
// Snemanje se samo ustavi po ~1,5 s tišine, ko je bil zaznan govor, ali po največ 20 s.
// Posnetek ostane samo v pomnilniku in se po prepoznavi zavrže.

const TARGET_RATE = 16000;

/** Pretvori v 16 kHz z navadnim povprečenjem (dovolj dobro za govor). */
function downsample(chunks, inputRate) {
  const length = chunks.reduce((s, c) => s + c.length, 0);
  const input = new Float32Array(length);
  let off = 0;
  for (const c of chunks) { input.set(c, off); off += c.length; }
  if (inputRate === TARGET_RATE) return input;
  const ratio = inputRate / TARGET_RATE;
  const outLen = Math.floor(length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

export function isRecordingSupported() {
  return Boolean(navigator.mediaDevices?.getUserMedia) && Boolean(window.AudioContext || window.webkitAudioContext)
    && window.isSecureContext;
}

/**
 * Začne snemati. MORA se poklicati neposredno iz dotika (iOS zahteva za AudioContext).
 * Vrne { done: Promise<Float32Array>, stop() }.
 * onLevel(0..1) – glasnost za prikaz; onSpeech() – prvič zaznan govor.
 */
export function startRecording({ onLevel, onSpeech, maxMs = 20000, silenceMs = 1500, noSpeechMs = 7000 } = {}) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx(); // ustvari takoj, še znotraj dotika
  let stream = null;
  let node = null;
  let source = null;
  let stopped = false;
  const chunks = [];
  let resolveDone;
  let rejectDone;
  const done = new Promise((res, rej) => { resolveDone = res; rejectDone = rej; });

  const timers = [];
  let frames = 0;
  const cleanup = () => {
    timers.forEach(clearTimeout);
    try { node?.disconnect(); source?.disconnect(); } catch { /* */ }
    stream?.getTracks().forEach((t) => t.stop()); // sprosti mikrofon (oranžna pika izgine)
    ctx.close().catch(() => {});
  };

  const stop = (reason = 'user') => {
    if (stopped) return;
    stopped = true;
    cleanup();
    if (reason === 'no-audio') {
      rejectDone(Object.assign(new Error('Mikrofon ne pošilja zvoka. Zapri in ponovno odpri okno »Povej strošek« ter poskusi znova.'), { code: 'no-audio' }));
      return;
    }
    if (reason === 'no-speech' && !speechDetected) {
      rejectDone(Object.assign(new Error('Nisem zaznal govora. Govori bližje telefonu in poskusi znova.'), { code: 'no-speech' }));
      return;
    }
    const audio = downsample(chunks, ctx.sampleRate);
    chunks.length = 0;
    if (audio.length < TARGET_RATE * 0.3) {
      rejectDone(Object.assign(new Error('Posnetek je prekratek. Poskusi znova.'), { code: 'too-short' }));
      return;
    }
    resolveDone(audio);
  };

  let speechDetected = false;
  let lastSpeechAt = 0;
  let noiseFloor = 0.05;
  let startedAt = 0;

  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (stopped) { cleanup(); return; }
      await ctx.resume();
      source = ctx.createMediaStreamSource(stream);
      node = ctx.createScriptProcessor(4096, 1, 1);
      const mute = ctx.createGain();
      mute.gain.value = 0;
      startedAt = performance.now();
      // Varovalke neodvisno od zvočnih povratnih klicev (če zvok sploh ne pride, ne visimo)
      timers.push(setTimeout(() => { if (!stopped && frames === 0) stop('no-audio'); }, 3000));
      timers.push(setTimeout(() => { if (!stopped && !speechDetected) stop('no-speech'); }, noSpeechMs + 500));
      timers.push(setTimeout(() => { if (!stopped) stop('max'); }, maxMs + 500));
      node.onaudioprocess = (e) => {
        if (stopped) return;
        frames += 1;
        const data = e.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(data));
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
        const rms = Math.sqrt(sum / data.length);
        const now = performance.now();
        const elapsed = now - startedAt;
        // Šum ocenimo kot najtišji del (govor je glasnejši od šuma, tudi če začneš takoj)
        noiseFloor = Math.min(noiseFloor, rms);
        const threshold = Math.max(0.015, Math.min(0.06, noiseFloor * 3));
        onLevel?.(Math.min(1, rms / 0.15));
        if (rms > threshold) {
          if (!speechDetected) { speechDetected = true; onSpeech?.(); }
          lastSpeechAt = now;
        }
        if (speechDetected && now - lastSpeechAt > silenceMs) stop('silence');
        else if (!speechDetected && elapsed > noSpeechMs) stop('no-speech');
        else if (elapsed > maxMs) stop('max');
      };
      source.connect(node);
      node.connect(mute);
      mute.connect(ctx.destination);
    } catch (err) {
      stopped = true;
      cleanup();
      const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
      rejectDone(Object.assign(new Error(denied
        ? 'Dostop do mikrofona ni dovoljen. V Safariju tapni aA → Nastavitve spletnega mesta → Mikrofon → Dovoli.'
        : `Mikrofona ni mogoče uporabiti (${err?.message || err}).`), { code: denied ? 'not-allowed' : 'mic-error' }));
    }
  })();

  return { done, stop: () => stop('user') };
}
