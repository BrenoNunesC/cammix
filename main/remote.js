// Servidor HTTPS + WebSocket para o celular (câmera extra e controle remoto) na rede local.
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');

let server = null, wss = null, cbs = null, nextId = 1;
const clients = new Map(); // id -> { ws, role, name }

function lanIPs() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (/vEthernet|VirtualBox|VMware|WSL|Hyper-V|Loopback/i.test(name)) continue;
      out.push(a.address);
    }
  }
  const score = ip => ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3;
  return out.sort((a, b) => score(a) - score(b));
}

async function certificate(userData) {
  const f = path.join(userData, 'remote-cert.json');
  try { const c = JSON.parse(fs.readFileSync(f, 'utf8')); if (c.key && c.cert && c.expires > Date.now() + 864e5) return c; } catch {}
  const selfsigned = require('selfsigned');
  const res = await selfsigned.generate([{ name: 'commonName', value: 'CamMix' }], { days: 825, keySize: 2048, algorithm: 'sha256' });
  const c = { key: res.private, cert: res.cert, expires: Date.now() + 800 * 864e5 };
  fs.writeFileSync(f, JSON.stringify(c));
  return c;
}

async function start(opts, callbacks) {
  if (server) return info(opts.port);
  cbs = callbacks;
  const { key, cert } = await certificate(callbacks.userData);
  const pub = path.join(callbacks.rendererDir, 'phone');
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
  server = https.createServer({ key, cert }, (req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/' || p === '') p = '/index.html';
    const file = path.normalize(path.join(pub, p));
    if (!file.startsWith(pub)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('404'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(data);
    });
  });
  wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4 * 1024 * 1024 });
  wss.on('connection', ws => {
    const id = nextId++;
    clients.set(id, { ws, role: 'unknown', name: '' });
    ws.on('message', raw => {
      let msg; try { msg = JSON.parse(raw); } catch { return; }
      const c = clients.get(id);
      if (msg.type === 'hello') {
        if (opts.pin && String(msg.pin || '') !== String(opts.pin)) { ws.send(JSON.stringify({ type: 'denied' })); ws.close(); return; }
        c.role = msg.role === 'camera' ? 'camera' : 'remote'; c.name = String(msg.name || '').slice(0, 40) || ('Celular ' + id);
        ws.send(JSON.stringify({ type: 'welcome', id }));
        cbs.onEvent({ type: 'join', id, role: c.role, name: c.name });
        return;
      }
      if (c.role === 'unknown') return;
      cbs.onEvent({ type: 'msg', id, role: c.role, data: msg });
    });
    ws.on('close', () => { const c = clients.get(id); clients.delete(id); if (c && c.role !== 'unknown') cbs.onEvent({ type: 'leave', id, role: c.role, name: c.name }); });
    ws.on('error', () => {});
  });
  await new Promise((res, rej) => {
    server.once('error', rej);
    server.listen(opts.port || 8766, '0.0.0.0', res);
  });
  return info(server.address().port);
}

async function info(port) {
  const qrcode = require('qrcode');
  const ips = lanIPs();
  const urls = ips.map(ip => `https://${ip}:${port}/`);
  const qr = urls[0] ? await qrcode.toDataURL(urls[0], { margin: 1, width: 240 }) : '';
  return { running: true, port, urls, qr };
}

function stop() {
  for (const c of clients.values()) try { c.ws.close(); } catch {}
  clients.clear();
  if (wss) wss.close(); wss = null;
  if (server) server.close(); server = null;
  return true;
}
function sendTo(id, data) { const c = clients.get(id); if (c && c.ws.readyState === 1) c.ws.send(JSON.stringify(data)); }
function broadcast(role, data) {
  const s = JSON.stringify(data);
  for (const c of clients.values()) if ((!role || c.role === role) && c.ws.readyState === 1) c.ws.send(s);
}

module.exports = { start, stop, sendTo, broadcast };
