// Celular: câmera extra (WebRTC) e controle remoto pela rede Wi-Fi
import { store } from './store.js';
import { sources } from './sources.js';
import { comp } from './compositor.js';
import { run } from './commands.js';
import { toast } from './util.js';

const clients = new Map(); // id -> { role, name, pc, sourceId }
let previewTimer = null;

export const remote = {
  info: null,
  init() {
    window.cammix.onRemote(ev => this.onEvent(ev));
    for (const ev of ['state', 'scene', 'scenes', 'audio', 'frozen']) store.on(ev, () => this.pushState());
    if (store.p.remote.on) this.start().catch(() => {});
  },
  async start() {
    try {
      this.info = await window.cammix.remoteStart({ port: store.p.remote.port || 8766, pin: store.p.remote.pin || '' });
      store.p.remote.on = true; store.commit('remote');
      clearInterval(previewTimer); previewTimer = setInterval(() => this.pushPreview(), 800);
      return this.info;
    } catch (e) { toast('Não consegui iniciar a conexão com o celular: ' + e.message, 'err'); throw e; }
  },
  async stop() {
    await window.cammix.remoteStop();
    for (const c of clients.values()) if (c.pc) c.pc.close();
    clients.clear(); this.info = null; store.rt.phones = 0;
    store.p.remote.on = false; store.commit('remote'); clearInterval(previewTimer);
  },
  count(role) { let n = 0; for (const c of clients.values()) if (!role || c.role === role) n++; return n; },

  sourceFor(name) {
    let s = sources.list().find(x => x.type === 'phone' && x.phoneName === name);
    if (!s) { const id = sources.add({ type: 'phone', name: 'Celular ' + name, phoneName: name }); s = sources.cfg(id); toast('Celular “' + name + '” adicionado como fonte. Coloque-o numa camada.', 'ok', 5000); }
    return s.id;
  },
  async onEvent(ev) {
    if (ev.type === 'join') {
      clients.set(ev.id, { role: ev.role, name: ev.name });
      store.rt.phones = clients.size; store.emit('state');
      if (ev.role === 'camera') { clients.get(ev.id).sourceId = this.sourceFor(ev.name); window.cammix.remoteSend(ev.id, { type: 'ready' }); }
      else { toast('Controle remoto conectado: ' + ev.name, 'ok'); this.pushState(); this.pushPreview(true); }
      store.emit('remote');
      return;
    }
    if (ev.type === 'leave') {
      const c = clients.get(ev.id); clients.delete(ev.id); store.rt.phones = clients.size; store.emit('state'); store.emit('remote');
      if (c && c.pc) c.pc.close();
      if (c && c.sourceId) sources.detachStream(c.sourceId);
      return;
    }
    const c = clients.get(ev.id); if (!c) return;
    const m = ev.data;
    if (c.role === 'camera') {
      if (m.type === 'offer') {
        if (c.pc) c.pc.close();
        const pc = c.pc = new RTCPeerConnection({ iceServers: [] });
        pc.onicecandidate = e => { if (e.candidate) window.cammix.remoteSend(ev.id, { type: 'ice', candidate: e.candidate.toJSON() }); };
        pc.ontrack = e => { sources.ensure(c.sourceId); sources.attachStream(c.sourceId, e.streams[0] || new MediaStream([e.track])); };
        pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') toast('Falha na conexão com o celular ' + c.name, 'err'); };
        await pc.setRemoteDescription(m.sdp);
        const ans = await pc.createAnswer(); await pc.setLocalDescription(ans);
        window.cammix.remoteSend(ev.id, { type: 'answer', sdp: pc.localDescription.toJSON() });
      } else if (m.type === 'ice' && c.pc) { try { await c.pc.addIceCandidate(m.candidate); } catch {} }
    } else if (m.type === 'cmd') {
      run(m.action, m.value);
    } else if (m.type === 'hello-again') this.pushState();
  },
  pushState() {
    if (!this.info || !this.count('remote')) return;
    const p = store.p, rt = store.rt;
    window.cammix.remoteBroadcast('remote', {
      type: 'state', scenes: p.scenes.map(s => s.name), current: p.current,
      recording: rt.recording, live: rt.live, micMute: p.audio.micMute, vcam: p.vcam.on, frozen: sources.anyFrozen(), hideText: rt.hideText
    });
  },
  pushPreview(force) {
    if (!this.info || !this.count('remote')) return;
    const c = document.createElement('canvas'); c.width = 384; c.height = Math.round(384 * comp.H / comp.W);
    c.getContext('2d').drawImage(comp.canvas, 0, 0, c.width, c.height);
    window.cammix.remoteBroadcast('remote', { type: 'preview', img: c.toDataURL('image/jpeg', .6) });
  }
};
