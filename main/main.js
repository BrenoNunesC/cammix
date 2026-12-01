// CamMix — processo principal (Electron)
const {
  app, BrowserWindow, protocol, net, ipcMain, session, desktopCapturer, globalShortcut,
  Tray, Menu, nativeImage, dialog, shell, Notification
} = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');
const remote = require('./remote');
const media = require('./media-protocol');
const updater = require('./updater');

const ROOT = path.join(__dirname, '..');
const RENDERER = path.join(ROOT, 'renderer');
const VCAM_CLSID = '{6C3A9E51-2B7D-4F1E-9A3C-C4A11E5D2F70}';

app.setAppUserModelId('app.cammix');
// a saída (câmera virtual, gravação) não pode desacelerar quando o CamMix fica atrás do Meet/Zoom ou minimizado
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,IntensiveWakeUpThrottling');
// diagnóstico: perfil separado e captura de tela automática (usado em testes)
if (process.env.CAMMIX_PROFILE) app.setPath('userData', process.env.CAMMIX_PROFILE);
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  { scheme: 'media', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, bypassCSP: true } }
]);

let win = null, overlayWin = null, tray = null;
const webSources = new Map();      // id -> BrowserWindow offscreen
let pendingCapture = null;         // { id, audio }
let quitting = false;

/* ---------------- caminhos ---------------- */
function unpacked(p) { return p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep); }
function resourcesDir() { return app.isPackaged ? process.resourcesPath : path.join(ROOT, 'build-resources'); }
function paths() {
  const videos = path.join(app.getPath('videos'), 'CamMix');
  const pictures = path.join(app.getPath('pictures'), 'CamMix');
  fs.mkdirSync(videos, { recursive: true }); fs.mkdirSync(pictures, { recursive: true });
  const ndiDir = process.env.NDI_RUNTIME_DIR_V6 || process.env.NDI_RUNTIME_DIR_V5 || '';
  const ndiDll = ndiDir ? path.join(ndiDir, 'Processing.NDI.Lib.x64.dll') : '';
  return {
    userData: app.getPath('userData'),
    videos, pictures,
    koffi: unpacked(require.resolve('koffi')),
    ffmpeg: unpacked(require('ffmpeg-static')),
    vcamDll: path.join(resourcesDir(), 'vcam', 'x64', 'cammixcam.dll'),
    ndiDll: ndiDll && fs.existsSync(ndiDll) ? ndiDll : '',
    isPackaged: app.isPackaged,
    version: app.getVersion()
  };
}

/* ---------------- janela principal ---------------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 920, minWidth: 1100, minHeight: 680,
    backgroundColor: '#0e1014', show: false, title: 'CamMix',
    icon: path.join(ROOT, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false,
      nodeIntegrationInWorker: true, sandbox: false,
      backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required'
    }
  });
  Menu.setApplicationMenu(null);
  win.loadURL('app://cammix/index.html');
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.on('close', e => {
    if (!quitting) { e.preventDefault(); win.webContents.send('app:before-quit'); setTimeout(() => { quitting = true; doQuit(); }, 6000); }
  });
  win.on('closed', () => { win = null; });
  updater.attach(win);
  win.webContents.on('render-process-gone', (_e, d) => console.error('renderer morreu', d));
  if (!app.isPackaged || process.env.CAMMIX_DEBUG) win.webContents.on('console-message', (e) => {
    const lvl = e.level ?? 0, msg = e.message ?? '';
    if (process.env.CAMMIX_DEBUG || lvl === 'warning' || lvl === 'error' || lvl >= 2) console.log('[renderer]', lvl, msg, e.sourceId ? `(${String(e.sourceId).split('/').pop()}:${e.lineNumber})` : '');
  });
  if (process.env.CAMMIX_SHOT) {
    const [file, ms, js] = process.env.CAMMIX_SHOT.split('|');
    setTimeout(async () => {
      try {
        if (js) console.log('[eval]', JSON.stringify(await win.webContents.executeJavaScript(js, true)));
        fs.writeFileSync(file, (await win.webContents.capturePage()).toPNG());
        console.log('[shot] ok', file);
      } catch (e) { console.log('[shot] erro', e.message); }
      if (!process.env.CAMMIX_KEEP) { quitting = true; app.quit(); }
    }, +ms || 9000);
  }
}
function send(ch, ...a) { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); }

/* ---------------- protocolos ---------------- */
function setupProtocols() {
  protocol.handle('app', req => {
    const u = new URL(req.url);
    let p = decodeURIComponent(u.pathname);
    if (p === '/' || !p) p = '/index.html';
    const file = path.normalize(path.join(RENDERER, p));
    if (!file.startsWith(RENDERER)) return new Response('proibido', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  protocol.handle('media', req => media.handle(req));
}

/* ---------------- permissões e captura de tela ---------------- */
function setupSession() {
  const s = session.defaultSession;
  s.setPermissionRequestHandler((_wc, perm, cb) => cb(['media', 'display-capture', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen'].includes(perm)));
  s.setPermissionCheckHandler(() => true);
  s.setDisplayMediaRequestHandler(async (_req, cb) => {
    const p = pendingCapture; pendingCapture = null;
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
    let video = p && p.id ? sources.find(x => x.id === p.id) : null;
    if (!video) video = sources.find(x => x.id.startsWith('screen')) || sources[0];
    cb(p && p.audio ? { video, audio: 'loopback' } : { video });
  }, { useSystemPicker: false });

  // Sessão separada para páginas web/YouTube como fonte
  const web = session.fromPartition('persist:websrc');
  web.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'fullscreen'));
}

/* ---------------- página local que hospeda o player do YouTube ----------------
   O YouTube recusa o player aberto sozinho (erro 152); embutido numa página http local ele funciona. */
let ytPort = 0;
const YT_PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#000;overflow:hidden}#p{width:100vw;height:100vh}</style></head>
<body><div id="p"></div><script src="https://www.youtube.com/iframe_api"></script><script>
var q=new URLSearchParams(location.search),player,ready=false;
function onYouTubeIframeAPIReady(){player=new YT.Player('p',{videoId:q.get('v'),playerVars:{autoplay:1,controls:0,rel:0,playsinline:1,modestbranding:1,iv_load_policy:3,disablekb:1,start:+q.get('start')||0,mute:q.get('mute')==='1'?1:0,origin:location.origin},
events:{onReady:function(e){ready=true;e.target.setVolume(+q.get('vol')||100);e.target.playVideo();},onStateChange:function(e){if(e.data===0&&q.get('loop')==='1'){player.seekTo(0);player.playVideo();}}}});}
window.cmd=function(a,v){if(!ready)return null;switch(a){case'toggle':player.getPlayerState()===1?player.pauseVideo():player.playVideo();break;case'play':player.playVideo();break;case'pause':player.pauseVideo();break;
case'seek':player.seekTo(v,true);break;case'rel':player.seekTo(player.getCurrentTime()+v,true);break;case'vol':player.setVolume(v);break;case'mute':v?player.mute():player.unMute();break;case'load':player.loadVideoById(v.id,v.start||0);break;}
return {state:player.getPlayerState(),t:player.getCurrentTime(),d:player.getDuration(),vol:player.getVolume(),muted:player.isMuted(),title:(player.getVideoData()||{}).title||''};};
</script></body></html>`;
function startYtHost() {
  return new Promise(res => {
    const srv = require('http').createServer((req, r) => {
      if (!req.url.startsWith('/yt.html')) { r.writeHead(404); return r.end(); }
      r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(YT_PAGE);
    });
    srv.listen(0, '127.0.0.1', () => { ytPort = srv.address().port; res(); });
  });
}
function youtubeUrl(o) {
  const p = new URLSearchParams({ v: o.videoId, start: String(o.start || 0), loop: o.loop ? '1' : '0', vol: String(o.volume ?? 100), mute: o.muted ? '1' : '0' });
  return `http://127.0.0.1:${ytPort}/yt.html?${p}`;
}

/* ---------------- fontes web (offscreen) ---------------- */
function openWeb(id, o) {
  closeWeb(id);
  const w = new BrowserWindow({
    show: false, width: o.width || 1280, height: o.height || 720, frame: false, useContentSize: true,
    webPreferences: {
      offscreen: true, partition: 'persist:websrc', contextIsolation: true, sandbox: true,
      backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', zoomFactor: 1
    }
  });
  w.webContents.setFrameRate(o.fps || 30);
  w.webContents.setAudioMuted(!!o.muted);
  let busy = false;
  w.webContents.on('paint', (_e, _dirty, image) => {
    if (busy || !win) return;
    const s = image.getSize(); if (!s.width) return;
    busy = true;
    send('web:frame', id, image.toBitmap(), s.width, s.height);
    setImmediate(() => { busy = false; });
  });
  const css = o.css || '';
  w.webContents.on('did-finish-load', () => {
    if (css) w.webContents.insertCSS(css).catch(() => {});
    send('web:status', id, { loaded: true, title: w.webContents.getTitle() });
  });
  w.webContents.on('did-fail-load', (_e, code, desc) => send('web:status', id, { error: desc || String(code) }));
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.loadURL(o.videoId ? youtubeUrl(o) : o.url).catch(e => send('web:status', id, { error: e.message }));
  webSources.set(id, w);
  return true;
}
function closeWeb(id) { const w = webSources.get(id); if (w && !w.isDestroyed()) w.destroy(); webSources.delete(id); }
async function execWeb(id, code) {
  const w = webSources.get(id); if (!w || w.isDestroyed()) return null;
  try { return await w.webContents.executeJavaScript(code, true); } catch (e) { return { error: e.message }; }
}

/* ---------------- câmera virtual: registro ---------------- */
function vcamRegistered() {
  return new Promise(res => {
    execFile('reg', ['query', `HKCR\\CLSID\\${VCAM_CLSID}\\InprocServer32`], { windowsHide: true }, (err, out) => res(!err && /cammixcam\.dll/i.test(out)));
  });
}
function vcamRegister(unregister) {
  const dll = paths().vcamDll;
  if (!fs.existsSync(dll)) return Promise.resolve({ ok: false, error: 'Arquivo da câmera virtual não encontrado: ' + dll });
  const args = `${unregister ? '/u ' : ''}/s "${dll}"`;
  const ps = `Start-Process -FilePath "$env:WINDIR\\System32\\regsvr32.exe" -ArgumentList '${args.replace(/'/g, "''")}' -Verb RunAs -Wait`;
  return new Promise(res => execFile('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true }, async err => {
    res({ ok: !err && (unregister ? !(await vcamRegistered()) : await vcamRegistered()), error: err ? 'Permissão negada' : '' });
  }));
}

/* ---------------- atalhos globais ---------------- */
function setHotkeys(list) {
  globalShortcut.unregisterAll();
  const failed = [];
  for (const h of list || []) {
    if (!h.global || !h.accel) continue;
    try { if (!globalShortcut.register(h.accel, () => send('hotkey', h.action))) failed.push(h.accel); }
    catch { failed.push(h.accel); }
  }
  return failed;
}

/* ---------------- painel flutuante ---------------- */
function toggleOverlay(force) {
  if (overlayWin && !overlayWin.isDestroyed()) {
    if (force === true) { overlayWin.show(); return true; }
    overlayWin.close(); return false;
  }
  if (force === false) return false;
  overlayWin = new BrowserWindow({
    width: 300, height: 470, frame: false, transparent: true, resizable: true, alwaysOnTop: true,
    skipTaskbar: false, title: 'CamMix — Painel', minWidth: 220, minHeight: 300,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false }
  });
  overlayWin.setAlwaysOnTop(true, 'floating');
  overlayWin.loadURL('app://cammix/overlay.html');
  overlayWin.on('closed', () => { overlayWin = null; send('overlay:closed'); });
  return true;
}

/* ---------------- IPC ---------------- */
function setupIPC() {
  ipcMain.handle('app:paths', () => paths());
  ipcMain.handle('app:quit', () => { quitting = true; doQuit(); });
  ipcMain.handle('app:openExternal', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
  ipcMain.handle('app:focus', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

  ipcMain.handle('project:load', () => {
    const f = path.join(app.getPath('userData'), 'project.json');
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
  });
  ipcMain.handle('project:save', (_e, data) => {
    const f = path.join(app.getPath('userData'), 'project.json');
    fs.writeFileSync(f + '.tmp', data); fs.renameSync(f + '.tmp', f); return true;
  });
  ipcMain.handle('project:export', async (_e, data) => {
    const r = await dialog.showSaveDialog(win, { title: 'Exportar projeto', defaultPath: 'meu-projeto.cammix', filters: [{ name: 'Projeto CamMix', extensions: ['cammix'] }] });
    if (r.canceled) return null; fs.writeFileSync(r.filePath, data); return r.filePath;
  });
  ipcMain.handle('project:import', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Importar projeto', filters: [{ name: 'Projeto CamMix', extensions: ['cammix', 'json'] }], properties: ['openFile'] });
    if (r.canceled) return null; return fs.readFileSync(r.filePaths[0], 'utf8');
  });
  ipcMain.handle('dialog:openFiles', async (_e, o) => {
    const r = await dialog.showOpenDialog(win, { title: o.title, filters: o.filters, properties: ['openFile', ...(o.multi ? ['multiSelections'] : [])] });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('file:read', (_e, p) => fs.readFileSync(p));

  ipcMain.handle('capture:sources', async () => {
    const list = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: true });
    return list.filter(s => s.name !== 'CamMix — Painel').map(s => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL(), icon: s.appIcon ? s.appIcon.toDataURL() : '' }));
  });
  ipcMain.handle('capture:prepare', (_e, p) => { pendingCapture = p; return true; });

  ipcMain.handle('web:open', (_e, id, o) => openWeb(id, o));
  ipcMain.handle('web:close', (_e, id) => closeWeb(id));
  ipcMain.handle('web:exec', (_e, id, code) => execWeb(id, code));
  ipcMain.handle('web:mute', (_e, id, m) => { const w = webSources.get(id); if (w) w.webContents.setAudioMuted(m); });
  ipcMain.handle('web:resize', (_e, id, w, h) => { const b = webSources.get(id); if (b) b.setContentSize(w, h); });

  ipcMain.handle('gallery:save', (_e, kind, name, buf) => {
    const dir = kind === 'video' ? paths().videos : paths().pictures;
    const f = path.join(dir, name); fs.writeFileSync(f, Buffer.from(buf)); return f;
  });
  ipcMain.handle('gallery:list', () => {
    const p = paths(), out = [];
    for (const [dir, kind] of [[p.videos, 'video'], [p.pictures, 'image']]) {
      for (const n of fs.readdirSync(dir)) {
        const f = path.join(dir, n), st = fs.statSync(f);
        if (st.isFile() && /\.(mp4|webm|mkv|png|jpe?g)$/i.test(n)) out.push({ path: f, name: n, kind, size: st.size, time: st.mtimeMs });
      }
    }
    return out.sort((a, b) => b.time - a.time);
  });
  ipcMain.handle('gallery:open', (_e, f) => shell.openPath(f));
  ipcMain.handle('gallery:reveal', (_e, f) => shell.showItemInFolder(f));
  ipcMain.handle('gallery:folder', (_e, kind) => shell.openPath(kind === 'video' ? paths().videos : paths().pictures));
  ipcMain.handle('gallery:delete', (_e, f) => shell.trashItem(f));

  ipcMain.handle('hotkeys:set', (_e, list) => setHotkeys(list));
  ipcMain.handle('notify', (_e, title, body) => { new Notification({ title, body, icon: path.join(ROOT, 'assets', 'icon.png') }).show(); });
  ipcMain.handle('mail:send', async (_e, cfg, msg) => {
    const nodemailer = require('nodemailer');
    const t = nodemailer.createTransport({ host: cfg.host, port: +cfg.port || 587, secure: +cfg.port === 465, auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined });
    await t.sendMail({
      from: cfg.from || cfg.user, to: msg.to, subject: msg.subject, text: msg.text,
      attachments: msg.image ? [{ filename: 'movimento.jpg', content: Buffer.from(msg.image) }] : []
    });
    return true;
  });

  ipcMain.handle('vcam:status', () => vcamRegistered());
  ipcMain.handle('vcam:register', (_e, unreg) => vcamRegister(unreg));

  ipcMain.handle('overlay:toggle', (_e, force) => toggleOverlay(force));
  ipcMain.on('overlay:state', (_e, st) => { if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('overlay:state', st); });
  ipcMain.on('overlay:frame', (_e, jpg) => { if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('overlay:frame', jpg); });
  ipcMain.on('overlay:command', (_e, cmd) => send('command', cmd));
  ipcMain.on('overlay:resize', (_e, w, h) => { if (overlayWin) overlayWin.setSize(w, h); });

  ipcMain.handle('remote:start', (_e, o) => remote.start(o, {
    onEvent: ev => send('remote:event', ev),
    rendererDir: RENDERER, userData: app.getPath('userData')
  }));
  ipcMain.handle('remote:stop', () => remote.stop());
  ipcMain.on('remote:send', (_e, id, data) => remote.sendTo(id, data));
  ipcMain.on('remote:broadcast', (_e, role, data) => remote.broadcast(role, data));
}

/* ---------------- bandeja ---------------- */
function setupTray() {
  const img = nativeImage.createFromPath(path.join(ROOT, 'assets', 'icon.png')).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('CamMix');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Mostrar CamMix', click: () => { if (win) { win.show(); win.focus(); } } },
    { label: 'Painel flutuante', click: () => toggleOverlay() },
    { type: 'separator' },
    { label: 'Sair', click: () => { if (win) win.close(); else app.quit(); } }
  ]));
  tray.on('double-click', () => { if (win) { win.show(); win.focus(); } });
}

/* ---------------- ciclo de vida ---------------- */
function doQuit() { if (updater.wantsRestart()) updater.install(); else app.quit(); }
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
app.whenReady().then(async () => {
  setupProtocols(); setupSession(); setupIPC(); updater.setup(() => win);
  await startYtHost();
  createWindow(); setupTray();
});
app.on('will-quit', () => { globalShortcut.unregisterAll(); remote.stop(); for (const id of webSources.keys()) closeWeb(id); });
app.on('window-all-closed', () => app.quit());
