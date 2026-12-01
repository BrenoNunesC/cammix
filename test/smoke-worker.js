try {
  const koffi = require('C:/Users/breno.nunes/CamMixDev/node_modules/koffi');
  const k32 = koffi.load('kernel32.dll');
  const f = k32.func('uint32_t GetTickCount()');
  const oc = new OffscreenCanvas(4,4); const c = oc.getContext('2d'); c.fillRect(0,0,4,4);
  postMessage('koffi OK tick=' + f() + ' offscreen=' + c.getImageData(0,0,1,1).data[3] + ' cp=' + typeof require('child_process').spawn);
} catch (e) { postMessage('FALHA ' + e.message); }
