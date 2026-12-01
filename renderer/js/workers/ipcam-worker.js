// Worker com Node: lê câmera IP (RTSP/HTTP/MJPEG) pelo ffmpeg e entrega quadros
const { spawn } = require('child_process');
let proc = null, stopped = false, cfg = null, busy = false, retry = null;

function start() {
  const { ffmpeg, url, transport, w, h, fps } = cfg;
  const args = ['-hide_banner', '-loglevel', 'error'];
  if (/^rtsps?:/i.test(url)) args.push('-rtsp_transport', transport || 'tcp');
  args.push('-fflags', 'nobuffer', '-flags', 'low_delay', '-i', url,
    '-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,fps=${fps}`,
    '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1');
  proc = spawn(ffmpeg, args, { windowsHide: true });
  const size = w * h * 4;
  let buf = Buffer.allocUnsafe(size), off = 0, err = '';
  proc.stdout.on('data', chunk => {
    let p = 0;
    while (p < chunk.length) {
      const n = Math.min(size - off, chunk.length - p);
      chunk.copy(buf, off, p, p + n); off += n; p += n;
      if (off === size) {
        off = 0;
        if (!busy) {
          busy = true;
          const img = new ImageData(new Uint8ClampedArray(buf.buffer.slice(buf.byteOffset, buf.byteOffset + size)), w, h);
          createImageBitmap(img).then(bmp => { postMessage({ type: 'frame', bmp }, [bmp]); busy = false; }).catch(() => { busy = false; });
        }
      }
    }
  });
  proc.stderr.on('data', d => { err = (err + d).slice(-600); });
  proc.on('close', code => {
    proc = null;
    if (stopped) return;
    postMessage({ type: 'error', message: 'Câmera IP desconectada' + (err ? ': ' + err.trim().split('\n').pop() : '') + ' — tentando de novo…' });
    retry = setTimeout(start, 3000);
  });
  proc.on('error', e => postMessage({ type: 'error', message: e.message }));
}

onmessage = e => {
  if (e.data.type === 'start') { cfg = e.data; stopped = false; start(); }
  if (e.data.type === 'stop') { stopped = true; clearTimeout(retry); if (proc) proc.kill(); }
};
