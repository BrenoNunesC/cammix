// Simula um celular: abre a página do CamMix com câmera falsa e conecta como câmera (e outro como controle)
const { app, BrowserWindow } = require('electron');
app.commandLine.appendSwitch('ignore-certificate-errors');
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
app.setPath('userData', require('path').join(require('os').tmpdir(), 'cammix-phone-sim'));
const url = process.argv[2];
app.whenReady().then(async () => {
  const mk = () => new BrowserWindow({ show: false, width: 420, height: 800 });
  const cam = mk(), rem = mk();
  cam.webContents.on('console-message', e => console.log('[cel-cam]', e.message));
  await cam.loadURL(url); await rem.loadURL(url);
  await cam.webContents.executeJavaScript("document.querySelector('#name').value='Celular Teste';document.querySelector('#goCam').click();true");
  await rem.webContents.executeJavaScript("document.querySelector('#name').value='Controle';document.querySelector('#goRemote').click();true");
  setTimeout(async () => {
    console.log('[cel-cam] status:', await cam.webContents.executeJavaScript("document.querySelector('#camSt').textContent"));
    // controle remoto: muda para a cena 3
    console.log('[controle] cenas:', await rem.webContents.executeJavaScript("[...document.querySelectorAll('#scenes button')].map(b=>b.textContent).join(' | ')"));
    await rem.webContents.executeJavaScript("document.querySelectorAll('#scenes button')[2].click();true");
    setTimeout(() => app.quit(), 20000);
  }, 9000);
});
