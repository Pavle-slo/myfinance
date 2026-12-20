# Transformers.js 4.3.2 + ONNX Runtime Web (WASM, asyncify)

Iz npm paketa `@huggingface/transformers@4.3.2` (dist/transformers.min.js) in `onnxruntime-web` (dist/ort-wasm-simd-threaded.asyncify.*).

Spremembe v `transformers.min.js` (zaradi lažnih alarmov GitHubove zaščite pred objavo skrivnosti):
- iz besedila opozorila o `alignment_heads` odstranjen URL do GitHub Gista,
(ID Gista je bil prepoznan kot API ključ);
- ime razreda `Mistral3ForConditionalGeneration` je dosledno preimenovano v `Mistral3_ForConditionalGeneration` (aplikacija tega modela ne uporablja).
