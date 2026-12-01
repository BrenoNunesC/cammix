// Projeto (cenas, camadas, fontes, configurações), persistência e eventos
import { uid, clone, debounce } from './util.js';

export const RES = { '360p': [640, 360], '540p': [960, 540], '720p': [1280, 720], '1080p': [1920, 1080], '1440p': [2560, 1440], '4K': [3840, 2160] };

export const HOTKEY_ACTIONS = [
  ['scene1', 'Cena 1'], ['scene2', 'Cena 2'], ['scene3', 'Cena 3'], ['scene4', 'Cena 4'], ['scene5', 'Cena 5'],
  ['scene6', 'Cena 6'], ['scene7', 'Cena 7'], ['scene8', 'Cena 8'], ['scene9', 'Cena 9'],
  ['nextScene', 'Próxima cena'], ['prevScene', 'Cena anterior'],
  ['record', 'Gravar / parar'], ['live', 'Transmitir / parar'], ['snapshot', 'Foto da saída'],
  ['freeze', 'Congelar / voltar ao vivo'], ['muteMic', 'Silenciar microfone'], ['vcam', 'Câmera virtual liga/desliga'],
  ['drawToggle', 'Modo desenho'], ['drawClear', 'Apagar desenhos'], ['whiteboard', 'Quadro branco'],
  ['overlay', 'Painel flutuante'], ['hideLower', 'Mostrar/ocultar tarjas e textos'],
  ['voiceToggle', 'Troca de voz liga/desliga'], ['voiceNext', 'Próxima voz'], ['voicePrev', 'Voz anterior'], ['voiceRandom', 'Voz aleatória'],
  ['soundStop', 'Parar todos os efeitos sonoros'], ['hearMe', 'Ouvir minha voz liga/desliga'], ['voicePanel', 'Abrir painel de voz']
];
function defaultHotkeys() {
  const m = {
    scene1: 'Ctrl+Alt+1', scene2: 'Ctrl+Alt+2', scene3: 'Ctrl+Alt+3', scene4: 'Ctrl+Alt+4', scene5: 'Ctrl+Alt+5',
    scene6: 'Ctrl+Alt+6', scene7: 'Ctrl+Alt+7', scene8: 'Ctrl+Alt+8', scene9: 'Ctrl+Alt+9',
    nextScene: 'Ctrl+Alt+Right', prevScene: 'Ctrl+Alt+Left', record: 'Ctrl+Alt+R', live: 'Ctrl+Alt+L', snapshot: 'Ctrl+Alt+S',
    freeze: 'Ctrl+Alt+F', muteMic: 'Ctrl+Alt+M', vcam: 'Ctrl+Alt+V', drawToggle: 'Ctrl+Alt+D', drawClear: 'Ctrl+Alt+C',
    whiteboard: 'Ctrl+Alt+W', overlay: 'Ctrl+Alt+O', hideLower: 'Ctrl+Alt+T',
    voiceToggle: 'Ctrl+Alt+X', voiceNext: 'Ctrl+Alt+]', voicePrev: 'Ctrl+Alt+[', soundStop: 'Ctrl+Alt+0', hearMe: 'Ctrl+Alt+H'
  };
  return HOTKEY_ACTIONS.map(([action]) => ({ action, accel: m[action] || '', global: true }));
}

function defaultVoice() {
  const sounds = [['corneta', 'Corneta', 'megaphone'], ['aplausos', 'Aplausos', 'hand-metal'], ['badumtss', 'Ba-dum-tss', 'drum'], ['vitoria', 'Vitória', 'trophy'],
    ['fracasso', 'Fracasso', 'thumbs-down'], ['ding', 'Ding', 'bell'], ['erro', 'Errou!', 'circle-x'], ['bipe', 'Bipe de censura', 'ban'],
    ['suspense', 'Suspense', 'drama'], ['tambor', 'Rufar de tambor', 'drum'], ['laser', 'Laser', 'zap'], ['moeda', 'Moeda', 'coins'],
    ['boing', 'Boing', 'rabbit'], ['explosao', 'Explosão', 'bomb'], ['grilos', 'Grilos (silêncio)', 'moon'], ['sirene', 'Sirene', 'siren']]
    .map(([b, name, icon]) => ({ id: 'sd_' + b, name, builtin: b, icon, vol: 1, loop: false, accel: '' }));
  return { on: false, current: 'limpa', favorites: ['robo', 'grave', 'esquilo', 'caverna', 'telefone'], custom: [], keys: {},
    sounds, sbVol: .8, sbMonitor: true, sbMute: false, sbMode: 'toggle', lowLatency: false,
    vmic: { on: false, device: '', withMix: false } };
}

export function newScene(name) { return { id: uid('sc'), name, bg: '#000000', layers: [] }; }

export function defaultProject() {
  return {
    version: 1,
    output: { res: '720p', fps: 30 },
    sources: {},
    assets: {},
    scenes: [newScene('Cena 1')],
    current: 0,
    transition: { type: 'fade', ms: 400 },
    audio: { mic: '', micGain: 1, micMute: false, ns: true, ec: true, agc: true, sys: false, sysGain: 1, micMonitor: false },
    stream: { targets: [], encoder: 'copy', bitrate: 0, abitrate: 160 },
    record: { quality: 'alta', withAudio: true },
    vcam: { on: true },
    ndi: { out: false, name: 'CamMix' },
    hotkeys: defaultHotkeys(),
    remote: { on: false, pin: '', port: 8766 },
    email: { host: '', port: 587, user: '', pass: '', from: '', to: '' },
    ui: { snap: true, guides: true },
    voice: defaultVoice(),
    firstRun: true
  };
}

function migrate(p) {
  const d = defaultProject();
  for (const k of Object.keys(d)) if (p[k] == null) p[k] = d[k];
  for (const k of ['output', 'transition', 'audio', 'stream', 'record', 'vcam', 'ndi', 'remote', 'email', 'ui', 'voice'])
    p[k] = Object.assign({}, d[k], p[k]);
  const known = new Set(HOTKEY_ACTIONS.map(a => a[0]));
  p.hotkeys = p.hotkeys.filter(x => known.has(x.action));
  const have = new Set(p.hotkeys.map(x => x.action));
  for (const hk of d.hotkeys) if (!have.has(hk.action)) p.hotkeys.push(hk);
  p.voice.vmic = Object.assign({}, d.voice.vmic, p.voice.vmic);
  if (!p.scenes.length) p.scenes = d.scenes;
  p.current = Math.min(p.current || 0, p.scenes.length - 1);
  return p;
}

const listeners = {};
const HIST_MAX = 60;

export const store = {
  p: defaultProject(),
  selected: null,                 // id da camada selecionada
  rt: {                           // estado de execução (não salvo)
    recording: false, recStart: 0, live: false, liveStart: 0, liveStats: '',
    vcamConnected: false, vcamReady: false, ndiOn: false, mode: 'edit', phones: 0, hideText: false
  },
  undoStack: [], redoStack: [],

  on(ev, fn) { (listeners[ev] ||= []).push(fn); return () => listeners[ev].splice(listeners[ev].indexOf(fn), 1); },
  emit(ev, ...a) { for (const fn of listeners[ev] || []) try { fn(...a); } catch (e) { console.error(e); } },

  async load() {
    const raw = await window.cammix.loadProject();
    if (raw) { this.p = migrate(raw); this.gcAssets(); }
  },
  saveNow() { return window.cammix.saveProject(JSON.stringify(this.p)); },
  save: null,
  commit(ev = 'change') { this.save(); this.emit(ev); if (ev !== 'change') this.emit('change'); },

  scene(i = this.p.current) { return this.p.scenes[i]; },
  layer(id = this.selected) { if (!id) return null; for (const s of this.p.scenes) { const l = s.layers.find(x => x.id === id); if (l) return l; } return null; },
  select(id) { this.selected = id; this.emit('select', id); },

  // histórico (desfazer/refazer) das cenas
  snapshotScenes() { return JSON.stringify(this.p.scenes); },
  pushHistory() {
    this.undoStack.push(this.snapshotScenes());
    if (this.undoStack.length > HIST_MAX) this.undoStack.shift();
    this.redoStack.length = 0;
  },
  undo() { if (!this.undoStack.length) return false; this.redoStack.push(this.snapshotScenes()); this.p.scenes = JSON.parse(this.undoStack.pop()); this.fixCurrent(); this.commit('layers'); this.emit('scenes'); return true; },
  redo() { if (!this.redoStack.length) return false; this.undoStack.push(this.snapshotScenes()); this.p.scenes = JSON.parse(this.redoStack.pop()); this.fixCurrent(); this.commit('layers'); this.emit('scenes'); return true; },
  fixCurrent() { this.p.current = Math.min(this.p.current, this.p.scenes.length - 1); if (this.selected && !this.layer()) this.selected = null; },

  addAsset(dataURL, name = '') { const id = uid('as'); this.p.assets[id] = { data: dataURL, name }; return id; },
  gcAssets() {
    const used = new Set(JSON.stringify([this.p.scenes, this.p.sources]).match(/as[a-z0-9]{7}/g) || []);
    for (const id of Object.keys(this.p.assets)) if (!used.has(id)) delete this.p.assets[id];
  },
  outSize() { return RES[this.p.output.res] || RES['720p']; },
  replaceProject(p) { this.p = migrate(p); this.selected = null; this.undoStack = []; this.redoStack = []; },
  clone
};
store.save = debounce(() => store.saveNow(), 600);
