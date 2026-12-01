// Detecção de movimento por fonte: avisa, toca som, troca de cena, tira foto, grava, envia e-mail
import { store } from './store.js';
import { sources } from './sources.js';
import { comp } from './compositor.js';
import { output } from './output.js';
import { audio } from './audio.js';
import { toast } from './util.js';

const W = 64, H = 36;
const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
const cx = cv.getContext('2d', { willReadFrequently: true });
const prev = new Map(), last = new Map(), levels = new Map();

function beep() {
  const ac = audio.ctx(); if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.frequency.value = 880; g.gain.setValueAtTime(.0001, ac.currentTime); g.gain.exponentialRampToValueAtTime(.3, ac.currentTime + .02); g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + .35);
  o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + .4);
}

export const motion = {
  init() { setInterval(() => this.check(), 250); },
  level(id) { return levels.get(id) || 0; },
  check() {
    const now = performance.now();
    for (const s of sources.list()) {
      const M = s.motion; if (!M || !M.on) { prev.delete(s.id); continue; }
      const d = sources.liveDrawable(s.id) || sources.get(s.id); if (!d) continue;
      cx.drawImage(d.el, 0, 0, W, H);
      const px = cx.getImageData(0, 0, W, H).data, g = new Uint8Array(W * H);
      for (let i = 0, j = 0; i < px.length; i += 4, j++) g[j] = (px[i] * 3 + px[i + 1] * 6 + px[i + 2]) / 10;
      const p = prev.get(s.id); prev.set(s.id, g);
      if (!p) continue;
      let ch = 0; for (let i = 0; i < g.length; i++) if (Math.abs(g[i] - p[i]) > 22) ch++;
      const frac = ch / g.length; levels.set(s.id, frac);
      const thr = 0.002 + 0.3 * Math.pow(1 - M.sens / 100, 2);
      if (frac > thr && now - (last.get(s.id) || -1e9) > M.cooldown * 1000) { last.set(s.id, now); this.trigger(s, d); }
    }
  },
  async trigger(s, d) {
    const M = s.motion;
    store.emit('motion', s.id);
    toast('Movimento detectado em ' + s.name, 'err');
    if (M.notify) window.cammix.notify('CamMix — movimento', 'Movimento detectado em ' + s.name);
    if (M.sound) beep();
    if (M.scene >= 0 && M.scene < store.p.scenes.length) comp.go(M.scene);
    if (M.snapshot) output.snapshot();
    if (M.record > 0 && !store.rt.recording) output.startRecord(M.record);
    if (M.email && store.p.email.host && store.p.email.to) {
      try {
        const c = document.createElement('canvas'); c.width = Math.min(1280, d.w); c.height = Math.round(c.width * d.h / d.w);
        c.getContext('2d').drawImage(d.el, 0, 0, c.width, c.height);
        const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .85));
        await window.cammix.sendMail(store.p.email, { to: store.p.email.to, subject: `CamMix: movimento em ${s.name}`, text: `Movimento detectado em "${s.name}" em ${new Date().toLocaleString('pt-BR')}.`, image: await blob.arrayBuffer() });
      } catch (e) { toast('Falha ao enviar e-mail: ' + e.message, 'err'); }
    }
  }
};
