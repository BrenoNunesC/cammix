// Atualização automática pelas Releases do GitHub (electron-updater).
const { app, ipcMain } = require('electron');

let autoUpdater = null;
let win = null;
let restartAfterQuit = false;
const state = { status: 'idle', version: '', percent: 0, error: '' };

function send() { if (win && !win.isDestroyed()) win.webContents.send('update:state', state); }
function set(o) { Object.assign(state, o); send(); }

function check() {
  if (!autoUpdater) return;
  autoUpdater.checkForUpdates().catch(e => set({ status: 'error', error: String(e && e.message || e) }));
}

function setup(getWin) {
  ipcMain.handle('update:state', () => state);
  ipcMain.handle('update:check', () => { if (!autoUpdater) set({ status: 'dev' }); else check(); return state; });
  // a interface salva o projeto e depois pede para fechar; o fechamento instala e reabre
  ipcMain.handle('update:restart', () => { restartAfterQuit = true; const w = getWin(); if (w) w.close(); else install(); });

  if (!app.isPackaged) { state.status = 'dev'; return; }
  try { ({ autoUpdater } = require('electron-updater')); } catch { state.status = 'dev'; return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => set({ status: 'checking', error: '' }));
  autoUpdater.on('update-available', i => set({ status: 'downloading', version: i.version, percent: 0 }));
  autoUpdater.on('update-not-available', () => set({ status: 'latest' }));
  autoUpdater.on('download-progress', p => set({ status: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', i => set({ status: 'ready', version: i.version, percent: 100 }));
  autoUpdater.on('error', e => set({ status: 'error', error: String(e && e.message || e) }));

  setTimeout(check, 8000);
  setInterval(check, 4 * 60 * 60 * 1000);
}

function attach(w) { win = w; }
function wantsRestart() { return restartAfterQuit && state.status === 'ready'; }
function install() { if (autoUpdater) autoUpdater.quitAndInstall(true, true); else app.quit(); }

module.exports = { setup, attach, wantsRestart, install };
