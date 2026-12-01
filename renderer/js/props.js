// Painel de propriedades da camada selecionada (ou da cena)
import { store } from './store.js';
import { sources, SOURCE_TYPES, CAM_RES, youtubeId, youtubeStart } from './sources.js';
import { LAYER_TYPES, LOWER_TEMPLATES, FONTS, newLayer, clearImageCache } from './layers.js';
import { PRESETS, DEF_FILTER, FACE_FX, aiStatus } from './fx.js';
import { comp } from './compositor.js';
import { audio } from './audio.js';
import { motion } from './motion.js';
import { $, h, form, section, toast, fileToDataURL, confirmBox, clamp, fmtTime } from './util.js';
import { icon, I } from './icons.js';

let lastPush = 0, root = null, tSec = null, ui = null;
const pct = v => Math.round(v * 1000) / 10 + '%';
function changed(ev = 'change') {
  if (Date.now() - lastPush > 1200) store.pushHistory();
  lastPush = Date.now();
  store.commit(ev);
}

export const props = {
  init(uiRef) {
    ui = uiRef; root = $('#props');
    store.on('select', () => this.render());
    store.on('layers', () => this.render());
    store.on('scene', () => this.render());
    store.on('sources', () => this.render());
    store.on('layerEdit', L => { if (L && L.id === store.selected) this.refreshTransform(); });
    store.on('aiReady', () => this.render());
    this.render();
  },

  render() {
    const open = new Set([...root.querySelectorAll('details.sec')].filter(d => d.open).map(d => d.dataset.k));
    const scroll = root.parentElement.scrollTop;
    root.innerHTML = '';
    const L = store.layer();
    if (!L || !store.scene().layers.includes(L)) root.append(this.sceneProps());
    else root.append(this.layerHeader(L), ...this.layerSections(L));
    // mantém abertas as seções que o usuário abriu
    if (open.size) root.querySelectorAll('details.sec').forEach(d => { if (open.has(d.dataset.k)) d.open = true; });
    root.parentElement.scrollTop = scroll;
  },
  refreshTransform() {
    const L = store.layer(); if (!L || !tSec) return;
    const f = this.transformForm(L); tSec.replaceWith(f); tSec = f;
  },
  sec(k, title, content, open = false) { const s = section(title, content, open); s.dataset.k = k; return s; },

  /* ---------- cena ---------- */
  sceneProps() {
    const sc = store.scene();
    return h('div', null,
      h('div', { class: 'nolayer' }, h('div', { class: 'big' }, icon('mouse-pointer-2')), h('p', null, 'Clique numa camada na tela ou na lista à esquerda para editar.'), h('p', { class: 'hint' }, 'Arraste para mover · cantos para redimensionar · bolinha de cima para girar · Shift muda a proporção · Alt redimensiona pelo centro · duplo clique edita o texto ou maximiza.')),
      this.sec('scene', 'Cena', form(sc, [
        { type: 'text', key: 'name', label: 'Nome', live: false },
        { type: 'color', key: 'bg', label: 'Fundo' }
      ], k => changed(k === 'name' ? 'scenes' : 'change')), true),
      this.sec('editor', 'Editor', form(store.p.ui, [
        { type: 'check', key: 'snap', label: 'Guias magnéticas (grudar nas bordas e no centro)' },
        { type: 'check', key: 'guides', label: 'Mostrar linhas-guia ao arrastar' },
        { type: 'check', key: 'freezeCountdown', label: 'Contagem de 3 s antes de congelar' }
      ], () => store.commit()), true)
    );
  },

  /* ---------- cabeçalho ---------- */
  layerHeader(L) {
    const name = h('input', { type: 'text', value: L.name, style: { fontWeight: 600 }, onchange: e => { store.pushHistory(); L.name = e.target.value; store.commit('layers'); } });
    const ic = L.type === 'source' && L.sourceId && sources.cfg(L.sourceId) ? SOURCE_TYPES[sources.cfg(L.sourceId).type].icon : LAYER_TYPES[L.type].icon;
    return h('div', { style: { padding: '12px 14px', borderBottom: '1px solid var(--line)', display: 'grid', gap: '8px' } },
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, icon(ic), name),
      h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
        h('button', { class: 'btn sm' + (L.visible ? '' : ' on'), onclick: () => { store.pushHistory(); L.visible = !L.visible; store.commit('layers'); } }, L.visible ? I('eye', 'Visível') : I('eye-off', 'Oculta')),
        h('button', { class: 'btn sm' + (L.locked ? ' on' : ''), onclick: () => { L.locked = !L.locked; store.commit('layers'); } }, L.locked ? I('lock', 'Travada') : I('lock-open', 'Livre')),
        h('button', { class: 'btn sm', onclick: () => ui.duplicateLayer(L) }, I('copy', 'Duplicar')),
        h('button', { class: 'btn sm', onclick: () => ui.removeLayer(L) }, I('trash-2', 'Excluir')))
    );
  },

  transformForm(L) {
    const f = form(L, [
      { type: 'row', fields: [{ type: 'button', label: I('maximize', 'Tela cheia'), onClick: () => { store.pushHistory(); Object.assign(L, { x: 0, y: 0, w: 1, h: 1, rot: 0 }); changed('layers'); } }, { type: 'button', label: I('crosshair', 'Centralizar'), onClick: () => { store.pushHistory(); L.x = (1 - L.w) / 2; L.y = (1 - L.h) / 2; changed('layers'); } }] },
      { type: 'row', fields: [{ type: 'button', label: I('bring-to-front', 'Frente'), onClick: () => ui.moveLayer(L, 99) }, { type: 'button', label: I('send-to-back', 'Trás'), onClick: () => ui.moveLayer(L, -99) }] },
      { type: 'range', key: 'x', label: 'Posição X', min: -.5, max: 1.5, step: .001, fmt: pct },
      { type: 'range', key: 'y', label: 'Posição Y', min: -.5, max: 1.5, step: .001, fmt: pct },
      { type: 'range', key: 'w', label: 'Largura', min: .01, max: 2, step: .001, fmt: pct },
      { type: 'range', key: 'h', label: 'Altura', min: .01, max: 2, step: .001, fmt: pct },
      { type: 'range', key: 'rot', label: 'Rotação', min: -180, max: 180, step: 1, unit: '°', def: 0 },
      { type: 'range', key: 'opacity', label: 'Opacidade', min: 0, max: 1, step: .01, fmt: v => Math.round(v * 100) + '%', def: 1 }
    ], () => changed());
    return f;
  },
  appearance(L) {
    return this.sec('look', 'Aparência', form(L, [
      L.type !== 'shape' && { type: 'select', key: 'shape', label: 'Formato', options: [['rect', 'Retângulo'], ['round', 'Cantos arredondados'], ['circle', 'Círculo / elipse']] },
      { type: 'range', key: 'radius', label: 'Arredondar', min: 0, max: .2, step: .005, fmt: v => Math.round(v * 500) + '%', show: o => o.shape === 'round' },
      { type: 'check', key: 'border.on', label: 'Borda' },
      { type: 'range', key: 'border.width', label: 'Espessura', min: 1, max: 30, unit: 'px', show: o => o.border.on },
      { type: 'color', key: 'border.color', label: 'Cor da borda', show: o => o.border.on },
      { type: 'check', key: 'shadow', label: 'Sombra' }
    ], () => changed()));
  },

  layerSections(L) {
    tSec = this.transformForm(L);
    const out = [];
    if (L.type === 'source') out.push(...this.sourceSections(L));
    if (L.type === 'text') out.push(this.sec('content', 'Texto', form(L, [
      { type: 'textarea', key: 'text', rows: 3 },
      { type: 'select', key: 'font', label: 'Fonte', options: FONTS.map(f => [f, f]) },
      { type: 'range', key: 'size', label: 'Tamanho', min: .015, max: .3, step: .001, fmt: v => Math.round(v * 1000) / 10 },
      { type: 'color', key: 'color', label: 'Cor' },
      { type: 'row', fields: [{ type: 'check', key: 'bold', label: 'Negrito' }, { type: 'check', key: 'italic', label: 'Itálico' }, { type: 'check', key: 'tshadow', label: 'Sombra' }] },
      { type: 'chips', key: 'align', options: [['left', '⟸ Esquerda'], ['center', '≡ Centro'], ['right', 'Direita ⟹']] },
      { type: 'color', key: 'bg', label: 'Fundo' }, { type: 'range', key: 'bgA', label: 'Opac. fundo', min: 0, max: 1, step: .01, fmt: v => Math.round(v * 100) + '%' },
      { type: 'range', key: 'outline', label: 'Contorno', min: 0, max: 10, step: .5 }, { type: 'color', key: 'outlineColor', label: 'Cor contorno', show: o => o.outline > 0 }
    ], () => changed()), true));
    if (L.type === 'lower') out.push(this.sec('content', 'Tarja de nome', form(L, [
      { type: 'text', key: 'title', label: 'Nome' }, { type: 'text', key: 'sub', label: 'Subtítulo' },
      { type: 'heading', label: 'Modelo' }, { type: 'chips', key: 'template', options: LOWER_TEMPLATES },
      { type: 'color', key: 'accent', label: 'Cor de destaque' }, { type: 'color', key: 'bg', label: 'Fundo' }, { type: 'color', key: 'color', label: 'Texto' },
      { type: 'check', key: 'anim', label: 'Animação de entrada' },
      { type: 'button', label: I('play', 'Repetir animação'), onClick: () => ui.replayLower(L) }
    ], () => changed()), true));
    if (L.type === 'ticker') out.push(this.sec('content', 'Letreiro', form(L, [
      { type: 'textarea', key: 'text', rows: 2 }, { type: 'text', key: 'label', label: 'Etiqueta' },
      { type: 'range', key: 'speed', label: 'Velocidade', min: .5, max: 10, step: .5 },
      { type: 'color', key: 'bg', label: 'Fundo' }, { type: 'color', key: 'color', label: 'Texto' }, { type: 'color', key: 'accent', label: 'Destaque' }
    ], () => changed()), true));
    if (L.type === 'clock') out.push(this.sec('content', 'Relógio / cronômetro', this.clockForm(L), true));
    if (L.type === 'badge') out.push(this.sec('content', 'Selo', form(L, [
      { type: 'text', key: 'text', label: 'Texto' }, { type: 'color', key: 'color', label: 'Cor' }, { type: 'check', key: 'blink', label: 'Ponto piscando' }
    ], () => changed()), true));
    if (L.type === 'image') out.push(this.sec('content', 'Imagem', form(L, [
      { type: 'button', label: I('image', 'Trocar imagem…'), onClick: () => this.pickImage(L) },
      { type: 'select', key: 'fit', label: 'Encaixe', options: [['contain', 'Inteira'], ['cover', 'Preencher'], ['stretch', 'Esticar']] }
    ], () => changed()), true), this.appearance(L));
    if (L.type === 'sticker') out.push(this.sec('content', 'Emoji / adesivo', h('div', { class: 'form' },
      h('div', { class: 'grid-fx' }, STICKERS.map(e => h('button', { class: L.emoji === e ? 'on' : '', onclick: () => { L.emoji = e; changed(); this.render(); } }, e))),
      form(L, [{ type: 'text', key: 'emoji', label: 'Outro' }, { type: 'select', key: 'anim', label: 'Animação', options: [['none', 'Parado'], ['bounce', 'Pulando'], ['pulse', 'Pulsando'], ['wobble', 'Balançando'], ['spin', 'Girando']] }], () => changed())
    ), true));
    if (L.type === 'blur') out.push(this.sec('content', 'Área desfocada', form(L, [
      { type: 'chips', key: 'mode', options: [['blur', 'Desfocar'], ['pixelate', 'Pixelizar']] },
      { type: 'range', key: 'amount', label: 'Intensidade', min: 2, max: 60 },
      { type: 'select', key: 'shape', label: 'Formato', options: [['rect', 'Retângulo'], ['round', 'Arredondado'], ['circle', 'Elipse']] },
      { type: 'hint', text: 'Esconde o que estiver por baixo desta camada (placas, documentos, rostos).' }
    ], () => changed()), true));
    if (L.type === 'shape') out.push(this.sec('content', 'Forma', form(L, [
      { type: 'select', key: 'kind', label: 'Tipo', options: [['rect', 'Retângulo'], ['round', 'Arredondado'], ['circle', 'Elipse']] },
      { type: 'color', key: 'fill', label: 'Cor' }, { type: 'range', key: 'fillA', label: 'Opacidade', min: 0, max: 1, step: .01, fmt: v => Math.round(v * 100) + '%' },
      { type: 'check', key: 'gradient', label: 'Degradê' }, { type: 'color', key: 'fill2', label: 'Cor 2', show: o => o.gradient },
      { type: 'range', key: 'strokeW', label: 'Contorno', min: 0, max: 30 }, { type: 'color', key: 'stroke', label: 'Cor contorno', show: o => o.strokeW > 0 }
    ], () => changed()), true));
    out.push(this.sec('transform', 'Posição e tamanho', tSec, L.type !== 'source'));
    return out;
  },

  clockForm(L) {
    const timer = () => L.mode === 'countdown' || L.mode === 'stopwatch';
    return form(L, [
      { type: 'select', key: 'mode', label: 'Mostrar', options: [['time', 'Hora'], ['date', 'Data'], ['datetime', 'Data e hora'], ['countdown', 'Contagem regressiva'], ['stopwatch', 'Cronômetro']] },
      { type: 'check', key: 'seconds', label: 'Mostrar segundos', show: o => !timer() && o.mode !== 'date' },
      { type: 'number', key: 'minutes', label: 'Minutos', min: 1, max: 600, show: o => o.mode === 'countdown' },
      { type: 'text', key: 'prefix', label: 'Prefixo', placeholder: 'Começa em', show: timer },
      { type: 'row', show: timer, fields: [
        { type: 'button', label: I('play', 'Iniciar'), onClick: () => { if (L.paused) { L.started += Date.now() - L.paused; L.paused = 0; } else if (!L.started) L.started = Date.now(); changed(); } },
        { type: 'button', label: I('pause', 'Pausar'), onClick: () => { if (L.started && !L.paused) L.paused = Date.now(); changed(); } },
        { type: 'button', label: I('rotate-ccw', 'Zerar'), onClick: () => { L.started = 0; L.paused = 0; changed(); } }] },
      { type: 'chips', key: 'style', options: [['pill', 'Pílula'], ['box', 'Caixa'], ['plain', 'Só texto']] },
      { type: 'color', key: 'color', label: 'Texto' }, { type: 'color', key: 'bg', label: 'Fundo', show: o => o.style !== 'plain' },
      { type: 'range', key: 'bgA', label: 'Opac. fundo', min: 0, max: 1, step: .01, fmt: v => Math.round(v * 100) + '%', show: o => o.style !== 'plain' }
    ], () => changed());
  },

  async pickImage(L) {
    const inp = h('input', { type: 'file', accept: 'image/*' });
    inp.onchange = async () => { const f = inp.files[0]; if (!f) return; store.pushHistory(); L.assetId = store.addAsset(await fileToDataURL(f), f.name); clearImageCache(L.assetId); changed('layers'); };
    inp.click();
  },

  /* ---------- camada de vídeo ---------- */
  sourceSections(L) {
    const cfg = L.sourceId && sources.cfg(L.sourceId);
    const fx = L.fx;
    const srcOpts = () => [['', '— escolher —'], ...sources.list().map(s => [s.id, s.name])];
    const out = [];
    out.push(this.sec('src', 'Fonte', h('div', null,
      form(L, [
        { type: 'select', key: 'sourceId', label: 'Fonte', options: srcOpts },
        { type: 'row', fields: [{ type: 'button', label: I('plus', 'Nova fonte'), onClick: () => ui.addSource(id => { L.sourceId = id; changed('layers'); }) }, { type: 'button', label: I('snowflake', 'Congelar'), onClick: () => ui.freezeLayer(L) }] }
      ], k => { if (k === 'sourceId') { const c = sources.cfg(L.sourceId); if (c) { L.name = c.name; L.mirror = c.type === 'camera' || c.type === 'phone'; } changed('layers'); } }),
      cfg ? this.sourceControls(L, cfg) : null
    ), true));
    out.push(this.sec('frame', 'Enquadramento', form(L, [
      { type: 'chips', key: 'fit', options: [['cover', 'Preencher'], ['contain', 'Inteiro'], ['stretch', 'Esticar']] },
      { type: 'check', key: 'mirror', label: 'Espelhar (efeito espelho)' },
      { type: 'range', key: 'zoom', label: 'Zoom', min: 1, max: 5, step: .01, fmt: v => v.toFixed(2) + '×', def: 1 },
      { type: 'range', key: 'panX', label: 'Mover lados', min: -1, max: 1, step: .01, def: 0 },
      { type: 'range', key: 'panY', label: 'Mover altura', min: -1, max: 1, step: .01, def: 0 },
      { type: 'heading', label: 'Recortar bordas' },
      { type: 'range', key: 'crop.l', label: 'Esquerda', min: 0, max: .45, step: .005, fmt: pct, def: 0 },
      { type: 'range', key: 'crop.r', label: 'Direita', min: 0, max: .45, step: .005, fmt: pct, def: 0 },
      { type: 'range', key: 'crop.t', label: 'Topo', min: 0, max: .45, step: .005, fmt: pct, def: 0 },
      { type: 'range', key: 'crop.b', label: 'Base', min: 0, max: .45, step: .005, fmt: pct, def: 0 }
    ], () => changed())));
    out.push(this.appearance(L));
    // efeitos de cor
    const fxBox = h('div', { class: 'form' },
      h('div', { class: 'chips' }, Object.keys(PRESETS).map(n => h('button', { class: 'btn', onclick: () => { store.pushHistory(); fx.filter = { ...DEF_FILTER, ...PRESETS[n] }; changed(); this.render(); } }, n))),
      form(fx, [
        { type: 'range', key: 'filter.brightness', label: 'Brilho', min: 0, max: 200, unit: '%', def: 100 },
        { type: 'range', key: 'filter.contrast', label: 'Contraste', min: 0, max: 200, unit: '%', def: 100 },
        { type: 'range', key: 'filter.saturate', label: 'Saturação', min: 0, max: 300, unit: '%', def: 100 },
        { type: 'range', key: 'filter.warmth', label: 'Temperatura', min: -100, max: 100, def: 0 },
        { type: 'range', key: 'filter.hue', label: 'Matiz', min: -180, max: 180, unit: '°', def: 0 },
        { type: 'range', key: 'filter.smooth', label: 'Suavizar pele', min: 0, max: 100, def: 0 },
        { type: 'range', key: 'filter.grayscale', label: 'P&B', min: 0, max: 100, unit: '%', def: 0 },
        { type: 'range', key: 'filter.sepia', label: 'Sépia', min: 0, max: 100, unit: '%', def: 0 },
        { type: 'range', key: 'filter.invert', label: 'Negativo', min: 0, max: 100, unit: '%', def: 0 },
        { type: 'range', key: 'filter.blur', label: 'Desfoque', min: 0, max: 20, step: .5, unit: 'px', def: 0 },
        { type: 'range', key: 'pixelate', label: 'Pixelizar', min: 0, max: 60, def: 0, fmt: v => v < 2 ? 'não' : v },
        { type: 'range', key: 'vignette', label: 'Vinheta', min: 0, max: 100, unit: '%', def: 0 },
        { type: 'button', label: I('rotate-ccw', 'Restaurar cores'), onClick: () => { fx.filter = { ...DEF_FILTER }; fx.pixelate = 0; fx.vignette = 0; changed(); this.render(); } }
      ], () => changed()));
    out.push(this.sec('fx', 'Efeitos e cores', fxBox));
    // fundo virtual
    const ai = aiStatus(L);
    out.push(this.sec('bg', 'Fundo virtual', form(fx.bg, [
      { type: 'select', key: 'mode', label: 'Remover fundo', options: [['off', 'Não'], ['ai', 'Com IA (sem tela verde)'], ['chroma', 'Chroma key (tela verde/azul)']] },
      { type: 'hint', text: () => ai.segLoading ? I('loader', 'Carregando a IA de recorte…') : '', show: o => o.mode === 'ai' },
      { type: 'select', key: 'type', label: 'Colocar atrás', options: [['blur', 'Desfoque do fundo real'], ['color', 'Cor sólida'], ['image', 'Imagem'], ['source', 'Outra fonte (vídeo, tela…)'], ['transparent', 'Nada (transparente)']], show: o => o.mode !== 'off' },
      { type: 'range', key: 'blur', label: 'Desfoque', min: 4, max: 40, show: o => o.mode !== 'off' && o.type === 'blur' },
      { type: 'color', key: 'color', label: 'Cor', show: o => o.mode !== 'off' && (o.type === 'color' || o.type === 'image') },
      { type: 'button', label: I('image', 'Escolher imagem de fundo…'), show: o => o.mode !== 'off' && o.type === 'image', onClick: () => { const i = h('input', { type: 'file', accept: 'image/*' }); i.onchange = async () => { if (i.files[0]) { fx.bg.assetId = store.addAsset(await fileToDataURL(i.files[0]), i.files[0].name); changed(); } }; i.click(); } },
      { type: 'select', key: 'sourceId', label: 'Fonte', options: () => [['', '— escolher —'], ...sources.list().filter(s => s.id !== L.sourceId).map(s => [s.id, s.name])], show: o => o.mode !== 'off' && o.type === 'source' },
      { type: 'color', key: 'key', label: 'Cor-chave', show: o => o.mode === 'chroma' },
      { type: 'button', label: I('pipette', 'Conta-gotas: clique na tela verde'), show: o => o.mode === 'chroma', onClick: () => ui.pickKeyColor(L) },
      { type: 'range', key: 'tol', label: 'Tolerância', min: 10, max: 250, show: o => o.mode === 'chroma' },
      { type: 'range', key: 'soft', label: 'Suavidade', min: 0, max: 150, show: o => o.mode === 'chroma' },
      { type: 'check', key: 'despill', label: 'Remover reflexo verde nas bordas', show: o => o.mode === 'chroma' },
      { type: 'range', key: 'edge', label: 'Borda suave', min: 0, max: 4, step: .25, show: o => o.mode !== 'off' }
    ], () => changed())));
    // rosto
    out.push(this.sec('face', 'Máscaras e efeitos no rosto', h('div', { class: 'form' },
      h('div', { class: 'grid-fx' }, FACE_FX.map(([id, ic, label]) => h('button', { class: fx.face.effect === id ? 'on' : '', title: label, onclick: () => { fx.face.effect = id; changed(); this.render(); } }, icon(ic), h('span', null, label)))),
      ai.faceLoading ? h('p', { class: 'hint' }, I('loader', 'Carregando a detecção de rosto…')) : null,
      form(fx.face, [
        { type: 'range', key: 'size', label: 'Tamanho', min: .5, max: 2, step: .05, def: 1, show: o => o.effect !== 'none' },
        { type: 'text', key: 'emoji', label: 'Emoji', show: o => o.effect === 'emoji' }
      ], () => changed())
    )));
    return out;
  },

  sourceControls(L, c) {
    const box = h('div', { class: 'form', style: { padding: '0 14px 12px' } });
    const st = sources.status(c.id), err = sources.error(c.id);
    box.append(h('p', { class: 'hint ' + (st === 'error' ? 'warn' : '') }, st === 'live' ? [icon('circle-check', 'ok-ic'), ` ${SOURCE_TYPES[c.type].label} · ativa`] : st === 'error' ? [icon('triangle-alert', 'warn-ic'), ` ${err}`] : st === 'opening' ? [icon('loader'), ` ${err || 'abrindo…'}`] : SOURCE_TYPES[c.type].label));
    const btns = (...b) => h('div', { class: 'frow' }, b);
    const B = (label, fn, title) => h('button', { class: 'btn sm', onclick: fn, title }, label);
    if (c.type === 'youtube') {
      const info = h('p', { class: 'hint' });
      const upd = async () => { const r = await sources.yt(c.id, 'state'); if (r && r.d) info.textContent = `${r.title ? r.title + ' · ' : ''}${fmtTime(r.t)} / ${fmtTime(r.d)}`; };
      box.append(btns(B(icon('play'), async () => { await sources.yt(c.id, 'toggle'); upd(); }, 'Tocar/pausar'), B(I('rewind', '10s'), () => sources.yt(c.id, 'rel', -10), 'Voltar 10 segundos'), B(I('fast-forward', '10s'), () => sources.yt(c.id, 'rel', 10), 'Avançar 10 segundos'), B(icon('skip-back'), () => sources.yt(c.id, 'seek', 0), 'Do início')), info,
        form(c, [
          { type: 'range', key: 'volume', label: 'Volume', min: 0, max: 100, unit: '%' },
          { type: 'check', key: 'muted', label: 'Sem som' },
          { type: 'text', key: 'url', label: 'Link', live: false }
        ], (k, v) => {
          if (k === 'volume') sources.yt(c.id, 'vol', v);
          if (k === 'muted') sources.yt(c.id, 'mute', v);
          if (k === 'url') { const id = youtubeId(v); if (!id) { toast('Link do YouTube inválido', 'err'); return; } sources.update(c.id, { videoId: id, start: youtubeStart(v) }); return; }
          store.commit('sources');
        }),
        h('p', { class: 'hint' }, 'O som do YouTube sai pelos alto-falantes. Para incluí-lo na gravação/transmissão, ligue “Som do computador” na aba Áudio.'));
      setTimeout(upd, 400);
    } else if (c.type === 'video' || c.type === 'playlist') {
      const v = () => sources.media(c.id);
      box.append(btns(
        c.type === 'playlist' ? B(icon('skip-back'), () => sources.playlistNext(c.id, -1), 'Anterior') : B(icon('skip-back'), () => { const x = v(); if (x) x.currentTime = 0; }, 'Do início'),
        B(icon('play'), () => { const x = v(); if (x) x.paused ? x.play() : x.pause(); }, 'Tocar/pausar'),
        c.type === 'playlist' ? B(icon('skip-forward'), () => sources.playlistNext(c.id, 1), 'Próximo') : B(I('fast-forward', '10s'), () => { const x = v(); if (x) x.currentTime += 10; }, 'Avançar 10 segundos')),
        form(c, [
          { type: 'range', key: 'volume', label: 'Volume', min: 0, max: 1.5, step: .01, fmt: v2 => Math.round(v2 * 100) + '%', def: 1 },
          { type: 'check', key: 'muted', label: 'Sem som' },
          { type: 'check', key: 'monitor', label: 'Ouvir no computador' },
          c.type === 'video' && { type: 'check', key: 'loop', label: 'Repetir' },
          c.type === 'video' && { type: 'select', key: 'speed', label: 'Velocidade', num: true, options: [[.5, '0.5×'], [.75, '0.75×'], [1, '1×'], [1.25, '1.25×'], [1.5, '1.5×'], [2, '2×']] },
          c.type === 'playlist' && { type: 'check', key: 'loop', label: 'Repetir a lista' },
          c.type === 'playlist' && { type: 'check', key: 'shuffle', label: 'Ordem aleatória' },
          c.type === 'playlist' && { type: 'range', key: 'fade', label: 'Transição', min: 0, max: 3, step: .1, unit: 's' }
        ], k => {
          if (k === 'volume' || k === 'muted' || k === 'monitor') audio.setChannel(c.id, { volume: c.volume ?? 1, muted: c.muted, monitor: c.monitor !== false });
          const x = v(); if (x && k === 'loop' && c.type === 'video') x.loop = c.loop; if (x && k === 'speed') x.playbackRate = c.speed;
          store.commit('sources');
        }),
        c.type === 'playlist' ? B(I('list-video', 'Editar itens da playlist'), () => ui.editPlaylist(c.id)) : null);
    } else if (c.type === 'web') {
      box.append(form(c, [
        { type: 'text', key: 'url', label: 'Endereço', live: false },
        { type: 'textarea', key: 'css', placeholder: 'CSS personalizado (ex.: body{background:transparent!important})', rows: 3 },
        { type: 'row', fields: [{ type: 'number', key: 'width', label: 'Larg.' }, { type: 'number', key: 'height', label: 'Alt.' }] },
        { type: 'button', label: I('refresh-cw', 'Aplicar e recarregar'), onClick: () => sources.restart(c.id) }
      ], () => store.commit('sources')));
    } else if (c.type === 'camera') {
      box.append(form(c, [
        { type: 'select', key: 'res', label: 'Resolução', options: Object.keys(CAM_RES).map(k => [k, k]) },
        { type: 'select', key: 'fps', label: 'Quadros/s', num: true, options: [[15, '15'], [24, '24'], [30, '30'], [60, '60']] }
      ], () => { store.commit('sources'); sources.restart(c.id); }), B(I('sliders-horizontal', 'Ajustes da câmera (exposição, foco, cor)…'), () => ui.cameraSettings(c.id)));
    } else if (c.type === 'ipcam') {
      box.append(form(c, [{ type: 'text', key: 'url', label: 'Endereço', live: false }, { type: 'select', key: 'transport', label: 'RTSP via', options: [['tcp', 'TCP (estável)'], ['udp', 'UDP (rápido)']] }], () => { store.commit('sources'); sources.restart(c.id); }));
    } else if (c.type === 'screen') {
      box.append(B(I('monitor', 'Escolher outra tela/janela…'), () => ui.pickScreen(cap => { sources.update(c.id, { captureId: cap.id, captureName: cap.name, name: cap.name }); })));
    } else if (c.type === 'phone') {
      box.append(B(I('qr-code', 'Mostrar QR code para conectar'), () => ui.openPhone()));
    }
    if (['camera', 'ipcam', 'phone', 'screen', 'ndi'].includes(c.type)) box.append(this.motionBox(c));
    if (st === 'error') box.append(B(I('refresh-cw', 'Tentar de novo'), () => sources.restart(c.id)));
    return box;
  },

  motionBox(c) {
    const M = c.motion;
    const lvl = h('div', { class: 'meter', style: { width: '100%' } }, h('i'));
    const t = setInterval(() => { if (!lvl.isConnected) return clearInterval(t); lvl.firstChild.style.width = Math.min(100, motion.level(c.id) * 400) + '%'; }, 250);
    return h('details', { class: 'sec', style: { margin: '0 -14px', borderTop: '1px solid var(--line)', borderBottom: 0 } }, h('summary', null, icon('siren'), ' Detecção de movimento'),
      form(M, [
        { type: 'check', key: 'on', label: 'Ativar detecção' },
        { type: 'custom', render: () => lvl, show: o => o.on },
        { type: 'range', key: 'sens', label: 'Sensibilidade', min: 1, max: 100, show: o => o.on },
        { type: 'range', key: 'cooldown', label: 'Intervalo', min: 2, max: 300, unit: 's', show: o => o.on },
        { type: 'heading', label: 'Quando detectar:', show: o => o.on },
        { type: 'check', key: 'notify', label: 'Notificação do Windows', show: o => o.on },
        { type: 'check', key: 'sound', label: 'Tocar alarme', show: o => o.on },
        { type: 'check', key: 'snapshot', label: 'Tirar foto', show: o => o.on },
        { type: 'number', key: 'record', label: 'Gravar (s)', min: 0, max: 600, show: o => o.on },
        { type: 'select', key: 'scene', label: 'Ir para cena', num: true, options: () => [[-1, 'Não trocar'], ...store.p.scenes.map((s, i) => [i, `${i + 1}. ${s.name}`])], show: o => o.on },
        { type: 'check', key: 'email', label: 'Enviar e-mail com foto', show: o => o.on },
        { type: 'hint', text: 'Configure o e-mail em Configurações → E-mail.', show: o => o.on && o.email && !store.p.email.host }
      ], () => store.commit('sources')));
  }
};

const STICKERS = ['😂', '😍', '😎', '🤔', '😮', '😢', '😡', '👍', '👏', '🙌', '🔥', '💯', '❤️', '⭐', '🎉', '🎁', '✅', '❌', '⚠️', '💡', '📢', '🏆', '🚀', '👀'];
