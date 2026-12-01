const { app, BrowserWindow, session } = require('electron');
const http = require('http'); const fs = require('fs'); const path = require('path');
const page = `<!doctype html><html><head><meta charset=utf-8><style>html,body{margin:0;height:100%;background:#000;overflow:hidden}#p{width:100vw;height:100vh}</style></head><body><div id=p></div>
<script src="https://www.youtube.com/iframe_api"></script><script>
var player;function onYouTubeIframeAPIReady(){var q=new URLSearchParams(location.search);player=new YT.Player('p',{videoId:q.get('v'),playerVars:{autoplay:1,controls:0,rel:0,playsinline:1,mute:1,origin:location.origin},events:{onReady:e=>e.target.playVideo()}});}
</script></body></html>`;
app.whenReady().then(async () => {
  const srv = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(page); }).listen(0, '127.0.0.1');
  await new Promise(r => srv.on('listening', r));
  const port = srv.address().port;
  const y = new BrowserWindow({ show: false, width: 640, height: 360, webPreferences: { offscreen: true, partition: 'persist:t2', autoplayPolicy: 'no-user-gesture-required' } });
  y.webContents.setFrameRate(10);
  let n = 0, last; y.webContents.on('paint', (e, d, img) => { n++; last = img; });
  y.loadURL(`http://127.0.0.1:${port}/yt.html?v=aqz-KE-bpKQ`);
  setTimeout(async () => {
    const st = await y.webContents.executeJavaScript("player&&player.getPlayerState?{s:player.getPlayerState(),t:player.getCurrentTime(),d:player.getDuration()}:'sem player'");
    console.log('paints', n, JSON.stringify(st));
    if (last) fs.writeFileSync(path.join(__dirname, 'yt2.png'), last.toPNG());
    app.quit();
  }, 15000);
});
