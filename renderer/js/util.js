// Utilitários de interface e dados
import { icon } from './icons.js';
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const uid = (p = 'x') => p + Math.random().toString(36).slice(2, 9);
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const clone = o => JSON.parse(JSON.stringify(o));

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && k !== 'list' && k !== 'form') { try { el[k] = v; } catch { el.setAttribute(k, v); } }
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

export function getPath(o, p) { return p.split('.').reduce((a, k) => a == null ? a : a[k], o); }
export function setPath(o, p, v) {
  const ks = p.split('.'), last = ks.pop();
  let t = o; for (const k of ks) { if (t[k] == null || typeof t[k] !== 'object') t[k] = {}; t = t[k]; }
  t[last] = v;
}
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export function throttle(fn, ms) { let last = 0, t; return (...a) => { const n = Date.now(); clearTimeout(t); if (n - last >= ms) { last = n; fn(...a); } else t = setTimeout(() => { last = Date.now(); fn(...a); }, ms - (n - last)); }; }
export function fmtTime(sec) {
  sec = Math.max(0, sec | 0);
  const hh = sec / 3600 | 0, mm = (sec % 3600) / 60 | 0, ss = sec % 60;
  return (hh ? hh + ':' + String(mm).padStart(2, '0') : String(mm).padStart(2, '0')) + ':' + String(ss).padStart(2, '0');
}
export const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function fileToDataURL(file) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); }); }
export function mediaURL(p) { return 'media://local/' + encodeURIComponent(p); }
export function hexToRgb(hx) { const n = parseInt((hx || '#000000').slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
export function rgba(hx, a) { const [r, g, b] = hexToRgb(hx); return `rgba(${r},${g},${b},${a})`; }
export function loadImage(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('imagem inválida')); i.src = src; }); }

/* ---------- toast ---------- */
export function toast(msg, kind = '', ms = 3200) {
  const t = h('div', { class: 'toast ' + kind }, msg);
  document.getElementById('toasts').append(t);
  setTimeout(() => { t.style.transition = 'opacity .25s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 260); }, ms);
}

/* ---------- modal ---------- */
export function modal({ title, body, actions = [], size = '', onClose, closeOnBack = true }) {
  const back = h('div', { class: 'mback' });
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); onClose && onClose(); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  const m = h('div', { class: 'modal ' + size },
    h('h2', null, title, h('button', { class: 'btn ghost sm x', onclick: close, title: 'Fechar' }, icon('x'))),
    h('div', { class: 'mb' }, body),
    actions.length ? h('div', { class: 'mf' }, actions.map(a => h('button', { class: 'btn ' + (a.cls || ''), onclick: () => a.onClick(close) }, a.label))) : null
  );
  back.append(m);
  if (closeOnBack) back.addEventListener('mousedown', e => { if (e.target === back) close(); });
  document.body.append(back);
  return { close, el: m, body: m.querySelector('.mb') };
}
export function confirmBox(text, okLabel = 'Confirmar') {
  return new Promise(res => {
    let done = false;
    const m = modal({
      title: 'Confirmar', body: h('p', { style: 'margin:0' }, text),
      actions: [{ label: 'Cancelar', onClick: c => { done = true; c(); res(false); } }, { label: okLabel, cls: 'pri', onClick: c => { done = true; c(); res(true); } }],
      onClose: () => { if (!done) res(false); }
    });
    m.el.querySelector('.mf .pri').focus();
  });
}
export function promptBox(title, value = '', placeholder = '') {
  return new Promise(res => {
    let done = false;
    const inp = h('input', { type: 'text', value, placeholder });
    const ok = c => { done = true; c(); res(inp.value.trim()); };
    const m = modal({ title, body: inp, actions: [{ label: 'Cancelar', onClick: c => { done = true; c(); res(null); } }, { label: 'OK', cls: 'pri', onClick: ok }], onClose: () => { if (!done) res(null); } });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok(m.close); });
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
  });
}

/* ---------- menu de contexto ---------- */
let openMenu = null;
export function menu(x, y, items) {
  closeMenu();
  const m = h('div', { class: 'menu' }, items.map(it => {
    if (it === '-') return h('hr');
    if (it.header) return h('div', { class: 'mh' }, it.header);
    return h('button', { onclick: () => { closeMenu(); it.onClick(); }, disabled: it.disabled }, it.icon ? icon(it.icon) : null, it.label);
  }));
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
  m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  openMenu = m;
  setTimeout(() => document.addEventListener('mousedown', outside), 0);
}
function outside(e) { if (openMenu && !openMenu.contains(e.target)) closeMenu(); }
export function closeMenu() { if (openMenu) openMenu.remove(); openMenu = null; document.removeEventListener('mousedown', outside); }
export function menuAt(el, items) { const r = el.getBoundingClientRect(); menu(r.left, r.bottom + 4, items); }

/* ---------- construtor de formulários ----------
   fields: {type, key, label, ...}  tipos: range number text textarea select check color button heading hint row custom chips */
export function form(target, fields, onChange) {
  const root = h('div', { class: 'form' });
  const conds = [];
  const build = (f, parent) => {
    let node;
    const val = f.key ? getPath(target, f.key) : undefined;
    const set = v => { setPath(target, f.key, v); onChange && onChange(f.key, v, f); refresh(); };
    switch (f.type) {
      case 'heading': node = h('div', { class: 'fh' }, f.label); break;
      case 'hint': node = h('p', { class: 'hint ' + (f.cls || '') }, typeof f.text === 'function' ? f.text(target) : f.text); break;
      case 'range': {
        const out = h('span', { class: 'v' });
        const fmt = v => f.fmt ? f.fmt(v) : (Math.round(v * 100) / 100) + (f.unit || '');
        const inp = h('input', { type: 'range', min: f.min, max: f.max, step: f.step || 1, value: val ?? f.min });
        out.textContent = fmt(+inp.value);
        inp.addEventListener('input', () => { out.textContent = fmt(+inp.value); set(+inp.value); });
        inp.addEventListener('dblclick', () => { if (f.def != null) { inp.value = f.def; out.textContent = fmt(f.def); set(f.def); } });
        node = h('label', { class: 'f' }, f.label, inp, out); break;
      }
      case 'number': { const inp = h('input', { type: 'number', min: f.min, max: f.max, step: f.step || 1, value: val ?? '' }); inp.addEventListener('change', () => set(+inp.value)); node = h('label', { class: 'f w' }, f.label, inp); break; }
      case 'text': case 'password': {
        const inp = h('input', { type: f.type, value: val ?? '', placeholder: f.placeholder || '' });
        inp.addEventListener(f.live === false ? 'change' : 'input', () => set(inp.value));
        node = f.label ? h('label', { class: 'f w' }, f.label, inp) : h('div', { class: 'f full' }, inp); break;
      }
      case 'textarea': { const inp = h('textarea', { placeholder: f.placeholder || '', rows: f.rows || 3 }); inp.value = val ?? ''; inp.addEventListener('input', () => set(inp.value)); node = h('div', { class: 'f full' }, inp); break; }
      case 'select': {
        const opts = typeof f.options === 'function' ? f.options(target) : f.options;
        const s = h('select', null, opts.map(([v, l]) => h('option', { value: v }, l)));
        s.value = val ?? opts[0]?.[0];
        s.addEventListener('change', () => { const v = f.num ? +s.value : s.value; set(v); });
        node = f.label ? h('label', { class: 'f w' }, f.label, s) : h('div', { class: 'f full' }, s); break;
      }
      case 'check': { const c = h('input', { type: 'checkbox', checked: !!val }); c.addEventListener('change', () => set(c.checked)); node = h('label', { class: 'chk' }, c, f.label); break; }
      case 'color': { const c = h('input', { type: 'color', value: val || '#000000' }); c.addEventListener('input', () => set(c.value)); node = h('label', { class: 'f w' }, f.label, c); break; }
      case 'button': node = h('button', { class: 'btn ' + (f.cls || ''), onclick: () => f.onClick(target) }, f.label); break;
      case 'chips': {
        node = h('div', { class: 'chips' });
        const opts = typeof f.options === 'function' ? f.options(target) : f.options;
        opts.forEach(([v, l]) => node.append(h('button', { class: 'btn' + (val === v ? ' on' : ''), onclick: e => { [...node.children].forEach(b => b.classList.remove('on')); e.currentTarget.classList.add('on'); set(v); } }, l)));
        break;
      }
      case 'row': node = h('div', { class: 'frow' }); f.fields.forEach(sf => build(sf, node)); break;
      case 'custom': node = f.render(target, refresh); break;
      default: node = h('div', null, '?');
    }
    if (f.show) conds.push([node, f.show]);
    if (f.title) node.title = f.title;
    parent.append(node);
  };
  const refresh = () => { for (const [n, fn] of conds) n.style.display = fn(target) ? '' : 'none'; };
  fields.filter(Boolean).forEach(f => build(f, root));
  refresh();
  return root;
}
export function section(title, content, open = true) {
  return h('details', { class: 'sec', open }, h('summary', null, title), content);
}
