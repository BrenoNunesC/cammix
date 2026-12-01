// Ações centrais (usadas por botões, atalhos, celular e painel flutuante)
import { store } from './store.js';
import { comp } from './compositor.js';
import { sources } from './sources.js';
import { output } from './output.js';
import { audio } from './audio.js';
import { draw } from './draw.js';
import { $, sleep, toast } from './util.js';
import { I } from './icons.js';
import { voice, voiceToast } from './voice.js';

let counting = false;

export function freezeTarget() {
  const L = store.layer();
  if (L && L.type === 'source' && L.sourceId) return L.sourceId;
  // a maior camada de vídeo visível da cena atual
  let best = null, area = 0;
  for (const l of store.scene().layers) {
    if (l.type !== 'source' || !l.visible || !l.sourceId) continue;
    const t = sources.cfg(l.sourceId)?.type; if (!t) continue;
    const a = l.w * l.h * (t === 'camera' || t === 'phone' || t === 'ipcam' ? 2 : 1);
    if (a > area) { area = a; best = l.sourceId; }
  }
  return best;
}

export async function freezeToggle(countdown = store.p.ui.freezeCountdown !== false) {
  if (counting) return;
  if (sources.anyFrozen()) { sources.unfreezeAll(); toast(I('play', 'De volta ao vivo')); return; }
  const id = freezeTarget();
  if (!id) { toast('Nenhuma fonte de vídeo na cena para congelar', 'err'); return; }
  if (countdown) {
    counting = true; const box = $('#countdown');
    for (let i = 3; i > 0; i--) { box.firstChild.textContent = i; box.classList.add('on'); await sleep(1000); }
    box.classList.remove('on'); counting = false;
  }
  const c = sources.freeze(id);
  if (!c) { toast('A fonte ainda não tem imagem', 'err'); return; }
  try { store.p.lastFreeze = c.toDataURL('image/jpeg', .9); store.save(); } catch {}
  toast(I('snowflake', 'Imagem congelada no lugar de ' + sources.cfg(id).name + ' — aperte de novo para voltar'));
}

export function run(action, value) {
  const m = /^scene(\d)$/.exec(action);
  if (m) { comp.go(+m[1] - 1); return; }
  if (action.startsWith('sound:')) { voice.play(action.slice(6)); return; }
  if (action.startsWith('voice:')) { voice.select(action.slice(6)); voiceToast(voice.current()); return; }
  switch (action) {
    case 'scene': comp.go(+value); break;
    case 'nextScene': comp.go((store.p.current + 1) % store.p.scenes.length); break;
    case 'prevScene': comp.go((store.p.current - 1 + store.p.scenes.length) % store.p.scenes.length); break;
    case 'record': output.toggleRecord(); break;
    case 'live': output.toggleLive(); break;
    case 'snapshot': output.snapshot(); break;
    case 'freeze': freezeToggle(value !== false); break;
    case 'muteMic': { const m2 = audio.toggleMute(); toast(m2 ? I('mic-off', 'Microfone silenciado') : I('mic', 'Microfone ativo')); break; }
    case 'vcam': { const on = output.toggleVcam(); toast(on ? I('video', 'Câmera virtual ligada') : I('video-off', 'Câmera virtual desligada')); break; }
    case 'drawToggle': store.emit('setMode', store.rt.mode === 'draw' ? 'edit' : 'draw'); break;
    case 'drawClear': draw.clear(); break;
    case 'whiteboard': draw.toggleBoard(); break;
    case 'overlay': store.emit('toggleOverlay'); break;
    case 'hideLower': store.rt.hideText = !store.rt.hideText; store.emit('state'); toast(store.rt.hideText ? 'Textos e tarjas ocultos' : 'Textos e tarjas visíveis'); break;
    case 'voiceToggle': { const on = voice.toggle(); toast(on ? I('audio-lines', 'Troca de voz ligada: ' + voice.current().name) : I('mic', 'Voz normal'), on ? 'ok' : ''); break; }
    case 'voiceNext': voiceToast(voice.step(1)); break;
    case 'voicePrev': voiceToast(voice.step(-1)); break;
    case 'voiceRandom': { const all = voice.all(); voice.select(all[Math.floor(Math.random() * all.length)].id); voiceToast(voice.current()); break; }
    case 'soundStop': voice.stopAll(); break;
    case 'voicePanel': store.emit('openVoice'); break;
    case 'hearMe': { store.p.audio.micMonitor = !store.p.audio.micMonitor; audio.applyMic(); store.commit('audio'); toast(I('headphones', store.p.audio.micMonitor ? 'Ouvindo sua voz' : 'Retorno desligado')); break; }
    case 'transition': store.p.transition.type = value; store.commit('transition'); break;
  }
}
