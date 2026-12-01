// Janelas de diálogo
import { store, RES, HOTKEY_ACTIONS } from './store.js';
import { sources, SOURCE_TYPES, listCameras, youtubeId, youtubeStart, getPaths } from './sources.js';
import { output, PLATFORMS, ENCODERS, autoBitrate } from './output.js';
import { remote } from './remote.js';
import { hotkeys, accelFromEvent } from './hotkeys.js';
import { $, h, modal, form, toast, fileToDataURL, mediaURL, confirmBox, uid, fmtTime } from './util.js';
import { icon, I } from './icons.js';

const VIDEO_EXT = ['mp4', 'webm', 'mkv', 'mov', 'm4v', 'avi'];
const IMG_EXT = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'];

export const modals = {
  /* ---------------- adicionar fonte ---------------- */
  addSource(done, onlyType) {
    if (onlyType) return this.sourceFlow(onlyType, done, () => {});
    const m = modal({ title: I('plus', 'Adicionar fonte de vídeo'), size: 'wide', body: h('div', { class: 'typegrid' },
      Object.entries(SOURCE_TYPES).map(([t, d]) => h('button', { onclick: () => this.sourceFlow(t, done, m.close) }, h('b', null, icon(d.icon)), h('span', null, d.label), h('small', null, d.desc)))) });
  },
  async sourceFlow(t, done, closeParent) {
    const fin = id => { if (id) { closeParent(); done && done(id); sources.ensure(id); } };
    switch (t) {
      case 'camera': {
        const cams = await listCameras();
        if (!cams.length) { toast('Nenhuma câmera encontrada', 'err'); return; }
        const m = modal({ title: I('camera', 'Escolha a câmera'), body: h('div', { class: 'list' }, cams.map((c, i) => {
          const used = sources.list().find(s => s.type === 'camera' && s.deviceId === c.deviceId);
          return h('div', { class: 'item', onclick: () => { m.close(); fin(used ? used.id : sources.add({ type: 'camera', name: c.label || 'Câmera ' + (i + 1), deviceId: c.deviceId, label: c.label, res: '1080p', fps: 30 })); } },
            h('span', { class: 'ic' }, icon('camera')), h('span', { class: 'nm' }, c.label || 'Câmera ' + (i + 1), used ? h('span', { class: 'sub' }, 'já adicionada — será reutilizada') : null));
        })) });
        break;
      }
      case 'screen': this.pickScreen(cap => fin(sources.add({ type: 'screen', name: cap.name, captureId: cap.id, captureName: cap.name, cursor: true }))); break;
      case 'image': case 'gif': {
        const inp = h('input', { type: 'file', accept: t === 'gif' ? 'image/gif' : 'image/*' });
        inp.onchange = async () => { const f = inp.files[0]; if (!f) return; const type = f.type === 'image/gif' ? 'gif' : 'image'; fin(sources.add({ type, name: f.name, assetId: store.addAsset(await fileToDataURL(f), f.name) })); };
        inp.click(); break;
      }
      case 'video': {
        const [p] = await window.cammix.openFiles({ title: 'Escolha um vídeo', filters: [{ name: 'Vídeos', extensions: VIDEO_EXT }] });
        if (p) fin(sources.add({ type: 'video', name: p.split(/[\\/]/).pop(), path: p, loop: true, volume: 1, monitor: true, speed: 1 }));
        break;
      }
      case 'playlist': {
        const ps = await window.cammix.openFiles({ title: 'Escolha vídeos e imagens', multi: true, filters: [{ name: 'Vídeos e imagens', extensions: [...VIDEO_EXT, ...IMG_EXT] }] });
        if (ps.length) { const id = sources.add({ type: 'playlist', name: 'Playlist', items: ps.map(itemFor), loop: true, shuffle: false, fade: .6, volume: 1, monitor: true }); fin(id); this.playlist(id); }
        break;
      }
      case 'youtube': {
        const o = { url: '' };
        const m = modal({ title: I('circle-play', 'Vídeo do YouTube'), body: h('div', null,
          form(o, [{ type: 'text', key: 'url', label: 'Link', placeholder: 'https://www.youtube.com/watch?v=…' }, { type: 'hint', text: 'Funciona com vídeos, Shorts e lives. O tempo do link (&t=90) é respeitado.' }])),
          actions: [{ label: 'Cancelar', onClick: c => c() }, { label: 'Adicionar', cls: 'pri', onClick: c => {
            const id = youtubeId(o.url); if (!id) { toast('Não reconheci esse link do YouTube', 'err'); return; }
            c(); fin(sources.add({ type: 'youtube', name: 'YouTube ' + id, url: o.url, videoId: id, start: youtubeStart(o.url), loop: true, volume: 100, muted: false }));
          } }] });
        setTimeout(() => m.el.querySelector('input').focus(), 50);
        break;
      }
      case 'web': {
        const o = { url: '', css: '', width: 1280, height: 720 };
        modal({ title: I('globe', 'Página da web'), body: form(o, [
          { type: 'text', key: 'url', label: 'Endereço', placeholder: 'https://…' },
          { type: 'textarea', key: 'css', placeholder: 'CSS personalizado (opcional). Ex.: body{background:transparent!important}', rows: 3 },
          { type: 'row', fields: [{ type: 'number', key: 'width', label: 'Largura' }, { type: 'number', key: 'height', label: 'Altura' }] },
          { type: 'hint', text: 'Bom para placares, chats, alertas de doação, apresentações online e painéis.' }]),
          actions: [{ label: 'Cancelar', onClick: c => c() }, { label: 'Adicionar', cls: 'pri', onClick: c => { if (!o.url.trim()) return; c(); fin(sources.add({ type: 'web', name: o.url.replace(/^https?:\/\//, '').split('/')[0], ...o, fps: 30 })); } }] });
        break;
      }
      case 'ipcam': {
        const o = { url: '', name: 'Câmera IP', transport: 'tcp' };
        modal({ title: I('cctv', 'Câmera IP'), body: form(o, [
          { type: 'text', key: 'name', label: 'Nome' },
          { type: 'text', key: 'url', label: 'Endereço', placeholder: 'rtsp://usuario:senha@192.168.0.50:554/stream1' },
          { type: 'select', key: 'transport', label: 'RTSP via', options: [['tcp', 'TCP (mais estável)'], ['udp', 'UDP (menor atraso)']] },
          { type: 'hint', text: 'Exemplos: rtsp://… (H.264/H.265), http://…/video.mjpg (MJPEG), http://…/stream.m3u8 (HLS). O endereço fica no manual ou app da câmera.' }]),
          actions: [{ label: 'Cancelar', onClick: c => c() }, { label: 'Adicionar', cls: 'pri', onClick: c => { if (!o.url.trim()) return; c(); fin(sources.add({ type: 'ipcam', ...o })); } }] });
        break;
      }
      case 'ndi': {
        if (!getPaths().ndiDll) { modal({ title: I('satellite-dish', 'NDI'), body: h('div', null, h('p', null, 'O NDI não está instalado neste computador.'), h('p', { class: 'hint' }, 'Instale o “NDI Tools” (gratuito, em ndi.video/tools) e reinicie o CamMix para receber e enviar vídeo NDI pela rede.')) }); return; }
        const list = h('div', { class: 'list' }, h('p', { class: 'hint' }, I('search', 'Procurando fontes NDI na rede…')));
        const m = modal({ title: I('satellite-dish', 'Fontes NDI na rede'), body: list });
        const wk = new Worker('js/workers/ndi-worker.js');
        wk.onmessage = e => {
          wk.terminate(); list.innerHTML = '';
          if (e.data.type === 'error') { list.append(h('p', { class: 'hint warn' }, e.data.message)); return; }
          if (!e.data.names.length) { list.append(h('p', { class: 'hint' }, 'Nenhuma fonte NDI encontrada. Verifique se o outro programa está transmitindo NDI na mesma rede.')); return; }
          for (const n of e.data.names) list.append(h('div', { class: 'item', onclick: () => { m.close(); fin(sources.add({ type: 'ndi', name: n, ndiName: n })); } }, h('span', { class: 'ic' }, icon('satellite-dish')), h('span', { class: 'nm' }, n)));
        };
        wk.postMessage({ type: 'find', koffi: getPaths().koffi, dll: getPaths().ndiDll, ms: 3000 });
        break;
      }
      case 'phone': closeParent(); this.phone(); break;
    }
  },

  pickScreen(cb) {
    const grid = h('div', { class: 'capgrid' }, h('p', { class: 'hint' }, 'Carregando…'));
    const m = modal({ title: I('monitor', 'Escolha a tela ou janela'), size: 'xwide', body: grid });
    window.cammix.captureSources().then(list => {
      grid.innerHTML = '';
      const screens = list.filter(s => s.id.startsWith('screen')), wins = list.filter(s => !s.id.startsWith('screen'));
      const card = s => h('button', { onclick: () => { m.close(); cb(s); } }, h('img', { class: 't', src: s.thumb }), h('span', { class: 'n' }, s.icon ? h('img', { src: s.icon }) : null, s.name));
      grid.append(...screens.map((s, i) => card({ ...s, name: s.name || 'Tela ' + (i + 1) })), ...wins.map(card));
    });
  },

  cameraSettings(id) {
    const c = sources.cfg(id), track = sources.cameraTrack(id);
    if (!track) { toast('A câmera precisa estar ativa', 'err'); return; }
    const caps = track.getCapabilities ? track.getCapabilities() : {}, cur = track.getSettings();
    c.settings = c.settings || {};
    const NAMES = { brightness: 'Brilho', contrast: 'Contraste', saturation: 'Saturação', sharpness: 'Nitidez', exposureCompensation: 'Compensação', exposureTime: 'Exposição', colorTemperature: 'Temp. de cor', focusDistance: 'Foco', zoom: 'Zoom óptico', pan: 'Pan', tilt: 'Inclinação' };
    const MODES = { exposureMode: 'Exposição', whiteBalanceMode: 'Balanço de branco', focusMode: 'Foco' };
    const vals = { ...cur, ...c.settings };
    const apply = async (k, v) => { c.settings[k] = v; try { await track.applyConstraints({ advanced: [{ [k]: v }] }); } catch (e) { toast('A câmera recusou: ' + e.message, 'err'); } store.commit('sources'); };
    const fields = [];
    for (const [k, l] of Object.entries(MODES)) if (Array.isArray(caps[k]) && caps[k].length > 1) fields.push({ type: 'select', key: k, label: l, options: caps[k].map(v => [v, { continuous: 'Automático', manual: 'Manual', 'single-shot': 'Uma vez', none: 'Nenhum' }[v] || v]) });
    for (const [k, l] of Object.entries(NAMES)) if (caps[k] && caps[k].max > caps[k].min) fields.push({ type: 'range', key: k, label: l, min: caps[k].min, max: caps[k].max, step: caps[k].step || (caps[k].max - caps[k].min) / 100 });
    const body = fields.length ? form(vals, fields, apply) : h('p', { class: 'hint' }, 'Esta câmera não permite ajustes pelo Windows. Use os efeitos de cor da camada.');
    modal({ title: I('sliders-horizontal', 'Ajustes de ' + c.name), body: h('div', null, body, h('p', { class: 'hint', style: { padding: '0 14px' } }, `Formato atual: ${cur.width}×${cur.height} @ ${Math.round(cur.frameRate || 0)} fps`)),
      actions: [{ label: I('rotate-ccw', 'Restaurar padrão'), onClick: cl => { c.settings = {}; store.commit('sources'); sources.restart(id); cl(); } }, { label: 'Fechar', cls: 'pri', onClick: cl => cl() }] });
  },

  playlist(id) {
    const c = sources.cfg(id);
    const list = h('div', { class: 'list' });
    const render = () => {
      list.innerHTML = '';
      c.items.forEach((it, i) => list.append(h('div', { class: 'item' },
        h('span', { class: 'ic' }, icon(it.kind === 'video' ? 'clapperboard' : 'image')),
        h('span', { class: 'nm' }, it.path.split(/[\\/]/).pop()),
        h('input', { type: 'number', min: 0, step: 1, value: it.dur || 0, style: { width: '70px' }, title: it.kind === 'video' ? 'Segundos (0 = vídeo inteiro)' : 'Segundos na tela', onchange: e => { it.dur = +e.target.value; store.commit('sources'); } }), 's',
        h('span', { class: 'act' },
          h('button', { onclick: () => { if (i) { [c.items[i - 1], c.items[i]] = [c.items[i], c.items[i - 1]]; render(); } }, title: 'Subir' }, icon('arrow-up')),
          h('button', { onclick: () => { if (i < c.items.length - 1) { [c.items[i + 1], c.items[i]] = [c.items[i], c.items[i + 1]]; render(); } }, title: 'Descer' }, icon('arrow-down')),
          h('button', { onclick: () => { c.items.splice(i, 1); render(); }, title: 'Remover' }, icon('trash-2'))))));
      if (!c.items.length) list.append(h('div', { class: 'empty' }, 'Lista vazia'));
    };
    render();
    modal({ title: I('list-video', 'Playlist — ' + c.name), size: 'wide', body: h('div', null, list, h('p', { class: 'hint' }, 'Imagens ficam o tempo indicado; vídeos tocam até o fim (ou o tempo indicado, se maior que 0).')),
      actions: [
        { label: I('plus', 'Adicionar arquivos'), onClick: async () => { const ps = await window.cammix.openFiles({ title: 'Adicionar', multi: true, filters: [{ name: 'Vídeos e imagens', extensions: [...VIDEO_EXT, ...IMG_EXT] }] }); c.items.push(...ps.map(itemFor)); render(); } },
        { label: 'Salvar e tocar', cls: 'pri', onClick: cl => { store.commit('sources'); sources.restart(id); cl(); } }] });
  },

  /* ---------------- transmissão ---------------- */
  stream() {
    const S = store.p.stream;
    const tbox = h('div', { class: 'list' });
    const stats = h('p', { class: 'stat' });
    const renderTargets = () => {
      tbox.innerHTML = '';
      if (!S.targets.length) tbox.append(h('div', { class: 'empty' }, 'Nenhum destino. Adicione YouTube, Facebook, Twitch…'));
      S.targets.forEach((t, i) => {
        const P = PLATFORMS[t.platform];
        tbox.append(h('div', { style: { border: '1px solid var(--line)', borderRadius: '10px', padding: '10px', display: 'grid', gap: '8px' } },
          h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
            h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: t.on, onchange: e => { t.on = e.target.checked; store.commit(); } }), h('b', null, t.name || P.label)),
            h('span', { class: 'sp', style: { flex: 1 } }),
            h('button', { class: 'btn sm', onclick: () => { S.targets.splice(i, 1); store.commit(); renderTargets(); } }, I('trash-2', 'Remover'))),
          form(t, [
            { type: 'select', key: 'platform', label: 'Plataforma', options: Object.entries(PLATFORMS).map(([k, v]) => [k, v.label]) },
            { type: 'text', key: 'name', label: 'Apelido', placeholder: P.label },
            { type: 'text', key: 'url', label: 'Servidor', placeholder: P.url || 'rtmp://…', show: o => o.platform === 'custom' || o.platform === 'linkedin' || o.platform === 'instagram' || o.platform === 'kick' },
            { type: 'password', key: 'key', label: 'Chave', placeholder: 'chave da transmissão' },
            { type: 'hint', text: o => PLATFORMS[o.platform].help }
          ], k => { store.commit(); if (k === 'platform') renderTargets(); })));
      });
    };
    renderTargets();
    const add = h('button', { class: 'btn', onclick: () => { S.targets.push({ id: uid('t'), platform: 'youtube', name: '', url: '', key: '', on: true }); store.commit(); renderTargets(); } }, I('plus', 'Adicionar destino'));
    const cfg = form(S, [
      { type: 'select', key: 'encoder', label: 'Codificador', options: ENCODERS },
      { type: 'number', key: 'bitrate', label: 'Bitrate (kbps)', min: 0, max: 50000, title: '0 = automático' },
      { type: 'hint', text: () => `0 = automático (${autoBitrate()} kbps para ${store.p.output.res} ${store.p.output.fps}fps). Use até ~80% da sua velocidade de upload.` },
      { type: 'select', key: 'abitrate', label: 'Áudio', num: true, options: [[96, '96 kbps'], [128, '128 kbps'], [160, '160 kbps'], [192, '192 kbps'], [320, '320 kbps']] }
    ], () => store.commit());
    const btn = h('button', { class: 'btn ' + (store.rt.live ? 'red' : 'pri') });
    const upd = () => { btn.replaceChildren(...[].concat(store.rt.live ? I('square', 'Encerrar transmissão') : I('radio', 'Iniciar transmissão'))); btn.className = 'btn ' + (store.rt.live ? 'red' : 'pri'); stats.textContent = store.rt.live ? `AO VIVO ${fmtTime((Date.now() - store.rt.liveStart) / 1000)} · ${store.rt.liveStats}` : ''; };
    btn.onclick = async () => { if (store.rt.live) { if (await confirmBox('Encerrar a transmissão?', 'Encerrar')) output.stopLive(); } else await output.startLive(); upd(); };
    const t = setInterval(upd, 1000); upd();
    modal({ title: I('radio', 'Transmitir ao vivo'), size: 'wide', onClose: () => clearInterval(t), body: h('div', { style: { display: 'grid', gap: '12px' } },
      h('p', { class: 'hint' }, 'Transmita para várias plataformas ao mesmo tempo. Marque os destinos desejados.'),
      tbox, add, h('div', { class: 'fh' }, 'Qualidade'), cfg, stats),
      actions: [{ label: 'Fechar', onClick: c => c() }, { label: '', cls: '', onClick: () => {} }] }).el.querySelector('.mf').lastChild.replaceWith(btn);
  },

  /* ---------------- galeria ---------------- */
  async gallery() {
    const grid = h('div', { class: 'gal' });
    const render = async () => {
      const items = await window.cammix.galleryList();
      grid.innerHTML = '';
      if (!items.length) { grid.append(h('div', { class: 'empty' }, 'Suas fotos e gravações aparecem aqui.')); return; }
      for (const it of items.slice(0, 200)) {
        const th = it.kind === 'video' ? h('video', { src: mediaURL(it.path) + '#t=0.5', preload: 'metadata', muted: true }) : h('img', { src: mediaURL(it.path), loading: 'lazy' });
        grid.append(h('div', { class: 'g' },
          h('div', { class: 'th', onclick: () => window.cammix.galleryOpen(it.path) }, th, h('span', { class: 'k' }, it.kind === 'video' ? I('clapperboard', 'vídeo') : I('image', 'foto'))),
          h('div', { class: 'i' }, h('span', { class: 'n', title: it.name }, it.name), h('span', { style: { color: 'var(--mut)' } }, `${new Date(it.time).toLocaleString('pt-BR')} · ${(it.size / 1048576).toFixed(1)} MB`),
            h('span', { class: 'a' },
              h('button', { class: 'btn sm', onclick: () => window.cammix.galleryOpen(it.path) }, 'Abrir'),
              h('button', { class: 'btn sm', onclick: () => window.cammix.galleryReveal(it.path) }, 'Pasta'),
              h('button', { class: 'btn sm', onclick: async () => { if (await confirmBox('Mandar “' + it.name + '” para a lixeira?', 'Excluir')) { await window.cammix.galleryDelete(it.path); render(); } }, title: 'Excluir' }, icon('trash-2'))))));
      }
    };
    await render();
    const off = store.on('gallery', render);
    modal({ title: I('images', 'Galeria'), size: 'xwide', body: grid, onClose: off, actions: [
      { label: I('folder-open', 'Pasta de vídeos'), onClick: () => window.cammix.galleryFolder('video') },
      { label: I('folder-open', 'Pasta de fotos'), onClick: () => window.cammix.galleryFolder('image') },
      { label: 'Fechar', cls: 'pri', onClick: c => c() }] });
  },

  /* ---------------- celular ---------------- */
  async phone() {
    const body = h('div', { style: { display: 'grid', gap: '12px' } });
    const render = () => {
      body.innerHTML = '';
      const R = store.p.remote, info = remote.info;
      if (!info) {
        body.append(h('p', null, 'Use celulares como câmeras extras e como controle remoto (trocar cena, gravar, transmitir…), pela rede Wi-Fi.'),
          form(R, [{ type: 'text', key: 'pin', label: 'Código (opcional)', placeholder: 'ex.: 4821' }, { type: 'number', key: 'port', label: 'Porta', min: 1024, max: 65000 }], () => store.commit()),
          h('button', { class: 'btn pri', onclick: async () => { try { await remote.start(); render(); } catch {} } }, I('wifi', 'Ativar conexão com celulares')));
        return;
      }
      const url = info.urls[0] + (R.pin ? '?pin=1' : '');
      body.append(
        h('div', { style: { display: 'flex', gap: '16px', alignItems: 'center' } },
          info.qr ? h('img', { class: 'qr', src: info.qr }) : null,
          h('div', { style: { display: 'grid', gap: '6px' } },
            h('b', null, '1. Conecte o celular no mesmo Wi-Fi deste computador'),
            h('b', null, '2. Aponte a câmera do celular para o QR code'), h('span', { class: 'stat', style: { userSelect: 'text' } }, url),
            h('span', { class: 'hint' }, '3. O navegador vai avisar “conexão não particular”: toque em Avançado → Continuar (o certificado é do seu próprio computador).'),
            R.pin ? h('span', null, 'Código: ', h('b', null, R.pin)) : null,
            h('span', { class: 'hint' }, `Conectados agora: ${remote.count('camera')} câmera(s), ${remote.count('remote')} controle(s)`))),
        info.urls.length > 1 ? h('p', { class: 'hint' }, 'Outros endereços deste PC: ' + info.urls.slice(1).join('  ·  ')) : null,
        h('p', { class: 'hint' }, 'Se o Windows perguntar sobre o Firewall, permita o acesso em “Redes privadas”.'),
        h('button', { class: 'btn', onclick: async () => { await remote.stop(); render(); } }, I('wifi-off', 'Desativar')));
    };
    render();
    const off = store.on('remote', render);
    modal({ title: I('smartphone', 'Celular: câmera e controle remoto'), size: 'wide', body, onClose: off });
  },

  /* ---------------- configurações ---------------- */
  settings(tab = 'general') {
    const tabs = [['general', 'Geral'], ['vcam', 'Câmera virtual'], ['hotkeys', 'Atalhos'], ['ndi', 'NDI'], ['phone', 'Celular'], ['email', 'E-mail'], ['about', 'Sobre']];
    const nav = h('div', { class: 'mtabs' }), content = h('div', { style: { display: 'grid', gap: '12px' } });
    const show = t => { [...nav.children].forEach(b => b.classList.toggle('on', b.dataset.t === t)); content.innerHTML = ''; content.append(this['set_' + t]()); };
    tabs.forEach(([t, l]) => nav.append(h('button', { dataset: { t }, onclick: () => show(t) }, l)));
    const m = modal({ title: I('settings', 'Configurações'), size: 'wide', body: h('div', null, nav, h('div', { style: { paddingTop: '12px' } }, content)) });
    m.body.style.paddingTop = '0';
    show(tab);
  },
  set_general() {
    return h('div', null, form(store.p.output, [
      { type: 'select', key: 'res', label: 'Resolução da saída', options: Object.keys(RES).map(k => [k, `${k} (${RES[k][0]}×${RES[k][1]})`]) },
      { type: 'select', key: 'fps', label: 'Quadros por segundo', num: true, options: [[24, '24'], [25, '25'], [30, '30'], [50, '50'], [60, '60']] },
      { type: 'hint', text: 'Vale para a pré-visualização, câmera virtual, gravação, transmissão e NDI. 4K e 60 fps exigem um computador potente.' }
    ], () => { store.commit('output'); }),
      form(store.p.record, [
        { type: 'heading', label: 'Gravação' },
        { type: 'select', key: 'quality', label: 'Qualidade', options: [['baixa', 'Baixa (arquivo pequeno)'], ['media', 'Média'], ['alta', 'Alta'], ['maxima', 'Máxima']] },
        { type: 'check', key: 'withAudio', label: 'Gravar o áudio do mixer (microfone, vídeos, som do computador)' },
        { type: 'button', label: I('folder-open', 'Abrir pasta das gravações'), onClick: () => window.cammix.galleryFolder('video') }
      ], () => store.commit()));
  },
  set_vcam() {
    const box = h('div', { style: { display: 'grid', gap: '10px' } });
    const render = async () => {
      const inst = await window.cammix.vcamStatus(); store.rt.vcamInstalled = inst; store.emit('state');
      box.innerHTML = '';
      box.append(
        h('p', null, 'A ', h('b', null, 'CamMix Camera'), ' aparece como uma webcam em Zoom, Teams, Google Meet, Skype, Discord, OBS e navegadores. Tudo o que você vê na pré-visualização vai para ela.'),
        h('p', null, 'Situação: ', inst ? h('b', { style: { color: 'var(--ok)' } }, I('circle-check', 'instalada no Windows')) : h('b', { style: { color: 'var(--warn)' } }, I('circle-x', 'não instalada')),
          store.rt.vcamConnected ? ' · em uso agora por um programa' : ''),
        form(store.p.vcam, [{ type: 'check', key: 'on', label: 'Enviar a imagem para a CamMix Camera' }], () => { store.commit('state'); store.p.vcam.on ? output.vcamStart() : output.vcamStop(); }),
        inst ? h('button', { class: 'btn', onclick: async () => { const r = await window.cammix.vcamRegister(true); toast(r.ok ? 'Câmera virtual removida do Windows' : 'Não foi possível remover: ' + r.error, r.ok ? 'ok' : 'err'); render(); } }, I('trash-2', 'Remover a câmera do Windows'))
          : h('button', { class: 'btn pri', onclick: async () => { const r = await window.cammix.vcamRegister(false); toast(r.ok ? 'Câmera virtual instalada! Reabra o app de reunião.' : 'Não foi possível instalar: ' + r.error, r.ok ? 'ok' : 'err'); render(); } }, I('wrench', 'Instalar a câmera virtual (pede permissão de administrador)')),
        h('p', { class: 'hint' }, 'Dica: no app de reunião escolha “CamMix Camera” como câmera. Se a imagem aparecer espelhada só para você, é a pré-visualização do próprio app — os outros veem certo. O som continua vindo do seu microfone normal.'),
        store.rt.vcamError ? h('p', { class: 'hint warn' }, store.rt.vcamError) : null);
    };
    render(); return box;
  },
  set_hotkeys() {
    const tb = h('table', { class: 'tbl' }, h('tr', null, h('th', null, 'Ação'), h('th', null, 'Atalho'), h('th', null, 'Global')));
    for (const [action, label] of HOTKEY_ACTIONS) {
      const hk = store.p.hotkeys.find(x => x.action === action);
      const cap = h('span', { class: 'keycap', title: 'Clique e pressione as teclas. Esc limpa.' }, hk.accel || '—');
      cap.onclick = () => {
        cap.classList.add('rec'); cap.textContent = 'pressione…'; store.rt.capturingKey = true;
        const onKey = e => {
          e.preventDefault(); e.stopPropagation();
          if (e.key === 'Escape') { hk.accel = ''; }
          else { const a = accelFromEvent(e); if (!a || ['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return; const dup = store.p.hotkeys.find(x => x !== hk && x.accel === a); if (dup) dup.accel = ''; hk.accel = a; }
          document.removeEventListener('keydown', onKey, true); store.rt.capturingKey = false;
          store.commit(); hotkeys.apply(); tb.replaceWith(this.set_hotkeys());
        };
        document.addEventListener('keydown', onKey, true);
      };
      tb.append(h('tr', null, h('td', null, label), h('td', null, cap), h('td', null, h('input', { type: 'checkbox', checked: hk.global, title: 'Funciona mesmo com o CamMix em segundo plano', onchange: e => { hk.global = e.target.checked; store.commit(); hotkeys.apply(); } }))));
    }
    return h('div', null, h('p', { class: 'hint' }, 'Atalhos “globais” funcionam em qualquer programa (por exemplo, durante uma reunião no Zoom). Os outros só com o CamMix em foco. As teclas 1–9 sozinhas também trocam de cena com o CamMix em foco.'), tb);
  },
  set_ndi() {
    const P = getPaths();
    return h('div', { style: { display: 'grid', gap: '10px' } },
      h('p', null, 'NDI envia e recebe vídeo de alta qualidade pela rede local (OBS, vMix, Zoom Rooms, outros computadores).'),
      P.ndiDll ? h('p', null, I('circle-check', 'NDI encontrado no computador.')) : h('p', { class: 'hint warn' }, icon('circle-x'), ' NDI não instalado. Instale o “NDI Tools” (gratuito, em ndi.video/tools) e reinicie o CamMix.'),
      form(store.p.ndi, [{ type: 'check', key: 'out', label: 'Enviar a saída do CamMix como fonte NDI' }, { type: 'text', key: 'name', label: 'Nome na rede', live: false }],
        k => { store.commit('state'); if (k === 'out') store.p.ndi.out ? output.ndiStart() : output.ndiStop(); else if (store.rt.ndiOn) { output.ndiStop(); output.ndiStart(); } }),
      h('p', { class: 'hint' }, 'Para receber NDI, use “Adicionar fonte → NDI”.'));
  },
  set_phone() { setTimeout(() => this.phone(), 0); return h('p', { class: 'hint' }, 'Abrindo…'); },
  set_email() {
    return h('div', null, h('p', { class: 'hint' }, 'Usado pela detecção de movimento para mandar uma foto por e-mail. No Gmail, crie uma “senha de app” em myaccount.google.com/apppasswords.'),
      form(store.p.email, [
        { type: 'text', key: 'host', label: 'Servidor SMTP', placeholder: 'smtp.gmail.com' }, { type: 'number', key: 'port', label: 'Porta' },
        { type: 'text', key: 'user', label: 'Usuário' }, { type: 'password', key: 'pass', label: 'Senha' },
        { type: 'text', key: 'from', label: 'Remetente', placeholder: 'igual ao usuário' }, { type: 'text', key: 'to', label: 'Enviar para' },
        { type: 'button', label: I('mail', 'Enviar e-mail de teste'), onClick: async () => { try { await window.cammix.sendMail(store.p.email, { to: store.p.email.to, subject: 'CamMix: teste', text: 'Se você recebeu esta mensagem, os alertas por e-mail estão funcionando.' }); toast('E-mail de teste enviado', 'ok'); } catch (e) { toast('Falhou: ' + e.message, 'err', 7000); } } }
      ], () => store.commit()));
  },
  set_about() {
    const P = getPaths();
    return h('div', { style: { display: 'grid', gap: '8px' } }, h('h3', { style: { margin: 0 } }, 'CamMix ' + P.version),
      h('p', null, 'Estúdio de câmera ao vivo: cenas, camadas, efeitos, fundo virtual, máscaras, desenho, gravação, transmissão, câmera virtual, NDI e celular.'),
      h('p', { class: 'hint' }, 'Componentes de terceiros: Electron, FFmpeg (LGPL/GPL), MediaPipe (Apache 2.0), Softcam (MIT), koffi (MIT), ws, selfsigned, qrcode, nodemailer.'),
      updateBox(),
      h('p', { class: 'hint' }, 'Dados do programa: ' + P.userData));
  }
};
function updateBox() {
  const box = h('div', { class: 'callout', style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } });
  const txt = st => ({
    idle: 'Atualizações automáticas ligadas.', checking: 'Procurando atualização...', latest: 'Você está na versão mais recente.',
    downloading: 'Baixando a versão ' + st.version + '... ' + (st.percent || 0) + '%', ready: 'Versão ' + st.version + ' baixada. Ela é instalada ao fechar o CamMix.',
    error: 'Não foi possível procurar atualização agora.', dev: 'Atualização automática só funciona no app instalado.'
  })[st.status] || '';
  const render = st => {
    box.innerHTML = '';
    box.append(h('span', { style: { flex: 1 } }, txt(st)));
    if (st.status === 'ready') box.append(h('button', { class: 'btn pri', onclick: () => window.cammix.updateRestart() }, I('refresh-cw', 'Reiniciar e atualizar')));
    else if (st.status !== 'checking' && st.status !== 'downloading') box.append(h('button', { class: 'btn', onclick: async () => render(await window.cammix.updateCheck()) }, I('refresh-cw', 'Verificar agora')));
  };
  window.cammix.updateState().then(render);
  const off = store.on('update', () => { if (!box.isConnected) { off(); return; } render(store.rt.update); });
  return box;
}
function itemFor(p) { const ext = p.split('.').pop().toLowerCase(); return { path: p, kind: VIDEO_EXT.includes(ext) ? 'video' : 'image', dur: VIDEO_EXT.includes(ext) ? 0 : 6 }; }
