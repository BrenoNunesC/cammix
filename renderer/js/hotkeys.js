// Atalhos de teclado: globais (funcionam com o CamMix em segundo plano) e locais
import { store } from './store.js';
import { run } from './commands.js';
import { toast } from './util.js';
import { voiceHotkeys } from './voice.js';

const CODE = {
  Space: 'Space', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End',
  PageUp: 'PageUp', PageDown: 'PageDown', Escape: 'Esc', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Backquote: '`',
  NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec'
};
export function accelFromEvent(e) {
  let k = null;
  if (/^Key[A-Z]$/.test(e.code)) k = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) k = e.code.slice(5);
  else if (/^Numpad\d$/.test(e.code)) k = 'num' + e.code.slice(6);
  else if (/^F\d{1,2}$/.test(e.code)) k = e.code;
  else if (CODE[e.code]) k = CODE[e.code];
  if (!k) return null;
  const mods = [];
  if (e.ctrlKey) mods.push('Ctrl'); if (e.altKey) mods.push('Alt'); if (e.shiftKey) mods.push('Shift'); if (e.metaKey) mods.push('Super');
  return [...mods, k].join('+');
}

export const hotkeys = {
  async apply() {
    const failed = await window.cammix.setHotkeys([...store.p.hotkeys.filter(h => h.global && h.accel), ...voiceHotkeys()]);
    if (failed && failed.length) toast('Atalhos em uso por outro programa: ' + failed.join(', '), 'err', 6000);
  },
  init() {
    window.cammix.onHotkey(a => run(a));
    document.addEventListener('keydown', e => {
      if (e.target.closest('input,textarea,select') || document.querySelector('.mback') || store.rt.capturingKey) return;
      const acc = accelFromEvent(e); if (!acc) return;
      const hk = store.p.hotkeys.find(h => !h.global && h.accel === acc);
      if (hk) { e.preventDefault(); run(hk.action); return; }
      // atalhos locais fixos: 1-9 para cenas
      if (!e.ctrlKey && !e.altKey && !e.metaKey && /^Digit[1-9]$/.test(e.code) && store.rt.mode === 'edit') { run('scene' + e.code.slice(5)); }
    });
    this.apply();
  }
};
