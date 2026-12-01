const { app, BrowserWindow, protocol, net, session } = require('electron');
const path = require('path'); const fs=require('fs'); const { pathToFileURL } = require('url');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
app.whenReady().then(async () => {
  protocol.handle('app', req => net.fetch(pathToFileURL(path.join(__dirname, new URL(req.url).pathname)).toString()));
  const w = new BrowserWindow({ show: false, webPreferences: { nodeIntegrationInWorker: true, sandbox: false, contextIsolation: true } });
  w.webContents.on('console-message', (e, l, m) => console.log('[page]', m));
  w.loadURL('app://x/smoke.html');
  // YouTube offscreen
  const web = session.fromPartition('persist:t');
  web.webRequest.onBeforeSendHeaders({ urls: ['*://*.youtube.com/*','*://*.googlevideo.com/*'] }, (d, cb) => { if(!d.requestHeaders.Referer) d.requestHeaders.Referer='https://www.youtube.com/'; cb({ requestHeaders: d.requestHeaders }); });
  const y = new BrowserWindow({ show: false, width: 640, height: 360, webPreferences: { offscreen: true, partition: 'persist:t', autoplayPolicy: 'no-user-gesture-required' } });
  y.webContents.setFrameRate(10); y.webContents.setAudioMuted(true);
  let n = 0, last;
  y.webContents.on('paint', (e, d, img) => { n++; last = img; });
  y.loadURL('https://www.youtube.com/embed/aqz-KE-bpKQ?autoplay=1&mute=1&controls=0', { httpReferrer: 'https://www.youtube.com/' });
  setTimeout(async () => {
    const st = await y.webContents.executeJavaScript("(()=>{const v=document.querySelector('video');return v?{t:v.currentTime,p:v.paused,w:v.videoWidth,err:document.querySelector('.ytp-error')?.innerText||''}:{none:document.body.innerText.slice(0,200)}})()");
    console.log('paints', n, 'size', last && last.getSize(), JSON.stringify(st));
    if (last) fs.writeFileSync(path.join(__dirname, 'yt.png'), last.toPNG());
    app.quit();
  }, 15000);
});
