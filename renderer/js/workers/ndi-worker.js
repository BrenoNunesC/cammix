// Worker com Node: procura fontes NDI na rede e recebe vídeo de uma delas
let koffi = null, f = null, T = null, recv = null, stopped = false;

function setup(m) {
  if (f) return;
  koffi = require(m.koffi);
  const lib = koffi.load(m.dll);
  const Source = koffi.struct('NDIlib_source_t_i', { p_ndi_name: 'const char*', p_url_address: 'const char*' });
  const FindCreate = koffi.struct('NDIlib_find_create_t_i', { show_local_sources: 'bool', p_groups: 'const char*', p_extra_ips: 'const char*' });
  const RecvCreate = koffi.struct('NDIlib_recv_create_v3_t_i', { source_to_connect_to: Source, color_format: 'int', bandwidth: 'int', allow_video_fields: 'bool', p_ndi_recv_name: 'const char*' });
  const Frame = koffi.struct('NDIlib_video_frame_v2_t_i', {
    xres: 'int', yres: 'int', FourCC: 'uint32_t', frame_rate_N: 'int', frame_rate_D: 'int', picture_aspect_ratio: 'float',
    frame_format_type: 'int', timecode: 'int64_t', p_data: 'void*', line_stride_in_bytes: 'int', p_metadata: 'const char*', timestamp: 'int64_t'
  });
  T = { Source, Frame };
  f = {
    init: lib.func('bool NDIlib_initialize()'),
    findCreate: lib.func('void* NDIlib_find_create_v2(const NDIlib_find_create_t_i*)'),
    findWait: lib.func('bool NDIlib_find_wait_for_sources(void*, uint32_t)'),
    findGet: lib.func('const NDIlib_source_t_i* NDIlib_find_get_current_sources(void*, _Out_ uint32_t*)'),
    findDestroy: lib.func('void NDIlib_find_destroy(void*)'),
    recvCreate: lib.func('void* NDIlib_recv_create_v3(const NDIlib_recv_create_v3_t_i*)'),
    capture: lib.func('int NDIlib_recv_capture_v2(void*, _Out_ NDIlib_video_frame_v2_t_i*, void*, void*, uint32_t)'),
    freeVideo: lib.func('void NDIlib_recv_free_video_v2(void*, const NDIlib_video_frame_v2_t_i*)'),
    recvDestroy: lib.func('void NDIlib_recv_destroy(void*)')
  };
  if (!f.init()) throw new Error('NDI não pôde iniciar');
}

function find(ms) {
  const fi = f.findCreate({ show_local_sources: true, p_groups: null, p_extra_ips: null });
  const end = Date.now() + ms;
  while (Date.now() < end) f.findWait(fi, 300);
  const cnt = [0];
  const ptr = f.findGet(fi, cnt);
  const n = cnt[0];
  const list = n && ptr ? koffi.decode(ptr, T.Source, n).map(s => s.p_ndi_name) : [];
  f.findDestroy(fi);
  return list;
}

function loop() {
  if (stopped || !recv) return;
  const vf = {};
  const t = f.capture(recv, vf, null, null, 60);
  if (t === 1 && vf.p_data) {
    const w = vf.xres, h = vf.yres, stride = vf.line_stride_in_bytes || w * 4;
    const src = new Uint8Array(koffi.view(vf.p_data, stride * h));
    const out = new Uint8ClampedArray(w * h * 4);
    if (stride === w * 4) out.set(src.subarray(0, w * h * 4));
    else for (let y = 0; y < h; y++) out.set(src.subarray(y * stride, y * stride + w * 4), y * w * 4);
    f.freeVideo(recv, vf);
    createImageBitmap(new ImageData(out, w, h)).then(bmp => postMessage({ type: 'frame', bmp }, [bmp]));
  } else if (t === 1) f.freeVideo(recv, vf);
  setTimeout(loop, 0);
}

onmessage = e => {
  const m = e.data;
  try {
    if (m.type === 'find') { setup(m); postMessage({ type: 'list', names: find(m.ms || 2500) }); }
    else if (m.type === 'recv') {
      setup(m); stopped = false;
      recv = f.recvCreate({ source_to_connect_to: { p_ndi_name: m.name, p_url_address: null }, color_format: 2 /* RGBX_RGBA */, bandwidth: 100, allow_video_fields: false, p_ndi_recv_name: 'CamMix' });
      if (!recv) throw new Error('Não foi possível conectar à fonte NDI');
      loop();
    } else if (m.type === 'stop') { stopped = true; if (recv) { f.recvDestroy(recv); recv = null; } }
  } catch (err) { postMessage({ type: 'error', message: err.message }); }
};
