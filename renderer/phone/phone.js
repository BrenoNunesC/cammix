// Lado do celular: câmera (WebRTC) ou controle remoto
import ICONS from './icon-data.js';
const $ = s => document.querySelector(s);
function icon(n) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'ico' })) s.setAttribute(k, v);
  s.innerHTML = ICONS[n] || ICONS['circle-help']; return s;
}
const label = (el, n, text) => el.replaceChildren(icon(n), ' ' + text);
for (const el of document.querySelectorAll('i[data-i]')) el.replaceWith(icon(el.dataset.i));
let ws = null, role = null, pc = null, stream = null, withAudio = false, torchOn = false;
$('#name').value = localStorage.getItem('cammix_name') || '';
if (new URLSearchParams(location.search).has('pin')) $('#pin').classList.remove('hidden');

function connect(r) {
  role = r;
  const name = $('#name').value.trim() || (r === 'camera' ? 'Celular' : 'Controle');
  localStorage.setItem('cammix_name', $('#name').value.trim());
  ws = new WebSocket(`wss://${location.host}/ws`);
  ws.onopen = () => { $('#st').textContent = 'conectado'; ws.send(JSON.stringify({ type: 'hello', role: r, name, pin: $('#pin').value })); };
  ws.onclose = () => { $('#st').textContent = 'desconectado'; if (role) setTimeout(() => { if (role) connect(role); }, 2000); };
  ws.onmessage = e => handle(JSON.parse(e.data));
}
const send = m => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));

async function handle(m) {
  if (m.type === 'denied') { role = null; $('#pin').classList.remove('hidden'); alert('Código de acesso incorreto'); show('home'); return; }
  if (m.type === 'ready' && role === 'camera') startCall();
  if (m.type === 'answer' && pc) await pc.setRemoteDescription(m.sdp);
  if (m.type === 'ice' && pc) { try { await pc.addIceCandidate(m.candidate); } catch {} }
  if (m.type === 'state') state(m);
  if (m.type === 'preview') $('#prev').src = m.img;
}
function show(id) { for (const s of ['home', 'cam', 'remote']) $('#' + s).classList.toggle('hidden', s !== id); }

/* ---------- câmera ---------- */
async function openCam() {
  if (stream) stream.getTracks().forEach(t => t.stop());
  const q = +$('#quality').value, w = q === 1080 ? 1920 : q === 720 ? 1280 : 854;
  stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: $('#facing').value, width: { ideal: w }, height: { ideal: q }, frameRate: { ideal: 30 } }, audio: withAudio });
  $('#local').srcObject = stream;
}
async function startCall() {
  try {
    if (!stream) await openCam();
    if (pc) pc.close();
    pc = new RTCPeerConnection({ iceServers: [] });
    stream.getTracks().forEach(t => pc.addTrack(t, stream));
    const sender = pc.getSenders().find(s => s.track && s.track.kind === 'video');
    if (sender) { const p = sender.getParameters(); p.encodings = [{ maxBitrate: 6_000_000, maxFramerate: 30 }]; sender.setParameters(p).catch(() => {}); }
    pc.onicecandidate = e => { if (e.candidate) send({ type: 'ice', candidate: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => { $('#camSt').textContent = { connected: 'Transmitindo para o computador', connecting: 'Conectando…', failed: 'Falhou — confira o Wi-Fi', disconnected: 'Desconectado' }[pc.connectionState] || pc.connectionState; };
    const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
    send({ type: 'offer', sdp: pc.localDescription.toJSON() });
  } catch (e) { $('#camSt').textContent = 'Erro: ' + e.message; }
}
$('#goCam').onclick = async () => {
  try { await openCam(); } catch (e) { alert('Não consegui abrir a câmera: ' + e.message); return; }
  show('cam'); connect('camera');
};
$('#flip').onclick = async () => { $('#facing').value = $('#facing').value === 'user' ? 'environment' : 'user'; await openCam(); startCall(); };
$('#facing').onchange = $('#quality').onchange = async () => { await openCam(); startCall(); };
$('#mic').onclick = async () => { withAudio = !withAudio; label($('#mic'), withAudio ? 'mic' : 'mic-off', 'Áudio: ' + (withAudio ? 'sim' : 'não')); $('#mic').classList.toggle('on', withAudio); await openCam(); startCall(); };
$('#torch').onclick = async () => {
  const t = stream && stream.getVideoTracks()[0]; if (!t) return;
  try { torchOn = !torchOn; await t.applyConstraints({ advanced: [{ torch: torchOn }] }); $('#torch').classList.toggle('on', torchOn); } catch { alert('Lanterna não disponível nesta câmera'); }
};
$('#stopCam').onclick = () => { role = null; if (pc) pc.close(); pc = null; if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; if (ws) ws.close(); show('home'); };

/* ---------- controle remoto ---------- */
$('#goRemote').onclick = () => { show('remote'); connect('remote'); };
const cmd = (action, value) => send({ type: 'cmd', action, value });
$('#cRec').onclick = () => cmd('record'); $('#cLive').onclick = () => { if (confirm('Iniciar/parar a transmissão ao vivo?')) cmd('live'); };
$('#cSnap').onclick = () => cmd('snapshot'); $('#cFreeze').onclick = () => cmd('freeze', false); $('#cMute').onclick = () => cmd('muteMic');
$('#cVcam').onclick = () => cmd('vcam'); $('#cText').onclick = () => cmd('hideLower'); $('#cDraw').onclick = () => cmd('drawClear');
$('#cPrev').onclick = () => cmd('prevScene'); $('#cNext').onclick = () => cmd('nextScene');
function state(s) {
  const box = $('#scenes'); box.innerHTML = '';
  s.scenes.forEach((n, i) => { const b = document.createElement('button'); b.textContent = (i + 1) + '. ' + n; if (i === s.current) b.className = 'cur'; b.onclick = () => cmd('scene', i); box.append(b); });
  label($('#cRec'), s.recording ? 'square' : 'circle-dot', s.recording ? 'Parar gravação' : 'Gravar'); $('#cRec').classList.toggle('red', s.recording);
  label($('#cLive'), s.live ? 'square' : 'radio', s.live ? 'Parar transmissão' : 'Transmitir'); $('#cLive').classList.toggle('red', s.live);
  label($('#cMute'), s.micMute ? 'mic-off' : 'mic', s.micMute ? 'Microfone mudo' : 'Microfone ativo'); $('#cMute').classList.toggle('on', s.micMute);
  $('#cVcam').classList.toggle('on', s.vcam); $('#cFreeze').classList.toggle('on', s.frozen); $('#cText').classList.toggle('on', s.hideText);
  $('#rLive').textContent = s.live ? 'AO VIVO' : 'offline'; $('#rLive').className = 'pill' + (s.live ? ' live' : '');
  $('#rRec').textContent = s.recording ? 'gravando' : 'não gravando'; $('#rRec').className = 'pill' + (s.recording ? ' live' : '');
}
