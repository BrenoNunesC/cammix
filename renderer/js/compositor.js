// Compositor: monta cenas, transições, miniaturas e mantém o ritmo de quadros
import { store } from './store.js';
import { sources } from './sources.js';
import { drawSourceLayer } from './fx.js';
import { drawLayerContent, TEXT_TYPES, markShown, resetShown } from './layers.js';
import { draw } from './draw.js';

export const TRANSITIONS = [
  ['cut', 'Corte seco'], ['fade', 'Dissolver'], ['dip', 'Fundo preto'], ['slide', 'Deslizar'], ['push', 'Empurrar'],
  ['up', 'Subir'], ['wipe', 'Cortina'], ['zoom', 'Zoom'], ['circle', 'Círculo'], ['blur', 'Desfoque']
];
const mkc = (w = 2, h = 2) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const easeIO = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

export const comp = {
  canvas: null, ctx: null, W: 1280, H: 720,
  bufA: mkc(), bufB: mkc(), tmp: mkc(),
  trans: null,                 // { from, to, start, ms, type }
  hooks: [],                   // funções chamadas após cada quadro: (canvas, now)
  thumbs: new Map(),           // sceneId -> canvas
  fps: 0, _frames: 0, _fpsT: 0, _last: 0, _thumbT: 0, _thumbIdx: 0, visible: new Set(),

  init(canvas) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d', { alpha: false });
    this.setSize();
    store.on('output', () => this.setSize());
    const loop = t => { this.frame(t); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    // quando a janela fica escondida o rAF para; um worker mantém a saída viva (câmera virtual, gravação)
    try {
      const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),8)'], { type: 'text/javascript' })));
      w.onmessage = () => { const t = performance.now(); if (t - this._last > 1000 / (store.p.output.fps || 30) * 1.5) this.frame(t); };
    } catch {}
  },
  setSize() {
    const [W, H] = store.outSize();
    this.W = W; this.H = H;
    for (const c of [this.canvas, this.bufA, this.bufB]) { c.width = W; c.height = H; }
    this.emitSize();
  },
  emitSize() { store.emit('canvasSize', this.W, this.H); },

  go(i, instant) {
    const p = store.p;
    if (i < 0 || i >= p.scenes.length) return;
    if (i === p.current && !this.trans) return;
    const from = this.trans ? this.trans.to : p.current;
    p.current = i;
    store.selected = null;
    const type = instant ? 'cut' : p.transition.type, ms = instant ? 0 : p.transition.ms;
    for (const L of p.scenes[i].layers) resetShown(L.id);
    this.trans = type === 'cut' || ms <= 0 ? null : { from, to: i, start: performance.now(), ms, type };
    store.save(); store.emit('scene', i); store.emit('select', null); store.emit('layers');
  },

  frame(now) {
    const minGap = 1000 / (store.p.output.fps || 30) - 2;
    if (now - this._last < minGap) return;
    this._last = now;
    sources.tick(now);
    const { ctx, W, H } = this;
    try {
      if (this.trans) {
        const t = (now - this.trans.start) / this.trans.ms;
        if (t >= 1) { this.trans = null; this.renderScene(ctx, store.scene(), now, false); }
        else this.blend(now, easeIO(Math.max(0, t)));
      } else this.renderScene(ctx, store.scene(), now, false);
      draw.render(ctx, W, H, now);
    } catch (e) { console.error(e); }
    for (const h of this.hooks) try { h(this.canvas, now); } catch (e) { console.error(e); }
    // miniaturas
    if (now - this._thumbT > 400) { this._thumbT = now; this.updateThumbs(now); }
    this._frames++;
    if (now - this._fpsT > 1000) { this.fps = Math.round(this._frames * 1000 / (now - this._fpsT)); this._frames = 0; this._fpsT = now; store.emit('fps', this.fps); }
  },

  blend(now, e) {
    const { W, H, ctx, bufA, bufB } = this, tr = this.trans;
    const a = bufA.getContext('2d'), b = bufB.getContext('2d');
    this.renderScene(a, store.p.scenes[tr.from] || store.scene(), now, false);
    this.renderScene(b, store.p.scenes[tr.to], now, false);
    ctx.save(); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    switch (tr.type) {
      case 'dip':
        if (e < .5) { ctx.drawImage(bufA, 0, 0); ctx.fillStyle = `rgba(0,0,0,${e * 2})`; } else { ctx.drawImage(bufB, 0, 0); ctx.fillStyle = `rgba(0,0,0,${2 - e * 2})`; }
        ctx.fillRect(0, 0, W, H); break;
      case 'slide': ctx.drawImage(bufA, 0, 0); ctx.drawImage(bufB, W * (1 - e), 0); break;
      case 'push': ctx.drawImage(bufA, -W * e, 0); ctx.drawImage(bufB, W * (1 - e), 0); break;
      case 'up': ctx.drawImage(bufA, 0, 0); ctx.drawImage(bufB, 0, H * (1 - e)); break;
      case 'wipe': ctx.drawImage(bufA, 0, 0); ctx.beginPath(); ctx.rect(0, 0, W * e, H); ctx.clip(); ctx.drawImage(bufB, 0, 0); break;
      case 'zoom': {
        const s1 = 1 + e * .35; ctx.globalAlpha = 1 - e; ctx.drawImage(bufA, W / 2 - W * s1 / 2, H / 2 - H * s1 / 2, W * s1, H * s1);
        const s2 = .75 + e * .25; ctx.globalAlpha = e; ctx.drawImage(bufB, W / 2 - W * s2 / 2, H / 2 - H * s2 / 2, W * s2, H * s2); break;
      }
      case 'circle': ctx.drawImage(bufA, 0, 0); ctx.beginPath(); ctx.arc(W / 2, H / 2, Math.hypot(W, H) / 2 * e, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(bufB, 0, 0); break;
      case 'blur': ctx.filter = `blur(${e * 24}px)`; ctx.globalAlpha = 1 - e; ctx.drawImage(bufA, 0, 0); ctx.filter = `blur(${(1 - e) * 24}px)`; ctx.globalAlpha = e; ctx.drawImage(bufB, 0, 0); break;
      default: ctx.drawImage(bufA, 0, 0); ctx.globalAlpha = e; ctx.drawImage(bufB, 0, 0);
    }
    ctx.restore();
  },

  renderScene(c, scene, now, light) {
    const { W, H } = light ? { W: c.canvas.width, H: c.canvas.height } : this;
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = scene.bg || '#000'; c.fillRect(0, 0, W, H);
    if (light) c.scale(W / this.W, H / this.H);
    for (const L of scene.layers) {
      if (!L.visible) { resetShown(L.id); continue; }
      if (store.rt.hideText && TEXT_TYPES.has(L.type)) { resetShown(L.id); continue; }
      this.drawLayer(c, L, now, light);
    }
    c.restore();
  },

  drawLayer(c, L, now, light) {
    const { W, H } = this;
    const x = L.x * W, y = L.y * H, w = L.w * W, h = L.h * H;
    if (w < 1 || h < 1) return;
    markShown(L.id, now);
    if (L.type === 'blur') return this.drawBlur(c, L, x, y, w, h, light);
    let d = null;
    if (L.type === 'source') { d = L.sourceId ? sources.get(L.sourceId) : null; }
    c.save();
    c.globalAlpha = L.opacity ?? 1;
    c.translate(x + w / 2, y + h / 2); if (L.rot) c.rotate(L.rot * Math.PI / 180); c.translate(-w / 2, -h / 2);
    const clipShape = (L.type === 'source' || L.type === 'image') ? L.shape : 'rect';
    const path = () => {
      c.beginPath();
      if (clipShape === 'circle') c.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      else if (clipShape === 'round') c.roundRect(0, 0, w, h, Math.min(w, h) * (L.radius ?? .04) * 2.5);
      else c.rect(0, 0, w, h);
    };
    if (L.shadow && (L.type === 'source' || L.type === 'image' || L.type === 'shape')) {
      c.save(); c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = Math.min(w, h) * .08; c.shadowOffsetY = Math.min(w, h) * .02; c.fillStyle = '#000'; path(); c.fill(); c.restore();
    }
    if (L.type === 'source') {
      c.save(); path(); c.clip();
      if (d) drawSourceLayer(c, L, d, w, h, now, light);
      else this.placeholder(c, L, w, h);
      c.restore();
    } else if (L.type === 'image') {
      c.save(); if (clipShape !== 'rect') { path(); c.clip(); } drawLayerContent(c, L, w, h, H, now); c.restore();
    } else {
      drawLayerContent(c, L, w, h, H, now);
    }
    if (L.border && L.border.on && L.border.width > 0) { path(); c.lineWidth = L.border.width * H / 720; c.strokeStyle = L.border.color; c.stroke(); }
    c.restore();
  },

  drawBlur(c, L, x, y, w, h, light) {
    const tmp = this.tmp, k = L.mode === 'pixelate' ? Math.max(2, L.amount) : 4;
    const tw = Math.max(2, Math.round(w / k)), th = Math.max(2, Math.round(h / k));
    if (tmp.width !== tw || tmp.height !== th) { tmp.width = tw; tmp.height = th; }
    const t = tmp.getContext('2d');
    const m = c.getTransform(); const sx = x * m.a + m.e, sy = y * m.d + m.f, sw = w * m.a, sh = h * m.d;
    t.drawImage(c.canvas, sx, sy, sw, sh, 0, 0, tw, th);
    c.save(); c.globalAlpha = L.opacity ?? 1;
    c.beginPath();
    if (L.shape === 'circle') c.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    else if (L.shape === 'round') c.roundRect(x, y, w, h, Math.min(w, h) * .12); else c.rect(x, y, w, h);
    c.clip();
    if (L.mode === 'pixelate') { c.imageSmoothingEnabled = false; c.drawImage(tmp, x, y, w, h); }
    else { c.filter = `blur(${L.amount / k * (light ? .5 : 1)}px)`; c.drawImage(tmp, x - 4, y - 4, w + 8, h + 8); }
    c.restore();
  },

  placeholder(c, L, w, h) {
    const st = L.sourceId ? sources.status(L.sourceId) : 'none';
    c.fillStyle = '#15181f'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#2a303c'; c.lineWidth = 2; c.setLineDash([10, 8]); c.strokeRect(1, 1, w - 2, h - 2); c.setLineDash([]);
    const cfg = L.sourceId && sources.cfg(L.sourceId);
    const msg = !cfg ? 'Sem fonte — escolha uma no painel à direita' : st === 'error' ? (sources.error(L.sourceId) || 'Erro na fonte') : st === 'opening' ? (sources.error(L.sourceId) || 'Abrindo ' + cfg.name + '…') : 'Carregando…';
    c.fillStyle = st === 'error' ? '#ff9aa5' : '#8a93a6';
    c.font = `500 ${Math.max(12, Math.min(28, h / 14))}px "Segoe UI"`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(msg.length > 70 ? msg.slice(0, 68) + '…' : msg, w / 2, h / 2, w * .92);
  },

  updateThumbs(now) {
    const sc = store.p.scenes;
    const get = s => { let t = this.thumbs.get(s.id); if (!t) { t = mkc(320, 180); this.thumbs.set(s.id, t); } return t; };
    const cur = store.scene(); if (cur) get(cur).getContext('2d').drawImage(this.canvas, 0, 0, 320, 180);
    // uma miniatura "leve" das outras cenas por vez
    const others = sc.filter(s => s !== cur);
    if (others.length) {
      this._thumbIdx = (this._thumbIdx + 1) % others.length;
      const s = others[this._thumbIdx], t = get(s);
      this.renderScene(t.getContext('2d'), s, now, true);
    }
    store.emit('thumbs');
  }
};
