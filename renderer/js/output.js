// Saídas: foto, gravação, transmissão RTMP (várias plataformas), câmera virtual e NDI
import { store } from './store.js';
import { comp } from './compositor.js';
import { audio } from './audio.js';
import { getPaths } from './sources.js';
import { toast, stamp } from './util.js';
import { I } from './icons.js';

export const PLATFORMS = {
  youtube: { label: 'YouTube', url: 'rtmp://a.rtmp.youtube.com/live2', help: 'YouTube Studio → Transmitir ao vivo → Chave da transmissão' },
  facebook: { label: 'Facebook', url: 'rtmps://live-api-s.facebook.com:443/rtmp', help: 'Facebook → Vídeo ao vivo → Software de transmissão → Chave' },
  twitch: { label: 'Twitch', url: 'rtmp://live.twitch.tv/app', help: 'Painel do criador → Configurações → Transmissão → Chave primária' },
  instagram: { label: 'Instagram', url: 'rtmps://edgetee-upload-gru1-1.xx.fbcdn.net:443/rtmp', help: 'Instagram (computador) → Criar → Ao vivo → copie URL e chave' },
  linkedin: { label: 'LinkedIn', url: '', help: 'LinkedIn Live → copie a URL do servidor e a chave' },
  kick: { label: 'Kick', url: 'rtmps://fa723fc1b171.global-contribute.live-video.net/app', help: 'Kick → Dashboard → Settings → Stream URL e Key' },
  custom: { label: 'Personalizado (RTMP)', url: '', help: 'Qualquer servidor RTMP/RTMPS' }
};
export const ENCODERS = [['copy', 'Automático (codificador do sistema, mais leve)'], ['libx264', 'Processador (x264) — compatível'], ['h264_nvenc', 'Placa NVIDIA (NVENC)'], ['h264_qsv', 'Intel Quick Sync'], ['h264_amf', 'Placa AMD (AMF)']];

export function autoBitrate() {
  const [W, H] = store.outSize(), fps = store.p.output.fps, px = W * H;
  let kb = px <= 640 * 360 ? 1200 : px <= 1280 * 720 ? 3000 : px <= 1920 * 1080 ? 4500 : px <= 2560 * 1440 ? 9000 : 16000;
  if (fps >= 50) kb = Math.round(kb * 1.5);
  return kb;
}
function pickMime(list) { return list.find(m => MediaRecorder.isTypeSupported(m)) || ''; }

let outWorker = null, outBusy = false, lastVcamSend = 0, vcamWanted = false, ndiWanted = false;
let rec = null, recWorker = null, recPath = '', recQueue = Promise.resolve();
let live = null, liveWorker = null;

export const output = {
  init() {
    outWorker = new Worker('js/workers/output-worker.js');
    outWorker.onmessage = e => this.onOut(e.data);
    comp.hooks.push((canvas, now) => this.pump(canvas, now));
    store.on('output', () => { if (store.rt.vcamReady) { this.vcamStop(); this.vcamStart(); } if (store.rt.ndiOn) { this.ndiStop(); this.ndiStart(); } });
    if (store.p.vcam.on) this.vcamStart();
    if (store.p.ndi.out) this.ndiStart();
  },

  /* ---------- câmera virtual / NDI ---------- */
  async vcamStart() {
    const P = getPaths();
    vcamWanted = true;
    const [w, h] = store.outSize();
    outWorker.postMessage({ type: 'vcam-start', koffi: P.koffi, dll: P.vcamDll, w, h, fps: store.p.output.fps });
  },
  vcamStop() { vcamWanted = false; outWorker.postMessage({ type: 'vcam-stop' }); },
  toggleVcam() {
    store.p.vcam.on = !store.p.vcam.on; store.commit('state');
    store.p.vcam.on ? this.vcamStart() : this.vcamStop();
    return store.p.vcam.on;
  },
  ndiStart() {
    const P = getPaths();
    if (!P.ndiDll) { toast('NDI não está instalado neste computador. Instale o “NDI Tools” (gratuito) e reinicie o CamMix.', 'err', 6000); store.p.ndi.out = false; store.commit('state'); return; }
    ndiWanted = true;
    const [w, h] = store.outSize();
    outWorker.postMessage({ type: 'ndi-start', koffi: P.koffi, dll: P.ndiDll, w, h, fps: store.p.output.fps, name: store.p.ndi.name });
  },
  ndiStop() { ndiWanted = false; outWorker.postMessage({ type: 'ndi-stop' }); },
  onOut(m) {
    const rt = store.rt;
    switch (m.type) {
      case 'done': outBusy = false; break;
      case 'vcam-started': rt.vcamReady = true; rt.vcamError = ''; store.emit('state'); break;
      case 'vcam-stopped': rt.vcamReady = false; rt.vcamConnected = false; store.emit('state'); break;
      case 'vcam-conn':
        rt.vcamConnected = m.connected; store.emit('state');
        clearTimeout(this._connT);
        if (m.connected) this._connT = setTimeout(() => { if (store.rt.vcamConnected) toast(I('video', 'Um programa está usando a CamMix Camera'), 'ok'); }, 3000);
        break;
      case 'vcam-error': rt.vcamReady = false; rt.vcamError = m.message; store.emit('state'); toast(m.message, 'err', 6000); break;
      case 'ndi-started': rt.ndiOn = true; store.emit('state'); toast('Saída NDI ativa: ' + store.p.ndi.name, 'ok'); break;
      case 'ndi-stopped': rt.ndiOn = false; store.emit('state'); break;
      case 'ndi-error': rt.ndiOn = false; store.emit('state'); toast('NDI: ' + m.message, 'err'); break;
      case 'error': console.error(m.message); break;
    }
  },
  pump(canvas, now) {
    const rt = store.rt;
    const needV = rt.vcamReady && (rt.vcamConnected || now - lastVcamSend > 1000);
    const needN = rt.ndiOn;
    if ((!needV && !needN) || outBusy) return;
    outBusy = true; lastVcamSend = now;
    if (typeof VideoFrame === 'function') {
      try { const vf = new VideoFrame(canvas, { timestamp: Math.round(now * 1000) }); outWorker.postMessage({ type: 'vframe', vf }, [vf]); return; } catch {}
    }
    createImageBitmap(canvas).then(bmp => outWorker.postMessage({ type: 'frame', bmp }, [bmp])).catch(() => { outBusy = false; });
  },

  /* ---------- foto ---------- */
  async snapshot() {
    const blob = await new Promise(r => comp.canvas.toBlob(r, 'image/png'));
    const f = await window.cammix.gallerySave('image', `cammix-${stamp()}.png`, await blob.arrayBuffer());
    document.getElementById('stage').animate([{ filter: 'brightness(2.4)' }, { filter: 'brightness(1)' }], { duration: 280 });
    toast(I('camera', 'Foto salva: ' + f.split(/[\\/]/).pop()), 'ok');
    store.emit('gallery');
    return f;
  },

  /* ---------- gravação ---------- */
  async toggleRecord() { return store.rt.recording ? this.stopRecord() : this.startRecord(); },
  async startRecord(maxSeconds = 0) {
    if (store.rt.recording) return;
    const fps = store.p.output.fps;
    const tracks = [comp.canvas.captureStream(fps).getVideoTracks()[0]];
    if (store.p.record.withAudio) tracks.push(audio.track());
    const mime = pickMime(['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=h264,opus', 'video/webm;codecs=vp9,opus', 'video/webm']);
    const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
    const q = { baixa: .6, media: 1, alta: 1.6, maxima: 2.6 }[store.p.record.quality] || 1.6;
    const vb = Math.round(autoBitrate() * 1000 * q);
    recPath = `${getPaths().videos}\\cammix-${stamp()}.${ext}`;
    recWorker = new Worker('js/workers/ffmpeg-worker.js');
    recWorker.onmessage = e => {
      const m = e.data;
      if (m.type === 'file-done') { toast(I('clapperboard', 'Vídeo salvo: ' + m.path.split(/[\\/]/).pop()), 'ok', 5000); recWorker.terminate(); recWorker = null; store.emit('gallery'); }
      if (m.type === 'error') toast(m.message, 'err');
    };
    recWorker.postMessage({ type: 'file-start', path: recPath });
    rec = new MediaRecorder(new MediaStream(tracks), { mimeType: mime, videoBitsPerSecond: vb, audioBitsPerSecond: 192000 });
    recQueue = Promise.resolve();
    rec.ondataavailable = ev => { if (!ev.data.size) return; recQueue = recQueue.then(() => ev.data.arrayBuffer()).then(b => recWorker && recWorker.postMessage({ type: 'file-chunk', buf: b }, [b])); };
    rec.onstop = () => { const p = recPath; recQueue.then(() => recWorker && recWorker.postMessage({ type: 'file-stop', path: p })); tracks[0].stop(); };
    rec.start(1000);
    store.rt.recording = true; store.rt.recStart = Date.now(); store.emit('state');
    if (maxSeconds > 0) setTimeout(() => { if (store.rt.recording && store.rt.recStart && Date.now() - store.rt.recStart >= maxSeconds * 1000 - 50) this.stopRecord(); }, maxSeconds * 1000);
  },
  stopRecord() {
    if (!rec) return;
    try { rec.stop(); } catch {}
    rec = null; store.rt.recording = false; store.emit('state');
  },

  /* ---------- transmissão ---------- */
  targetsOn() { return store.p.stream.targets.filter(t => t.on && (t.key || t.url)); },
  targetURL(t) {
    const base = (t.platform === 'custom' || t.platform === 'linkedin' ? t.url : (t.url || PLATFORMS[t.platform].url)).trim().replace(/\/+$/, '');
    return t.key ? `${base}/${t.key.trim()}` : base;
  },
  async toggleLive() { return store.rt.live ? this.stopLive() : this.startLive(); },
  async startLive() {
    if (store.rt.live) return true;
    const targets = this.targetsOn();
    if (!targets.length) { store.emit('openStream'); return false; }
    const P = getPaths(), S = store.p.stream, fps = store.p.output.fps;
    const kb = S.bitrate > 0 ? S.bitrate : autoBitrate();
    let enc = S.encoder || 'copy';
    const h264 = pickMime(['video/webm;codecs=avc1.640028,opus', 'video/webm;codecs=avc1.4d0028,opus', 'video/webm;codecs=h264,opus']);
    if (enc === 'copy' && !h264) enc = 'libx264';
    const encArgs = {
      libx264: ['-preset', 'veryfast', '-tune', 'zerolatency', '-profile:v', 'high'],
      h264_nvenc: ['-preset', 'p4', '-tune', 'll', '-rc', 'cbr'],
      h264_qsv: ['-preset', 'faster'],
      h264_amf: ['-usage', 'lowlatency', '-rc', 'cbr']
    }[enc] || [];
    const tee = targets.map(t => `[f=flv:onfail=ignore:flvflags=no_duration_filesize]${this.targetURL(t)}`).join('|');
    const vArgs = enc === 'copy' ? ['-c:v', 'copy'] : ['-c:v', enc, ...encArgs, '-b:v', kb + 'k', '-maxrate', kb + 'k', '-bufsize', (kb * 2) + 'k',
      '-pix_fmt', 'yuv420p', '-g', String(fps * 2), '-keyint_min', String(fps * 2), '-r', String(fps), '-fps_mode', 'cfr'];
    const args = ['-hide_banner', '-loglevel', 'warning', '-nostats', '-progress', 'pipe:2', '-stats_period', '1', '-fflags', '+genpts', '-i', 'pipe:0',
      '-map', '0:v:0', '-map', '0:a:0', ...vArgs,
      '-c:a', 'aac', '-b:a', (S.abitrate || 160) + 'k', '-ar', '48000', '-ac', '2',
      '-f', 'tee', tee];
    const tracks = [comp.canvas.captureStream(fps).getVideoTracks()[0], audio.track()];
    const mime = enc === 'copy' ? h264 : pickMime(['video/webm;codecs=h264,opus', 'video/webm;codecs=vp8,opus', 'video/webm']);
    liveWorker = new Worker('js/workers/ffmpeg-worker.js');
    liveWorker.onmessage = e => {
      const m = e.data;
      if (m.type === 'stats') { store.rt.liveStats = `${m.fps ? m.fps.toFixed(0) + ' fps · ' : ''}${m.kbps} kbps${m.speed ? ' · ' + m.speed.toFixed(2) + 'x' : ''}`; store.rt.liveSpeed = m.speed; store.emit('liveStats'); }
      if (m.type === 'stream-exit') {
        console.warn('[ffmpeg transmissão] saiu com código', m.code, '\n' + m.log);
        const was = store.rt.live;
        this.cleanupLive();
        if (!m.stopping && was) {
          const hint = /Connection refused|Input\/output error|Server returned 4|Unauthorized|denied/i.test(m.log) ? ' (verifique a chave de transmissão e a internet)' : '';
          toast('A transmissão parou' + hint + '. Detalhes: ' + (m.log.split('\n').filter(Boolean).pop() || 'código ' + m.code), 'err', 9000);
          window.cammix.notify('CamMix', 'A transmissão ao vivo parou.');
        }
      }
    };
    liveWorker.postMessage({ type: 'stream-start', ffmpeg: P.ffmpeg, args });
    live = new MediaRecorder(new MediaStream(tracks), enc === 'copy'
      ? { mimeType: mime, videoBitsPerSecond: kb * 1000, videoBitrateMode: 'constant', videoKeyFrameIntervalDuration: 2000, audioBitsPerSecond: 192000 }
      : { mimeType: mime, videoBitsPerSecond: Math.max(8e6, kb * 2500), audioBitsPerSecond: 192000 });
    live.ondataavailable = ev => { if (ev.data.size && liveWorker) ev.data.arrayBuffer().then(b => liveWorker && liveWorker.postMessage({ type: 'stream-chunk', buf: b }, [b])); };
    live.onstop = () => tracks[0].stop();
    live.start(250);
    store.rt.live = true; store.rt.liveStart = Date.now(); store.rt.liveStats = 'conectando…'; store.emit('state');
    toast(I('radio', 'Ao vivo em: ' + targets.map(t => t.name || PLATFORMS[t.platform].label).join(', ')), 'ok');
    return true;
  },
  stopLive() {
    if (live) try { live.stop(); } catch {}
    live = null;
    if (liveWorker) liveWorker.postMessage({ type: 'stream-stop' });
    store.rt.live = false; store.emit('state');
  },
  cleanupLive() {
    if (live) try { live.stop(); } catch {}
    live = null; if (liveWorker) { const w = liveWorker; setTimeout(() => w.terminate(), 6000); } liveWorker = null;
    store.rt.live = false; store.rt.liveStats = ''; store.emit('state');
  },

  async shutdown() {
    if (store.rt.recording) { this.stopRecord(); await new Promise(r => setTimeout(r, 1500)); }
    if (store.rt.live) this.stopLive();
    this.vcamStop(); this.ndiStop();
  }
};
