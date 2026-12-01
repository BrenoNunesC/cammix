// Ponte segura entre a interface e o processo principal.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (ch, fn) => { const h = (_e, ...a) => fn(...a); ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h); };
const inv = (ch, ...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('cammix', {
  paths: () => inv('app:paths'),
  quit: () => inv('app:quit'),
  focus: () => inv('app:focus'),
  onBeforeQuit: fn => on('app:before-quit', fn),
  updateState: () => inv('update:state'),
  updateCheck: () => inv('update:check'),
  updateRestart: () => inv('update:restart'),
  onUpdate: fn => on('update:state', fn),

  loadProject: () => inv('project:load'),
  saveProject: json => inv('project:save', json),
  exportProject: json => inv('project:export', json),
  importProject: () => inv('project:import'),
  openFiles: o => inv('dialog:openFiles', o),
  readFile: p => inv('file:read', p),
  pathForFile: f => webUtils.getPathForFile(f),

  captureSources: () => inv('capture:sources'),
  prepareCapture: p => inv('capture:prepare', p),

  webOpen: (id, o) => inv('web:open', id, o),
  webClose: id => inv('web:close', id),
  webExec: (id, code) => inv('web:exec', id, code),
  webMute: (id, m) => inv('web:mute', id, m),
  webResize: (id, w, h) => inv('web:resize', id, w, h),
  onWebFrame: fn => on('web:frame', fn),
  onWebStatus: fn => on('web:status', fn),

  gallerySave: (kind, name, buf) => inv('gallery:save', kind, name, buf),
  galleryList: () => inv('gallery:list'),
  galleryOpen: f => inv('gallery:open', f),
  galleryReveal: f => inv('gallery:reveal', f),
  galleryFolder: k => inv('gallery:folder', k),
  galleryDelete: f => inv('gallery:delete', f),

  setHotkeys: list => inv('hotkeys:set', list),
  onHotkey: fn => on('hotkey', fn),
  notify: (t, b) => inv('notify', t, b),
  openExternal: url => inv('app:openExternal', url),
  sendMail: (cfg, msg) => inv('mail:send', cfg, msg),

  vcamStatus: () => inv('vcam:status'),
  vcamRegister: unreg => inv('vcam:register', unreg),

  overlayToggle: f => inv('overlay:toggle', f),
  overlayState: st => ipcRenderer.send('overlay:state', st),
  overlayFrame: jpg => ipcRenderer.send('overlay:frame', jpg),
  overlayCommand: cmd => ipcRenderer.send('overlay:command', cmd),
  overlayResize: (w, h) => ipcRenderer.send('overlay:resize', w, h),
  onOverlayState: fn => on('overlay:state', fn),
  onOverlayFrame: fn => on('overlay:frame', fn),
  onOverlayClosed: fn => on('overlay:closed', fn),
  onCommand: fn => on('command', fn),

  remoteStart: o => inv('remote:start', o),
  remoteStop: () => inv('remote:stop'),
  remoteSend: (id, d) => ipcRenderer.send('remote:send', id, d),
  remoteBroadcast: (role, d) => ipcRenderer.send('remote:broadcast', role, d),
  onRemote: fn => on('remote:event', fn)
});
