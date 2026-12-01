// Worker de IA (MediaPipe): recorte de fundo e pontos do rosto, fora da linha que desenha o vídeo.
// O Electron injeta Node nos workers; o MediaPipe acharia que está no Node e tentaria ler arquivos.
// Escondemos o Node antes de carregar.
try { delete self.process; } catch {}
try { self.process = undefined; self.require = undefined; self.module = undefined; } catch {}

let V = null, files = null, base = '', models = {}, seg = null, face = null, segP = null, faceP = null, ts = 0;

async function vision() {
  if (!V) {
    V = await import(base + 'vision_bundle.mjs');
    files = await V.FilesetResolver.forVisionTasks(base + 'wasm');
  }
}
async function make(kind) {
  await vision();
  const opts = d => kind === 'seg'
    ? { baseOptions: { modelAssetPath: models.seg, delegate: d }, runningMode: 'VIDEO', outputCategoryMask: false, outputConfidenceMasks: true }
    : { baseOptions: { modelAssetPath: models.face, delegate: d }, runningMode: 'VIDEO', numFaces: 3, minFaceDetectionConfidence: 0.4, minTrackingConfidence: 0.4 };
  const Cls = kind === 'seg' ? V.ImageSegmenter : V.FaceLandmarker;
  try { return await Cls.createFromOptions(files, opts('GPU')); }
  catch { return await Cls.createFromOptions(files, opts('CPU')); }
}
const nextTs = () => (ts = Math.max(performance.now(), ts + 1));

onmessage = async e => {
  const m = e.data;
  if (m.type === 'init') { base = m.base; models = m.models; return; }
  if (m.type !== 'run') return;
  const out = { type: 'result', seg: false, face: false };
  try {
    if (m.seg) {
      if (!seg) { if (!segP) segP = make('seg').then(t => (seg = t)); await segP; }
      const t0 = performance.now();
      seg.segmentForVideo(m.bmp, nextTs(), r => {
        const cm = r.confidenceMasks && r.confidenceMasks[0];
        if (cm) { out.mask = cm.getAsFloat32Array().slice(); out.mw = cm.width; out.mh = cm.height; }
      });
      out.seg = true; out.segMs = performance.now() - t0;
    }
    if (m.face) {
      if (!face) { if (!faceP) faceP = make('face').then(t => (face = t)); await faceP; }
      const t0 = performance.now();
      const r = face.detectForVideo(m.bmp, nextTs());
      out.faces = (r.faceLandmarks || []).map(l => { const a = new Float32Array(l.length * 2); l.forEach((p, i) => { a[i * 2] = p.x; a[i * 2 + 1] = p.y; }); return a; });
      out.face = true; out.faceMs = performance.now() - t0;
    }
  } catch (err) { out.error = err.message || String(err); }
  try { m.bmp.close(); } catch {}
  const tr = [];
  if (out.mask) tr.push(out.mask.buffer);
  if (out.faces) out.faces.forEach(f => tr.push(f.buffer));
  postMessage(out, tr);
};
