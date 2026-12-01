// Worker com Node: envia a saída para a câmera virtual (CamMix Camera) e para NDI
let koffi = null, vc = null, ndi = null, oc = null, octx = null, connTimer = null;
const post = m => postMessage(m);

function loadKoffi(p) { if (!koffi) koffi = require(p); }

function vcamStart(m) {
  loadKoffi(m.koffi);
  if (vc) vcamStop();
  const lib = koffi.load(m.dll);
  const f = {
    create: lib.func('void* scCreateCamera(int, int, float)'),
    del: lib.func('void scDeleteCamera(void*)'),
    send: lib.func('void scSendFrame(void*, const void*)'),
    sendBGRA: (() => { try { return lib.func('void scSendFrameBGRA(void*, const void*)'); } catch { return null; } })(),
    conn: lib.func('bool scIsConnected(void*)')
  };
  const cam = f.create(m.w, m.h, m.fps || 30);
  if (!cam) { post({ type: 'vcam-error', message: 'A câmera virtual já está em uso por outro programa (outra janela do CamMix aberta?)' }); return; }
  vc = { cam, f, w: m.w, h: m.h, buf: Buffer.alloc(m.w * m.h * 3), connected: false };
  post({ type: 'vcam-started' });
  clearInterval(connTimer);
  connTimer = setInterval(() => { if (!vc) return; const c = !!vc.f.conn(vc.cam); if (c !== vc.connected) { vc.connected = c; post({ type: 'vcam-conn', connected: c }); } }, 700);
}
function vcamStop() { if (vc) { try { vc.f.del(vc.cam); } catch {} vc = null; post({ type: 'vcam-stopped' }); } clearInterval(connTimer); }

function ndiStart(m) {
  loadKoffi(m.koffi);
  if (ndi) ndiStop();
  const lib = koffi.load(m.dll);
  const Create = koffi.struct('NDIlib_send_create_t_o', { p_ndi_name: 'const char*', p_groups: 'const char*', clock_video: 'bool', clock_audio: 'bool' });
  const Frame = koffi.struct('NDIlib_video_frame_v2_t_o', {
    xres: 'int', yres: 'int', FourCC: 'uint32_t', frame_rate_N: 'int', frame_rate_D: 'int', picture_aspect_ratio: 'float',
    frame_format_type: 'int', timecode: 'int64_t', p_data: 'void*', line_stride_in_bytes: 'int', p_metadata: 'const char*', timestamp: 'int64_t'
  });
  const f = {
    init: lib.func('bool NDIlib_initialize()'),
    create: lib.func('void* NDIlib_send_create(const NDIlib_send_create_t_o*)'),
    send: lib.func('void NDIlib_send_send_video_v2(void*, const NDIlib_video_frame_v2_t_o*)'),
    destroy: lib.func('void NDIlib_send_destroy(void*)')
  };
  if (!f.init()) throw new Error('NDI não pôde iniciar (CPU não suportada?)');
  const inst = f.create({ p_ndi_name: m.name || 'CamMix', p_groups: null, clock_video: false, clock_audio: false });
  if (!inst) throw new Error('Falha ao criar a saída NDI');
  const n = m.w * m.h * 4, mem = koffi.alloc('uint8_t', n);
  ndi = { f, inst, w: m.w, h: m.h, fps: m.fps, mem, view: new Uint8Array(koffi.view(mem, n)) };
  post({ type: 'ndi-started' });
}
function ndiStop() { if (ndi) { try { ndi.f.destroy(ndi.inst); koffi.free(ndi.mem); } catch {} ndi = null; post({ type: 'ndi-stopped' }); } }

// caminho rápido: VideoFrame -> BGRA direto da GPU (sem canvas intermediário nem conversão em JS)
let bgra = null, rgbFallback = false;
async function videoFrame(vf) {
  const w = vf.displayWidth, h = vf.displayHeight, n = w * h * 4;
  try {
    if (!bgra || bgra.length !== n) bgra = Buffer.alloc(n);
    if (!rgbFallback) {
      try { await vf.copyTo(bgra, { format: 'BGRA', colorSpace: 'srgb' }); }
      catch { rgbFallback = true; }
    }
    if (rgbFallback) { const bmp = await createImageBitmap(vf); vf.close(); vf = null; return frame(bmp); }
  } finally { if (vf) vf.close(); }
  if (vc && vc.w === w && vc.h === h) {
    if (vc.f.sendBGRA) vc.f.sendBGRA(vc.cam, bgra);
    else { const b = vc.buf; for (let i = 0, j = 0; i < n; i += 4, j += 3) { b[j] = bgra[i]; b[j + 1] = bgra[i + 1]; b[j + 2] = bgra[i + 2]; } vc.f.send(vc.cam, b); }
  }
  if (ndi && ndi.w === w && ndi.h === h) {
    ndi.view.set(bgra);
    ndiSend(w, h, 0x41524742 /* BGRA */);
  }
}
function ndiSend(w, h, fourcc) {
  ndi.f.send(ndi.inst, {
    xres: w, yres: h, FourCC: fourcc, frame_rate_N: ndi.fps * 1000, frame_rate_D: 1000, picture_aspect_ratio: w / h,
    frame_format_type: 1, timecode: 9223372036854775807n, p_data: ndi.mem, line_stride_in_bytes: w * 4, p_metadata: null, timestamp: 0n
  });
}

function frame(bmp) {
  const w = bmp.width, h = bmp.height;
  if (!oc || oc.width !== w || oc.height !== h) { oc = new OffscreenCanvas(w, h); octx = oc.getContext('2d', { willReadFrequently: true }); }
  octx.drawImage(bmp, 0, 0); bmp.close();
  const data = octx.getImageData(0, 0, w, h).data;
  if (vc && vc.w === w && vc.h === h) {
    const b = vc.buf, n = data.length;
    for (let i = 0, j = 0; i < n; i += 4, j += 3) { b[j] = data[i + 2]; b[j + 1] = data[i + 1]; b[j + 2] = data[i]; }
    vc.f.send(vc.cam, b);
  }
  if (ndi && ndi.w === w && ndi.h === h) {
    ndi.view.set(data);
    ndiSend(w, h, 0x41424752 /* RGBA */);
  }
}

onmessage = async e => {
  const m = e.data;
  try {
    if (m.type === 'vframe') { await videoFrame(m.vf); post({ type: 'done' }); return; }
    if (m.type === 'vcam-start') vcamStart(m);
    else if (m.type === 'vcam-stop') vcamStop();
    else if (m.type === 'ndi-start') ndiStart(m);
    else if (m.type === 'ndi-stop') ndiStop();
    else if (m.type === 'frame') { frame(m.bmp); post({ type: 'done' }); }
  } catch (err) {
    if (m.type === 'frame') { try { m.bmp.close(); } catch {} post({ type: 'done' }); }
    if (m.type === 'vframe') { try { m.vf.close(); } catch {} post({ type: 'done' }); }
    post({ type: m.type.startsWith('ndi') ? 'ndi-error' : m.type.startsWith('vcam') ? 'vcam-error' : 'error', message: err.message });
  }
};
