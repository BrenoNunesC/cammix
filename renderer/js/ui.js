// Interface principal: listas, mixer, cenas, barra de ferramentas, menus
import { store, newScene } from './store.js';
import { sources, SOURCE_TYPES, decodeGif } from './sources.js';
import { LAYER_TYPES, LAYOUTS, newLayer, applyLayout, resetShown } from './layers.js';
import { forgetLayer } from './fx.js';
import { comp, TRANSITIONS } from './compositor.js';
import { editor } from './editor.js';
import { draw } from './draw.js';
import { audio } from './audio.js';
import { output } from './output.js';
import { run, freezeToggle } from './commands.js';
import { props } from './props.js';
import { modals } from './modals.js';
import { voiceUI } from './voice-ui.js';
import { voice } from './voice.js';
import { $, $$, h, menu, menuAt, toast, fmtTime, fileToDataURL, confirmBox, promptBox, clone, uid } from './util.js';
import { icon, I } from './icons.js';

// troca ícone e texto de um botão só quando muda
function setBtn(el, ic, label, extra) {
  const k = ic + '|' + label; if (el._k === k) return; el._k = k;
  el.replaceChildren(icon(ic), label ? ' ' + label + ' ' : '', ...(extra ? [extra] : []));
}

const AUDIO_TYPES = new Set(['video', 'playlist', 'phone']);

export const ui = {
  init() {
    // abas da esquerda
    $$('#left .tabs button').forEach(b => b.onclick = () => {
      $$('#left .tabs button').forEach(x => x.classList.toggle('on', x === b));
      $$('#left .pane').forEach(p => p.classList.toggle('hidden', p.dataset.pane !== b.dataset.tab));
      if (b.dataset.tab === 'audio') this.renderMixer();
    });
    $('#bAddLayer').onclick = e => this.addLayerMenu(e.currentTarget);
    $('#bLayout').onclick = e => menuAt(e.currentTarget, [{ header: 'Organizar as fontes de vídeo' }, ...LAYOUTS.map(([id, label]) => ({ label, onClick: () => { store.pushHistory(); applyLayout(store.scene(), id); store.commit('layers'); } }))]);
    $('#bAddSource').onclick = () => this.addSource();
    $('#bRefreshDev').onclick = () => { for (const s of sources.list()) if (sources.status(s.id) === 'error') sources.restart(s.id); toast('Fontes com erro reiniciadas'); };
    // topo
    $('#bSettings').onclick = () => modals.settings();
    $('#bGallery').onclick = () => modals.gallery();
    $('#bOverlay').onclick = () => store.emit('toggleOverlay');
    $('#bProject').onclick = e => menuAt(e.currentTarget, [
      { icon: 'download', label: 'Exportar projeto…', onClick: () => this.exportProject() },
      { icon: 'upload', label: 'Importar projeto…', onClick: () => this.importProject() },
      '-',
      { icon: 'folder-open', label: 'Abrir pasta de vídeos', onClick: () => window.cammix.galleryFolder('video') },
      { icon: 'folder-open', label: 'Abrir pasta de fotos', onClick: () => window.cammix.galleryFolder('image') },
      '-',
      { icon: 'file-plus', label: 'Começar projeto novo…', onClick: () => this.newProject() }
    ]);
    $$('#pPhone').forEach(p => p.onclick = () => modals.phone());
    $('#pVcam').onclick = () => modals.settings('vcam');
    $('#pLive').onclick = () => modals.stream();
    // barra de ferramentas
    $$('#modeSeg button').forEach(b => b.onclick = () => store.emit('setMode', b.dataset.mode));
    store.on('setMode', m => this.setMode(m));
    $('#bSnap').onclick = () => output.snapshot();
    $('#bFreeze').onclick = () => freezeToggle();
    $('#bFreeze').oncontextmenu = e => { e.preventDefault(); menu(e.clientX, e.clientY, [
      { icon: 'snowflake', label: 'Congelar agora (sem contagem)', onClick: () => freezeToggle(false) },
      { icon: 'image', label: 'Colocar uma imagem no lugar da câmera…', onClick: () => this.freezeWithFile() },
      { icon: 'history', label: 'Usar a última foto congelada', disabled: !store.p.lastFreeze, onClick: () => this.freezeWithLast() }
    ]); };
    $('#bRec').onclick = () => output.toggleRecord();
    $('#bLive').onclick = () => store.rt.live ? confirmBox('Encerrar a transmissão ao vivo?', 'Encerrar').then(ok => ok && output.stopLive()) : output.startLive();
    $('#bLive').oncontextmenu = e => { e.preventDefault(); modals.stream(); };
    $('#bVcam').onclick = () => run('vcam');
    $('#bMic').onclick = () => run('muteMic');
    $('#bVoice').onclick = () => voiceUI.open();
    $('#bVoice').oncontextmenu = e => { e.preventDefault(); run('voiceToggle'); };
    store.on('openVoice', () => voiceUI.open());
    let updNotified = '';
    window.cammix.onUpdate(st => {
      store.rt.update = st; store.emit('update');
      if (st.status === 'ready' && updNotified !== st.version) {
        updNotified = st.version;
        toast(h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, I('download', 'Versão ' + st.version + ' pronta para instalar'),
          h('button', { class: 'btn pri', onclick: () => window.cammix.updateRestart() }, 'Reiniciar e atualizar')), 'ok', 20000);
      }
    });
    const voiceBtn = () => { const V = store.p.voice; setBtn($('#bVoice'), 'audio-lines', V.on ? 'Voz: ' + voice.current().name : 'Voz'); $('#bVoice').classList.toggle('on', V.on); };
    store.on('voice', voiceBtn); voiceBtn();
    store.on('openStream', () => modals.stream());
    // transição
    const ts = $('#transType'); ts.append(...TRANSITIONS.map(([v, l]) => h('option', { value: v }, l)));
    ts.value = store.p.transition.type; ts.onchange = () => { store.p.transition.type = ts.value; store.commit(); };
    const tm = $('#transMs'); tm.value = store.p.transition.ms; $('#transMsV').textContent = (store.p.transition.ms / 1000).toFixed(2) + 's';
    tm.oninput = () => { store.p.transition.ms = +tm.value; $('#transMsV').textContent = (tm.value / 1000).toFixed(2) + 's'; store.commit(); };
    store.on('transition', () => { ts.value = store.p.transition.type; });
    // listas
    for (const ev of ['layers', 'scene', 'select', 'sources']) store.on(ev, () => this.renderLayers());
    for (const ev of ['sources', 'sourceStatus', 'frozen']) store.on(ev, () => this.renderSources());
    store.on('sourceStatus', () => { if (store.layer()?.type === 'source') props.render(); });
    for (const ev of ['scenes', 'scene', 'layers']) store.on(ev, () => this.renderScenes());
    store.on('thumbs', () => this.paintThumbs());
    store.on('audio', () => { if (!$('[data-pane=audio]').classList.contains('hidden')) this.renderMixer(); this.updateState(); });
    for (const ev of ['state', 'frozen', 'liveStats']) store.on(ev, () => this.updateState());
    store.on('fps', f => { $('#pFps').firstChild.textContent = f + ' fps'; });
    setInterval(() => this.tick(), 500);
    setInterval(() => this.meters(), 70);
    props.init(this);
    editor.onContext = (L, x, y) => this.layerMenu(L, x, y);
    editor.onDropFiles = (files, p) => this.dropFiles(files, p);
    draw.onBlurArea = r => { store.pushHistory(); const L = newLayer('blur', { x: r.x, y: r.y, w: r.w, h: r.h }); store.scene().layers.push(L); store.commit('layers'); toast('Área desfocada adicionada (edite no modo Editar)'); };
    store.on('draw', () => { if (store.rt.mode === 'draw') draw.buildBar($('#drawbar')); });
    this.renderLayers(); this.renderSources(); this.renderScenes(); this.updateState();
  },

  /* ---------------- modo ---------------- */
  setMode(m) {
    $$('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
    editor.setMode(m);
    const bar = $('#drawbar'); bar.classList.toggle('hidden', m !== 'draw');
    if (m === 'draw') draw.buildBar(bar);
    store.emit('state');
  },

  /* ---------------- camadas ---------------- */
  renderLayers() {
    const box = $('#layerList'); box.innerHTML = '';
    const sc = store.scene(); if (!sc) return;
    if (!sc.layers.length) { box.append(h('div', { class: 'empty' }, 'Cena vazia.', h('br'), 'Use “Adicionar camada” ou arraste arquivos para a tela.')); return; }
    [...sc.layers].reverse().forEach(L => {
      const cfg = L.type === 'source' && L.sourceId ? sources.cfg(L.sourceId) : null;
      const ic = cfg ? SOURCE_TYPES[cfg.type].icon : LAYER_TYPES[L.type].icon;
      const st = cfg ? sources.status(cfg.id) : '';
      const sub = L.type === 'source' ? (cfg ? (st === 'error' ? 'erro na fonte' : sources.isFrozen(cfg.id) ? 'congelada' : cfg.name) : 'sem fonte') : LAYER_TYPES[L.type].label;
      const it = h('div', { class: 'item' + (store.selected === L.id ? ' sel' : '') + (L.visible ? '' : ' off'), draggable: true, dataset: { id: L.id } },
        h('span', { class: 'ic' }, icon(ic)),
        h('span', { class: 'nm' }, L.name, h('span', { class: 'sub' }, sub)),
        h('span', { class: 'act' },
          h('button', { title: L.visible ? 'Ocultar' : 'Mostrar', onclick: e => { e.stopPropagation(); store.pushHistory(); L.visible = !L.visible; if (!L.visible) resetShown(L.id); store.commit('layers'); } }, icon(L.visible ? 'eye' : 'eye-off')),
          h('button', { title: L.locked ? 'Destravar' : 'Travar', onclick: e => { e.stopPropagation(); L.locked = !L.locked; store.commit('layers'); } }, icon(L.locked ? 'lock' : 'lock-open')),
          h('button', { title: 'Excluir', onclick: e => { e.stopPropagation(); this.removeLayer(L); } }, icon('trash-2'))));
      it.onclick = () => store.select(L.id);
      it.oncontextmenu = e => { e.preventDefault(); store.select(L.id); this.layerMenu(L, e.clientX, e.clientY); };
      it.ondragstart = e => { e.dataTransfer.setData('text/layer', L.id); };
      it.ondragover = e => { e.preventDefault(); it.classList.add('drag-over'); };
      it.ondragleave = () => it.classList.remove('drag-over');
      it.ondrop = e => {
        e.preventDefault(); it.classList.remove('drag-over');
        const id = e.dataTransfer.getData('text/layer'); if (!id || id === L.id) return;
        store.pushHistory();
        const arr = sc.layers, from = arr.findIndex(x => x.id === id), [m] = arr.splice(from, 1);
        arr.splice(arr.indexOf(L) + 1, 0, m); store.commit('layers');
      };
      box.append(it);
    });
  },
  layerMenu(L, x, y) {
    menu(x, y, [
      { icon: 'bring-to-front', label: 'Trazer para a frente', onClick: () => this.moveLayer(L, 99) },
      { icon: 'arrow-up', label: 'Subir uma posição', onClick: () => this.moveLayer(L, 1) },
      { icon: 'arrow-down', label: 'Descer uma posição', onClick: () => this.moveLayer(L, -1) },
      { icon: 'send-to-back', label: 'Enviar para trás', onClick: () => this.moveLayer(L, -99) },
      '-',
      { icon: 'maximize', label: 'Tela cheia', onClick: () => { store.pushHistory(); Object.assign(L, { x: 0, y: 0, w: 1, h: 1, rot: 0 }); store.commit('layers'); } },
      { icon: 'copy', label: 'Duplicar', onClick: () => this.duplicateLayer(L) },
      { icon: 'clipboard-copy', label: 'Copiar para outra cena…', onClick: () => this.copyToScene(L) },
      { icon: L.locked ? 'lock-open' : 'lock', label: L.locked ? 'Destravar' : 'Travar', onClick: () => { L.locked = !L.locked; store.commit('layers'); } },
      L.type === 'source' && L.sourceId ? { icon: 'snowflake', label: sources.isFrozen(L.sourceId) ? 'Voltar ao vivo' : 'Congelar esta fonte', onClick: () => this.freezeLayer(L) } : null,
      '-',
      { icon: 'trash-2', label: 'Excluir', onClick: () => this.removeLayer(L) }
    ].filter(Boolean));
  },
  moveLayer(L, d) {
    store.pushHistory();
    const arr = store.scene().layers, i = arr.indexOf(L); if (i < 0) return;
    arr.splice(i, 1); arr.splice(Math.max(0, Math.min(arr.length, i + d)), 0, L);
    store.commit('layers');
  },
  removeLayer(L) {
    store.pushHistory();
    const sc = store.scene(); sc.layers = sc.layers.filter(x => x !== L); forgetLayer(L.id);
    if (store.selected === L.id) store.select(null);
    store.commit('layers');
  },
  duplicateLayer(L) { editor.duplicate(L); },
  async copyToScene(L) {
    const others = store.p.scenes.map((s, i) => [s, i]).filter(([s]) => s !== store.scene());
    if (!others.length) { toast('Crie outra cena primeiro'); return; }
    const r = $('#layerList').getBoundingClientRect();
    menu(r.right, r.top + 40, others.map(([s, i]) => ({ label: `${i + 1}. ${s.name}`, onClick: () => { const c = clone(L); c.id = uid('ly'); s.layers.push(c); store.commit('layers'); toast('Copiada para ' + s.name); } })));
  },
  addLayer(L, select = true) {
    store.pushHistory();
    store.scene().layers.push(L);
    if (select) store.select(L.id);
    store.commit('layers');
    return L;
  },
  addSourceLayer(id) {
    const c = sources.cfg(id); if (!c) return;
    const sc = store.scene(), hasVideo = sc.layers.some(l => l.type === 'source' && l.visible);
    const pip = hasVideo ? { x: .69, y: .65, w: .28, h: .28, shape: 'round', border: { on: true, width: 4, color: '#ffffff' }, shadow: true } : {};
    // insere logo acima da última camada de vídeo (abaixo dos textos)
    const L = newLayer('source', { sourceId: id, name: c.name, mirror: c.type === 'camera', ...pip });
    store.pushHistory();
    const idx = sc.layers.reduce((a, l, i) => l.type === 'source' || l.type === 'shape' ? i + 1 : a, 0);
    sc.layers.splice(idx, 0, L); store.select(L.id); store.commit('layers');
    sources.ensure(id);
    return L;
  },
  addLayerMenu(anchor) {
    const srcItems = sources.list().map(s => ({ icon: SOURCE_TYPES[s.type].icon, label: s.name, onClick: () => this.addSourceLayer(s.id) }));
    const T = (type, o = {}) => () => this.addLayer(newLayer(type, o));
    menuAt(anchor, [
      { header: 'Vídeo' },
      ...srcItems,
      { icon: 'plus', label: 'Nova fonte (câmera, tela, YouTube…)', onClick: () => this.addSource(id => this.addSourceLayer(id)) },
      '-', { header: 'Gráficos e textos' },
      { icon: 'tag', label: 'Tarja de nome (lower third)', onClick: T('lower') },
      { icon: 'type', label: 'Texto', onClick: T('text') },
      { icon: 'newspaper', label: 'Letreiro rolante', onClick: T('ticker') },
      { icon: 'clock', label: 'Relógio', onClick: T('clock') },
      { icon: 'timer', label: 'Contagem regressiva', onClick: T('clock', { mode: 'countdown', prefix: 'Começa em', x: .35, y: .42, w: .3, h: .12, style: 'box', name: 'Contagem regressiva' }) },
      { icon: 'circle-dot', label: 'Selo AO VIVO', onClick: T('badge') },
      '-', { header: 'Imagens' },
      { icon: 'image', label: 'Imagem / logo…', onClick: () => this.addImageLayer() },
      { icon: 'film', label: 'GIF animado…', onClick: () => this.addSource(id => this.addSourceLayer(id), 'gif') },
      { icon: 'sticker', label: 'Emoji / adesivo', onClick: T('sticker') },
      { icon: 'shapes', label: 'Forma / faixa colorida', onClick: T('shape', { x: .1, y: .1, w: .3, h: .2 }) },
      { icon: 'cloud-fog', label: 'Área desfocada (privacidade)', onClick: T('blur') }
    ]);
  },
  addImageLayer() {
    const inp = h('input', { type: 'file', accept: 'image/*' });
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      if (f.type === 'image/gif') { const id = sources.add({ type: 'gif', name: f.name, assetId: store.addAsset(await fileToDataURL(f), f.name) }); this.addSourceLayer(id); return; }
      const data = await fileToDataURL(f); const img = new Image(); img.src = data; await img.decode().catch(() => {});
      const ar = img.naturalWidth / img.naturalHeight || 1, w = .18, hh = w * comp.W / comp.H / ar;
      this.addLayer(newLayer('image', { assetId: store.addAsset(data, f.name), name: f.name, w, h: hh }));
    };
    inp.click();
  },
  async dropFiles(files, p) {
    for (const f of files) {
      const path = window.cammix.pathForFile(f);
      if (f.type === 'image/gif') { const id = sources.add({ type: 'gif', name: f.name, assetId: store.addAsset(await fileToDataURL(f), f.name) }); this.addSourceLayer(id); }
      else if (f.type.startsWith('image/')) {
        const data = await fileToDataURL(f); const img = new Image(); img.src = data; await img.decode().catch(() => {});
        const ar = img.naturalWidth / img.naturalHeight || 1, w = .3, hh = w * comp.W / comp.H / ar;
        this.addLayer(newLayer('image', { assetId: store.addAsset(data, f.name), name: f.name, w, h: hh, x: Math.max(0, p.u - w / 2), y: Math.max(0, p.v - hh / 2) }));
      } else if (f.type.startsWith('video/') && path) {
        const id = sources.add({ type: 'video', name: f.name, path, loop: true, volume: 1, monitor: true }); this.addSourceLayer(id);
      } else toast('Tipo de arquivo não suportado: ' + f.name, 'err');
    }
  },
  addSource(cb, type) { modals.addSource(id => { if (cb) cb(id); else if (!store.scene().layers.some(l => l.sourceId === id)) this.addSourceLayer(id); }, type); },

  /* ---------------- fontes ---------------- */
  renderSources() {
    const box = $('#sourceList'); box.innerHTML = '';
    const list = sources.list();
    if (!list.length) { box.append(h('div', { class: 'empty' }, 'Nenhuma fonte ainda.')); return; }
    for (const s of list) {
      const st = sources.status(s.id);
      const used = store.p.scenes.reduce((n, sc) => n + sc.layers.filter(l => l.sourceId === s.id).length, 0);
      const badge = st === 'live' ? h('span', { class: 'badge ok' }, 'ativa') : st === 'error' ? h('span', { class: 'badge red', title: sources.error(s.id) }, 'erro') : st === 'opening' ? h('span', { class: 'badge' }, '…') : h('span', { class: 'badge' }, 'parada');
      const it = h('div', { class: 'item' },
        h('span', { class: 'ic' }, icon(SOURCE_TYPES[s.type].icon)),
        h('span', { class: 'nm' }, s.name, h('span', { class: 'sub' }, `${SOURCE_TYPES[s.type].label} · em ${used} camada(s)${sources.isFrozen(s.id) ? ' · congelada' : ''}${s.motion && s.motion.on ? ' · detecta movimento' : ''}`)),
        badge,
        h('span', { class: 'act' },
          h('button', { title: 'Colocar na cena atual', onclick: e => { e.stopPropagation(); this.addSourceLayer(s.id); } }, icon('plus')),
          h('button', { title: 'Renomear', onclick: async e => { e.stopPropagation(); const n = await promptBox('Nome da fonte', s.name); if (n) { sources.update(s.id, { name: n }, false); } } }, icon('pencil')),
          h('button', { title: 'Excluir', onclick: async e => { e.stopPropagation(); if (await confirmBox(`Excluir a fonte “${s.name}”? Ela sai de todas as cenas.`, 'Excluir')) sources.remove(s.id); } }, icon('trash-2'))));
      it.onclick = () => { const L = store.scene().layers.find(l => l.sourceId === s.id); if (L) { store.select(L.id); $$('#left .tabs button')[0].click(); } else this.addSourceLayer(s.id); };
      it.title = st === 'error' ? sources.error(s.id) : '';
      box.append(it);
    }
  },

  /* ---------------- mixer ---------------- */
  async renderMixer() {
    const box = $('#mixer'); box.innerHTML = '';
    const A = store.p.audio;
    const mics = await audio.listMics();
    const micSel = h('select', { onchange: e => { A.mic = e.target.value; store.commit(); audio.setMic(A.mic); } },
      h('option', { value: '' }, 'Padrão do Windows'), mics.filter(m => m.deviceId !== 'default' && m.deviceId !== 'communications').map(m => h('option', { value: m.deviceId }, m.label || 'Microfone')), h('option', { value: 'none' }, '— Nenhum —'));
    micSel.value = A.mic || '';
    const rng = (val, min, max, step, fn) => { const r = h('input', { type: 'range', min, max, step, value: val }); r.oninput = () => fn(+r.value); return r; };
    const chk = (label, val, fn) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: val, onchange: e => fn(e.target.checked) }), label);
    const meter = id => h('div', { class: 'meter', style: { width: '100%' } }, h('i', { dataset: { meter: id } }));
    box.append(
      h('details', { class: 'sec', open: true }, h('summary', null, icon('mic'), ' Microfone'), h('div', { class: 'form' },
        micSel, meter('mic'),
        h('label', { class: 'f' }, 'Volume', rng(A.micGain, 0, 3, .01, v => { A.micGain = v; audio.applyMic(); store.commit(); }), h('span', { class: 'v' }, '')),
        chk('Silenciar', A.micMute, v => { A.micMute = v; audio.applyMic(); store.commit('audio'); }),
        chk('Ouvir meu microfone (retorno)', A.micMonitor, v => { A.micMonitor = v; audio.applyMic(); store.commit(); }),
        chk('Redução de ruído', A.ns, v => { A.ns = v; store.commit(); audio.setMic(A.mic); }),
        chk('Cancelamento de eco', A.ec, v => { A.ec = v; store.commit(); audio.setMic(A.mic); }),
        chk('Ganho automático', A.agc, v => { A.agc = v; store.commit(); audio.setMic(A.mic); }))),
      h('details', { class: 'sec', open: true }, h('summary', null, icon('volume-2'), ' Som do computador'), h('div', { class: 'form' },
        chk('Incluir o som do computador (YouTube, música, chamadas…)', A.sys, v => { A.sys = v; store.commit(); audio.setSystem(v); }),
        meter('sys'),
        h('label', { class: 'f' }, 'Volume', rng(A.sysGain, 0, 2, .01, v => { A.sysGain = v; audio.applyMic(); store.commit(); }), h('span')),
        h('p', { class: 'hint' }, 'Use fones de ouvido para evitar eco quando o som do computador estiver ligado.'))),
      h('details', { class: 'sec', open: true }, h('summary', null, icon('clapperboard'), ' Vídeos e celulares'), h('div', { class: 'form' },
        ...sources.list().filter(s => AUDIO_TYPES.has(s.type)).map(s => h('div', { style: { display: 'grid', gap: '4px' } },
          h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, icon(SOURCE_TYPES[s.type].icon), h('span', { style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, s.name),
            h('button', { class: 'btn sm icon' + (s.muted ? ' on' : ''), title: 'Silenciar', onclick: () => { s.muted = !s.muted; audio.setChannel(s.id, { volume: s.volume ?? 1, muted: s.muted }); store.commit('audio'); } }, icon(s.muted ? 'volume-x' : 'volume-2'))),
          meter('ch:' + s.id),
          rng(s.volume ?? 1, 0, 1.5, .01, v => { s.volume = v; audio.setChannel(s.id, { volume: v, muted: s.muted }); store.commit(); }))),
        sources.list().some(s => AUDIO_TYPES.has(s.type)) ? null : h('p', { class: 'hint' }, 'Vídeos, playlists e celulares com áudio aparecem aqui.'))),
      h('details', { class: 'sec', open: true }, h('summary', null, icon('audio-lines'), ' Troca de voz e efeitos sonoros'), h('div', { class: 'form' },
        h('button', { class: 'btn', onclick: () => voiceUI.open() }, icon('audio-lines'), ' Abrir painel de voz'),
        h('p', { class: 'hint' }, 'Para usar a voz alterada no Meet, Zoom ou Discord, ative o microfone virtual no painel de voz.'))),
      h('p', { class: 'hint', style: { padding: '0 14px 14px' } }, 'Tudo o que está aqui vai junto na gravação e na transmissão ao vivo. A câmera virtual leva só a imagem; o som vai para os apps de reunião pelo microfone virtual (painel de voz).')
    );
  },
  meters() {
    const L = audio.levels();
    const set = (k, v) => { const el = document.querySelector(`[data-meter="${k}"]`); if (el) el.style.width = Math.round(v * 100) + '%'; };
    $('#micMeter').style.width = Math.round(L.mic * 100) + '%';
    set('mic', L.mic); set('sys', L.sys); set('voice', L.voice);
    for (const [id, v] of Object.entries(L.chans)) set('ch:' + id, v);
  },

  /* ---------------- cenas ---------------- */
  renderScenes() {
    const box = $('#scenes'); box.innerHTML = '';
    store.p.scenes.forEach((s, i) => {
      const cv = h('canvas', { width: 320, height: 180, dataset: { thumb: s.id } });
      const card = h('div', { class: 'scene' + (i === store.p.current ? ' cur' : ''), title: `Cena ${i + 1} — clique para entrar (atalho ${i < 9 ? i + 1 : ''})` }, cv,
        h('div', { class: 'nm' }, h('b', null, i + 1), h('span', null, s.name)));
      card.onclick = () => comp.go(i);
      card.ondblclick = async () => { const n = await promptBox('Nome da cena', s.name); if (n) { s.name = n; store.commit('scenes'); } };
      card.oncontextmenu = e => { e.preventDefault(); this.sceneMenu(i, e.clientX, e.clientY); };
      box.append(card);
    });
    const add = h('div', { class: 'scene add', title: 'Nova cena' }, icon('plus'));
    add.onclick = e => menuAt(e.currentTarget, [
      { icon: 'square-dashed', label: 'Cena vazia', onClick: () => this.newScene(false) },
      { icon: 'copy', label: 'Copiar a cena atual', onClick: () => this.newScene(true) }
    ]);
    box.append(add);
    this.paintThumbs();
  },
  paintThumbs() {
    for (const cv of $$('#scenes canvas[data-thumb]')) { const t = comp.thumbs.get(cv.dataset.thumb); if (t) cv.getContext('2d').drawImage(t, 0, 0); }
  },
  newScene(copy) {
    store.pushHistory();
    let s;
    if (copy) { s = clone(store.scene()); s.id = uid('sc'); s.layers.forEach(l => { l.id = uid('ly'); }); s.name = store.scene().name + ' (cópia)'; }
    else {
      s = newScene('Cena ' + (store.p.scenes.length + 1));
      const cam = sources.list().find(x => x.type === 'camera');
      if (cam) s.layers.push(newLayer('source', { sourceId: cam.id, name: cam.name, mirror: true }));
    }
    store.p.scenes.push(s); store.commit('scenes');
    comp.go(store.p.scenes.length - 1, true);
  },
  sceneMenu(i, x, y) {
    const s = store.p.scenes[i];
    menu(x, y, [
      { icon: 'play', label: 'Ir para esta cena', onClick: () => comp.go(i) },
      { icon: 'pencil', label: 'Renomear', onClick: async () => { const n = await promptBox('Nome da cena', s.name); if (n) { s.name = n; store.commit('scenes'); } } },
      { icon: 'copy', label: 'Duplicar', onClick: () => { store.pushHistory(); const c = clone(s); c.id = uid('sc'); c.name += ' (cópia)'; c.layers.forEach(l => { l.id = uid('ly'); }); store.p.scenes.splice(i + 1, 0, c); if (store.p.current > i) store.p.current++; store.commit('scenes'); } },
      { icon: 'arrow-left', label: 'Mover para a esquerda', disabled: i === 0, onClick: () => this.moveScene(i, -1) },
      { icon: 'arrow-right', label: 'Mover para a direita', disabled: i === store.p.scenes.length - 1, onClick: () => this.moveScene(i, 1) },
      '-',
      { icon: 'trash-2', label: 'Excluir', disabled: store.p.scenes.length < 2, onClick: async () => {
        if (!await confirmBox(`Excluir a cena “${s.name}”?`, 'Excluir')) return;
        store.pushHistory(); store.p.scenes.splice(i, 1);
        if (store.p.current >= i && store.p.current > 0) store.p.current--;
        comp.trans = null; store.select(null); store.commit('scenes'); store.emit('scene', store.p.current);
      } }
    ]);
  },
  moveScene(i, d) {
    const arr = store.p.scenes, j = i + d; if (j < 0 || j >= arr.length) return;
    store.pushHistory(); [arr[i], arr[j]] = [arr[j], arr[i]];
    if (store.p.current === i) store.p.current = j; else if (store.p.current === j) store.p.current = i;
    store.commit('scenes');
  },

  /* ---------------- estado (topo e botões) ---------------- */
  updateState() {
    const rt = store.rt, p = store.p;
    const pill = (id, cls, text) => { const el = $(id); el.className = 'pill ' + cls; el.lastChild.textContent = text; };
    pill('#pLive', rt.live ? 'live' : '', rt.live ? 'AO VIVO ' + fmtTime((Date.now() - rt.liveStart) / 1000) : 'OFFLINE');
    $('#pLive').title = rt.live ? rt.liveStats : 'Clique para configurar a transmissão';
    pill('#pRec', rt.recording ? 'rec' : '', rt.recording ? 'REC ' + fmtTime((Date.now() - rt.recStart) / 1000) : 'REC');
    const vc = !p.vcam.on ? ['', 'Câmera virtual desligada'] : rt.vcamError ? ['wait', 'Câmera virtual: erro'] : !rt.vcamInstalled ? ['wait', 'Instalar câmera virtual'] : rt.vcamConnected ? ['on', 'Câmera virtual em uso'] : rt.vcamReady ? ['on', 'Câmera virtual pronta'] : ['wait', 'Câmera virtual…'];
    pill('#pVcam', vc[0], vc[1]);
    $('#pNdi').classList.toggle('hidden', !rt.ndiOn); if (rt.ndiOn) pill('#pNdi', 'on', 'NDI: ' + p.ndi.name);
    $('#pPhone').classList.toggle('hidden', !p.remote.on); if (p.remote.on) pill('#pPhone', rt.phones ? 'on' : 'wait', rt.phones ? `Celular: ${rt.phones} conectado(s)` : 'Celular: aguardando');
    const fz = sources.anyFrozen(); $('#pFrozen').classList.toggle('hidden', !fz);
    $('#bRec').className = 'btn' + (rt.recording ? ' red' : ''); setBtn($('#bRec'), rt.recording ? 'square' : 'circle-dot', rt.recording ? 'Parar' : 'Gravar', $('#recTime'));
    $('#recTime').textContent = rt.recording ? fmtTime((Date.now() - rt.recStart) / 1000) : '';
    $('#bLive').className = 'btn' + (rt.live ? ' red' : ''); setBtn($('#bLive'), rt.live ? 'square' : 'radio', rt.live ? 'Encerrar' : 'Transmitir', $('#liveTime'));
    $('#liveTime').textContent = rt.live ? fmtTime((Date.now() - rt.liveStart) / 1000) : '';
    $('#bVcam').className = 'btn' + (p.vcam.on ? ' on' : '');
    $('#bFreeze').className = 'btn' + (fz ? ' ice' : ''); setBtn($('#bFreeze'), fz ? 'play' : 'snowflake', fz ? 'Voltar ao vivo' : 'Congelar');
    setBtn($('#bMic'), p.audio.micMute ? 'mic-off' : 'mic', ''); $('#bMic').className = 'btn icon' + (p.audio.micMute ? ' red' : '');
    store.emit('overlaySync');
  },
  tick() { if (store.rt.live || store.rt.recording) this.updateState(); },

  /* ---------------- congelar ---------------- */
  freezeLayer(L) {
    if (!L.sourceId) return;
    if (sources.isFrozen(L.sourceId)) sources.unfreeze(L.sourceId);
    else if (!sources.freeze(L.sourceId)) toast('A fonte ainda não tem imagem', 'err');
    this.updateState();
  },
  async freezeWithFile() {
    const id = (await import('./commands.js')).freezeTarget(); if (!id) { toast('Nenhuma fonte de vídeo na cena', 'err'); return; }
    const inp = h('input', { type: 'file', accept: 'image/*' });
    inp.onchange = async () => { const f = inp.files[0]; if (!f) return; const d = await fileToDataURL(f); const img = new Image(); img.src = d; await img.decode(); sources.freezeWith(id, img); store.p.lastFreeze = d; store.save(); toast('Imagem colocada no lugar de ' + sources.cfg(id).name); };
    inp.click();
  },
  async freezeWithLast() {
    const id = (await import('./commands.js')).freezeTarget(); if (!id || !store.p.lastFreeze) return;
    const img = new Image(); img.src = store.p.lastFreeze; await img.decode(); sources.freezeWith(id, img);
  },

  /* ---------------- diversos usados pelo painel de propriedades ---------------- */
  pickKeyColor(L) {
    const prev = L.fx.bg.mode; L.fx.bg.mode = 'off';
    toast(I('pipette', 'Clique na tela verde/azul na pré-visualização'), '', 4000);
    const ov = $('#ov');
    const once = e => {
      e.stopPropagation(); e.preventDefault();
      const r = ov.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * comp.W), y = Math.floor((e.clientY - r.top) / r.height * comp.H);
      const d = comp.ctx.getImageData(x, y, 1, 1).data;
      L.fx.bg.key = '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('');
      L.fx.bg.mode = prev === 'off' ? 'chroma' : prev; store.commit('layers');
      toast('Cor-chave: ' + L.fx.bg.key, 'ok');
    };
    ov.addEventListener('pointerdown', once, { capture: true, once: true });
  },
  replayLower(L) { resetShown(L.id); },
  editPlaylist(id) { modals.playlist(id); },
  cameraSettings(id) { modals.cameraSettings(id); },
  pickScreen(cb) { modals.pickScreen(cb); },
  openPhone() { modals.phone(); },

  /* ---------------- projeto ---------------- */
  async exportProject() {
    const f = await window.cammix.exportProject(JSON.stringify(store.p, null, 1));
    if (f) toast('Projeto exportado: ' + f, 'ok');
  },
  async importProject() {
    const txt = await window.cammix.importProject(); if (!txt) return;
    let p; try { p = JSON.parse(txt); } catch { toast('Arquivo inválido', 'err'); return; }
    if (!p.scenes || !p.sources) { toast('Este arquivo não é um projeto do CamMix', 'err'); return; }
    if (!await confirmBox('Substituir o projeto atual pelo importado? (Exporte o atual antes, se quiser guardá-lo.)', 'Importar')) return;
    for (const s of sources.list()) sources.close(s.id);
    store.replaceProject(p); await store.saveNow(); location.reload();
  },
  async newProject() {
    if (!await confirmBox('Apagar todas as cenas, fontes e configurações e começar do zero?', 'Começar do zero')) return;
    for (const s of sources.list()) sources.close(s.id);
    const { defaultProject } = await import('./store.js');
    store.replaceProject(defaultProject()); await store.saveNow(); location.reload();
  }
};
