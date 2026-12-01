// Editor visual sobre a pré-visualização: selecionar, mover, redimensionar, girar, guias magnéticas
import { store } from './store.js';
import { comp } from './compositor.js';
import { draw } from './draw.js';
import { $, clamp, promptBox } from './util.js';

const HANDLE = 9, ROT_OFF = 26, SNAP = 7;
let ov, octx, stage, wrap, dpr = 1;
let drag = null, hover = null, guides = [], clipboard = null;

export const editor = {
  onDropFiles: null, onContext: null, onDouble: null,
  init() {
    ov = $('#ov'); octx = ov.getContext('2d'); stage = $('#stage'); wrap = $('#stageWrap');
    new ResizeObserver(() => this.layout()).observe(wrap);
    store.on('canvasSize', () => this.layout());
    for (const ev of ['select', 'layers', 'scene', 'change']) store.on(ev, () => this.paint());
    ov.addEventListener('pointerdown', e => this.down(e));
    ov.addEventListener('pointermove', e => this.move(e));
    ov.addEventListener('pointerup', e => this.up(e));
    ov.addEventListener('pointercancel', e => this.up(e));
    ov.addEventListener('pointerleave', () => { hover = null; this.paint(); });
    ov.addEventListener('dblclick', e => this.dbl(e));
    ov.addEventListener('contextmenu', e => {
      e.preventDefault(); if (store.rt.mode !== 'edit') return;
      const L = this.hit(this.norm(e)); if (L) { store.select(L.id); this.onContext && this.onContext(L, e.clientX, e.clientY); }
    });
    // arrastar arquivos
    let dc = 0;
    wrap.addEventListener('dragenter', e => { e.preventDefault(); dc++; $('#dropHint').classList.add('on'); });
    wrap.addEventListener('dragleave', () => { if (--dc <= 0) { dc = 0; $('#dropHint').classList.remove('on'); } });
    wrap.addEventListener('dragover', e => e.preventDefault());
    wrap.addEventListener('drop', e => { e.preventDefault(); dc = 0; $('#dropHint').classList.remove('on'); if (e.dataTransfer.files.length && this.onDropFiles) this.onDropFiles([...e.dataTransfer.files], this.norm(e)); });
    document.addEventListener('keydown', e => this.key(e));
    this.layout();
  },
  layout() {
    const r = wrap.getBoundingClientRect(); if (!r.width) return;
    const ar = comp.W / comp.H; let w = r.width - 2, hh = w / ar;
    if (hh > r.height - 2) { hh = r.height - 2; w = hh * ar; }
    stage.style.width = w + 'px'; stage.style.height = hh + 'px';
    dpr = window.devicePixelRatio || 1;
    ov.width = Math.round(w * dpr); ov.height = Math.round(hh * dpr);
    this.paint();
  },
  setMode(m) { store.rt.mode = m; ov.classList.toggle('draw', m === 'draw'); this.paint(); },

  norm(e) { const r = ov.getBoundingClientRect(); return { u: (e.clientX - r.left) / r.width, v: (e.clientY - r.top) / r.height, sx: e.clientX - r.left, sy: e.clientY - r.top, k: r.width / comp.W }; },
  layers() { const s = store.scene(); return s ? s.layers : []; },
  sel() { const id = store.selected; return this.layers().find(l => l.id === id) || null; },

  // geometria em pixels de saída
  geo(L) { const W = comp.W, H = comp.H; return { x: L.x * W, y: L.y * H, w: L.w * W, h: L.h * H, cx: (L.x + L.w / 2) * W, cy: (L.y + L.h / 2) * H, a: (L.rot || 0) * Math.PI / 180 }; },
  toLocal(g, px, py) { const dx = px - g.cx, dy = py - g.cy, c = Math.cos(-g.a), s = Math.sin(-g.a); return { x: dx * c - dy * s, y: dx * s + dy * c }; },
  toWorld(g, lx, ly) { const c = Math.cos(g.a), s = Math.sin(g.a); return { x: g.cx + lx * c - ly * s, y: g.cy + lx * s + ly * c }; },
  hit(p) {
    const px = p.u * comp.W, py = p.v * comp.H, ls = this.layers();
    for (let i = ls.length - 1; i >= 0; i--) {
      const L = ls[i]; if (!L.visible || L.locked) continue;
      const g = this.geo(L), l = this.toLocal(g, px, py);
      if (Math.abs(l.x) <= g.w / 2 && Math.abs(l.y) <= g.h / 2) return L;
    }
    return null;
  },
  handleAt(L, p) {
    const g = this.geo(L), k = p.k, tol = (HANDLE + 4) / k;
    const px = p.u * comp.W, py = p.v * comp.H, l = this.toLocal(g, px, py);
    if (Math.hypot(l.x, l.y + g.h / 2 + ROT_OFF / k) < tol) return { rot: true };
    for (const hx of [-1, 0, 1]) for (const hy of [-1, 0, 1]) {
      if (!hx && !hy) continue;
      if (Math.abs(l.x - hx * g.w / 2) < tol && Math.abs(l.y - hy * g.h / 2) < tol) return { hx, hy };
    }
    return null;
  },

  down(e) {
    ov.setPointerCapture(e.pointerId);
    const p = this.norm(e);
    if (store.rt.mode === 'draw') { draw.down(clamp(p.u, 0, 1), clamp(p.v, 0, 1)); drag = { draw: true }; return; }
    const S = this.sel();
    const hd = S && !S.locked ? this.handleAt(S, p) : null;
    if (hd) { store.pushHistory(); drag = { L: S, mode: hd.rot ? 'rot' : 'size', hd, g: this.geo(S), p0: p }; return; }
    const L = this.hit(p);
    if (L) { if (L.id !== store.selected) store.select(L.id); store.pushHistory(); drag = { L, mode: 'move', g: this.geo(L), p0: p, moved: false }; }
    else { store.select(null); drag = null; }
  },
  move(e) {
    const p = this.norm(e);
    if (drag && drag.draw) { draw.move(clamp(p.u, 0, 1), clamp(p.v, 0, 1)); return; }
    if (store.rt.mode === 'draw') return;
    if (!drag) {
      const S = this.sel(), hd = S && !S.locked ? this.handleAt(S, p) : null;
      ov.style.cursor = hd ? (hd.rot ? 'grab' : cursorFor(hd, S)) : this.hit(p) ? 'move' : 'default';
      const hv = this.hit(p); if (hv !== hover) { hover = hv; this.paint(); }
      return;
    }
    const W = comp.W, H = comp.H, L = drag.L, g = drag.g;
    const dx = (p.u - drag.p0.u) * W, dy = (p.v - drag.p0.v) * H;
    guides = [];
    if (drag.mode === 'move') {
      let nx = g.x + dx, ny = g.y + dy;
      if (store.p.ui.snap && !e.altKey && !L.rot) { const s = this.snapMove(L, nx, ny, g.w, g.h, p.k); nx = s.x; ny = s.y; }
      L.x = nx / W; L.y = ny / H; drag.moved = true;
    } else if (drag.mode === 'rot') {
      const px = p.u * W, py = p.v * H;
      let a = Math.atan2(py - g.cy, px - g.cx) * 180 / Math.PI + 90;
      if (e.shiftKey) a = Math.round(a / 15) * 15;
      else for (const t of [0, 90, 180, 270, 360, -90, -180]) if (Math.abs(a - t) < 4) a = t;
      L.rot = ((a % 360) + 540) % 360 - 180;
    } else {
      const { hx, hy } = drag.hd, c = Math.cos(-g.a), s = Math.sin(-g.a);
      let lx = dx * c - dy * s, ly = dx * s + dy * c;
      if (e.altKey) { lx *= 2; ly *= 2; }
      let w = hx ? g.w + hx * lx : g.w, h = hy ? g.h + hy * ly : g.h;
      const lockAspect = (['source', 'image', 'sticker'].includes(L.type) || e.shiftKey) && !(e.shiftKey && ['source', 'image', 'sticker'].includes(L.type));
      if (lockAspect && hx && hy) { const k = Math.max(w / g.w, h / g.h); w = g.w * k; h = g.h * k; }
      w = Math.max(12, w); h = Math.max(12, h);
      let cx, cy;
      if (e.altKey) { cx = g.cx; cy = g.cy; }
      else {
        const A = this.toWorld(g, -hx * g.w / 2, -hy * g.h / 2);
        const cc = Math.cos(g.a), ss = Math.sin(g.a), ox = hx * w / 2, oy = hy * h / 2;
        cx = A.x + ox * cc - oy * ss; cy = A.y + ox * ss + oy * cc;
      }
      let x = cx - w / 2, y = cy - h / 2;
      if (store.p.ui.snap && !L.rot && !e.ctrlKey) ({ x, y, w, h } = this.snapSize(L, x, y, w, h, hx, hy, p.k));
      L.x = x / W; L.y = y / H; L.w = w / W; L.h = h / H;
    }
    store.emit('layerEdit', L); this.paint();
  },
  up() {
    if (drag && drag.draw) { draw.up(); drag = null; return; }
    if (drag) { if (drag.mode === 'move' && !drag.moved) store.undoStack.pop(); store.commit('layers'); }
    drag = null; guides = []; this.paint();
  },
  async dbl(e) {
    if (store.rt.mode !== 'edit') return;
    const L = this.hit(this.norm(e)); if (!L) return;
    store.pushHistory();
    if (L.type === 'text') { const t = await promptBox('Editar texto', L.text); if (t != null) L.text = t; }
    else if (L.type === 'lower') { const t = await promptBox('Nome (título da tarja)', L.title); if (t != null) L.title = t; }
    else if (L.type === 'ticker') { const t = await promptBox('Texto do letreiro', L.text); if (t != null) L.text = t; }
    else if (L.type === 'badge') { const t = await promptBox('Texto do selo', L.text); if (t != null) L.text = t; }
    else if (L.type === 'sticker') { const t = await promptBox('Emoji', L.emoji); if (t) L.emoji = t; }
    else if (L.type === 'source' || L.type === 'image') {
      if (L._prev) { Object.assign(L, L._prev); delete L._prev; } else { L._prev = { x: L.x, y: L.y, w: L.w, h: L.h, rot: L.rot }; Object.assign(L, { x: 0, y: 0, w: 1, h: 1, rot: 0 }); }
    }
    store.commit('layers');
  },

  snapCands(L) {
    const xs = [0, comp.W / 2, comp.W], ys = [0, comp.H / 2, comp.H];
    for (const o of this.layers()) {
      if (o === L || !o.visible || o.rot) continue;
      const g = this.geo(o); xs.push(g.x, g.cx, g.x + g.w); ys.push(g.y, g.cy, g.y + g.h);
    }
    return { xs, ys };
  },
  snapMove(L, x, y, w, h, k) {
    const { xs, ys } = this.snapCands(L), thr = SNAP / k;
    let best = null;
    for (const [off] of [[0], [w / 2], [w]]) for (const c of xs) { const d = c - (x + off); if (Math.abs(d) < thr && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, c }; }
    if (best) { x += best.d; guides.push(['v', best.c]); }
    let bestY = null;
    for (const [off] of [[0], [h / 2], [h]]) for (const c of ys) { const d = c - (y + off); if (Math.abs(d) < thr && (!bestY || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, c }; }
    if (bestY) { y += bestY.d; guides.push(['h', bestY.c]); }
    return { x, y };
  },
  snapSize(L, x, y, w, h, hx, hy, k) {
    const { xs, ys } = this.snapCands(L), thr = SNAP / k;
    const near = (v, arr) => { let b = null; for (const c of arr) if (Math.abs(c - v) < thr && (!b || Math.abs(c - v) < Math.abs(b - v))) b = c; return b; };
    if (hx === 1) { const c = near(x + w, xs); if (c != null) { w = c - x; guides.push(['v', c]); } }
    if (hx === -1) { const c = near(x, xs); if (c != null) { w += x - c; x = c; guides.push(['v', c]); } }
    if (hy === 1) { const c = near(y + h, ys); if (c != null) { h = c - y; guides.push(['h', c]); } }
    if (hy === -1) { const c = near(y, ys); if (c != null) { h += y - c; y = c; guides.push(['h', c]); } }
    return { x, y, w, h };
  },

  paint() {
    if (!octx) return;
    const cw = ov.width, ch = ov.height; octx.clearRect(0, 0, cw, ch);
    if (store.rt.mode !== 'edit') return;
    const k = cw / comp.W;
    octx.save(); octx.scale(k, k);
    const lw = 1 / k * dpr;
    if (hover && hover.id !== store.selected) { this.outline(hover, lw, 'rgba(255,255,255,.55)', [6 / k * dpr, 5 / k * dpr]); }
    const S = this.sel();
    if (S && S.visible) {
      const col = S.locked ? '#ffb35c' : '#4f8cff';
      this.outline(S, lw * 1.6, col);
      if (!S.locked) {
        const g = this.geo(S), hs = HANDLE / k * dpr;
        octx.save(); octx.translate(g.cx, g.cy); octx.rotate(g.a);
        octx.strokeStyle = col; octx.lineWidth = lw * 1.4;
        octx.beginPath(); octx.moveTo(0, -g.h / 2); octx.lineTo(0, -g.h / 2 - ROT_OFF * dpr / k); octx.stroke();
        octx.fillStyle = '#fff';
        octx.beginPath(); octx.arc(0, -g.h / 2 - ROT_OFF * dpr / k, hs * .6, 0, Math.PI * 2); octx.fill(); octx.stroke();
        for (const hx of [-1, 0, 1]) for (const hy of [-1, 0, 1]) {
          if (!hx && !hy) continue;
          octx.fillRect(hx * g.w / 2 - hs / 2, hy * g.h / 2 - hs / 2, hs, hs); octx.strokeRect(hx * g.w / 2 - hs / 2, hy * g.h / 2 - hs / 2, hs, hs);
        }
        octx.restore();
      }
    }
    if (store.p.ui.guides) {
      octx.strokeStyle = '#ff3df0'; octx.lineWidth = lw; octx.setLineDash([]);
      for (const [t, v] of guides) { octx.beginPath(); if (t === 'v') { octx.moveTo(v, 0); octx.lineTo(v, comp.H); } else { octx.moveTo(0, v); octx.lineTo(comp.W, v); } octx.stroke(); }
    }
    octx.restore();
  },
  outline(L, lw, color, dash) {
    const g = this.geo(L);
    octx.save(); octx.translate(g.cx, g.cy); octx.rotate(g.a);
    octx.strokeStyle = color; octx.lineWidth = lw; octx.setLineDash(dash || []);
    octx.strokeRect(-g.w / 2, -g.h / 2, g.w, g.h); octx.restore();
  },

  key(e) {
    if (e.target.closest('input,textarea,select,[contenteditable]') || document.querySelector('.mback')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (store.rt.mode === 'draw') {
      if (ctrl && e.key.toLowerCase() === 'z') { draw.undo(); e.preventDefault(); }
      else if (ctrl && e.key.toLowerCase() === 'y') { draw.redo(); e.preventDefault(); }
      return;
    }
    if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); return; }
    if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); store.redo(); return; }
    const S = this.sel(); if (!S) return;
    const W = comp.W, H = comp.H;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.removeLayer(S); return; }
    if (e.key === 'Escape') { store.select(null); return; }
    if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); this.duplicate(S); return; }
    if (ctrl && e.key.toLowerCase() === 'c') { clipboard = JSON.stringify(S); return; }
    if (ctrl && e.key.toLowerCase() === 'v' && clipboard) { e.preventDefault(); this.paste(); return; }
    const step = e.shiftKey ? 10 : 1;
    const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (mv && !S.locked && !ctrl && !e.altKey) { e.preventDefault(); S.x += mv[0] / W; S.y += mv[1] / H; store.commit('layers'); }
  },
  removeLayer(L) {
    store.pushHistory();
    const s = store.scene(); s.layers = s.layers.filter(x => x !== L);
    store.select(null); store.commit('layers');
  },
  duplicate(L) {
    store.pushHistory();
    const c = JSON.parse(JSON.stringify(L)); c.id = 'ly' + Math.random().toString(36).slice(2, 9); c.x += .02; c.y += .02; c.name = L.name + ' (cópia)';
    const s = store.scene(); s.layers.splice(s.layers.indexOf(L) + 1, 0, c);
    store.select(c.id); store.commit('layers');
  },
  paste() {
    store.pushHistory();
    const c = JSON.parse(clipboard); c.id = 'ly' + Math.random().toString(36).slice(2, 9); c.x += .02; c.y += .02;
    store.scene().layers.push(c); store.select(c.id); store.commit('layers');
  }
};
function cursorFor(hd, L) {
  const base = hd.hx && hd.hy ? (hd.hx === hd.hy ? 45 : 135) : hd.hx ? 0 : 90;
  const a = (((base + (L.rot || 0)) % 180) + 180) % 180;
  return a < 22.5 || a >= 157.5 ? 'ew-resize' : a < 67.5 ? 'nwse-resize' : a < 112.5 ? 'ns-resize' : 'nesw-resize';
}
