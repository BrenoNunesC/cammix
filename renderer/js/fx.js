// Efeitos por camada: filtros, recorte de fundo (IA / chroma key), máscaras de rosto, pixelizar, vinheta
import { store } from './store.js';
import { sources } from './sources.js';
import { hexToRgb, loadImage } from './util.js';

export const DEF_FILTER = { brightness: 100, contrast: 100, saturate: 100, hue: 0, grayscale: 0, sepia: 0, invert: 0, blur: 0, warmth: 0, smooth: 0 };
export const PRESETS = {
  'Normal': {}, 'P&B': { grayscale: 100, contrast: 115 }, 'Noir': { grayscale: 100, contrast: 150, brightness: 90 },
  'Sépia': { sepia: 80, contrast: 105 }, 'Vintage': { sepia: 45, contrast: 90, saturate: 80, brightness: 105 },
  'Quente': { warmth: 45, saturate: 115 }, 'Frio': { warmth: -45, saturate: 105 }, 'Cinema': { contrast: 118, saturate: 118, warmth: 18 },
  'Vívido': { saturate: 170, contrast: 120 }, 'Pastel': { saturate: 60, brightness: 115, contrast: 85 },
  'Drama': { contrast: 145, saturate: 70, brightness: 95 }, 'Neon': { saturate: 260, contrast: 140, hue: 90 },
  'Negativo': { invert: 100 }, 'Sonho': { blur: 1.5, brightness: 115, saturate: 130 }, 'Beleza': { smooth: 55, brightness: 106, warmth: 8 }
};
export const FACE_FX = [
  ['none', 'ban', 'Nenhum'], ['sunglasses', 'glasses', 'Óculos escuros'], ['glasses', 'eye', 'Óculos'], ['crown', 'crown', 'Coroa'],
  ['tophat', 'graduation-cap', 'Cartola'], ['party', 'party-popper', 'Festa'], ['dog', 'dog', 'Cachorro'], ['cat', 'cat', 'Gato'], ['bunny', 'rabbit', 'Coelho'],
  ['devil', 'flame', 'Diabinho'], ['angel', 'sparkles', 'Anjo'], ['mustache', 'smile', 'Bigode'], ['clown', 'drama', 'Palhaço'],
  ['hearts', 'heart', 'Corações'], ['stars', 'star', 'Estrelas'], ['pirate', 'skull', 'Pirata'], ['flowers', 'flower-2', 'Flores'],
  ['mask', 'venetian-mask', 'Máscara'], ['emoji', 'laugh', 'Cara de emoji'], ['anonymize', 'grid-3x3', 'Pixelizar rosto'], ['blurface', 'cloud-fog', 'Desfocar rosto']
];
export function defaultFx() {
  return {
    filter: { ...DEF_FILTER }, pixelate: 0, vignette: 0,
    bg: { mode: 'off', type: 'blur', color: '#1e2a44', assetId: '', sourceId: '', blur: 14, key: '#00ff00', tol: 90, soft: 40, despill: true, edge: 1 },
    face: { effect: 'none', emoji: '😎', size: 1 }
  };
}

export function filterCSS(f) {
  if (!f) return 'none';
  const parts = [];
  if (f.brightness !== 100) parts.push(`brightness(${f.brightness}%)`);
  if (f.contrast !== 100) parts.push(`contrast(${f.contrast}%)`);
  if (f.saturate !== 100) parts.push(`saturate(${f.saturate}%)`);
  if (f.hue) parts.push(`hue-rotate(${f.hue}deg)`);
  if (f.grayscale) parts.push(`grayscale(${f.grayscale}%)`);
  if (f.sepia) parts.push(`sepia(${f.sepia}%)`);
  if (f.invert) parts.push(`invert(${f.invert}%)`);
  if (f.blur > 0) parts.push(`blur(${f.blur}px)`);
  return parts.length ? parts.join(' ') : 'none';
}

/* ---------------- geometria de encaixe ---------------- */
// devolve a área da fonte a recortar e onde desenhar dentro de (0,0,w,h)
export function fitRect(d, w, h, L) {
  const c = L.crop || { l: 0, t: 0, r: 0, b: 0 };
  let sx = d.w * c.l, sy = d.h * c.t, sw = d.w * (1 - c.l - c.r), sh = d.h * (1 - c.t - c.b);
  if (sw < 2 || sh < 2) { sx = 0; sy = 0; sw = d.w; sh = d.h; }
  const fit = L.fit || 'cover', zoom = L.zoom || 1, px = L.panX || 0, py = L.panY || 0;
  if (fit === 'stretch') {
    const cw = sw / zoom, ch = sh / zoom;
    return { sx: sx + (sw - cw) / 2 * (1 + px), sy: sy + (sh - ch) / 2 * (1 + py), sw: cw, sh: ch, dx: 0, dy: 0, dw: w, dh: h };
  }
  const s = (fit === 'contain' ? Math.min(w / sw, h / sh) : Math.max(w / sw, h / sh)) * zoom;
  const cw = Math.min(sw, w / s), ch = Math.min(sh, h / s);
  const cx = sx + (sw - cw) / 2 * (1 + px), cy = sy + (sh - ch) / 2 * (1 + py);
  const dw = cw * s, dh = ch * s;
  return { sx: cx, sy: cy, sw: cw, sh: ch, dx: (w - dw) / 2, dy: (h - dh) / 2, dw, dh };
}
function drawFitted(c, d, w, h, L) {
  const r = fitRect(d, w, h, L);
  c.save();
  if (L.mirror) { c.translate(w, 0); c.scale(-1, 1); }
  c.drawImage(d.el, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
  c.restore();
}

/* ---------------- MediaPipe (local, sem internet) ---------------- */
let visionP = null;
function vision() {
  if (!visionP) visionP = (async () => {
    const v = await import('../vendor/mediapipe/vision_bundle.mjs');
    const files = await v.FilesetResolver.forVisionTasks(new URL('../vendor/mediapipe/wasm', import.meta.url).href);
    return { v, files };
  })();
  return visionP;
}
async function createTask(kind) {
  const { v, files } = await vision();
  const model = new URL(kind === 'seg' ? '../models/selfie_segmenter.tflite' : '../models/face_landmarker.task', import.meta.url).href;
  const opts = d => kind === 'seg'
    ? { baseOptions: { modelAssetPath: model, delegate: d }, runningMode: 'VIDEO', outputCategoryMask: false, outputConfidenceMasks: true }
    : { baseOptions: { modelAssetPath: model, delegate: d }, runningMode: 'VIDEO', numFaces: 3, minFaceDetectionConfidence: 0.4, minTrackingConfidence: 0.4 };
  const Cls = kind === 'seg' ? v.ImageSegmenter : v.FaceLandmarker;
  try { return await Cls.createFromOptions(files, opts('GPU')); }
  catch { return await Cls.createFromOptions(files, opts('CPU')); }
}

/* ---------------- estado por camada ---------------- */
const states = new Map();
function st(L) {
  let s = states.get(L.id);
  if (!s) {
    s = { work: mk(), person: mk(), result: mk(), proc: mk(true), mask: mk(), small: mk(), wk: null, busy: false, segReady: false, faceReady: false, wantSeg: false, wantFace: false, corner: 0, faces: [], bgImg: null, bgAsset: '' };
    states.set(L.id, s);
  }
  return s;
}
function mk(read) { const c = document.createElement('canvas'); c.width = c.height = 2; c.ctx = c.getContext('2d', read ? { willReadFrequently: true } : undefined); return c; }
function size(c, w, h) { if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } }
export function forgetLayer(id) {
  const s = states.get(id); if (!s) return;
  if (s.wk) s.wk.terminate();
  states.delete(id);
}
export function aiStatus(L) { const s = states.get(L.id); return s ? { seg: s.segReady, segLoading: s.wantSeg && !s.segReady, face: s.faceReady, faceLoading: s.wantFace && !s.faceReady } : {}; }

// a IA roda num worker: o vídeo continua fluido e a máscara/rosto chegam no ritmo da IA
function aiWorker(s) {
  if (s.wk) return s.wk;
  const wk = new Worker(new URL('./workers/ai-worker.js', import.meta.url));
  wk.onmessage = e => {
    const m = e.data; s.busy = false;
    if (m.error) { console.warn('IA:', m.error); s.aiError = m.error; return; }
    const was = s.segReady + ':' + s.faceReady;
    if (m.mask) { buildMaskAI(s, m.mask, m.mw, m.mh); s.maskReady = true; }
    if (m.seg) s.segReady = true;
    if (m.face) { s.faceReady = true; s.faces = m.faces.map(a => { const l = new Array(a.length / 2); for (let i = 0; i < l.length; i++) l[i] = { x: a[i * 2], y: a[i * 2 + 1] }; return l; }); }
    if (was !== s.segReady + ':' + s.faceReady) store.emit('aiReady');
  };
  wk.onerror = e => { console.error('worker de IA', e.message); s.busy = false; };
  wk.postMessage({ type: 'init', base: new URL('../vendor/mediapipe/', import.meta.url).href,
    models: { seg: new URL('../models/selfie_segmenter.tflite', import.meta.url).href, face: new URL('../models/face_landmarker.task', import.meta.url).href } });
  s.wk = wk; return wk;
}
function requestAI(s, seg, face) {
  s.wantSeg = seg; s.wantFace = face;
  if (s.busy || (!seg && !face)) return;
  s.busy = true;
  const wk = aiWorker(s);
  createImageBitmap(s.proc).then(bmp => wk.postMessage({ type: 'run', bmp, seg, face }, [bmp])).catch(() => { s.busy = false; });
}

/* ---------------- desenho principal de uma camada de fonte ---------------- */
// ctx já está recortado/posicionado: desenhar em (0,0,w,h)
export function drawSourceLayer(ctx, L, d, w, h, now, light) {
  const fx = L.fx || defaultFx();
  const bgMode = fx.bg.mode, faceFx = fx.face.effect, pix = fx.pixelate, smooth = fx.filter.smooth || 0;
  const heavy = !light && (bgMode !== 'off' || faceFx !== 'none' || pix >= 2 || smooth > 0);
  const css = filterCSS(fx.filter);
  if (!heavy) {
    ctx.save(); ctx.filter = css; drawFitted(ctx, d, w, h, L); ctx.restore();
    if (!light) post(ctx, fx, w, h);
    return;
  }
  const s = st(L);
  const W = Math.max(2, Math.min(Math.round(w), 1920)), H = Math.max(2, Math.round(h * W / w));
  size(s.work, W, H); s.work.ctx.clearRect(0, 0, W, H);
  drawFitted(s.work.ctx, d, W, H, L);
  let out = s.work;

  // análise em baixa resolução
  const needProc = bgMode !== 'off' || faceFx !== 'none';
  if (needProc) {
    const pw = Math.min(W, bgMode === 'chroma' ? 640 : 512), ph = Math.max(2, Math.round(H * pw / W));
    size(s.proc, pw, ph); s.proc.ctx.drawImage(s.work, 0, 0, pw, ph);
  }

  if (needProc) requestAI(s, bgMode === 'ai', faceFx !== 'none' && faceFx !== '');

  // recorte de fundo
  if (bgMode === 'ai' || bgMode === 'chroma') {
    let maskOk = false;
    if (bgMode === 'ai') { maskOk = !!s.maskReady; }
    else { buildMaskChroma(s, fx.bg); maskOk = true; s.maskReady = false; }
    if (maskOk) {
      size(s.person, W, H); const pc = s.person.ctx;
      pc.globalCompositeOperation = 'copy'; pc.drawImage(s.work, 0, 0);
      if (bgMode === 'chroma' && fx.bg.despill) despill(pc, W, H, fx.bg.key);
      pc.globalCompositeOperation = 'destination-in';
      pc.filter = fx.bg.edge > 0 ? `blur(${fx.bg.edge * W / 640}px)` : 'none';
      pc.drawImage(s.mask, 0, 0, W, H); pc.filter = 'none'; pc.globalCompositeOperation = 'source-over';
      size(s.result, W, H); const rc = s.result.ctx; rc.clearRect(0, 0, W, H);
      drawBackground(rc, s, fx.bg, W, H, now);
      rc.drawImage(s.person, 0, 0);
      out = s.result;
    }
  }

  // rosto
  if (faceFx !== 'none') {
    if (s.faces.length) {
      if (out === s.work) { size(s.result, W, H); s.result.ctx.clearRect(0, 0, W, H); s.result.ctx.drawImage(s.work, 0, 0); out = s.result; }
      for (const lm of s.faces) drawFace(out.ctx, lm, W, H, fx.face, now);
    }
  }

  // pixelizar
  if (pix >= 2) {
    const sw = Math.max(4, Math.round(W / pix)), sh = Math.max(4, Math.round(H / pix));
    size(s.small, sw, sh); s.small.ctx.clearRect(0, 0, sw, sh); s.small.ctx.drawImage(out, 0, 0, sw, sh);
    if (out === s.work) { size(s.result, W, H); out = s.result; }
    out.ctx.clearRect(0, 0, W, H); out.ctx.imageSmoothingEnabled = false; out.ctx.drawImage(s.small, 0, 0, W, H); out.ctx.imageSmoothingEnabled = true;
  }

  ctx.save(); ctx.filter = css; ctx.drawImage(out, 0, 0, w, h); ctx.restore();
  if (smooth > 0) { ctx.save(); ctx.globalAlpha = smooth / 160; ctx.filter = `blur(${2 + smooth / 25}px) ${css !== 'none' ? css : ''}`; ctx.globalCompositeOperation = 'lighten'; ctx.drawImage(out, 0, 0, w, h); ctx.restore(); }
  post(ctx, fx, w, h);
}

function post(ctx, fx, w, h) {
  const warm = fx.filter.warmth || 0;
  if (warm) { ctx.save(); ctx.globalCompositeOperation = 'overlay'; ctx.fillStyle = warm > 0 ? `rgba(255,140,40,${warm / 260})` : `rgba(60,140,255,${-warm / 260})`; ctx.fillRect(0, 0, w, h); ctx.restore(); }
  if (fx.vignette > 0) {
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * .35, w / 2, h / 2, Math.hypot(w, h) * .55);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${fx.vignette / 100})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }
}

function buildMaskAI(s, m, mw, mh, bg) {
  size(s.mask, mw, mh);
  // detecta se a máscara representa pessoa (canto superior costuma ser fundo)
  let c = 0, n = 0; const k = Math.min(10, mw >> 2, mh >> 2);
  for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) { c += m[y * mw + x] + m[y * mw + mw - 1 - x]; n += 2; }
  s.corner = s.corner * 0.9 + (c / n) * 0.1;
  const inv = s.corner > 0.5;
  const img = s.mask.ctx.createImageData(mw, mh), d = img.data;
  for (let i = 0, j = 3; i < m.length; i++, j += 4) {
    let v = inv ? 1 - m[i] : m[i];
    v = (v - 0.3) / 0.4; d[j] = v <= 0 ? 0 : v >= 1 ? 255 : v * 255;
  }
  s.mask.ctx.putImageData(img, 0, 0);
}
function buildMaskChroma(s, bg) {
  const pw = s.proc.width, ph = s.proc.height;
  const src = s.proc.ctx.getImageData(0, 0, pw, ph).data;
  size(s.mask, pw, ph);
  const img = s.mask.ctx.createImageData(pw, ph), d = img.data;
  const [kr, kg, kb] = hexToRgb(bg.key), tol = bg.tol, soft = Math.max(1, bg.soft);
  for (let i = 0; i < src.length; i += 4) {
    const dr = src[i] - kr, dg = src[i + 1] - kg, db = src[i + 2] - kb;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);
    d[i + 3] = dist < tol ? 0 : dist < tol + soft ? (dist - tol) / soft * 255 : 255;
  }
  s.mask.ctx.putImageData(img, 0, 0);
}
function despill(c, W, H, key) {
  const [kr, kg, kb] = hexToRgb(key);
  const ch = kg >= kr && kg >= kb ? 1 : kb >= kr ? 2 : 0, o1 = (ch + 1) % 3, o2 = (ch + 2) % 3;
  const img = c.getImageData(0, 0, W, H), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const lim = Math.max(d[i + o1], d[i + o2]); if (d[i + ch] > lim) d[i + ch] = lim; }
  c.putImageData(img, 0, 0);
}
function drawBackground(rc, s, bg, W, H, now) {
  if (bg.type === 'transparent') return;
  if (bg.type === 'color') { rc.fillStyle = bg.color; rc.fillRect(0, 0, W, H); return; }
  if (bg.type === 'image') {
    const a = store.p.assets[bg.assetId];
    if (a && s.bgAsset !== bg.assetId) { s.bgAsset = bg.assetId; s.bgImg = null; loadImage(a.data).then(i => { s.bgImg = i; }); }
    if (s.bgImg) { drawFitted(rc, { el: s.bgImg, w: s.bgImg.naturalWidth, h: s.bgImg.naturalHeight }, W, H, { fit: 'cover' }); return; }
    rc.fillStyle = bg.color; rc.fillRect(0, 0, W, H); return;
  }
  if (bg.type === 'source') {
    const d = bg.sourceId && sources.get(bg.sourceId);
    if (d) { drawFitted(rc, d, W, H, { fit: 'cover' }); return; }
    rc.fillStyle = bg.color; rc.fillRect(0, 0, W, H); return;
  }
  // desfoque do fundo real
  const sw = Math.max(16, Math.round(W / 8)), sh = Math.max(9, Math.round(H / 8));
  size(s.small, sw, sh); s.small.ctx.drawImage(s.work, 0, 0, sw, sh);
  rc.save(); rc.filter = `blur(${Math.max(1, bg.blur / 8)}px)`; rc.drawImage(s.small, -W * .03, -H * .03, W * 1.06, H * 1.06); rc.restore();
}

/* ---------------- máscaras de rosto ---------------- */
const EMOJI_FONT = '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
function emoji(c, ch, x, y, size, rot = 0) {
  c.save(); c.translate(x, y); c.rotate(rot); c.font = `${size}px ${EMOJI_FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(ch, 0, 0); c.restore();
}
function drawFace(c, lm, W, H, opt, now) {
  const P = i => ({ x: lm[i].x * W, y: lm[i].y * H });
  const avg = (...ii) => { const p = ii.map(P); return { x: p.reduce((a, b) => a + b.x, 0) / p.length, y: p.reduce((a, b) => a + b.y, 0) / p.length }; };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  let e1 = avg(33, 133), e2 = avg(362, 263);
  if (e2.x < e1.x) [e1, e2] = [e2, e1];
  const eyeC = { x: (e1.x + e2.x) / 2, y: (e1.y + e2.y) / 2 }, ed = dist(e1, e2), ang = Math.atan2(e2.y - e1.y, e2.x - e1.x);
  const top = P(10), chin = P(152), faceH = dist(top, chin), faceW = dist(P(234), P(454));
  const ux = (top.x - chin.x) / faceH, uy = (top.y - chin.y) / faceH;      // "para cima" do rosto
  const rx = Math.cos(ang), ry = Math.sin(ang);                             // "para a direita"
  const k = opt.size || 1;
  const at = (base, up, right) => ({ x: base.x + ux * up + rx * right, y: base.y + uy * up + ry * right });
  const nose = P(1), mouthOpen = dist(P(13), P(14)) / faceH, t = now / 1000;
  const inFrame = (p, fn) => { c.save(); c.translate(p.x, p.y); c.rotate(ang); fn(); c.restore(); };
  const fx = opt.effect;

  if (fx === 'sunglasses' || fx === 'glasses') {
    inFrame(eyeC, () => {
      const lw = ed * 0.9 * k, lh = ed * (fx === 'sunglasses' ? 0.58 : 0.7) * k;
      if (fx === 'sunglasses') {
        const g = c.createLinearGradient(0, -lh / 2, 0, lh / 2); g.addColorStop(0, '#2a2f3a'); g.addColorStop(1, '#05070a');
        c.fillStyle = g; c.strokeStyle = '#000'; c.lineWidth = ed * 0.05;
        for (const s of [-1, 1]) { c.beginPath(); c.roundRect(s * ed / 2 - lw / 2, -lh / 2, lw, lh, lh * 0.45); c.fill(); c.stroke(); }
        c.fillStyle = 'rgba(255,255,255,.18)'; for (const s of [-1, 1]) { c.beginPath(); c.ellipse(s * ed / 2 - lw * .18, -lh * .15, lw * .16, lh * .12, -0.5, 0, Math.PI * 2); c.fill(); }
      } else {
        c.strokeStyle = '#3b2716'; c.lineWidth = ed * 0.07;
        for (const s of [-1, 1]) { c.beginPath(); c.ellipse(s * ed / 2, 0, lw / 2, lh / 2, 0, 0, Math.PI * 2); c.stroke(); }
      }
      c.strokeStyle = fx === 'sunglasses' ? '#000' : '#3b2716'; c.lineWidth = ed * 0.06;
      c.beginPath(); c.moveTo(-ed / 2 + lw / 2, -lh * .1); c.quadraticCurveTo(0, -lh * .35, ed / 2 - lw / 2, -lh * .1); c.stroke();
      c.beginPath(); c.moveTo(-ed / 2 - lw / 2, -lh * .2); c.lineTo(-ed * 1.15, -lh * .1); c.moveTo(ed / 2 + lw / 2, -lh * .2); c.lineTo(ed * 1.15, -lh * .1); c.stroke();
    });
  }
  else if (fx === 'crown') emoji(c, '👑', ...xy(at(top, faceH * 0.28 * k, 0)), faceW * 0.95 * k, ang);
  else if (fx === 'tophat') emoji(c, '🎩', ...xy(at(top, faceH * 0.36 * k, 0)), faceW * 1.25 * k, ang);
  else if (fx === 'party') {
    inFrame(at(top, faceH * 0.02, faceW * 0.08), () => {
      const bw = faceW * 0.55 * k, hh = faceH * 0.85 * k; c.rotate(0.18);
      c.beginPath(); c.moveTo(-bw / 2, 0); c.lineTo(0, -hh); c.lineTo(bw / 2, 0); c.closePath();
      const g = c.createLinearGradient(-bw / 2, 0, bw / 2, 0); g.addColorStop(0, '#ff4d8d'); g.addColorStop(1, '#ffb347'); c.fillStyle = g; c.fill();
      c.save(); c.clip(); c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = bw * 0.09;
      for (let i = 1; i < 5; i++) { c.beginPath(); c.moveTo(-bw, -hh * i / 5 + bw * .3); c.lineTo(bw, -hh * i / 5 - bw * .3); c.stroke(); } c.restore();
      c.fillStyle = '#fff36b'; c.beginPath(); c.arc(0, -hh, bw * 0.16, 0, Math.PI * 2); c.fill();
    });
  }
  else if (fx === 'dog' || fx === 'cat' || fx === 'bunny' || fx === 'devil') {
    for (const sd of [-1, 1]) {
      const base = at(top, faceH * 0.02, sd * faceW * 0.33);
      inFrame(base, () => {
        c.rotate(sd * (fx === 'dog' ? 0.55 : fx === 'bunny' ? 0.12 : 0.3));
        if (fx === 'dog') {
          c.fillStyle = '#7a4a22'; c.beginPath(); c.ellipse(0, -faceH * .12 * k, faceW * .17 * k, faceH * .3 * k, 0, 0, Math.PI * 2); c.fill();
          c.fillStyle = '#b77945'; c.beginPath(); c.ellipse(0, -faceH * .1 * k, faceW * .09 * k, faceH * .2 * k, 0, 0, Math.PI * 2); c.fill();
        } else if (fx === 'cat') {
          const ew = faceW * .3 * k, eh = faceH * .36 * k;
          c.fillStyle = '#3d3d44'; c.beginPath(); c.moveTo(-ew / 2, 0); c.lineTo(0, -eh); c.lineTo(ew / 2, 0); c.fill();
          c.fillStyle = '#f7a6c1'; c.beginPath(); c.moveTo(-ew / 4, -eh * .1); c.lineTo(0, -eh * .72); c.lineTo(ew / 4, -eh * .1); c.fill();
        } else if (fx === 'bunny') {
          c.fillStyle = '#f4f4f6'; c.beginPath(); c.ellipse(0, -faceH * .5 * k, faceW * .12 * k, faceH * .5 * k, 0, 0, Math.PI * 2); c.fill();
          c.fillStyle = '#f7b3c8'; c.beginPath(); c.ellipse(0, -faceH * .5 * k, faceW * .06 * k, faceH * .4 * k, 0, 0, Math.PI * 2); c.fill();
        } else {
          const hw = faceW * .13 * k, hh = faceH * .3 * k;
          const g = c.createLinearGradient(0, 0, 0, -hh); g.addColorStop(0, '#8b0000'); g.addColorStop(1, '#ff2a2a'); c.fillStyle = g;
          c.beginPath(); c.moveTo(-hw, 0); c.quadraticCurveTo(-hw * .2, -hh * .6, sd * hw * .9, -hh); c.quadraticCurveTo(hw * .4, -hh * .4, hw, 0); c.fill();
        }
      });
    }
    if (fx === 'dog') {
      inFrame(nose, () => { c.fillStyle = '#1a1a1a'; c.beginPath(); c.ellipse(0, 0, faceW * .14 * k, faceW * .1 * k, 0, 0, Math.PI * 2); c.fill(); c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.ellipse(-faceW * .04, -faceW * .035, faceW * .04, faceW * .025, 0, 0, Math.PI * 2); c.fill(); });
      if (mouthOpen > 0.06) inFrame(P(14), () => { c.fillStyle = '#ff6f91'; c.beginPath(); c.roundRect(-faceW * .1, -faceH * .02, faceW * .2, faceH * .22 * Math.min(1, mouthOpen * 6), faceW * .1); c.fill(); c.strokeStyle = '#d94a6e'; c.lineWidth = faceW * .01; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, faceH * .14 * Math.min(1, mouthOpen * 6)); c.stroke(); });
    }
    if (fx === 'cat') {
      inFrame(nose, () => {
        c.fillStyle = '#f48fb1'; c.beginPath(); c.moveTo(-faceW * .05, -faceW * .02); c.lineTo(faceW * .05, -faceW * .02); c.lineTo(0, faceW * .04); c.fill();
        c.strokeStyle = 'rgba(30,30,30,.85)'; c.lineWidth = faceW * .012;
        for (const sd of [-1, 1]) for (const a of [-0.15, 0, 0.15]) { c.beginPath(); c.moveTo(sd * faceW * .1, faceW * .03); c.lineTo(sd * faceW * .45, faceW * .03 + a * faceW); c.stroke(); }
      });
    }
  }
  else if (fx === 'angel') {
    inFrame(at(top, faceH * 0.32 * k, 0), () => {
      c.strokeStyle = '#ffd84a'; c.lineWidth = faceW * .06 * k; c.shadowColor = '#fff3a0'; c.shadowBlur = faceW * .2;
      c.beginPath(); c.ellipse(0, 0, faceW * .42 * k, faceW * .11 * k, 0, 0, Math.PI * 2); c.stroke();
    });
  }
  else if (fx === 'mustache') {
    inFrame(avg(2, 0), () => {
      const mw = faceW * .32 * k, mh = faceH * .07 * k; c.fillStyle = '#2b1a10';
      for (const sd of [-1, 1]) { c.beginPath(); c.moveTo(0, -mh * .3); c.bezierCurveTo(sd * mw * .5, -mh * 1.2, sd * mw * .9, -mh * .2, sd * mw, -mh * .9); c.bezierCurveTo(sd * mw * .95, mh * .6, sd * mw * .4, mh * .7, 0, mh * .2); c.fill(); }
    });
  }
  else if (fx === 'clown') {
    inFrame(nose, () => { const r = faceW * .12 * k; const g = c.createRadialGradient(-r * .3, -r * .3, r * .1, 0, 0, r); g.addColorStop(0, '#ff8a8a'); g.addColorStop(1, '#d10000'); c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill(); });
    for (const i of [205, 425]) { const p = P(i); c.fillStyle = 'rgba(255,60,90,.35)'; c.beginPath(); c.arc(p.x, p.y, faceW * .1, 0, Math.PI * 2); c.fill(); }
  }
  else if (fx === 'hearts') {
    for (const e of [e1, e2]) emoji(c, '❤️', e.x, e.y, ed * 0.75 * k, ang);
    for (let i = 0; i < 5; i++) { const a = t * 0.8 + i * 1.26; const p = at(top, faceH * (0.25 + 0.08 * Math.sin(t * 2 + i)), Math.cos(a) * faceW * 0.65); emoji(c, '💕', p.x, p.y, faceW * 0.16, 0); }
  }
  else if (fx === 'stars') {
    for (let i = 0; i < 6; i++) { const a = t * 1.6 + i * Math.PI / 3; const p = at(top, faceH * (0.12 + 0.08 * Math.sin(a)), Math.cos(a) * faceW * 0.6); emoji(c, i % 2 ? '⭐' : '✨', p.x, p.y, faceW * (0.14 + 0.04 * Math.sin(a)), 0); }
  }
  else if (fx === 'pirate') {
    inFrame(e2, () => { c.fillStyle = '#111'; c.beginPath(); c.ellipse(0, 0, ed * .42 * k, ed * .34 * k, 0, 0, Math.PI * 2); c.fill(); });
    c.strokeStyle = '#111'; c.lineWidth = ed * .07; const a = at(top, -faceH * .05, -faceW * .5), b = at(e2, ed * .3, ed * .35), d2 = at(chin, faceH * .5, faceW * .55);
    c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.lineTo(d2.x, d2.y); c.stroke();
  }
  else if (fx === 'flowers') {
    const fl = ['🌸', '🌼', '🌺', '🌷', '🌼', '🌸', '🌺'];
    for (let i = 0; i < fl.length; i++) { const a = -0.9 + i * 0.3; const p = at(top, faceH * (0.02 + 0.08 * Math.cos(a * 1.5)), Math.sin(a) * faceW * 0.58); emoji(c, fl[i], p.x, p.y, faceW * 0.2 * k, ang + a * 0.6); }
  }
  else if (fx === 'mask') {
    inFrame(avg(2, 14, 152), () => {
      const mw = faceW * .72 * k, mh = faceH * .42 * k;
      c.fillStyle = '#a9d8f5'; c.strokeStyle = '#7fb6da'; c.lineWidth = faceW * .01;
      c.beginPath(); c.roundRect(-mw / 2, -mh / 2, mw, mh, mh * .28); c.fill(); c.stroke();
      for (let i = -1; i <= 1; i++) { c.beginPath(); c.moveTo(-mw * .45, i * mh * .2); c.lineTo(mw * .45, i * mh * .2); c.stroke(); }
      c.strokeStyle = '#eaf6ff'; c.lineWidth = faceW * .02;
      c.beginPath(); c.moveTo(-mw / 2, -mh * .35); c.lineTo(-mw * .72, -mh * .55); c.moveTo(mw / 2, -mh * .35); c.lineTo(mw * .72, -mh * .55); c.stroke();
    });
  }
  else if (fx === 'emoji') emoji(c, opt.emoji || '😎', (top.x + chin.x) / 2, (top.y + chin.y) / 2, faceH * 1.35 * k, ang);
  else if (fx === 'anonymize' || fx === 'blurface') {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of lm) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    x0 *= W; x1 *= W; y0 *= H; y1 *= H; const mx = (x1 - x0) * .15, my = (y1 - y0) * .2;
    x0 = Math.max(0, x0 - mx); y0 = Math.max(0, y0 - my); x1 = Math.min(W, x1 + mx); y1 = Math.min(H, y1 + my * .5);
    const bw = x1 - x0, bh = y1 - y0; if (bw < 4 || bh < 4) return;
    c.save(); c.beginPath(); c.ellipse(x0 + bw / 2, y0 + bh / 2, bw / 2, bh / 2, 0, 0, Math.PI * 2); c.clip();
    if (fx === 'anonymize') {
      const tmp = document.createElement('canvas'), n = 12; tmp.width = n; tmp.height = Math.max(2, Math.round(n * bh / bw));
      tmp.getContext('2d').drawImage(c.canvas, x0, y0, bw, bh, 0, 0, tmp.width, tmp.height);
      c.imageSmoothingEnabled = false; c.drawImage(tmp, x0, y0, bw, bh);
    } else { c.filter = `blur(${bw / 10}px)`; c.drawImage(c.canvas, x0, y0, bw, bh, x0, y0, bw, bh); }
    c.restore();
  }
}
const xy = p => [p.x, p.y];

