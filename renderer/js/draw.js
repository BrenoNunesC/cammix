// Desenho ao vivo sobre a saída + quadro branco
import { store } from './store.js';
import { h, promptBox, toast, stamp } from './util.js';
import { icon, I } from './icons.js';

export const TOOLS = [
  ['pen', 'pen-line', 'Caneta'], ['marker', 'highlighter', 'Marca-texto'], ['line', 'minus', 'Linha'], ['arrow', 'move-up-right', 'Seta'],
  ['rect', 'square', 'Retângulo'], ['ellipse', 'circle', 'Elipse'], ['text', 'type', 'Texto'], ['stamp', 'stamp', 'Carimbo'],
  ['laser', 'pointer', 'Apontador laser'], ['eraser', 'eraser', 'Borracha'], ['blurArea', 'cloud-fog', 'Desfocar área']
];
const COLORS = ['#ff3b3b', '#ffb300', '#ffee00', '#2ecc71', '#00c2ff', '#4f8cff', '#b45cff', '#ff5ec8', '#ffffff', '#111111'];
const STAMPS = ['⭐', '✅', '❌', '❓', '❗', '👍', '👎', '❤️', '🔥', '💡', '🎯', '👉', '😂', '😮', '🎉', '💯'];
const BOARDS = [['white', 'Branco'], ['black', 'Preto'], ['green', 'Lousa'], ['grid', 'Quadriculado'], ['dots', 'Pontilhado']];

export const draw = {
  tool: 'pen', color: '#ff3b3b', width: 6, stampCh: '⭐', fill: false,
  strokes: [], redoS: [], cur: null, laser: [],
  board: { on: false, bg: 'white', opacity: 1 },
  onBlurArea: null,   // callback(rect normalizado) definido pelo app

  render(ctx, W, H, now) {
    if (this.board.on) this.renderBoard(ctx, W, H);
    for (const s of this.strokes) this.renderStroke(ctx, s, W, H);
    if (this.cur) this.renderStroke(ctx, this.cur, W, H);
    if (this.laser.length) {
      const life = 700; this.laser = this.laser.filter(p => now - p.t < life);
      ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (let i = 1; i < this.laser.length; i++) {
        const a = this.laser[i - 1], b = this.laser[i], k = 1 - (now - b.t) / life;
        ctx.strokeStyle = `rgba(255,40,40,${k})`; ctx.lineWidth = H * .008 * (0.4 + k); ctx.shadowColor = 'red'; ctx.shadowBlur = H * .02;
        ctx.beginPath(); ctx.moveTo(a.x * W, a.y * H); ctx.lineTo(b.x * W, b.y * H); ctx.stroke();
      }
      const p = this.laser[this.laser.length - 1];
      if (p && now - p.t < 150) { ctx.fillStyle = '#ff2020'; ctx.beginPath(); ctx.arc(p.x * W, p.y * H, H * .009, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
  },
  renderBoard(c, W, H) {
    c.save(); c.globalAlpha = this.board.opacity;
    const bg = { white: '#fbfbf8', black: '#0d0f12', green: '#1f3b2c', grid: '#fbfbf8', dots: '#fbfbf8' }[this.board.bg];
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    if (this.board.bg === 'grid') { c.strokeStyle = 'rgba(80,120,200,.18)'; c.lineWidth = 1; const s = H / 24; for (let x = 0; x < W; x += s) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); } for (let y = 0; y < H; y += s) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); } }
    if (this.board.bg === 'dots') { c.fillStyle = 'rgba(60,70,90,.25)'; const s = H / 24; for (let x = s; x < W; x += s) for (let y = s; y < H; y += s) { c.beginPath(); c.arc(x, y, 1.6, 0, Math.PI * 2); c.fill(); } }
    c.restore();
  },
  renderStroke(c, s, W, H) {
    const lw = s.w * H;
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = s.color; c.fillStyle = s.color; c.lineWidth = lw;
    if (s.tool === 'marker') { c.globalAlpha = .35; c.lineCap = 'square'; }
    const P = s.pts.map(([x, y]) => [x * W, y * H]);
    if (s.tool === 'pen' || s.tool === 'marker') {
      c.beginPath(); c.moveTo(P[0][0], P[0][1]);
      for (let i = 1; i < P.length - 1; i++) { const mx = (P[i][0] + P[i + 1][0]) / 2, my = (P[i][1] + P[i + 1][1]) / 2; c.quadraticCurveTo(P[i][0], P[i][1], mx, my); }
      const l = P[P.length - 1]; c.lineTo(l[0], l[1]); c.stroke();
    } else if (s.tool === 'line' || s.tool === 'arrow') {
      const [a, b] = [P[0], P[P.length - 1]];
      c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
      if (s.tool === 'arrow') { const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), hl = lw * 4; c.beginPath(); c.moveTo(b[0], b[1]); c.lineTo(b[0] - hl * Math.cos(ang - .45), b[1] - hl * Math.sin(ang - .45)); c.lineTo(b[0] - hl * Math.cos(ang + .45), b[1] - hl * Math.sin(ang + .45)); c.closePath(); c.fill(); }
    } else if (s.tool === 'rect' || s.tool === 'ellipse') {
      const [a, b] = [P[0], P[P.length - 1]], x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]), w = Math.abs(b[0] - a[0]), h2 = Math.abs(b[1] - a[1]);
      c.beginPath(); if (s.tool === 'rect') c.rect(x, y, w, h2); else c.ellipse(x + w / 2, y + h2 / 2, w / 2, h2 / 2, 0, 0, Math.PI * 2);
      if (s.fill) { c.globalAlpha = .35; c.fill(); c.globalAlpha = 1; } c.stroke();
    } else if (s.tool === 'text') {
      c.font = `700 ${lw * 5}px "Segoe UI"`; c.textBaseline = 'top'; c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = lw;
      s.text.split('\n').forEach((ln, i) => c.fillText(ln, P[0][0], P[0][1] + i * lw * 6));
    } else if (s.tool === 'stamp') {
      c.font = `${lw * 8}px "Segoe UI Emoji"`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s.text, P[0][0], P[0][1]);
    } else if (s.tool === 'blurPreview') {
      const [a, b] = [P[0], P[P.length - 1]]; c.setLineDash([8, 6]); c.lineWidth = 2; c.strokeStyle = '#fff'; c.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
    }
    c.restore();
  },

  // eventos (coordenadas normalizadas 0..1)
  down(x, y) {
    const w = this.width / 720;
    if (this.tool === 'laser') { this.laser.push({ x, y, t: performance.now() }); this.lasering = true; return; }
    if (this.tool === 'eraser') { this.erase(x, y); this.erasing = true; return; }
    if (this.tool === 'text') {
      promptBox('Texto para escrever na tela').then(t => { if (t) this.push({ tool: 'text', color: this.color, w, pts: [[x, y]], text: t }); });
      return;
    }
    if (this.tool === 'stamp') { this.push({ tool: 'stamp', color: this.color, w, pts: [[x, y]], text: this.stampCh }); return; }
    this.cur = { tool: this.tool === 'blurArea' ? 'blurPreview' : this.tool, color: this.color, w: this.tool === 'marker' ? w * 3 : w, pts: [[x, y]], fill: this.fill };
  },
  move(x, y) {
    if (this.lasering) { this.laser.push({ x, y, t: performance.now() }); return; }
    if (this.erasing) { this.erase(x, y); return; }
    if (!this.cur) return;
    if (this.cur.tool === 'pen' || this.cur.tool === 'marker') this.cur.pts.push([x, y]);
    else this.cur.pts[1] = [x, y];
  },
  up() {
    this.lasering = false; this.erasing = false;
    const s = this.cur; this.cur = null;
    if (!s || s.pts.length < 1) return;
    if (s.tool === 'blurPreview') {
      const [a, b] = [s.pts[0], s.pts[s.pts.length - 1]];
      const r = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) };
      if (r.w > .01 && r.h > .01 && this.onBlurArea) this.onBlurArea(r);
      return;
    }
    if (s.pts.length === 1) s.pts.push([s.pts[0][0] + .0005, s.pts[0][1] + .0005]);
    this.push(s);
  },
  push(s) { this.strokes.push(s); this.redoS.length = 0; store.emit('draw'); },
  erase(x, y) {
    const r = .02;
    const hit = s => s.pts.some(([px, py]) => Math.hypot(px - x, (py - y) * 9 / 16) < r + s.w);
    const n = this.strokes.length; this.strokes = this.strokes.filter(s => !hit(s));
    if (this.strokes.length !== n) store.emit('draw');
  },
  undo() { const s = this.strokes.pop(); if (s) { this.redoS.push(s); store.emit('draw'); } },
  redo() { const s = this.redoS.pop(); if (s) { this.strokes.push(s); store.emit('draw'); } },
  clear() { if (!this.strokes.length) return; this.redoS = this.strokes.slice().reverse(); this.strokes = []; store.emit('draw'); },
  toggleBoard(force) { this.board.on = force ?? !this.board.on; store.emit('draw'); return this.board.on; },
  async savePNG(W, H) {
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    if (!this.board.on) { x.fillStyle = '#fbfbf8'; x.fillRect(0, 0, W, H); }
    this.render(x, W, H, performance.now());
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const f = await window.cammix.gallerySave('image', `desenho-${stamp()}.png`, await blob.arrayBuffer());
    toast('Desenho salvo em ' + f, 'ok');
  },

  // barra de ferramentas
  buildBar(el) {
    el.innerHTML = '';
    const tools = h('div', { class: 'seg' }, TOOLS.map(([id, ic, label]) => h('button', { title: label, class: this.tool === id ? 'on' : '', onclick: () => { this.tool = id; this.buildBar(el); } }, icon(ic))));
    const colors = COLORS.map(c => h('span', { class: 'sw' + (this.color === c ? ' on' : ''), style: { background: c }, title: c, onclick: () => { this.color = c; this.buildBar(el); } }));
    const custom = h('input', { type: 'color', value: this.color, style: { width: '30px', height: '24px', padding: '1px' }, oninput: e => { this.color = e.target.value; } });
    const width = h('input', { type: 'range', min: 1, max: 40, value: this.width, style: { width: '90px' }, title: 'Espessura', oninput: e => { this.width = +e.target.value; } });
    const extra = [];
    if (this.tool === 'stamp') extra.push(h('select', { style: { width: '70px', fontSize: '16px' }, onchange: e => { this.stampCh = e.target.value; } }, STAMPS.map(s => h('option', { value: s, selected: s === this.stampCh }, s))));
    if (this.tool === 'rect' || this.tool === 'ellipse') extra.push(h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: this.fill, onchange: e => { this.fill = e.target.checked; } }), 'Preencher'));
    const board = h('button', { class: 'btn sm' + (this.board.on ? ' on' : ''), onclick: () => { this.toggleBoard(); this.buildBar(el); } }, I('presentation', 'Quadro branco'));
    const bsel = h('select', { style: { width: '120px' }, onchange: e => { this.board.bg = e.target.value; } }, BOARDS.map(([v, l]) => h('option', { value: v, selected: v === this.board.bg }, l)));
    el.append(tools, h('span', { class: 'sep' }), ...colors, custom, h('span', { class: 'sep' }), width, ...extra, h('span', { class: 'sep' }), board, bsel,
      h('span', { class: 'sp', style: { flex: 1 } }),
      h('button', { class: 'btn sm', title: 'Desfazer (Ctrl+Z)', onclick: () => this.undo() }, icon('undo-2')),
      h('button', { class: 'btn sm', title: 'Refazer (Ctrl+Y)', onclick: () => this.redo() }, icon('redo-2')),
      h('button', { class: 'btn sm', onclick: () => this.clear() }, I('trash-2', 'Limpar')),
      h('button', { class: 'btn sm', onclick: () => this.savePNG(1920, 1080) }, I('save', 'Salvar')));
  }
};
