// Painel de voz: vozes prontas, laboratório, efeitos sonoros e microfone virtual
import { store } from './store.js';
import { audio } from './audio.js';
import { hotkeys, accelFromEvent } from './hotkeys.js';
import { voice, VOICES, VOICE_CATS, MODULES, MODULE_DEFAULTS } from './voice.js';
import { h, modal, toast, confirmBox, promptBox, uid, clone } from './util.js';
import { icon, I } from './icons.js';

const CABLE_URL = 'https://vb-audio.com/Cable/';

// botão que captura um atalho de teclado
function keyButton(value, onSet) {
  const b = h('button', { class: 'btn sm keycap', title: 'Clique e pressione as teclas. Esc apaga.' }, value || 'Atalho');
  b.onclick = e => {
    e.stopPropagation();
    b.classList.add('rec'); b.textContent = 'pressione…'; store.rt.capturingKey = true;
    const onKey = ev => {
      ev.preventDefault(); ev.stopPropagation();
      let a = null;
      if (ev.key === 'Escape' || ev.key === 'Backspace') a = '';
      else { a = accelFromEvent(ev); if (!a || ['Control', 'Alt', 'Shift', 'Meta'].includes(ev.key)) return; if (!/Ctrl|Alt|Super|^F\d|^num/.test(a)) { toast('Use Ctrl, Alt ou uma tecla F/numérica, para não atrapalhar a digitação', 'err'); return; } }
      document.removeEventListener('keydown', onKey, true); store.rt.capturingKey = false;
      b.classList.remove('rec'); b.textContent = a || 'Atalho';
      onSet(a);
    };
    document.addEventListener('keydown', onKey, true);
  };
  return b;
}
const rng = (val, min, max, step, fn) => { const r = h('input', { type: 'range', min, max, step, value: val }); r.oninput = () => fn(+r.value); return r; };
const chk = (label, val, fn) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: val, onchange: e => fn(e.target.checked) }), label);
const fmt = v => Math.abs(v) >= 100 ? Math.round(v) : +(+v).toFixed(2);

export const voiceUI = {
  open(tab = 'voices') {
    const tabs = [['voices', I('audio-lines', 'Vozes')], ['lab', I('flask-conical', 'Laboratório')], ['sounds', I('music', 'Efeitos sonoros')], ['vmic', I('cable', 'Microfone virtual')]];
    const nav = h('div', { class: 'mtabs' }), content = h('div', { class: 'vpane' });
    const head = h('div', { class: 'vhead' });
    let cur = tab;
    const show = t => { cur = t; [...nav.children].forEach(b => b.classList.toggle('on', b.dataset.t === t)); content.replaceChildren(this['tab_' + t](content)); };
    tabs.forEach(([t, l]) => nav.append(h('button', { dataset: { t }, onclick: () => show(t) }, l)));
    const renderHead = () => {
      const V = store.p.voice, v = voice.current();
      head.replaceChildren(
        h('button', { class: 'btn ' + (V.on ? 'pri' : ''), onclick: () => voice.toggle() }, icon('power'), V.on ? ' Troca de voz LIGADA' : ' Troca de voz desligada'),
        h('span', { class: 'vcur' }, icon(v.icon || 'audio-lines'), ' ', h('b', null, v.name)),
        h('div', { class: 'meter', style: { width: '120px' }, title: 'Nível da sua voz (com efeito)' }, h('i', { dataset: { meter: 'voice' } })),
        h('span', { class: 'sp' }),
        chk('Ouvir minha voz', store.p.audio.micMonitor, x => { store.p.audio.micMonitor = x; audio.applyMic(); store.commit('audio'); }),
        h('button', { class: 'btn sm', title: 'Parar todos os efeitos sonoros', onclick: () => voice.stopAll() }, icon('square'), ' Parar sons'),
        h('span', { class: 'pill ' + (store.rt.vmicOn ? 'on' : V.vmic.on ? 'wait' : ''), style: { cursor: 'pointer' }, onclick: () => show('vmic') }, h('span', { class: 'dot' }), store.rt.vmicOn ? 'Microfone virtual ativo' : 'Microfone virtual desligado')
      );
    };
    const offs = [store.on('voice', () => { renderHead(); if (cur === 'voices') show('voices'); }), store.on('sbPlaying', () => { if (cur === 'sounds') this.markPlaying(content); })];
    const m = modal({ title: I('audio-lines', 'Voz e efeitos sonoros'), size: 'xwide', body: h('div', null, head, nav, content), onClose: () => offs.forEach(f => f()) });
    m.body.style.paddingTop = '10px';
    renderHead(); show(tab);
  },

  /* ---------------- vozes ---------------- */
  tab_voices() {
    const V = store.p.voice;
    const box = h('div', { style: { display: 'grid', gap: '10px' } });
    const cats = h('div', { class: 'chips' });
    const grid = h('div', { class: 'vgrid' });
    const search = h('input', { type: 'text', placeholder: 'Procurar voz…', style: { maxWidth: '220px' } });
    let cat = this._cat || 'todas';
    const draw = () => {
      cats.replaceChildren(...VOICE_CATS.map(([id, l]) => h('button', { class: 'btn' + (cat === id ? ' on' : ''), onclick: () => { cat = this._cat = id; draw(); } }, l)));
      const q = search.value.trim().toLowerCase();
      const list = voice.all().filter(v => (cat === 'todas' || (cat === 'fav' ? V.favorites.includes(v.id) : v.cat === cat)) && (!q || v.name.toLowerCase().includes(q)));
      grid.replaceChildren(...list.map(v => {
        const fav = V.favorites.includes(v.id), on = V.on && V.current === v.id, key = V.keys[v.id] || '';
        return h('div', { class: 'vtile' + (on ? ' on' : '') + (V.current === v.id ? ' sel' : ''), title: 'Clique para usar esta voz', onclick: () => { if (on) voice.toggle(false); else voice.select(v.id); } },
          h('div', { class: 'vi' }, icon(v.icon || 'audio-lines')),
          h('div', { class: 'vn' }, v.name),
          key ? h('kbd', null, key) : null,
          h('div', { class: 'va' },
            h('button', { class: 'ib' + (fav ? ' fav' : ''), title: fav ? 'Tirar das favoritas' : 'Favoritar (as favoritas entram no atalho de próxima voz)', onclick: e => { e.stopPropagation(); V.favorites = fav ? V.favorites.filter(x => x !== v.id) : [...V.favorites, v.id]; store.commit(); draw(); } }, icon('star')),
            h('button', { class: 'ib', title: 'Atalho para esta voz', onclick: e => { e.stopPropagation(); this.voiceKey(v, draw); } }, icon('keyboard')),
            h('button', { class: 'ib', title: 'Editar no laboratório (cria uma cópia)', onclick: e => { e.stopPropagation(); this._labFrom = v; document.querySelector('.mtabs [data-t=lab]').click(); } }, icon('flask-conical'))));
      }));
      if (!list.length) grid.append(h('p', { class: 'hint' }, cat === 'minhas' ? 'Você ainda não criou vozes. Use o Laboratório.' : 'Nenhuma voz aqui.'));
    };
    search.oninput = draw;
    draw();
    box.append(h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } }, search,
      h('button', { class: 'btn sm', onclick: () => { const all = voice.all(); voice.select(all[Math.floor(Math.random() * all.length)].id); } }, icon('shuffle'), ' Aleatória')), cats, grid,
      h('p', { class: 'hint' }, 'Atalhos: ', h('kbd', null, 'Ctrl+Alt+X'), ' liga/desliga · ', h('kbd', null, 'Ctrl+Alt+]'), ' / ', h('kbd', null, 'Ctrl+Alt+['), ' próxima/anterior entre as favoritas · ', h('kbd', null, 'Ctrl+Alt+H'), ' ouvir minha voz. Funcionam com o CamMix minimizado. Use fones para não dar microfonia ao ouvir a própria voz.'));
    return box;
  },
  voiceKey(v, done) {
    const V = store.p.voice;
    const kb = keyButton(V.keys[v.id] || '', a => { if (a) for (const k of Object.keys(V.keys)) if (V.keys[k] === a) delete V.keys[k]; if (a) V.keys[v.id] = a; else delete V.keys[v.id]; store.commit(); hotkeys.apply(); m.close(); done(); });
    const m = modal({ title: I('keyboard', 'Atalho para “' + v.name + '”'), body: h('div', { style: { display: 'grid', gap: '10px' } }, h('p', { class: 'hint' }, 'Clique no botão e pressione a combinação (ex.: Ctrl+Alt+F1). Esc apaga o atalho.'), kb) });
    setTimeout(() => kb.click(), 50);
  },

  /* ---------------- laboratório ---------------- */
  tab_lab() {
    const V = store.p.voice;
    const from = this._labFrom || voice.current(); this._labFrom = null;
    const isCustom = (V.custom || []).some(c => c.id === from.id);
    const draft = { id: isCustom ? from.id : uid('vc'), name: isCustom ? from.name : from.name + ' (minha)', icon: from.icon || 'audio-lines', chain: clone(from.chain || []) };
    const box = h('div', { style: { display: 'grid', gap: '10px' } });
    const list = h('div', { class: 'vlab' });
    let live = false;
    const preview = () => { if (live) voice.preview(draft.chain); };
    const draw = () => {
      list.replaceChildren(...draft.chain.map((m, i) => {
        const def = MODULES[m.t];
        return h('div', { class: 'vmod' + (m.on === false ? ' off' : '') },
          h('div', { class: 'vmh' },
            h('input', { type: 'checkbox', checked: m.on !== false, title: 'Ligar/desligar', onchange: e => { m.on = e.target.checked; draw(); preview(); } }),
            icon(def.icon), h('b', null, def.label), h('span', { class: 'sp' }),
            h('button', { class: 'ib', title: 'Subir', disabled: i === 0, onclick: () => { draft.chain.splice(i - 1, 0, draft.chain.splice(i, 1)[0]); draw(); preview(); } }, icon('chevron-up')),
            h('button', { class: 'ib', title: 'Descer', disabled: i === draft.chain.length - 1, onclick: () => { draft.chain.splice(i + 1, 0, draft.chain.splice(i, 1)[0]); draw(); preview(); } }, icon('chevron-down')),
            h('button', { class: 'ib', title: 'Remover', onclick: () => { draft.chain.splice(i, 1); draw(); preview(); } }, icon('trash-2'))),
          ...Object.entries(def.opts || {}).map(([k, opts]) => { const s = h('select', { onchange: e => { m[k] = e.target.value; preview(); } }, opts.map(([v, l]) => h('option', { value: v }, l))); s.value = m[k]; return h('label', { class: 'f' }, k === 'scale' ? 'Escala' : k === 'kind' ? 'Som' : 'Tipo', s, h('span')); }),
          ...def.params.map(([k, label, min, max, step]) => {
            const val = h('span', { class: 'v' }, fmt(m[k]));
            return h('label', { class: 'f' }, label, rng(m[k], min, max, step, v => { m[k] = v; val.textContent = fmt(v); clearTimeout(this._pt); this._pt = setTimeout(preview, 120); }), val);
          }));
      }));
      if (!draft.chain.length) list.append(h('p', { class: 'hint' }, 'Sem efeitos: a voz sai limpa. Adicione módulos abaixo.'));
    };
    const name = h('input', { type: 'text', value: draft.name, oninput: e => { draft.name = e.target.value; } });
    const icons = ['audio-lines', 'mic-vocal', 'bot', 'ghost', 'skull', 'flame', 'sparkles', 'orbit', 'rocket', 'music', 'radio', 'zap', 'star', 'crown', 'cat', 'dog'];
    const iconSel = h('div', { class: 'chips' });
    const drawIcons = () => iconSel.replaceChildren(...icons.map(n => h('button', { class: 'btn icon' + (draft.icon === n ? ' on' : ''), onclick: () => { draft.icon = n; drawIcons(); } }, icon(n))));
    drawIcons();
    const liveBtn = h('button', { class: 'btn' }, icon('headphones'), ' Testar ao vivo');
    liveBtn.onclick = () => {
      live = !live; liveBtn.classList.toggle('on', live);
      if (live) { voice.preview(draft.chain); if (!store.p.audio.micMonitor) toast('Dica: ligue “Ouvir minha voz” (com fones) para escutar o teste', '', 4000); }
      else voice.apply();
    };
    const addSel = h('select', null, h('option', { value: '' }, '+ Adicionar efeito…'), Object.entries(MODULES).map(([t, d]) => h('option', { value: t }, d.label)));
    addSel.onchange = () => { if (!addSel.value) return; draft.chain.push({ t: addSel.value, ...clone(MODULE_DEFAULTS[addSel.value]) }); addSel.value = ''; draw(); preview(); };
    const save = () => {
      if (!draft.name.trim()) { toast('Dê um nome para a voz', 'err'); return; }
      V.custom = V.custom || [];
      const i = V.custom.findIndex(c => c.id === draft.id);
      const rec = { id: draft.id, name: draft.name.trim(), icon: draft.icon, chain: clone(draft.chain) };
      if (i >= 0) V.custom[i] = rec; else V.custom.push(rec);
      live = false; liveBtn.classList.remove('on');
      voice.select(draft.id); toast(I('check', 'Voz salva em “Minhas vozes”'), 'ok');
    };
    const del = async () => {
      if (!(await confirmBox('Apagar a voz “' + draft.name + '”?', 'Apagar'))) return;
      V.custom = V.custom.filter(c => c.id !== draft.id); V.favorites = V.favorites.filter(x => x !== draft.id); delete V.keys[draft.id];
      if (V.current === draft.id) V.current = 'limpa';
      store.commit('voice'); voice.apply();
    };
    draw();
    box.append(
      h('p', { class: 'hint' }, 'Monte sua própria voz encadeando efeitos (o som passa de cima para baixo). Começando de: ', h('b', null, from.name), '.'),
      h('div', { style: { display: 'grid', gridTemplateColumns: '1fr auto', gap: '10px', alignItems: 'center' } }, name, h('div', { style: { display: 'flex', gap: '6px' } }, liveBtn,
        isCustom ? h('button', { class: 'btn', onclick: del }, icon('trash-2'), ' Apagar') : null,
        h('button', { class: 'btn pri', onclick: save }, icon('save'), ' Salvar voz'))),
      iconSel, list, addSel);
    return box;
  },

  /* ---------------- efeitos sonoros ---------------- */
  tab_sounds(content) {
    const V = store.p.voice;
    const box = h('div', { style: { display: 'grid', gap: '10px' } });
    const grid = h('div', { class: 'sgrid' });
    const draw = () => {
      grid.replaceChildren(...V.sounds.map((s, i) => {
        const tile = h('div', { class: 'stile' + (voice.isPlaying(s.id) ? ' play' : ''), dataset: { sid: s.id } },
          h('button', { class: 'sbtn', title: 'Tocar / parar', onclick: () => voice.play(s.id) }, icon(s.icon || 'music'), h('span', null, s.name)),
          h('div', { class: 'srow' },
            keyButton(s.accel, a => { if (a) for (const x of V.sounds) if (x.accel === a) x.accel = ''; s.accel = a; store.commit(); hotkeys.apply(); draw(); }),
            h('button', { class: 'ib' + (s.loop ? ' fav' : ''), title: 'Repetir sem parar', onclick: () => { s.loop = !s.loop; store.commit(); draw(); } }, icon('repeat')),
            h('button', { class: 'ib', title: 'Renomear', onclick: async () => { const n = await promptBox('Nome do som', s.name); if (n) { s.name = n; store.commit(); draw(); } } }, icon('pencil')),
            h('button', { class: 'ib', title: 'Remover', onclick: async () => { if (await confirmBox('Remover “' + s.name + '” dos efeitos sonoros?', 'Remover')) { voice.forget(s.id); V.sounds.splice(i, 1); store.commit(); hotkeys.apply(); draw(); } } }, icon('trash-2'))),
          rng(s.vol ?? 1, 0, 1.5, .01, v => { s.vol = v; store.commit(); }));
        return tile;
      }));
    };
    draw();
    box.append(
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
        h('button', { class: 'btn pri', onclick: async () => { const f = await window.cammix.openFiles({ title: 'Adicionar sons', multi: true, filters: [{ name: 'Áudio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus'] }] }); if (f.length) { await voice.addFiles(f); draw(); } } }, icon('upload'), ' Adicionar sons do computador'),
        h('button', { class: 'btn', onclick: () => voice.stopAll() }, icon('square'), ' Parar tudo'),
        h('span', { class: 'sp' }),
        h('label', { class: 'f', style: { gridTemplateColumns: '60px 140px 36px', margin: 0 } }, 'Volume', rng(V.sbVol, 0, 1.5, .01, v => { V.sbVol = v; voice.applySb(); store.commit(); }), h('span')),
        chk('Eu também ouço', V.sbMonitor, x => { V.sbMonitor = x; voice.applySb(); store.commit(); }),
        chk('Sobrepor (não parar ao clicar de novo)', V.sbMode === 'overlap', x => { V.sbMode = x ? 'overlap' : 'toggle'; store.commit(); })),
      grid,
      h('p', { class: 'hint' }, 'Os sons vão para a gravação, a transmissão e o microfone virtual (Meet, Zoom, Discord…). Dê um atalho a cada som para tocar com o CamMix minimizado. ', h('kbd', null, 'Ctrl+Alt+0'), ' para tudo.'));
    return box;
  },
  markPlaying(content) { for (const el of content.querySelectorAll('.stile')) el.classList.toggle('play', voice.isPlaying(el.dataset.sid)); },

  /* ---------------- microfone virtual ---------------- */
  tab_vmic() {
    const V = store.p.voice;
    const box = h('div', { style: { display: 'grid', gap: '12px' } });
    const render = async () => {
      const outs = await voice.outputs(), cable = await voice.findCable();
      const sel = h('select', { onchange: e => { V.vmic.device = e.target.value; store.commit(); voice.setVmic(); render(); } },
        h('option', { value: '' }, cable ? 'Automático (' + cable.label + ')' : 'Automático (cabo virtual não encontrado)'),
        outs.map(o => h('option', { value: o.deviceId }, o.label || 'Saída de áudio')));
      sel.value = V.vmic.device || '';
      box.replaceChildren(
        h('p', null, 'Para a voz alterada e os efeitos sonoros chegarem ao ', h('b', null, 'Google Meet, Zoom, Teams, Discord'), ' e outros, o CamMix toca o som num ', h('b', null, 'cabo de áudio virtual'), '. O app de reunião escuta a outra ponta desse cabo como se fosse um microfone.'),
        cable ? h('p', null, I('circle-check', 'Cabo virtual encontrado: '), h('b', null, cable.label)) :
          h('div', { class: 'callout' },
            h('p', { style: { margin: '0 0 8px' } }, h('b', null, 'Falta instalar o cabo de áudio virtual (uma vez só).'), ' Use o VB-CABLE, gratuito:'),
            h('ol', { style: { margin: '0 0 8px', paddingLeft: '20px' } },
              h('li', null, 'Clique em “Baixar VB-CABLE” e baixe o pacote para Windows.'),
              h('li', null, 'Extraia o .zip, clique com o botão direito em ', h('b', null, 'VBCABLE_Setup_x64.exe'), ' → Executar como administrador → Install Driver.'),
              h('li', null, 'Reinicie o computador e volte aqui.')),
            h('button', { class: 'btn pri', onclick: () => window.cammix.openExternal(CABLE_URL) }, icon('external-link'), ' Baixar VB-CABLE')),
        chk('Enviar minha voz e os efeitos sonoros para o microfone virtual', V.vmic.on, x => { V.vmic.on = x; store.commit(); voice.setVmic().then(render); }),
        h('label', { class: 'f', style: { gridTemplateColumns: '120px 1fr' } }, 'Saída usada', sel),
        chk('Incluir também vídeos e playlists do CamMix', V.vmic.withMix, x => { V.vmic.withMix = x; store.commit(); voice.setVmic(); }),
        chk('Modo de baixa latência do microfone', V.lowLatency, x => { V.lowLatency = x; store.commit(); audio.setMic(store.p.audio.mic); }),
        h('p', null, 'Situação: ', store.rt.vmicOn ? h('b', { style: { color: 'var(--ok)' } }, 'ativo → ' + (store.rt.vmicLabel || '')) : V.vmic.on ? h('b', { style: { color: 'var(--warn)' } }, store.rt.vmicError || 'iniciando…') : h('b', null, 'desligado')),
        h('div', { class: 'callout' },
          h('b', null, 'No Google Meet:'),
          h('ol', { style: { margin: '6px 0 0', paddingLeft: '20px' } },
            h('li', null, '⋮ → Configurações → Áudio → Microfone: escolha ', h('b', null, 'CABLE Output (VB-Audio Virtual Cable)'), '.'),
            h('li', null, 'Em Vídeo, escolha ', h('b', null, 'CamMix Camera'), '.'),
            h('li', null, 'Em Áudio, desligue o ', h('b', null, 'Cancelamento de ruído'), ' — senão o Meet apaga os efeitos sonoros e parte dos efeitos de voz.'),
            h('li', null, 'Não escolha CABLE Input como alto-falante, ou os participantes vão se ouvir.'))));
    };
    render();
    return box;
  }
};
