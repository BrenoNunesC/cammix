// Mixer de áudio: microfone + som do sistema + vídeos/celulares -> uma trilha para gravação e transmissão
import { store } from './store.js';
import { toast } from './util.js';
import { voice } from './voice.js';

let ac = null, dest = null, mic = null, sys = null;
// barramentos: microfone (com troca de voz) + efeitos sonoros -> "voz" -> mixer e microfone virtual
let fxIn = null, fxOut = null, micGain = null, micMon = null, vbus = null, sbBus = null, sbMon = null, mixBus = null, mixToVmic = null, vmicDest = null;
const chans = new Map(); // id -> { src, gain, mon, an, label }

function analyser(node) { const a = ac.createAnalyser(); a.fftSize = 512; node.connect(a); return a; }
function level(an) {
  if (!an) return 0;
  const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d);
  let s = 0; for (let i = 0; i < d.length; i++) s += d[i] * d[i];
  const db = 20 * Math.log10(Math.sqrt(s / d.length) + 1e-6);
  return Math.max(0, Math.min(1, (db + 60) / 60));
}

export const audio = {
  init() {
    ac = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    dest = ac.createMediaStreamDestination();
    // fonte silenciosa: garante que sempre exista uma trilha de áudio (plataformas exigem)
    const k = ac.createConstantSource(); const g = ac.createGain(); g.gain.value = 0; k.connect(g).connect(dest); k.start();
    fxIn = ac.createGain(); fxOut = ac.createGain();
    micGain = ac.createGain(); micMon = ac.createGain(); micMon.gain.value = 0;
    vbus = ac.createGain(); sbBus = ac.createGain(); sbMon = ac.createGain();
    mixBus = ac.createGain(); mixToVmic = ac.createGain(); mixToVmic.gain.value = 0;
    vmicDest = ac.createMediaStreamDestination();
    fxOut.connect(micGain); micGain.connect(vbus); micGain.connect(micMon).connect(ac.destination);
    sbBus.connect(vbus); sbBus.connect(sbMon).connect(ac.destination);
    vbus.connect(dest); vbus.connect(vmicDest);
    mixBus.connect(dest); mixBus.connect(mixToVmic).connect(vmicDest);
    this.applyMic();
    voice.init(ac, { fxIn, fxOut, sbBus, sbMon, vmicDest, mixToVmic });
    const resume = () => { if (ac.state !== 'running') ac.resume(); };
    document.addEventListener('pointerdown', resume); document.addEventListener('keydown', resume);
    this.setMic(store.p.audio.mic);
    if (store.p.audio.sys) this.setSystem(true);
  },
  track() { return dest.stream.getAudioTracks()[0]; },
  stream() { return dest.stream; },
  ctx() { return ac; },

  async listMics() {
    const d = await navigator.mediaDevices.enumerateDevices();
    return d.filter(x => x.kind === 'audioinput');
  },
  async setMic(deviceId) {
    const A = store.p.audio;
    if (mic) { mic.stream.getTracks().forEach(t => t.stop()); try { mic.src.disconnect(); } catch {} mic = null; }
    const V = store.p.voice;
    if (deviceId === 'none') { store.emit('audio'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        noiseSuppression: A.ns, echoCancellation: A.ec, autoGainControl: A.agc, channelCount: 1,
        latency: { ideal: V && V.lowLatency ? 0.005 : 0.02 }
      } });
      const src = ac.createMediaStreamSource(stream);
      src.connect(fxIn);
      mic = { stream, src, an: analyser(src), label: stream.getAudioTracks()[0].label };
    } catch (e) { toast('Não consegui abrir o microfone: ' + e.message, 'err'); }
    store.emit('audio');
  },
  applyMic() {
    const A = store.p.audio;
    if (micGain) { micGain.gain.setTargetAtTime(A.micMute ? 0 : A.micGain, ac.currentTime, 0.02); micMon.gain.setTargetAtTime(A.micMonitor ? 1 : 0, ac.currentTime, 0.02); }
    if (sys) sys.gain.gain.setTargetAtTime(A.sysGain, ac.currentTime, 0.02);
  },
  toggleMute() { store.p.audio.micMute = !store.p.audio.micMute; this.applyMic(); store.commit('audio'); return store.p.audio.micMute; },

  async setSystem(on) {
    if (sys) { sys.stream.getTracks().forEach(t => t.stop()); try { sys.src.disconnect(); } catch {} sys = null; }
    if (on) {
      try {
        await window.cammix.prepareCapture({ audio: true });
        const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        s.getVideoTracks().forEach(t => t.stop());
        if (!s.getAudioTracks().length) throw new Error('sem trilha de áudio');
        const src = ac.createMediaStreamSource(s), gain = ac.createGain(); gain.gain.value = store.p.audio.sysGain;
        src.connect(gain).connect(dest);
        sys = { stream: s, src, gain, an: analyser(src) };
      } catch (e) { toast('Não consegui capturar o som do sistema: ' + e.message, 'err'); store.p.audio.sys = false; }
    }
    store.emit('audio');
  },

  // vídeos/playlists: o elemento passa pelo mixer (e opcionalmente pelos alto-falantes)
  attachElement(id, el, cfg) {
    this.detach(id);
    const src = ac.createMediaElementSource(el);
    const gain = ac.createGain(); gain.gain.value = cfg.muted ? 0 : (cfg.volume ?? 1);
    const mon = ac.createGain(); mon.gain.value = cfg.monitor === false ? 0 : 1;
    src.connect(gain); gain.connect(mixBus); gain.connect(mon).connect(ac.destination);
    chans.set(id, { src, gain, mon, an: analyser(gain) });
    store.emit('audio');
  },
  attachStream(id, stream, cfg) {
    this.detach(id);
    const src = ac.createMediaStreamSource(stream);
    const gain = ac.createGain(); gain.gain.value = cfg && cfg.muted ? 0 : (cfg && cfg.volume) ?? 1;
    const mon = ac.createGain(); mon.gain.value = 0;
    src.connect(gain); gain.connect(mixBus); gain.connect(mon).connect(ac.destination);
    chans.set(id, { src, gain, mon, an: analyser(gain) });
    store.emit('audio');
  },
  setChannel(id, { volume, muted, monitor }) {
    const c = chans.get(id); if (!c) return;
    if (volume != null || muted != null) c.gain.gain.value = muted ? 0 : (volume ?? 1);
    if (monitor != null) c.mon.gain.value = monitor ? 1 : 0;
  },
  hasChannel(id) { return chans.has(id); },
  detach(id) { const c = chans.get(id); if (!c) return; try { c.src.disconnect(); c.gain.disconnect(); c.mon.disconnect(); } catch {} chans.delete(id); store.emit('audio'); },

  levels() {
    if (!this._vAn && vbus) this._vAn = analyser(vbus);
    const out = { mic: mic ? level(mic.an) * (store.p.audio.micMute ? 0 : 1) : 0, sys: sys ? level(sys.an) : 0, voice: this._vAn ? level(this._vAn) : 0, chans: {} };
    for (const [id, c] of chans) out.chans[id] = level(c.an);
    return out;
  },
  micLabel() { return mic ? mic.label : ''; },
  sysOn() { return !!sys; }
};
