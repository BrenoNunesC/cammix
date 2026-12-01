// Gerenciador de fontes de vídeo (abre sob demanda, entrega "desenháveis" ao compositor)
import { store } from './store.js';
import { uid, mediaURL, toast, loadImage } from './util.js';
import { audio } from './audio.js';

export const SOURCE_TYPES = {
  camera: { icon: 'camera', label: 'Câmera', desc: 'Webcam ou placa de captura' },
  screen: { icon: 'monitor', label: 'Tela ou janela', desc: 'Monitor inteiro ou um programa' },
  image: { icon: 'image', label: 'Imagem', desc: 'PNG, JPG, WEBP' },
  gif: { icon: 'film', label: 'GIF animado', desc: 'Toca em loop' },
  video: { icon: 'clapperboard', label: 'Vídeo', desc: 'MP4, WEBM, MOV…' },
  playlist: { icon: 'list-video', label: 'Playlist', desc: 'Sequência de vídeos e imagens' },
  youtube: { icon: 'circle-play', label: 'YouTube', desc: 'Cole o link do vídeo' },
  web: { icon: 'globe', label: 'Página da web', desc: 'Qualquer site, com CSS próprio' },
  ipcam: { icon: 'cctv', label: 'Câmera IP', desc: 'RTSP, HTTP/MJPEG' },
  ndi: { icon: 'satellite-dish', label: 'NDI', desc: 'Vídeo pela rede local' },
  phone: { icon: 'smartphone', label: 'Celular', desc: 'Câmera do celular via Wi-Fi' }
};
export const CAM_RES = { '480p': [640, 480], '720p': [1280, 720], '1080p': [1920, 1080], '4K': [3840, 2160] };

const rts = new Map();
let paths = null;
export async function initSources() {
  paths = await window.cammix.paths();
  window.cammix.onWebFrame((id, buf, w, h) => { const rt = rts.get(id); if (rt && rt.bgra) { rt.bgra.update(buf, w, h); rt.w = rt.bgra.canvas.width; rt.h = rt.bgra.canvas.height; setLive(rt); } });
  window.cammix.onWebStatus((id, st) => { const rt = rts.get(id); if (!rt) return; if (st.error) setError(rt, 'Falha ao carregar: ' + st.error); });
}
export function getPaths() { return paths; }

/* ---------------- WebGL: converte BGRA (Electron) para canvas ---------------- */
class BgraCanvas {
  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.gl = this.canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true, alpha: false });
    const vs = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = vec2((p.x+1.)/2., 1.-(p.y+1.)/2.); gl_Position = vec4(p,0.,1.); }`;
    const fs = `#version 300 es
precision mediump float; in vec2 uv; uniform sampler2D t; out vec4 o; void main(){ vec4 c = texture(t, uv); o = vec4(c.b, c.g, c.r, 1.); }`;
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const pr = gl.createProgram(); gl.attachShader(pr, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr); gl.useProgram(pr);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  }
  update(buf, w, h) {
    const gl = this.gl;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; gl.viewport(0, 0, w, h); }
    const data = buf instanceof Uint8Array ? buf : new Uint8Array(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

/* ---------------- runtime ---------------- */
function setLive(rt) { if (rt.status !== 'live') { rt.status = 'live'; rt.error = ''; store.emit('sourceStatus', rt.id); } }
function setError(rt, msg) { rt.status = 'error'; rt.error = msg; store.emit('sourceStatus', rt.id); }
function newRt(id) { return { id, status: 'opening', error: '', el: null, w: 0, h: 0, stream: null, track: null, frozen: null, cleanup: [] }; }

export const sources = {
  types: SOURCE_TYPES,
  cfg(id) { return store.p.sources[id]; },
  list() { return Object.values(store.p.sources); },
  rt(id) { return rts.get(id); },
  status(id) { const r = rts.get(id); return r ? r.status : 'idle'; },
  error(id) { const r = rts.get(id); return r ? r.error : ''; },

  add(cfg) {
    const id = cfg.id || uid('src');
    store.p.sources[id] = { id, motion: { on: false, sens: 40, cooldown: 10, notify: true, sound: true, scene: -1, snapshot: false, record: 0, email: false }, ...cfg };
    store.commit('sources');
    return id;
  },
  update(id, patch, restart = true) {
    Object.assign(store.p.sources[id], patch); store.commit('sources');
    if (restart && rts.has(id)) { this.close(id); this.ensure(id); }
  },
  remove(id) {
    this.close(id);
    delete store.p.sources[id];
    for (const s of store.p.scenes) s.layers = s.layers.filter(l => l.sourceId !== id);
    store.commit('sources'); store.emit('layers');
  },
  close(id) {
    const rt = rts.get(id); if (!rt) return;
    rts.delete(id);
    for (const fn of rt.cleanup) try { fn(); } catch {}
    if (rt.stream) rt.stream.getTracks().forEach(t => t.stop());
    store.emit('sourceStatus', id);
  },
  restart(id) { this.close(id); return this.ensure(id); },

  ensure(id) {
    let rt = rts.get(id);
    if (rt) return rt;
    const cfg = store.p.sources[id];
    if (!cfg) return null;
    rt = newRt(id); rts.set(id, rt);
    store.emit('sourceStatus', id);
    OPEN[cfg.type](rt, cfg).catch(e => { console.error(e); setError(rt, e.message || String(e)); });
    return rt;
  },

  // drawable para o compositor: {el, w, h} ou null
  get(id) {
    const rt = rts.get(id) || this.ensure(id);
    if (!rt) return null;
    if (rt.frozen) return rt.frozen;
    if (rt.status !== 'live' || !rt.el) return null;
    if (rt.el.tagName === 'VIDEO') {
      const v = rt.el; if (v.readyState < 2 || !v.videoWidth) return null;
      return { el: v, w: v.videoWidth, h: v.videoHeight };
    }
    if (rt.el.tagName === 'IMG') return rt.el.naturalWidth ? { el: rt.el, w: rt.el.naturalWidth, h: rt.el.naturalHeight } : null;
    return rt.w ? { el: rt.el, w: rt.w, h: rt.h } : null;
  },
  liveDrawable(id) { const rt = rts.get(id); if (!rt) return null; const f = rt.frozen; rt.frozen = null; const d = this.get(id); rt.frozen = f; return d; },

  tick(now) { for (const rt of rts.values()) if (rt.tick) rt.tick(now); },

  /* congelar */
  isFrozen(id) { const r = rts.get(id); return !!(r && r.frozen); },
  anyFrozen() { for (const r of rts.values()) if (r.frozen) return true; return false; },
  freeze(id) {
    const d = this.liveDrawable(id); if (!d) return false;
    const c = document.createElement('canvas'); c.width = d.w; c.height = d.h;
    c.getContext('2d').drawImage(d.el, 0, 0);
    rts.get(id).frozen = { el: c, w: d.w, h: d.h };
    store.emit('frozen'); return c;
  },
  freezeWith(id, img) { const rt = this.ensure(id); if (!rt) return; rt.frozen = { el: img, w: img.naturalWidth || img.width, h: img.naturalHeight || img.height }; store.emit('frozen'); },
  unfreeze(id) { const rt = rts.get(id); if (rt) rt.frozen = null; store.emit('frozen'); },
  unfreezeAll() { for (const r of rts.values()) r.frozen = null; store.emit('frozen'); },

  /* celular */
  attachStream(id, stream) {
    const rt = rts.get(id) || this.ensure(id); if (!rt) return;
    const v = rt.el || document.createElement('video');
    v.muted = true; v.playsInline = true; v.srcObject = stream; v.play().catch(() => {});
    rt.el = v; rt.stream = null; rt.phoneStream = stream;
    if (stream.getAudioTracks().length) audio.attachStream(id, stream, store.p.sources[id]);
    setLive(rt);
  },
  detachStream(id) { const rt = rts.get(id); if (!rt) return; if (rt.el) rt.el.srcObject = null; audio.detach(id); rt.status = 'opening'; rt.error = 'Aguardando o celular conectar'; store.emit('sourceStatus', id); },

  /* controle de YouTube/Web */
  async yt(id, action, value) {
    const v = JSON.stringify(value ?? null);
    return window.cammix.webExec(id, `window.cmd ? window.cmd(${JSON.stringify(action)}, ${v}) : null`);
  },
  webReload(id) { this.restart(id); },

  /* controle de vídeo/playlist */
  media(id) { const rt = rts.get(id); return rt && (rt.video || (rt.el && rt.el.tagName === 'VIDEO' ? rt.el : null)); },
  playlistNext(id, dir = 1) { const rt = rts.get(id); if (rt && rt.next) rt.next(dir); },

  cameraTrack(id) { const rt = rts.get(id); return rt && rt.track; }
};

/* ---------------- abrir cada tipo ---------------- */
const OPEN = {
  async camera(rt, c) {
    const [w, h] = CAM_RES[c.res || '1080p'] || CAM_RES['1080p'];
    const devs = await navigator.mediaDevices.enumerateDevices();
    let dev = devs.find(d => d.kind === 'videoinput' && d.deviceId === c.deviceId) || devs.find(d => d.kind === 'videoinput' && d.label && d.label === c.label);
    if (!dev) throw new Error('Câmera não encontrada: ' + (c.label || 'desconectada'));
    if (dev.deviceId !== c.deviceId) c.deviceId = dev.deviceId;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: dev.deviceId }, width: { ideal: w }, height: { ideal: h }, frameRate: { ideal: c.fps || 30 } }, audio: false });
    } catch (e) {
      throw new Error({
        NotReadableError: 'A câmera está sendo usada por outro programa (feche-o ou outra janela do CamMix)',
        NotAllowedError: 'O Windows bloqueou o acesso à câmera (Configurações → Privacidade → Câmera)',
        OverconstrainedError: 'A câmera não aceita essa resolução — escolha outra',
        NotFoundError: 'Câmera não encontrada'
      }[e.name] || e.message);
    }
    rt.stream = stream; rt.track = stream.getVideoTracks()[0];
    if (c.settings) try { await rt.track.applyConstraints({ advanced: [c.settings] }); } catch {}
    rt.track.addEventListener('ended', () => setError(rt, 'A câmera foi desconectada'));
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.srcObject = stream;
    await v.play(); rt.el = v; setLive(rt);
  },
  async screen(rt, c) {
    await window.cammix.prepareCapture({ id: c.captureId, audio: false });
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 }, cursor: c.cursor === false ? 'never' : 'always' }, audio: false });
    rt.stream = stream; rt.track = stream.getVideoTracks()[0];
    rt.track.addEventListener('ended', () => setError(rt, 'A janela capturada foi fechada'));
    const v = document.createElement('video'); v.muted = true; v.srcObject = stream; await v.play();
    rt.el = v; setLive(rt);
  },
  async image(rt, c) {
    const a = store.p.assets[c.assetId]; if (!a) throw new Error('Imagem não encontrada');
    rt.el = await loadImage(a.data); setLive(rt);
  },
  async gif(rt, c) {
    const a = store.p.assets[c.assetId]; if (!a) throw new Error('GIF não encontrado');
    const g = await decodeGif(a.data);
    rt.el = g.canvas; rt.w = g.canvas.width; rt.h = g.canvas.height;
    rt.tick = now => g.draw(now);
    rt.cleanup.push(() => g.close());
    setLive(rt);
  },
  async video(rt, c) {
    const v = document.createElement('video');
    v.src = mediaURL(c.path); v.loop = c.loop !== false; v.playsInline = true; v.crossOrigin = 'anonymous';
    v.playbackRate = c.speed || 1;
    rt.video = v; rt.el = v;
    v.addEventListener('error', () => setError(rt, 'Não foi possível abrir o vídeo'));
    audio.attachElement(rt.id, v, c);
    rt.cleanup.push(() => { audio.detach(rt.id); v.pause(); v.removeAttribute('src'); v.load(); });
    await v.play().catch(() => {});
    if (v.readyState < 2) await new Promise((res, rej) => { v.addEventListener('loadeddata', res, { once: true }); v.addEventListener('error', rej, { once: true }); });
    setLive(rt);
  },
  async playlist(rt, c) {
    if (!c.items || !c.items.length) throw new Error('Playlist vazia — adicione arquivos');
    const canvas = document.createElement('canvas'); const [W, H] = [1280, 720];
    canvas.width = W; canvas.height = H; const ctx = canvas.getContext('2d');
    const prev = document.createElement('canvas'); prev.width = W; prev.height = H; const pctx = prev.getContext('2d');
    const v = document.createElement('video'); v.playsInline = true; v.crossOrigin = 'anonymous';
    audio.attachElement(rt.id, v, c);
    let order = c.items.map((_, i) => i), pos = -1, cur = null, img = null, start = 0, fadeStart = -1;
    const shuffle = () => { for (let i = order.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [order[i], order[j]] = [order[j], order[i]]; } };
    if (c.shuffle) shuffle();
    const drawFit = (x, el, w, h) => { if (!w || !h) return; const s = Math.min(W / w, H / h), dw = w * s, dh = h * s; x.drawImage(el, (W - dw) / 2, (H - dh) / 2, dw, dh); };
    const next = async (dir = 1) => {
      pctx.clearRect(0, 0, W, H); pctx.drawImage(canvas, 0, 0); fadeStart = performance.now();
      pos += dir;
      if (pos >= order.length) { if (c.loop === false) { pos = order.length - 1; return; } pos = 0; if (c.shuffle) shuffle(); }
      if (pos < 0) pos = order.length - 1;
      cur = c.items[order[pos]]; start = performance.now(); img = null;
      if (cur.kind === 'image') { v.pause(); try { img = await loadImage(mediaURL(cur.path)); } catch { next(1); } }
      else { v.src = mediaURL(cur.path); v.loop = false; v.play().catch(() => {}); }
      rt.itemName = cur.path.split(/[\\/]/).pop(); store.emit('sourceStatus', rt.id);
    };
    v.addEventListener('ended', () => next(1));
    v.addEventListener('error', () => next(1));
    rt.next = next; rt.video = v; rt.el = canvas; rt.w = W; rt.h = H;
    rt.tick = now => {
      if (!cur) return;
      if (cur.kind === 'image' && now - start > (cur.dur || 5) * 1000) next(1);
      if (cur.kind === 'video' && cur.dur > 0 && now - start > cur.dur * 1000) next(1);
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
      if (cur.kind === 'image' && img) drawFit(ctx, img, img.naturalWidth, img.naturalHeight);
      else if (v.readyState >= 2) drawFit(ctx, v, v.videoWidth, v.videoHeight);
      const fd = (c.fade ?? 0.6) * 1000;
      if (fadeStart >= 0 && fd > 0) { const a = 1 - (now - fadeStart) / fd; if (a > 0) { ctx.globalAlpha = a; ctx.drawImage(prev, 0, 0); ctx.globalAlpha = 1; } else fadeStart = -1; }
    };
    rt.cleanup.push(() => { audio.detach(rt.id); v.pause(); v.removeAttribute('src'); v.load(); });
    await next(1); setLive(rt);
  },
  async youtube(rt, c) {
    rt.bgra = new BgraCanvas(); rt.el = rt.bgra.canvas;
    const [w, h] = c.size === '1080p' ? [1920, 1080] : [1280, 720];
    await window.cammix.webOpen(rt.id, { videoId: c.videoId, start: c.start || 0, loop: c.loop !== false, volume: c.volume ?? 100, muted: !!c.muted, width: w, height: h, fps: 30 });
    rt.cleanup.push(() => window.cammix.webClose(rt.id));
  },
  async web(rt, c) {
    rt.bgra = new BgraCanvas(); rt.el = rt.bgra.canvas;
    let url = c.url.trim(); if (!/^[a-z]+:\/\//i.test(url)) url = 'https://' + url;
    await window.cammix.webOpen(rt.id, { url, css: c.css || '', width: c.width || 1280, height: c.height || 720, fps: c.fps || 30, muted: !!c.muted });
    rt.cleanup.push(() => window.cammix.webClose(rt.id));
  },
  async ipcam(rt, c) {
    const wk = new Worker('js/workers/ipcam-worker.js');
    const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 720;
    const ctx = canvas.getContext('2d');
    rt.el = canvas; rt.w = 1280; rt.h = 720;
    wk.onmessage = e => {
      const m = e.data;
      if (m.type === 'frame') { ctx.drawImage(m.bmp, 0, 0); m.bmp.close(); setLive(rt); }
      else if (m.type === 'error') setError(rt, m.message);
      else if (m.type === 'size') { canvas.width = m.w; canvas.height = m.h; rt.w = m.w; rt.h = m.h; }
    };
    wk.postMessage({ type: 'start', ffmpeg: paths.ffmpeg, url: c.url, transport: c.transport || 'tcp', w: 1280, h: 720, fps: 30 });
    rt.cleanup.push(() => { wk.postMessage({ type: 'stop' }); setTimeout(() => wk.terminate(), 500); });
  },
  async ndi(rt, c) {
    if (!paths.ndiDll) throw new Error('NDI não instalado — instale o “NDI Tools” (gratuito) em ndi.video/tools');
    const wk = new Worker('js/workers/ndi-worker.js');
    const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d');
    rt.el = canvas;
    wk.onmessage = e => {
      const m = e.data;
      if (m.type === 'frame') { if (canvas.width !== m.bmp.width || canvas.height !== m.bmp.height) { canvas.width = m.bmp.width; canvas.height = m.bmp.height; rt.w = canvas.width; rt.h = canvas.height; } ctx.drawImage(m.bmp, 0, 0); m.bmp.close(); setLive(rt); }
      else if (m.type === 'error') setError(rt, m.message);
    };
    wk.postMessage({ type: 'recv', koffi: paths.koffi, dll: paths.ndiDll, name: c.ndiName });
    rt.cleanup.push(() => { wk.postMessage({ type: 'stop' }); setTimeout(() => wk.terminate(), 400); });
  },
  async phone(rt, c) {
    rt.status = 'opening'; rt.error = 'Aguardando o celular conectar'; store.emit('sourceStatus', rt.id);
    store.emit('phoneWanted', rt.id);
  }
};

/* ---------------- GIF animado (ImageDecoder) ---------------- */
async function decodeGif(dataURL) {
  const buf = await (await fetch(dataURL)).arrayBuffer();
  const dec = new ImageDecoder({ data: buf, type: 'image/gif' });
  await dec.tracks.ready;
  const n = Math.min(dec.tracks.selectedTrack.frameCount || 1, 400);
  const frames = []; let total = 0;
  for (let i = 0; i < n; i++) {
    const { image } = await dec.decode({ frameIndex: i });
    const bmp = await createImageBitmap(image);
    const d = Math.max(20, (image.duration || 100000) / 1000);
    frames.push({ bmp, t: total, d }); total += d; image.close();
  }
  dec.close();
  const canvas = document.createElement('canvas'); canvas.width = frames[0].bmp.width; canvas.height = frames[0].bmp.height;
  const ctx = canvas.getContext('2d'); let last = -1;
  return {
    canvas,
    draw(now) {
      const t = now % total; let i = frames.findIndex(f => t >= f.t && t < f.t + f.d); if (i < 0) i = 0;
      if (i !== last) { ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(frames[i].bmp, 0, 0); last = i; }
    },
    close() { frames.forEach(f => f.bmp.close()); }
  };
}
export { decodeGif };

/* ---------------- utilidades para adicionar ---------------- */
export async function listCameras() {
  let devs = await navigator.mediaDevices.enumerateDevices();
  if (!devs.some(d => d.kind === 'videoinput' && d.label)) {
    try { const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: true }); s.getTracks().forEach(t => t.stop()); }
    catch { try { const s = await navigator.mediaDevices.getUserMedia({ video: true }); s.getTracks().forEach(t => t.stop()); } catch {} }
    devs = await navigator.mediaDevices.enumerateDevices();
  }
  return devs.filter(d => d.kind === 'videoinput' && !/CamMix Camera/i.test(d.label));
}
export function youtubeId(u) {
  u = (u || '').trim();
  const m = u.match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/) || u.match(/^([\w-]{11})$/);
  return m && m[1];
}
export function youtubeStart(u) {
  const m = (u || '').match(/[?&](?:t|start)=([\dhms]+)/); if (!m) return 0;
  if (/^\d+$/.test(m[1])) return +m[1];
  const g = x => +((m[1].match(new RegExp('(\\d+)' + x)) || [0, 0])[1]);
  return g('h') * 3600 + g('m') * 60 + g('s');
}
export function toastSourceError(id) { const e = sources.error(id); if (e) toast(e, 'err'); }
