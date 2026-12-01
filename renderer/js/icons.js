// Ícones (Lucide). icon('nome') -> <svg>;  I('nome', 'texto') -> [ícone, texto] para usar dentro de h().
import DATA from './icon-data.js';

const NS = 'http://www.w3.org/2000/svg';
export function icon(name, cls = '') {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', ('ico ' + cls).trim());
  s.innerHTML = DATA[name] || DATA['circle-help'];
  return s;
}
export const I = (name, text) => text == null || text === '' ? icon(name) : [icon(name), ' ' + text];
// troca <i data-i="nome"></i> no HTML estático pelo ícone
export function hydrate(root = document) {
  for (const el of root.querySelectorAll('i[data-i]')) el.replaceWith(icon(el.dataset.i, el.className));
}
