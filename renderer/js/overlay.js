// Painel flutuante (janela separada, sempre por cima)
import { icon, hydrate } from './icons.js';
hydrate();
const $ = s => document.querySelector(s);
const api = window.cammix;
const cmd = (action, value) => api.overlayCommand({ action, value });
let mode = localStorage.getItem('ovshape') || 'rect';
const applyShape = () => { $('#pv').className = mode === 'circle' ? 'circle' : mode === 'hide' ? 'hide' : ''; $('#shape').replaceChildren(icon(mode === 'circle' ? 'rectangle-horizontal' : mode === 'hide' ? 'eye' : 'circle')); };
applyShape();
$('#shape').onclick = () => { mode = mode === 'rect' ? 'circle' : mode === 'circle' ? 'hide' : 'rect'; localStorage.setItem('ovshape', mode); applyShape(); };
$('#close').onclick = () => window.close();
for (const [id, a] of [['rec', 'record'], ['live', 'live'], ['snap', 'snapshot'], ['freeze', 'freeze'], ['mic', 'muteMic'], ['vcam', 'vcam'], ['draw', 'drawToggle'], ['text', 'hideLower']])
  $('#' + id).onclick = () => cmd(a);
api.onOverlayFrame(jpg => { $('#img').src = jpg; });
api.onOverlayState(s => {
  $('#rec').classList.toggle('red', s.recording); $('#live').classList.toggle('red', s.live);
  $('#mic').classList.toggle('on', s.micMute); $('#mic').firstChild.replaceWith(icon(s.micMute ? 'mic-off' : 'mic'));
  $('#vcam').classList.toggle('on', s.vcam); $('#freeze').classList.toggle('on', s.frozen);
  $('#draw').classList.toggle('on', s.draw); $('#text').classList.toggle('on', s.hideText);
  const box = $('#scenes'); box.innerHTML = '';
  s.scenes.forEach((n, i) => { const b = document.createElement('button'); b.textContent = `${i + 1}. ${n}`; if (i === s.current) b.className = 'cur'; b.onclick = () => cmd('scene', i); box.append(b); });
});
