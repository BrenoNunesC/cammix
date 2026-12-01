// Tipos de camada, desenho das camadas que não são vídeo, modelos de tarja e layouts
import { uid, rgba, loadImage, fmtTime } from './util.js';
import { defaultFx } from './fx.js';
import { store } from './store.js';

export const LAYER_TYPES = {
  source: { icon: 'video', label: 'Fonte de vídeo' },
  text: { icon: 'type', label: 'Texto' },
  lower: { icon: 'tag', label: 'Tarja de nome' },
  ticker: { icon: 'newspaper', label: 'Letreiro rolante' },
  clock: { icon: 'clock', label: 'Relógio / cronômetro' },
  badge: { icon: 'circle-dot', label: 'Selo (AO VIVO)' },
  image: { icon: 'image', label: 'Imagem / logo' },
  sticker: { icon: 'sticker', label: 'Emoji / adesivo' },
  blur: { icon: 'cloud-fog', label: 'Área desfocada' },
  shape: { icon: 'shapes', label: 'Forma / fundo' }
};
export const TEXT_TYPES = new Set(['text', 'lower', 'ticker', 'clock', 'badge']);

export const LOWER_TEMPLATES = [
  ['classic', 'Clássico'], ['modern', 'Moderno'], ['news', 'Jornal'], ['minimal', 'Minimalista'],
  ['gradient', 'Degradê'], ['pill', 'Pílula'], ['corporate', 'Corporativo'], ['neon', 'Neon']
];
export const FONTS = ['Segoe UI', 'Arial', 'Bahnschrift', 'Calibri', 'Cambria', 'Consolas', 'Georgia', 'Impact', 'Segoe Print', 'Segoe Script', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];

export function newLayer(type, o = {}) {
  const base = { id: uid('ly'), type, name: LAYER_TYPES[type].label, x: 0, y: 0, w: 1, h: 1, rot: 0, opacity: 1, visible: true, locked: false, shape: 'rect', radius: 0.04, border: { on: false, width: 4, color: '#ffffff' }, shadow: false };
  const T = {
    source: { sourceId: '', fit: 'cover', mirror: false, zoom: 1, panX: 0, panY: 0, crop: { l: 0, t: 0, r: 0, b: 0 }, fx: defaultFx() },
    text: { x: .1, y: .42, w: .8, h: .16, text: 'Seu texto aqui', font: 'Segoe UI', size: .075, color: '#ffffff', bold: true, italic: false, align: 'center', bg: '#000000', bgA: 0, outline: 0, outlineColor: '#000000', tshadow: true },
    lower: { x: .04, y: .7, w: .46, h: .15, template: 'classic', title: 'Seu Nome', sub: 'Cargo · Empresa', accent: '#4f8cff', bg: '#0e1016', color: '#ffffff', anim: true },
    ticker: { x: 0, y: .93, w: 1, h: .07, text: 'Bem-vindo à transmissão!  •  Deixe sua pergunta no chat', label: 'AO VIVO', speed: 2, bg: '#0a0c10', color: '#ffffff', accent: '#e5243b' },
    clock: { x: .8, y: .04, w: .17, h: .07, mode: 'time', seconds: true, minutes: 5, started: 0, paused: 0, style: 'pill', color: '#ffffff', bg: '#0e1016', bgA: .78, prefix: '' },
    badge: { x: .03, y: .04, w: .13, h: .065, text: 'AO VIVO', color: '#e5243b', blink: true },
    image: { x: .03, y: .04, w: .16, h: .16, assetId: '', fit: 'contain' },
    sticker: { x: .4, y: .35, w: .2, h: .3, emoji: '😂', anim: 'none' },
    blur: { x: .35, y: .3, w: .3, h: .4, mode: 'blur', amount: 18, shape: 'round' },
    shape: { kind: 'rect', fill: '#4f8cff', fillA: 1, gradient: false, fill2: '#9b5cff', stroke: '#ffffff', strokeW: 0, radius: 0.04 }
  };
  return Object.assign(base, T[type] || {}, o);
}

/* ---------------- runtime auxiliar (não salvo) ---------------- */
const shownAt = new Map(), tickerX = new Map(), imgs = new Map();
export function markShown(id, t) { if (!shownAt.has(id)) shownAt.set(id, t); }
export function resetShown(id) { shownAt.delete(id); }
function imgFor(assetId) {
  let e = imgs.get(assetId);
  if (!e) { e = { img: null }; imgs.set(assetId, e); const a = store.p.assets[assetId]; if (a) loadImage(a.data).then(i => { e.img = i; }).catch(() => {}); }
  return e.img;
}
export function clearImageCache(assetId) { imgs.delete(assetId); }

/* ---------------- texto ---------------- */
function font(L, px) { return `${L.italic ? 'italic ' : ''}${L.bold ? '700 ' : '400 '}${px}px "${L.font || 'Segoe UI'}", sans-serif`; }
function fitFont(c, text, maxW, px, weight, family = 'Segoe UI') {
  c.font = `${weight} ${px}px "${family}", sans-serif`;
  const w = c.measureText(text).width;
  if (w > maxW && w > 0) { px = Math.max(8, px * maxW / w); c.font = `${weight} ${px}px "${family}", sans-serif`; }
  return px;
}
function wrap(c, text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const t = line ? line + ' ' + word : word;
      if (c.measureText(t).width > maxW && line) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out;
}

/* ---------------- desenho por tipo (em 0,0,w,h) ---------------- */
export function drawLayerContent(c, L, w, h, H, now) {
  switch (L.type) {
    case 'text': return drawText(c, L, w, h, H);
    case 'lower': return drawLower(c, L, w, h, now);
    case 'ticker': return drawTicker(c, L, w, h);
    case 'clock': return drawClock(c, L, w, h, now);
    case 'badge': return drawBadge(c, L, w, h, now);
    case 'image': { const i = imgFor(L.assetId); if (i) drawImageFit(c, i, i.naturalWidth, i.naturalHeight, w, h, L.fit); return; }
    case 'sticker': return drawSticker(c, L, w, h, now);
    case 'shape': return drawShape(c, L, w, h);
  }
}
export function drawImageFit(c, el, iw, ih, w, h, fit = 'contain') {
  if (fit === 'stretch') { c.drawImage(el, 0, 0, w, h); return; }
  const s = fit === 'cover' ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);
  const dw = iw * s, dh = ih * s; c.drawImage(el, (w - dw) / 2, (h - dh) / 2, dw, dh);
}
function drawText(c, L, w, h, H) {
  const px = Math.max(6, L.size * H);
  c.font = font(L, px);
  const lines = wrap(c, L.text, w * 0.96), lh = px * 1.2, total = lines.length * lh;
  if (L.bgA > 0) { c.fillStyle = rgba(L.bg, L.bgA); c.beginPath(); c.roundRect(0, 0, w, h, Math.min(w, h) * .12); c.fill(); }
  c.textAlign = L.align; c.textBaseline = 'middle';
  const x = L.align === 'left' ? w * .02 : L.align === 'right' ? w * .98 : w / 2;
  let y = h / 2 - total / 2 + lh / 2;
  for (const ln of lines) {
    if (L.tshadow) { c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = px * .15; c.shadowOffsetY = px * .04; }
    if (L.outline > 0) { c.lineWidth = L.outline * px / 20; c.strokeStyle = L.outlineColor; c.lineJoin = 'round'; c.strokeText(ln, x, y); }
    c.fillStyle = L.color; c.fillText(ln, x, y);
    c.shadowColor = 'transparent'; y += lh;
  }
}
function ease(t) { return t < 0 ? 0 : t > 1 ? 1 : 1 - Math.pow(1 - t, 3); }
function drawLower(c, L, w, h, now) {
  const t0 = shownAt.get(L.id) ?? now, p = L.anim ? ease((now - t0) / 550) : 1;
  c.save();
  if (p < 1) { c.beginPath(); c.rect(0, 0, w * p, h); c.clip(); c.globalAlpha *= Math.min(1, p * 1.6); }
  const tp = h * .36, sp = h * .22, acc = L.accent, txt = L.color, bg = L.bg;
  const title = L.title || '', sub = L.sub || '';
  const two = !!sub;
  switch (L.template) {
    case 'modern': {
      const th = two ? h * .58 : h; c.fillStyle = acc; c.fillRect(0, 0, w, th);
      c.fillStyle = txt; c.textBaseline = 'middle'; fitFont(c, title, w * .9, tp * 1.05, '700'); c.fillText(title, w * .05, th / 2);
      if (two) { const sw = w * .82; c.fillStyle = bg; c.fillRect(0, th, sw, h - th); c.fillStyle = txt; fitFont(c, sub, sw * .9, sp, '400'); c.fillText(sub, w * .05, th + (h - th) / 2); }
      break;
    }
    case 'news': {
      const bh = two ? h * .6 : h; c.fillStyle = acc; c.fillRect(0, 0, w, bh);
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, h * .12, bh);
      c.fillStyle = '#fff'; c.textBaseline = 'middle'; fitFont(c, title.toUpperCase(), w * .86, tp * 1.05, '800'); c.fillText(title.toUpperCase(), h * .25, bh / 2);
      if (two) { c.fillStyle = '#f2f3f5'; c.fillRect(0, bh, w, h - bh); c.fillStyle = '#16181d'; fitFont(c, sub, w * .9, sp * 1.05, '600'); c.fillText(sub, h * .25, bh + (h - bh) / 2); }
      break;
    }
    case 'minimal': {
      c.fillStyle = txt; c.textBaseline = 'alphabetic'; c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = h * .12;
      fitFont(c, title, w, tp * 1.25, '700'); c.fillText(title, 0, two ? h * .5 : h * .7);
      c.shadowColor = 'transparent'; c.fillStyle = acc; c.fillRect(0, two ? h * .58 : h * .8, Math.min(w, c.measureText(title).width) * .35, h * .045);
      if (two) { c.fillStyle = txt; c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = h * .1; fitFont(c, sub, w, sp * 1.05, '400'); c.fillText(sub, 0, h * .92); }
      break;
    }
    case 'gradient': {
      const g = c.createLinearGradient(0, 0, w, 0); g.addColorStop(0, rgba(acc, .95)); g.addColorStop(.7, rgba(acc, .55)); g.addColorStop(1, rgba(acc, 0));
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      c.fillStyle = txt; c.textBaseline = 'middle'; fitFont(c, title, w * .85, tp * 1.1, '700'); c.fillText(title, h * .25, two ? h * .37 : h / 2);
      if (two) { c.globalAlpha *= .92; fitFont(c, sub, w * .85, sp, '400'); c.fillText(sub, h * .25, h * .72); }
      break;
    }
    case 'pill': {
      c.fillStyle = rgba(bg, .9); c.beginPath(); c.roundRect(0, 0, w, h, h / 2); c.fill();
      c.fillStyle = acc; c.beginPath(); c.arc(h / 2, h / 2, h * .38, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `700 ${h * .36}px "Segoe UI"`; c.fillText((title.trim()[0] || '?').toUpperCase(), h / 2, h / 2 + h * .02);
      c.textAlign = 'left'; c.fillStyle = txt; fitFont(c, title, w - h * 1.3, tp, '700'); c.fillText(title, h * 1.05, two ? h * .36 : h / 2);
      if (two) { c.fillStyle = rgba(txt, .75); fitFont(c, sub, w - h * 1.3, sp, '400'); c.fillText(sub, h * 1.05, h * .7); }
      break;
    }
    case 'corporate': {
      c.fillStyle = '#ffffff'; c.beginPath(); c.roundRect(0, 0, w, h, h * .08); c.fill();
      c.fillStyle = acc; c.fillRect(0, 0, h * .1, h);
      c.fillStyle = '#14171d'; c.textBaseline = 'middle'; fitFont(c, title, w * .85, tp, '700'); c.fillText(title, h * .32, two ? h * .37 : h / 2);
      if (two) { c.fillStyle = acc; fitFont(c, sub, w * .85, sp, '600'); c.fillText(sub, h * .32, h * .7); }
      break;
    }
    case 'neon': {
      c.fillStyle = rgba(bg, .88); c.beginPath(); c.roundRect(h * .05, h * .05, w - h * .1, h - h * .1, h * .2); c.fill();
      c.strokeStyle = acc; c.lineWidth = h * .05; c.shadowColor = acc; c.shadowBlur = h * .35; c.stroke(); c.shadowBlur = h * .2;
      c.fillStyle = txt; c.textBaseline = 'middle'; fitFont(c, title, w * .85, tp, '700'); c.fillText(title, h * .3, two ? h * .38 : h / 2);
      c.shadowBlur = 0; if (two) { c.fillStyle = acc; fitFont(c, sub, w * .85, sp, '400'); c.fillText(sub, h * .3, h * .7); }
      break;
    }
    default: { // classic
      c.shadowColor = 'rgba(0,0,0,.4)'; c.shadowBlur = h * .15;
      c.fillStyle = rgba(bg, .88); c.beginPath(); c.roundRect(0, 0, w, h, h * .1); c.fill(); c.shadowColor = 'transparent';
      c.fillStyle = acc; c.beginPath(); c.roundRect(0, 0, h * .08, h, [h * .1, 0, 0, h * .1]); c.fill();
      c.fillStyle = txt; c.textBaseline = 'middle'; fitFont(c, title, w * .88, tp, '700'); c.fillText(title, h * .3, two ? h * .37 : h / 2);
      if (two) { c.fillStyle = rgba(txt, .78); fitFont(c, sub, w * .88, sp, '400'); c.fillText(sub, h * .3, h * .72); }
    }
  }
  c.restore();
}
function drawTicker(c, L, w, h) {
  c.fillStyle = L.bg; c.fillRect(0, 0, w, h);
  c.fillStyle = L.accent; c.fillRect(0, 0, w, h * .07);
  let lx = 0;
  if (L.label) {
    c.font = `800 ${h * .44}px "Segoe UI"`; const lw = c.measureText(L.label).width + h * .8;
    c.fillStyle = L.accent; c.fillRect(0, 0, lw, h);
    c.fillStyle = '#fff'; c.textBaseline = 'middle'; c.fillText(L.label, h * .4, h / 2 + h * .03); lx = lw;
  }
  c.save(); c.beginPath(); c.rect(lx, 0, w - lx, h); c.clip();
  c.font = `600 ${h * .46}px "Segoe UI"`; c.fillStyle = L.color; c.textBaseline = 'middle';
  const txt = L.text + '        ', tw = c.measureText(txt).width || 1;
  let x = tickerX.get(L.id) ?? w; x -= L.speed * h * .025; if (x < lx - tw) x += tw; tickerX.set(L.id, x);
  for (let xx = x; xx < w; xx += tw) c.fillText(txt, xx, h / 2 + h * .03);
  c.restore();
}
export function clockText(L, now) {
  const d = new Date();
  switch (L.mode) {
    case 'date': return d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
    case 'datetime': return d.toLocaleDateString('pt-BR') + '  ' + d.toLocaleTimeString('pt-BR', L.seconds ? {} : { hour: '2-digit', minute: '2-digit' });
    case 'countdown': {
      const total = L.minutes * 60; const el = !L.started ? 0 : ((L.paused || Date.now()) - L.started) / 1000;
      return (L.prefix ? L.prefix + ' ' : '') + fmtTime(Math.ceil(Math.max(0, total - el)));
    }
    case 'stopwatch': { const el = !L.started ? 0 : ((L.paused || Date.now()) - L.started) / 1000; return (L.prefix ? L.prefix + ' ' : '') + fmtTime(el); }
    default: return d.toLocaleTimeString('pt-BR', L.seconds ? {} : { hour: '2-digit', minute: '2-digit' });
  }
}
function drawClock(c, L, w, h, now) {
  const t = clockText(L, now);
  if (L.style !== 'plain') { c.fillStyle = rgba(L.bg, L.bgA); c.beginPath(); c.roundRect(0, 0, w, h, L.style === 'pill' ? h / 2 : h * .15); c.fill(); }
  c.fillStyle = L.color; c.textAlign = 'center'; c.textBaseline = 'middle';
  if (L.style === 'plain') { c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = h * .15; }
  fitFont(c, t, w * .88, h * .58, '600'); c.fillText(t, w / 2, h / 2 + h * .03);
}
function drawBadge(c, L, w, h, now) {
  c.fillStyle = L.color; c.beginPath(); c.roundRect(0, 0, w, h, h * .16); c.fill();
  c.fillStyle = !L.blink || (now / 600 | 0) % 2 ? '#fff' : 'rgba(255,255,255,.35)';
  c.beginPath(); c.arc(h * .5, h / 2, h * .15, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#fff'; c.textBaseline = 'middle'; fitFont(c, L.text, w - h * 1.1, h * .5, '800'); c.fillText(L.text, h * .85, h / 2 + h * .03);
}
function drawSticker(c, L, w, h, now) {
  const t = now / 1000; let s = 1, r = 0, dy = 0;
  if (L.anim === 'bounce') dy = -Math.abs(Math.sin(t * 3)) * h * .12;
  if (L.anim === 'spin') r = t * 2;
  if (L.anim === 'pulse') s = 1 + Math.sin(t * 4) * .08;
  if (L.anim === 'wobble') r = Math.sin(t * 5) * .25;
  c.save(); c.translate(w / 2, h / 2 + dy); c.rotate(r); c.scale(s, s);
  c.font = `${Math.min(w, h) * .86}px "Segoe UI Emoji","Noto Color Emoji",sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(L.emoji, 0, Math.min(w, h) * .05); c.restore();
}
function drawShape(c, L, w, h) {
  let fill = rgba(L.fill, L.fillA);
  if (L.gradient) { const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, rgba(L.fill, L.fillA)); g.addColorStop(1, rgba(L.fill2, L.fillA)); fill = g; }
  c.beginPath();
  if (L.kind === 'circle') c.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (L.kind === 'round') c.roundRect(0, 0, w, h, Math.min(w, h) * (L.radius ?? .1) * 2);
  else c.rect(0, 0, w, h);
  c.fillStyle = fill; c.fill();
  if (L.strokeW > 0) { c.lineWidth = L.strokeW; c.strokeStyle = L.stroke; c.stroke(); }
}

/* ---------------- layouts prontos ---------------- */
export const LAYOUTS = [
  ['single', 'Tela cheia', [[0, 0, 1, 1]]],
  ['pip-br', 'PiP inferior direito', [[0, 0, 1, 1], [.69, .65, .28, .28]]],
  ['pip-bl', 'PiP inferior esquerdo', [[0, 0, 1, 1], [.03, .65, .28, .28]]],
  ['pip-tr', 'PiP superior direito', [[0, 0, 1, 1], [.69, .05, .28, .28]]],
  ['pip-tl', 'PiP superior esquerdo', [[0, 0, 1, 1], [.03, .05, .28, .28]]],
  ['split2', 'Dividida em 2', [[0, 0, .5, 1], [.5, 0, .5, 1]]],
  ['side2', 'Lado a lado (com margem)', [[.025, .22, .465, .56], [.51, .22, .465, .56]]],
  ['split3', 'Três colunas', [[0, 0, 1 / 3, 1], [1 / 3, 0, 1 / 3, 1], [2 / 3, 0, 1 / 3, 1]]],
  ['grid4', 'Grade 2×2', [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]]],
  ['presenter', 'Apresentação (tela + câmera)', [[0, 0, .74, 1], [.755, .3, .23, .4]]],
  ['strip', 'Principal + faixa', [[0, 0, 1, .76], [0, .76, 1 / 3, .24], [1 / 3, .76, 1 / 3, .24], [2 / 3, .76, 1 / 3, .24]]]
];
export function applyLayout(scene, id) {
  const lay = LAYOUTS.find(l => l[0] === id); if (!lay) return;
  const src = scene.layers.filter(l => l.type === 'source' && l.visible);
  lay[2].forEach((r, i) => { const L = src[i]; if (!L) return; [L.x, L.y, L.w, L.h] = r; L.rot = 0; L.shape = i > 0 && id.startsWith('pip') ? 'round' : 'rect'; L.border.on = i > 0 && id.startsWith('pip'); });
  // camadas extras ficam ocultas para não poluir o layout
  src.slice(lay[2].length).forEach(L => { L.visible = false; });
}
