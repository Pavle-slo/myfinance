# whisper-small-sl (ONNX, 8-bit)

Pretvorba modela [samolego/whisper-small-slovenian](https://huggingface.co/samolego/whisper-small-slovenian)
(Whisper small, dodatno učen za slovenščino), licenca Apache 2.0.

- Izvoz: `optimum-cli export onnx --task automatic-speech-recognition-with-past`
- Kvantizacija: `onnxruntime.quantization.quantize_dynamic` (QUInt8, MatMul/Gemm/Gather, EnableSubgraph)
- Uteži dekoderja so razdeljene na 3 datoteke `*.onnx_data*` (vsaka < 100 MB zaradi omejitve GitHuba);
  `config.json` → `transformers.js_config.use_external_data_format` = 3.
