// Inicialização do CamMix
import { store, newScene } from './store.js';
import { initSources, sources, listCameras } from './sources.js';
import { audio } from './audio.js';
import { comp } from './compositor.js';
import { editor } from './editor.js';
import { ui } from './ui.js';
import { output } from './output.js';
import { motion } from './motion.js';
import { remote } from './remote.js';
import { hotkeys } from './hotkeys.js';
import { run } from './commands.js';
import { newLayer } from './layers.js';
import { modals } from './modals.js';
import { $, h, modal, toast } from './util.js';
import { icon, hydrate } from './icons.js';

const api = window.cammix;
let overlayOpen = false;

async function firstRun() {
  const cams = await listCameras().catch(() => []);
  const p = store.p;
  let camId = null;
  if (cams[0]) camId = sources.add({ type: 'camera', name: cams[0].label || 'Câmera', deviceId: cams[0].deviceId, label: cams[0].label, res: '1080p', fps: 30 });
  const camLayer = o => newLayer('source', { sourceId: camId || '', name: camId ? sources.cfg(camId).name : 'Câmera', mirror: true, ...o });
  p.scenes = [];
  const s1 = newScene('Câmera'); s1.layers.push(camLayer());
  const s2 = newScene('Câmera + nome'); s2.layers.push(camLayer(), newLayer('lower', { title: 'Seu Nome', sub: 'Cargo · Empresa' }));
  const s3 = newScene('Intervalo');
  s3.layers.push(
    newLayer('shape', { name: 'Fundo', x: 0, y: 0, w: 1, h: 1, fill: '#1b2440', gradient: true, fill2: '#4b2a6b', locked: true }),
    newLayer('text', { text: 'Já voltamos!', y: .32, h: .2, size: .11 }),
    newLayer('clock', { mode: 'countdown', minutes: 5, prefix: 'Voltamos em', x: .35, y: .56, w: .3, h: .1, style: 'box', name: 'Contagem regressiva' }),
    camLayer({ x: .76, y: .7, w: .2, h: .25, shape: 'circle', border: { on: true, width: 4, color: '#ffffff' }, name: 'Câmera (círculo)' }));
  p.scenes.push(s1, s2, s3); p.current = 0; p.firstRun = false;
  await store.saveNow();
}

// som e vídeos de cenas que não estão no ar ficam mudos
function routeAudio() {
  const active = new Set();
  const sc = store.scene();
  for (const L of sc.layers) if (L.visible && L.sourceId) { active.add(L.sourceId); if (L.fx && L.fx.bg.sourceId) active.add(L.fx.bg.sourceId); }
  for (const s of sources.list()) {
    const on = active.has(s.id);
    if (s.type === 'video' || s.type === 'playlist' || s.type === 'phone') audio.setChannel(s.id, { volume: s.volume ?? 1, muted: s.muted || !on, monitor: s.type !== 'phone' && s.monitor !== false && on });
    if (s.type === 'youtube' && sources.rt(s.id)) api.webMute(s.id, !!s.muted || !on);
    if (on) sources.ensure(s.id);
  }
}

function overlaySync() {
  if (!overlayOpen) return;
  api.overlayState({
    scenes: store.p.scenes.map(s => s.name), current: store.p.current, recording: store.rt.recording, live: store.rt.live,
    micMute: store.p.audio.micMute, vcam: store.p.vcam.on, frozen: sources.anyFrozen(), draw: store.rt.mode === 'draw', hideText: store.rt.hideText
  });
}

(async () => {
  try {
    hydrate();
    await store.load();
    await initSources();
    if (store.p.firstRun) await firstRun();
    audio.init();
    comp.init($('#out'));
    editor.init();
    ui.init();
    output.init();
    motion.init();
    remote.init();
    hotkeys.init();
    for (const L of store.scene().layers) if (L.sourceId) sources.ensure(L.sourceId);
    window.__cm = { store, sources, comp, output, ui, audio, modals, run, newLayer, remote }; // acesso para diagnóstico

    for (const ev of ['scene', 'layers', 'sources', 'sourceStatus']) store.on(ev, routeAudio);
    routeAudio();

    // painel flutuante
    store.on('toggleOverlay', async () => { overlayOpen = await api.overlayToggle(); overlaySync(); });
    api.onOverlayClosed(() => { overlayOpen = false; });
    for (const ev of ['overlaySync', 'scene', 'scenes', 'frozen']) store.on(ev, overlaySync);
    const small = document.createElement('canvas'); small.width = 320; small.height = 180;
    setInterval(() => { if (!overlayOpen) return; small.getContext('2d').drawImage(comp.canvas, 0, 0, 320, 180); api.overlayFrame(small.toDataURL('image/jpeg', .7)); }, 100);
    api.onCommand(c => run(c.action, c.value));

    // câmera virtual instalada?
    store.rt.vcamInstalled = await api.vcamStatus(); store.emit('state');
    if (!store.rt.vcamInstalled && !store.p.vcamAsked) {
      store.p.vcamAsked = true; store.save();
      modal({ title: [icon('video'), ' Instalar a câmera virtual?'], body: h('div', null,
        h('p', null, 'Para usar o CamMix como webcam no Zoom, Teams, Meet e outros, o Windows precisa registrar a ', h('b', null, 'CamMix Camera'), '. Isso pede permissão de administrador uma única vez.')),
        actions: [{ label: 'Agora não', onClick: c => c() }, { label: 'Instalar', cls: 'pri', onClick: async c => { c(); const r = await api.vcamRegister(false); store.rt.vcamInstalled = r.ok; store.emit('state'); toast(r.ok ? 'Câmera virtual instalada! Reabra o app de reunião.' : 'Não instalada: ' + r.error, r.ok ? 'ok' : 'err'); } }] });
    }

    // fechar com segurança (termina gravação e salva)
    api.onBeforeQuit(async () => {
      try {
        if (store.rt.live || store.rt.recording) toast('Finalizando gravação/transmissão…');
        await output.shutdown(); await store.saveNow();
      } finally { api.quit(); }
    });
  } catch (e) {
    console.error(e);
    document.body.append(h('div', { style: { position: 'fixed', inset: '20px', background: '#2c151a', border: '1px solid #7a2633', padding: '20px', borderRadius: '10px', zIndex: 999, whiteSpace: 'pre-wrap', userSelect: 'text' } }, 'Erro ao iniciar o CamMix:\n\n' + (e.stack || e.message)));
  }
})();
