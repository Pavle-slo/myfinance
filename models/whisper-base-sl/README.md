# whisper-base-sl (ONNX, 8-bit)

Pretvorba modela [blko/whisper-base-sl-artur-full-ft](https://huggingface.co/blko/whisper-base-sl-artur-full-ft)
(Whisper base, dodatno učen na slovenskem govornem korpusu ARTUR), licenca Apache 2.0.

- Izvoz: `optimum-cli export onnx --task automatic-speech-recognition-with-past`
- Kvantizacija: `onnxruntime.quantization.quantize_dynamic` (QUInt8, MatMul/Gemm/Gather, EnableSubgraph)
- `generation_config.json` je iz `openai/whisper-base` (vsebuje lang_to_id/task_to_id).
