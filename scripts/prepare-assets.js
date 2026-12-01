// Copia o MediaPipe para dentro do app e baixa os modelos de IA (uma vez).
const fs = require('fs'), path = require('path'), https = require('https');
const ROOT = path.join(__dirname, '..');
const VENDOR = path.join(ROOT, 'renderer', 'vendor', 'mediapipe');
const MODELS = path.join(ROOT, 'renderer', 'models');
const MP = path.join(ROOT, 'node_modules', '@mediapipe', 'tasks-vision');

fs.mkdirSync(path.join(VENDOR, 'wasm'), { recursive: true });
fs.mkdirSync(MODELS, { recursive: true });
fs.copyFileSync(path.join(MP, 'vision_bundle.mjs'), path.join(VENDOR, 'vision_bundle.mjs'));
for (const f of fs.readdirSync(path.join(MP, 'wasm'))) fs.copyFileSync(path.join(MP, 'wasm', f), path.join(VENDOR, 'wasm', f));

const files = {
  'selfie_segmenter.tflite': 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
  'face_landmarker.task': 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task'
};
function get(url, dest) {
  return new Promise((res, rej) => {
    https.get(url, r => {
      if (r.statusCode >= 300 && r.headers.location) return get(r.headers.location, dest).then(res, rej);
      if (r.statusCode !== 200) return rej(new Error(url + ' -> ' + r.statusCode));
      const out = fs.createWriteStream(dest); r.pipe(out); out.on('finish', () => out.close(res));
    }).on('error', rej);
  });
}
(async () => {
  for (const [name, url] of Object.entries(files)) {
    const dest = path.join(MODELS, name);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 1000) continue;
    process.stdout.write('baixando ' + name + '... ');
    await get(url, dest); console.log(fs.statSync(dest).size + ' bytes');
  }
  console.log('assets prontos');
})().catch(e => { console.error(e); process.exit(1); });
