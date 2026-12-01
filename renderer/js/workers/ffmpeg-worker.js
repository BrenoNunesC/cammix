// Worker com Node: grava arquivos em disco e alimenta o ffmpeg para transmissão RTMP
const fs = require('fs');
const { spawn } = require('child_process');
let file = null, proc = null, log = [], stopping = false, pending = Promise.resolve();
const post = m => postMessage(m);

function writeFile(buf) {
  return new Promise(res => { if (!file) return res(); file.write(Buffer.from(buf), res); });
}

onmessage = e => {
  const m = e.data;
  switch (m.type) {
    case 'file-start':
      file = fs.createWriteStream(m.path);
      file.on('error', err => post({ type: 'error', message: 'Erro ao gravar: ' + err.message }));
      post({ type: 'file-started', path: m.path });
      break;
    case 'file-chunk': pending = pending.then(() => writeFile(m.buf)); break;
    case 'file-stop':
      pending = pending.then(() => new Promise(res => { if (!file) return res(); file.end(res); })).then(() => { file = null; post({ type: 'file-done', path: m.path }); });
      break;

    case 'stream-start': {
      log = []; stopping = false;
      proc = spawn(m.ffmpeg, m.args, { windowsHide: true });
      proc.stdin.on('error', () => {});
      proc.stderr.setEncoding('utf8');
      let kv = {}, bytes = 0, t0 = Date.now();
      self.countBytes = n => { bytes += n; };
      proc.stderr.on('data', d => {
        for (const line of d.split(/\r|\n/)) {
          if (!line.trim()) continue;
          const m2 = /^(\w+)=(.*)$/.exec(line.trim());
          if (m2 && !line.includes(' ')) {
            kv[m2[1]] = m2[2];
            if (m2[1] === 'progress') {
              const now = Date.now(), kbps = Math.round(bytes * 8 / Math.max(1, now - t0)); bytes = 0; t0 = now;
              post({ type: 'stats', frame: +kv.frame || 0, fps: +kv.fps || 0, kbps, speed: parseFloat(kv.speed) || 0 });
              kv = {};
            }
          } else { log.push(line); if (log.length > 40) log.shift(); }
        }
      });
      proc.on('error', err => post({ type: 'stream-exit', code: -1, log: err.message }));
      proc.on('close', code => { post({ type: 'stream-exit', code, stopping, log: log.slice(-12).join('\n') }); proc = null; });
      post({ type: 'stream-started' });
      break;
    }
    case 'stream-chunk':
      if (proc && proc.stdin.writable) { proc.stdin.write(Buffer.from(m.buf)); if (self.countBytes) self.countBytes(m.buf.byteLength); }
      break;
    case 'stream-stop':
      stopping = true;
      if (proc) { try { proc.stdin.end(); } catch {} const p = proc; setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, 5000); }
      break;
  }
};
