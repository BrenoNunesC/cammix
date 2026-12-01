// Captura a página do celular (para conferir o visual)
const { app, BrowserWindow } = require('electron');
const http = require('http'), fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'renderer', 'phone');
const out = process.argv[2];
app.whenReady().then(async () => {
  const srv = http.createServer((q, r) => {
    const f = path.join(dir, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
    r.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); r.end(fs.readFileSync(f));
  }).listen(8799);
  const w = new BrowserWindow({ show: false, width: 400, height: 860 });
  await w.loadURL('http://127.0.0.1:8799/');
  // mostra a tela do controle remoto com um estado de exemplo
  await w.webContents.executeJavaScript(`document.querySelector('#home').insertAdjacentHTML('afterend','');document.querySelector('#remote').classList.remove('hidden');true`);
  setTimeout(async () => { fs.writeFileSync(out, (await w.webContents.capturePage()).toPNG()); srv.close(); app.quit(); }, 1200);
});
