// Troca de voz, laboratório de vozes, efeitos sonoros (soundboard), sons de fundo e microfone virtual
import { store } from './store.js';
import { toast, uid, mediaURL } from './util.js';
import { I } from './icons.js';

/* ---------------- módulos do laboratório ---------------- */
// cada parâmetro: [chave, rótulo, mín, máx, passo]
export const MODULES = {
  gate:   { label: 'Portão de ruído', icon: 'shield', params: [['thr', 'Limite (dB)', -80, -20, 1]] },
  pitch:  { label: 'Tom', icon: 'audio-lines', params: [['semi', 'Semitons', -12, 12, .5], ['vibRate', 'Vibrato (Hz)', 0, 12, .1], ['vibDepth', 'Vibrato (st)', 0, 3, .05]] },
  tune:   { label: 'Afinação automática', icon: 'music', params: [['key', 'Tom (0=Dó)', 0, 11, 1], ['speed', 'Rapidez', 0, 1, .01]], opts: { scale: [['chromatic', 'Cromática'], ['major', 'Maior'], ['minor', 'Menor'], ['penta', 'Pentatônica']] } },
  robot:  { label: 'Nota fixa (robótico)', icon: 'bot', params: [['fix', 'Nota (MIDI)', 36, 72, 1]] },
  harmony:{ label: 'Coral / harmonia', icon: 'users', params: [['a', 'Voz 2 (st)', -12, 12, 1], ['b', 'Voz 3 (st)', -12, 12, 1], ['mix', 'Mistura', 0, 1, .01]] },
  filter: { label: 'Filtro', icon: 'sliders-horizontal', params: [['freq', 'Frequência', 60, 12000, 10], ['q', 'Q', .1, 20, .1], ['gain', 'Ganho (dB)', -24, 24, .5]], opts: { type: [['lowpass', 'Passa-baixa'], ['highpass', 'Passa-alta'], ['bandpass', 'Passa-banda'], ['peaking', 'Realce'], ['lowshelf', 'Graves'], ['highshelf', 'Agudos'], ['notch', 'Corta-faixa']] } },
  dist:   { label: 'Distorção', icon: 'zap', params: [['amount', 'Quantidade', 0, 100, 1], ['mix', 'Mistura', 0, 1, .01]] },
  crush:  { label: 'Bits (8-bit)', icon: 'gamepad-2', params: [['bits', 'Bits', 2, 16, 1], ['down', 'Redução', 1, 40, 1]] },
  ring:   { label: 'Modulador em anel', icon: 'orbit', params: [['freq', 'Frequência', 5, 2000, 1], ['mix', 'Mistura', 0, 1, .01]] },
  trem:   { label: 'Tremolo', icon: 'waves', params: [['rate', 'Velocidade', .5, 30, .1], ['depth', 'Profundidade', 0, 1, .01]] },
  chorus: { label: 'Chorus / flanger', icon: 'wind', params: [['delay', 'Atraso (ms)', 1, 40, .5], ['depth', 'Variação (ms)', 0, 15, .1], ['rate', 'Velocidade', .05, 8, .05], ['fb', 'Realimentação', 0, .9, .01], ['mix', 'Mistura', 0, 1, .01]] },
  echo:   { label: 'Eco', icon: 'repeat', params: [['time', 'Tempo (s)', .03, 1.5, .01], ['fb', 'Repetições', 0, .9, .01], ['mix', 'Mistura', 0, 1, .01]] },
  reverb: { label: 'Reverberação', icon: 'church', params: [['secs', 'Tamanho (s)', .2, 8, .1], ['decay', 'Queda', 1, 8, .1], ['mix', 'Mistura', 0, 1, .01]] },
  comp:   { label: 'Compressor', icon: 'gauge', params: [['thr', 'Limite (dB)', -60, 0, 1], ['ratio', 'Razão', 1, 20, .5]] },
  gain:   { label: 'Volume', icon: 'volume-2', params: [['db', 'Ganho (dB)', -24, 24, .5]] },
  bg:     { label: 'Som de fundo', icon: 'cloud-rain', params: [['level', 'Volume', 0, 1, .01]], opts: { kind: [['chuva', 'Chuva'], ['vento', 'Vento'], ['mar', 'Mar'], ['multidao', 'Multidão'], ['estatica', 'Estática de rádio'], ['zumbido', 'Zumbido elétrico'], ['nave', 'Motor de nave']] } }
};
export const MODULE_DEFAULTS = {
  gate: { thr: -50 }, pitch: { semi: 0, vibRate: 0, vibDepth: 0 }, tune: { key: 0, speed: .9, scale: 'chromatic' }, robot: { fix: 48 },
  harmony: { a: 4, b: 7, mix: .6 }, filter: { type: 'bandpass', freq: 1500, q: 1, gain: 0 }, dist: { amount: 30, mix: 1 },
  crush: { bits: 6, down: 4 }, ring: { freq: 60, mix: 1 }, trem: { rate: 6, depth: .6 }, chorus: { delay: 12, depth: 4, rate: .6, fb: .3, mix: .5 },
  echo: { time: .25, fb: .35, mix: .35 }, reverb: { secs: 2, decay: 3, mix: .35 }, comp: { thr: -24, ratio: 4 }, gain: { db: 0 }, bg: { kind: 'chuva', level: .25 }
};
const M = (t, o = {}) => ({ t, ...MODULE_DEFAULTS[t], ...o });

/* ---------------- vozes prontas ---------------- */
export const VOICE_CATS = [['todas', 'Todas'], ['fav', 'Favoritas'], ['humanas', 'Humanas'], ['robos', 'Robôs e máquinas'], ['criaturas', 'Criaturas'], ['lugares', 'Lugares'], ['aparelhos', 'Aparelhos'], ['musica', 'Música'], ['engracadas', 'Engraçadas'], ['minhas', 'Minhas vozes']];
export const VOICES = [
  { id: 'limpa', name: 'Voz limpa', icon: 'mic', cat: 'humanas', chain: [M('gate', { thr: -55 }), M('comp', { thr: -22, ratio: 3 })] },
  { id: 'radialista', name: 'Locutor de rádio', icon: 'radio', cat: 'humanas', chain: [M('gate'), M('filter', { type: 'lowshelf', freq: 180, gain: 6 }), M('filter', { type: 'peaking', freq: 3200, q: 1, gain: 4 }), M('comp', { thr: -30, ratio: 6 }), M('gain', { db: 3 })] },
  { id: 'grave', name: 'Voz grave', icon: 'arrow-down', cat: 'humanas', chain: [M('pitch', { semi: -4 }), M('filter', { type: 'lowshelf', freq: 200, gain: 4 })] },
  { id: 'gigante', name: 'Gigante', icon: 'mountain', cat: 'criaturas', chain: [M('pitch', { semi: -9 }), M('filter', { type: 'lowshelf', freq: 150, gain: 6 }), M('reverb', { secs: 1.6, decay: 3, mix: .25 })] },
  { id: 'feminina', name: 'Voz feminina', icon: 'user', cat: 'humanas', chain: [M('pitch', { semi: 5 }), M('filter', { type: 'highshelf', freq: 3000, gain: 3 }), M('filter', { type: 'lowshelf', freq: 200, gain: -6 })] },
  { id: 'masculina', name: 'Voz masculina', icon: 'user', cat: 'humanas', chain: [M('pitch', { semi: -5 }), M('filter', { type: 'lowshelf', freq: 160, gain: 5 })] },
  { id: 'bebe', name: 'Bebê', icon: 'baby', cat: 'humanas', chain: [M('pitch', { semi: 8, vibRate: 5, vibDepth: .25 }), M('filter', { type: 'lowshelf', freq: 300, gain: -8 })] },
  { id: 'idoso', name: 'Vovô', icon: 'clock', cat: 'humanas', chain: [M('pitch', { semi: -2, vibRate: 6.5, vibDepth: .45 }), M('filter', { type: 'bandpass', freq: 1400, q: .5 }), M('trem', { rate: 7, depth: .25 })] },
  { id: 'esquilo', name: 'Esquilo', icon: 'squirrel', cat: 'engracadas', chain: [M('pitch', { semi: 12 })] },
  { id: 'helio', name: 'Balão de gás hélio', icon: 'party-popper', cat: 'engracadas', chain: [M('pitch', { semi: 9 }), M('filter', { type: 'highpass', freq: 400, q: .7 })] },
  { id: 'bebado', name: 'Bêbado', icon: 'wine', cat: 'engracadas', chain: [M('pitch', { semi: -1, vibRate: .7, vibDepth: 1.4 }), M('echo', { time: .12, fb: .2, mix: .2 })] },
  { id: 'mosquito', name: 'Mosquito', icon: 'bug', cat: 'engracadas', chain: [M('pitch', { semi: 12 }), M('ring', { freq: 420, mix: .7 }), M('filter', { type: 'highpass', freq: 900 })] },
  { id: 'patinho', name: 'Pato', icon: 'bird', cat: 'engracadas', chain: [M('pitch', { semi: 6 }), M('filter', { type: 'bandpass', freq: 1800, q: 4 }), M('dist', { amount: 40, mix: .6 }), M('gain', { db: 6 })] },
  { id: 'robo', name: 'Robô', icon: 'bot', cat: 'robos', chain: [M('robot', { fix: 50 }), M('ring', { freq: 50, mix: .55 }), M('chorus', { delay: 6, depth: 0, rate: .1, fb: .6, mix: .5 })] },
  { id: 'androide', name: 'Androide', icon: 'cpu', cat: 'robos', chain: [M('ring', { freq: 30, mix: .5 }), M('chorus', { delay: 9, depth: .5, rate: .2, fb: .75, mix: .6 }), M('filter', { type: 'highpass', freq: 200 })] },
  { id: 'ciborgue', name: 'Ciborgue', icon: 'zap', cat: 'robos', chain: [M('pitch', { semi: -3 }), M('ring', { freq: 90, mix: .4 }), M('crush', { bits: 9, down: 2 }), M('reverb', { secs: .8, decay: 4, mix: .2 })] },
  { id: 'oitobits', name: 'Videogame 8-bit', icon: 'gamepad-2', cat: 'robos', chain: [M('pitch', { semi: 3 }), M('crush', { bits: 4, down: 8 }), M('filter', { type: 'highpass', freq: 250 })] },
  { id: 'vilao', name: 'Vilão espacial', icon: 'moon', cat: 'criaturas', chain: [M('pitch', { semi: -6 }), M('filter', { type: 'lowshelf', freq: 220, gain: 6 }), M('dist', { amount: 12, mix: .5 }), M('chorus', { delay: 18, depth: 1, rate: .3, fb: .2, mix: .3 }), M('reverb', { secs: 1.2, decay: 3, mix: .2 })] },
  { id: 'demonio', name: 'Demônio', icon: 'flame', cat: 'criaturas', chain: [M('pitch', { semi: -10 }), M('dist', { amount: 35, mix: .6 }), M('harmony', { a: -12, b: -5, mix: .5 }), M('reverb', { secs: 2.5, decay: 2.5, mix: .3 })] },
  { id: 'monstro', name: 'Monstro', icon: 'skull', cat: 'criaturas', chain: [M('pitch', { semi: -8 }), M('trem', { rate: 22, depth: .5 }), M('dist', { amount: 25, mix: .5 }), M('filter', { type: 'lowpass', freq: 2500 })] },
  { id: 'zumbi', name: 'Zumbi', icon: 'biohazard', cat: 'criaturas', chain: [M('pitch', { semi: -5, vibRate: 2.5, vibDepth: .8 }), M('dist', { amount: 30, mix: .5 }), M('filter', { type: 'bandpass', freq: 900, q: .8 })] },
  { id: 'fantasma', name: 'Fantasma', icon: 'ghost', cat: 'criaturas', chain: [M('pitch', { semi: 3, vibRate: 3, vibDepth: .5 }), M('chorus', { delay: 20, depth: 6, rate: .3, fb: .4, mix: .5 }), M('reverb', { secs: 5, decay: 2, mix: .55 }), M('echo', { time: .4, fb: .4, mix: .25 })] },
  { id: 'alienigena', name: 'Alienígena', icon: 'orbit', cat: 'criaturas', chain: [M('pitch', { semi: 7, vibRate: 9, vibDepth: .6 }), M('ring', { freq: 300, mix: .5 }), M('chorus', { delay: 4, depth: 2, rate: 3, fb: .5, mix: .4 })] },
  { id: 'elfo', name: 'Elfo', icon: 'sparkles', cat: 'criaturas', chain: [M('pitch', { semi: 6 }), M('chorus', { delay: 14, depth: 3, rate: 1.2, fb: .2, mix: .4 }), M('reverb', { secs: 2, decay: 3, mix: .25 })] },
  { id: 'telefone', name: 'Telefone', icon: 'phone', cat: 'aparelhos', chain: [M('filter', { type: 'highpass', freq: 400, q: .7 }), M('filter', { type: 'lowpass', freq: 3200, q: .7 }), M('dist', { amount: 10, mix: .4 }), M('gain', { db: 4 })] },
  { id: 'radioantigo', name: 'Rádio antigo', icon: 'radio', cat: 'aparelhos', chain: [M('filter', { type: 'bandpass', freq: 1600, q: 1.4 }), M('dist', { amount: 18, mix: .6 }), M('bg', { kind: 'estatica', level: .08 }), M('gain', { db: 6 })] },
  { id: 'radinho', name: 'Rádio comunicador', icon: 'radio-tower', cat: 'aparelhos', chain: [M('gate', { thr: -45 }), M('filter', { type: 'bandpass', freq: 1800, q: 2 }), M('dist', { amount: 45, mix: .7 }), M('crush', { bits: 10, down: 3 }), M('bg', { kind: 'estatica', level: .05 }), M('gain', { db: 4 })] },
  { id: 'megafone', name: 'Megafone', icon: 'megaphone', cat: 'aparelhos', chain: [M('filter', { type: 'bandpass', freq: 1400, q: 1.2 }), M('dist', { amount: 55, mix: .8 }), M('reverb', { secs: 1, decay: 3, mix: .15 }), M('gain', { db: 2 })] },
  { id: 'astronauta', name: 'Astronauta', icon: 'rocket', cat: 'aparelhos', chain: [M('filter', { type: 'bandpass', freq: 2000, q: 1.5 }), M('dist', { amount: 15, mix: .5 }), M('bg', { kind: 'nave', level: .2 }), M('gain', { db: 4 })] },
  { id: 'caverna', name: 'Caverna', icon: 'mountain', cat: 'lugares', chain: [M('reverb', { secs: 3.5, decay: 2.2, mix: .45 }), M('echo', { time: .35, fb: .35, mix: .25 })] },
  { id: 'catedral', name: 'Catedral', icon: 'church', cat: 'lugares', chain: [M('reverb', { secs: 7, decay: 1.6, mix: .55 })] },
  { id: 'banheiro', name: 'Banheiro', icon: 'bath', cat: 'lugares', chain: [M('reverb', { secs: .9, decay: 3, mix: .45 }), M('filter', { type: 'peaking', freq: 1200, q: 2, gain: 4 })] },
  { id: 'estadio', name: 'Estádio', icon: 'trophy', cat: 'lugares', chain: [M('filter', { type: 'bandpass', freq: 1500, q: .9 }), M('echo', { time: .55, fb: .3, mix: .3 }), M('reverb', { secs: 4, decay: 2, mix: .4 }), M('bg', { kind: 'multidao', level: .25 })] },
  { id: 'submarino', name: 'Debaixo d’água', icon: 'droplets', cat: 'lugares', chain: [M('pitch', { semi: -1, vibRate: 1.2, vibDepth: .6 }), M('filter', { type: 'lowpass', freq: 600, q: 4 }), M('chorus', { delay: 25, depth: 8, rate: .4, fb: .5, mix: .5 }), M('bg', { kind: 'mar', level: .15 })] },
  { id: 'chuva', name: 'Na chuva', icon: 'cloud-rain', cat: 'lugares', chain: [M('reverb', { secs: 1.2, decay: 3, mix: .15 }), M('bg', { kind: 'chuva', level: .3 })] },
  { id: 'tempestade', name: 'Tempestade', icon: 'tornado', cat: 'lugares', chain: [M('reverb', { secs: 2, decay: 3, mix: .25 }), M('bg', { kind: 'vento', level: .35 }), M('bg', { kind: 'chuva', level: .25 })] },
  { id: 'autotune', name: 'Cantor afinado', icon: 'mic-vocal', cat: 'musica', chain: [M('tune', { speed: 1, scale: 'chromatic' }), M('reverb', { secs: 1.5, decay: 3, mix: .2 })] },
  { id: 'autotunemaior', name: 'Afinação em Dó maior', icon: 'music', cat: 'musica', chain: [M('tune', { speed: .95, scale: 'major', key: 0 }), M('chorus', { delay: 10, depth: 1, rate: .5, fb: .1, mix: .2 })] },
  { id: 'coral', name: 'Coral', icon: 'users', cat: 'musica', chain: [M('harmony', { a: 4, b: 7, mix: .7 }), M('reverb', { secs: 3, decay: 2.5, mix: .35 })] },
  { id: 'acordes', name: 'Acordes mágicos', icon: 'wand-sparkles', cat: 'musica', chain: [M('tune', { speed: .9, scale: 'major' }), M('harmony', { a: 4, b: 7, mix: .8 }), M('chorus', { delay: 8, depth: 2, rate: .7, fb: .2, mix: .3 }), M('reverb', { secs: 2.5, decay: 2.5, mix: .3 })] },
  { id: 'eco', name: 'Eco no vale', icon: 'repeat', cat: 'lugares', chain: [M('echo', { time: .45, fb: .5, mix: .45 })] },
  { id: 'flanger', name: 'Jato', icon: 'rocket', cat: 'musica', chain: [M('chorus', { delay: 3, depth: 2.5, rate: .25, fb: .8, mix: .6 })] },
  { id: 'lento', name: 'Câmera lenta', icon: 'turtle', cat: 'engracadas', chain: [M('pitch', { semi: -7 }), M('filter', { type: 'lowpass', freq: 3000 }), M('reverb', { secs: 1, decay: 3, mix: .15 })] },
  { id: 'nervoso', name: 'Nervoso', icon: 'zap', cat: 'engracadas', chain: [M('pitch', { semi: 2, vibRate: 11, vibDepth: .7 }), M('trem', { rate: 11, depth: .4 })] }
];

/* ---------------- sons prontos (sintetizados, sem arquivos) ---------------- */
export const BUILTIN_SOUNDS = [
  ['corneta', 'Corneta', 'megaphone'], ['aplausos', 'Aplausos', 'hand-metal'], ['badumtss', 'Ba-dum-tss', 'drum'], ['vitoria', 'Vitória', 'trophy'],
  ['fracasso', 'Fracasso', 'thumbs-down'], ['ding', 'Ding', 'bell'], ['erro', 'Errou!', 'circle-x'], ['bipe', 'Bipe de censura', 'ban'],
  ['suspense', 'Suspense', 'drama'], ['tambor', 'Rufar de tambor', 'drum'], ['laser', 'Laser', 'zap'], ['moeda', 'Moeda', 'coins'],
  ['boing', 'Boing', 'rabbit'], ['explosao', 'Explosão', 'bomb'], ['grilos', 'Grilos (silêncio)', 'moon'], ['sirene', 'Sirene', 'siren']
];

function noiseBuf(ctx, secs, color = 'white') {
  const n = Math.floor(ctx.sampleRate * secs), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (color === 'brown') { last = (last + .02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; }
  return b;
}
function env(g, t0, a, peak, d, end = 0.0001) { g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(end, t0 + a + d); }
function tone(ctx, out, type, f, t0, dur, peak = .3, f2) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  env(g, t0, .01, peak, dur); o.connect(g).connect(out); o.start(t0); o.stop(t0 + dur + .05);
}
function noise(ctx, out, t0, dur, peak, filt, freq, q = 1, color) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf(ctx, dur + .1, color);
  const f = ctx.createBiquadFilter(); f.type = filt; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); env(g, t0, .005, peak, dur); s.connect(f).connect(g).connect(out); s.start(t0);
}
const SYNTH = {
  corneta: [2.2, (c, o) => { for (const [t, d] of [[0, .22], [.3, .22], [.6, 1.4]]) for (const f of [466, 470, 587, 698]) { const x = c.createOscillator(), g = c.createGain(), fl = c.createBiquadFilter(); x.type = 'sawtooth'; x.frequency.value = f; fl.type = 'lowpass'; fl.frequency.value = 2600; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.09, t + .02); g.gain.setValueAtTime(.09, t + d - .03); g.gain.linearRampToValueAtTime(0, t + d); x.connect(fl).connect(g).connect(o); x.start(t); x.stop(t + d + .02); } }],
  aplausos: [3.2, (c, o) => { for (let i = 0; i < 420; i++) { const t = Math.random() * 2.6 * Math.pow(Math.random(), .3); noise(c, o, t, .03 + Math.random() * .03, .25 * (1 - t / 3.2), 'bandpass', 900 + Math.random() * 2500, 1.2); } }],
  badumtss: [1.8, (c, o) => { tone(c, o, 'sine', 120, 0, .25, .9, 45); noise(c, o, .22, .18, .5, 'bandpass', 1800, .8); tone(c, o, 'sine', 120, .45, .25, .9, 45); noise(c, o, .7, 1.1, .35, 'highpass', 6000, .5); }],
  vitoria: [1.8, (c, o) => { const n = [523, 659, 784, 1047]; n.forEach((f, i) => tone(c, o, 'square', f, i * .13, i === 3 ? .9 : .14, .12)); tone(c, o, 'triangle', 1047, .39, .9, .2); }],
  fracasso: [2.6, (c, o) => { [392, 370, 349, 330].forEach((f, i) => { const d = i === 3 ? 1.1 : .45, t = i * .5; tone(c, o, 'sawtooth', f, t, d, .12, i === 3 ? 300 : f * .98); }); }],
  ding: [1.6, (c, o) => { tone(c, o, 'sine', 1318, 0, 1.5, .4); tone(c, o, 'sine', 2637, 0, .8, .12); }],
  erro: [.9, (c, o) => { tone(c, o, 'square', 110, 0, .8, .18); tone(c, o, 'square', 116, 0, .8, .18); }],
  bipe: [.8, (c, o) => { const x = c.createOscillator(), g = c.createGain(); x.frequency.value = 1000; g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(.35, .01); g.gain.setValueAtTime(.35, .7); g.gain.linearRampToValueAtTime(0, .72); x.connect(g).connect(o); x.start(0); x.stop(.75); }],
  suspense: [3.5, (c, o) => { tone(c, o, 'sawtooth', 55, 0, 3.4, .15); tone(c, o, 'sawtooth', 58, 0, 3.4, .1); tone(c, o, 'sine', 220, .2, 3.2, .1, 440); noise(c, o, 2.9, .5, .3, 'lowpass', 300, 1, 'brown'); }],
  tambor: [3.4, (c, o) => { for (let i = 0; i < 60; i++) { const t = i * .04; noise(c, o, t, .05, .1 + .4 * (i / 60), 'bandpass', 1500, .7); } noise(c, o, 2.45, .2, .7, 'lowpass', 150, 1); noise(c, o, 2.45, .9, .45, 'highpass', 5000, .5); }],
  laser: [.5, (c, o) => tone(c, o, 'square', 1600, 0, .4, .15, 120)],
  moeda: [.7, (c, o) => { tone(c, o, 'square', 988, 0, .08, .15); tone(c, o, 'square', 1319, .08, .55, .15); }],
  boing: [1.1, (c, o) => { const x = c.createOscillator(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain(); x.frequency.value = 220; l.frequency.value = 14; lg.gain.setValueAtTime(140, 0); lg.gain.exponentialRampToValueAtTime(5, 1); l.connect(lg).connect(x.frequency); x.frequency.setValueAtTime(180, 0); x.frequency.linearRampToValueAtTime(420, 1); env(g, 0, .01, .4, 1); x.connect(g).connect(o); x.start(0); l.start(0); x.stop(1.05); l.stop(1.05); }],
  explosao: [3, (c, o) => { noise(c, o, 0, 2.8, .9, 'lowpass', 400, .7, 'brown'); noise(c, o, 0, .6, .5, 'lowpass', 1500, .7); tone(c, o, 'sine', 70, 0, 1.2, .6, 30); }],
  grilos: [3.2, (c, o) => { for (let k = 0; k < 6; k++) { const t0 = k * .5 + Math.random() * .1; for (let i = 0; i < 3; i++) tone(c, o, 'sine', 4400, t0 + i * .05, .03, .08); } }],
  sirene: [3, (c, o) => { const x = c.createOscillator(), g = c.createGain(); x.type = 'sawtooth'; for (let i = 0; i < 3; i++) { x.frequency.setValueAtTime(650, i); x.frequency.linearRampToValueAtTime(1100, i + .5); x.frequency.linearRampToValueAtTime(650, i + 1); } const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2500; g.gain.value = .12; x.connect(f).connect(g).connect(o); x.start(0); x.stop(3); }]
};
async function renderSynth(id) {
  const [secs, fn] = SYNTH[id];
  const c = new OfflineAudioContext(1, Math.ceil(48000 * secs), 48000);
  const out = c.createDynamicsCompressor(); out.threshold.value = -6; out.connect(c.destination);
  fn(c, out);
  return c.startRendering();
}

/* ---------------- sons de fundo (loops) ---------------- */
function ambience(ac, kind, level, nodes) {
  const out = ac.createGain(); out.gain.value = level; nodes.push(out);
  const src = ac.createBufferSource(); src.loop = true; nodes.push(src);
  const lfo = (rate, depth, target, base) => { const l = ac.createOscillator(), g = ac.createGain(); l.frequency.value = rate; g.gain.value = depth; l.connect(g).connect(target); if (base != null) target.value = base; l.start(); nodes.push(l, g); };
  const f = ac.createBiquadFilter(); nodes.push(f);
  switch (kind) {
    case 'chuva': { src.buffer = noiseBuf(ac, 4); f.type = 'highpass'; f.frequency.value = 1200; const f2 = ac.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = 9000; nodes.push(f2); src.connect(f).connect(f2).connect(out); break; }
    case 'vento': { src.buffer = noiseBuf(ac, 4, 'brown'); f.type = 'bandpass'; f.Q.value = 1.5; lfo(.15, 350, f.frequency, 600); src.connect(f).connect(out); break; }
    case 'mar': { src.buffer = noiseBuf(ac, 4, 'brown'); f.type = 'lowpass'; f.frequency.value = 900; const g = ac.createGain(); g.gain.value = .6; lfo(.12, .45, g.gain); nodes.push(g); src.connect(f).connect(g).connect(out); break; }
    case 'multidao': { src.buffer = noiseBuf(ac, 4, 'brown'); f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = .8; const g = ac.createGain(); g.gain.value = .9; lfo(.4, .25, g.gain); nodes.push(g); src.connect(f).connect(g).connect(out); break; }
    case 'estatica': { src.buffer = noiseBuf(ac, 4); f.type = 'bandpass'; f.frequency.value = 3000; f.Q.value = .6; src.connect(f).connect(out); break; }
    case 'zumbido': { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 60; f.type = 'lowpass'; f.frequency.value = 500; o.connect(f).connect(out); o.start(); nodes.push(o); src.buffer = noiseBuf(ac, .1); break; }
    case 'nave': { src.buffer = noiseBuf(ac, 4, 'brown'); f.type = 'lowpass'; f.frequency.value = 220; const o = ac.createOscillator(); o.frequency.value = 48; const og = ac.createGain(); og.gain.value = .25; o.connect(og).connect(out); o.start(); nodes.push(o, og); src.connect(f).connect(out); break; }
  }
  src.start();
  return out;
}

/* ---------------- montagem da cadeia ---------------- */
let workletReady = null;
const irCache = new Map();
function impulse(ac, secs, decay) {
  const k = secs.toFixed(1) + '|' + decay.toFixed(1);
  if (irCache.has(k)) return irCache.get(k);
  const n = Math.floor(ac.sampleRate * secs), b = ac.createBuffer(2, n, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
  irCache.set(k, b); return b;
}
function distCurve(amount) {
  const n = 2048, c = new Float32Array(n), k = amount * 1.5 + 1;
  for (let i = 0; i < n; i++) { const x = i * 2 / n - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
  return c;
}
const dbToGain = db => Math.pow(10, db / 20);

function buildModule(ac, m, nodes) {
  const node = x => { nodes.push(x); return x; };
  const g = v => { const x = node(ac.createGain()); x.gain.value = v; return x; };
  const wetDry = (wetIn, wetOut, mix) => { const i = g(1), o = g(1), d = g(1 - mix), w = g(mix); i.connect(d).connect(o); i.connect(wetIn); wetOut.connect(w).connect(o); return { in: i, out: o }; };
  const worklet = (name, opts) => node(new AudioWorkletNode(ac, name, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit', processorOptions: opts }));
  switch (m.t) {
    case 'gate': { const w = worklet('cm-gate', { thr: m.thr }); return { in: w, out: w }; }
    case 'pitch': { const w = worklet('cm-pitch', { semi: m.semi, vibRate: m.vibRate, vibDepth: m.vibDepth }); return { in: w, out: w }; }
    case 'tune': { const w = worklet('cm-pitch', { tune: true, key: m.key, scale: m.scale, speed: m.speed, win: 30 }); return { in: w, out: w }; }
    case 'robot': { const w = worklet('cm-pitch', { fix: m.fix, speed: 1, win: 30 }); return { in: w, out: w }; }
    case 'harmony': {
      const i = g(1), o = g(1), wet = g(m.mix);
      i.connect(o);
      for (const s of [m.a, m.b]) if (s) { const w = worklet('cm-pitch', { semi: s }); i.connect(w); w.connect(wet); }
      wet.connect(o); return { in: i, out: o };
    }
    case 'filter': { const f = node(ac.createBiquadFilter()); f.type = m.type; f.frequency.value = m.freq; f.Q.value = m.q; f.gain.value = m.gain; return { in: f, out: f }; }
    case 'dist': { const s = node(ac.createWaveShaper()); s.curve = distCurve(m.amount); s.oversample = '2x'; return wetDry(s, s, m.mix); }
    case 'crush': { const w = worklet('cm-crush', { bits: m.bits, down: m.down }); return { in: w, out: w }; }
    case 'ring': {
      const r = g(0), o = node(ac.createOscillator()); o.frequency.value = m.freq; o.connect(r.gain); o.start();
      return wetDry(r, r, m.mix);
    }
    case 'trem': {
      const t = g(1 - m.depth / 2), o = node(ac.createOscillator()), d = g(m.depth / 2); o.frequency.value = m.rate; o.connect(d).connect(t.gain); o.start();
      return { in: t, out: t };
    }
    case 'chorus': {
      const dl = node(ac.createDelay(.1)); dl.delayTime.value = m.delay / 1000;
      const o = node(ac.createOscillator()), d = g(m.depth / 1000); o.frequency.value = m.rate; o.connect(d).connect(dl.delayTime); o.start();
      const fb = g(m.fb); dl.connect(fb).connect(dl);
      return wetDry(dl, dl, m.mix);
    }
    case 'echo': { const dl = node(ac.createDelay(2)); dl.delayTime.value = m.time; const fb = g(m.fb); const lp = node(ac.createBiquadFilter()); lp.type = 'lowpass'; lp.frequency.value = 5000; dl.connect(lp).connect(fb).connect(dl); return wetDry(dl, lp, m.mix); }
    case 'reverb': { const cv = node(ac.createConvolver()); cv.buffer = impulse(ac, m.secs, m.decay); const mono = g(1); cv.connect(mono); return wetDry(cv, mono, m.mix); }
    case 'comp': { const c = node(ac.createDynamicsCompressor()); c.threshold.value = m.thr; c.ratio.value = m.ratio; c.attack.value = .005; c.release.value = .15; const mk = g(dbToGain(Math.max(0, -m.thr / 4))); c.connect(mk); return { in: c, out: mk }; }
    case 'gain': { const x = g(dbToGain(m.db)); return { in: x, out: x }; }
    case 'bg': { const x = g(1); ambience(ac, m.kind, m.level, nodes).connect(x); return { in: x, out: x }; }
  }
  const x = g(1); return { in: x, out: x };
}

function buildChain(ac, chain) {
  const nodes = [], input = ac.createGain(), output = ac.createGain();
  nodes.push(input, output);
  let cur = input;
  for (const m of chain || []) { if (m.on === false || !MODULES[m.t]) continue; try { const b = buildModule(ac, m, nodes); cur.connect(b.in); cur = b.out; } catch (e) { console.error('módulo de voz', m.t, e); } }
  cur.connect(output);
  return {
    input, output,
    dispose() { for (const n of nodes) { try { n.stop && n.stop(); } catch {} try { n.disconnect(); } catch {} } }
  };
}

/* ---------------- motor ---------------- */
let ac = null, fxIn = null, fxOut = null, chain = null;
let sbBus = null, sbMon = null, vmicDest = null, vmicCtx = null, vmicSrc = null, mixToVmic = null;
const playing = new Map();   // soundId -> [{ src, g }]
const bufCache = new Map();  // soundId -> AudioBuffer

export const voice = {
  // chamado pelo mixer: fxIn recebe o microfone cru; fxOut vai para o volume do microfone
  async init(ctx, nodes) {
    ac = ctx; fxIn = nodes.fxIn; fxOut = nodes.fxOut; sbBus = nodes.sbBus; sbMon = nodes.sbMon; vmicDest = nodes.vmicDest; mixToVmic = nodes.mixToVmic;
    workletReady = ac.audioWorklet.addModule('js/workers/voice-worklet.js').then(() => true).catch(e => { console.error(e); return false; });
    await workletReady;
    this.apply();
    this.applySb();
    this.setVmic();
    navigator.mediaDevices.addEventListener('devicechange', () => { store.emit('voiceDevices'); if (store.p.voice.vmic.on) this.setVmic(); });
  },
  V() { return store.p.voice; },
  all() { return [...VOICES, ...(this.V().custom || []).map(v => ({ ...v, cat: 'minhas' }))]; },
  get(id) { return this.all().find(v => v.id === id) || VOICES[0]; },
  current() { return this.get(this.V().current); },

  // reconstrói a cadeia de efeitos da voz atual
  async apply() {
    if (!ac || !(await workletReady)) return;
    try { fxIn.disconnect(); } catch {}
    if (chain) { const old = chain; setTimeout(() => old.dispose(), 60); chain = null; }
    const V = this.V();
    if (V.on) {
      chain = buildChain(ac, this.current().chain);
      fxIn.connect(chain.input); chain.output.connect(fxOut);
    } else fxIn.connect(fxOut);
    store.emit('voice');
  },
  select(id) { const V = this.V(); V.current = id; V.on = true; store.commit('voice'); this.apply(); },
  toggle(force) { const V = this.V(); V.on = force ?? !V.on; store.commit('voice'); this.apply(); return V.on; },
  step(dir) {
    const V = this.V(); const list = (V.favorites && V.favorites.length ? V.favorites.map(id => this.get(id)) : this.all());
    const i = list.findIndex(v => v.id === V.current);
    const nx = list[(i + dir + list.length) % list.length];
    this.select(nx.id); return nx;
  },
  // pré-visualização ao vivo de uma cadeia (laboratório)
  preview(chainDef) {
    if (!ac) return;
    try { fxIn.disconnect(); } catch {}
    if (chain) { const old = chain; setTimeout(() => old.dispose(), 60); }
    chain = buildChain(ac, chainDef);
    fxIn.connect(chain.input); chain.output.connect(fxOut);
  },

  /* ---------- efeitos sonoros ---------- */
  sounds() { return this.V().sounds; },
  async buffer(s) {
    if (bufCache.has(s.id)) return bufCache.get(s.id);
    let b;
    if (s.builtin) b = await renderSynth(s.builtin);
    else {
      const res = await fetch(mediaURL(s.file));
      if (!res.ok) throw new Error('arquivo não encontrado');
      b = await ac.decodeAudioData(await res.arrayBuffer());
    }
    bufCache.set(s.id, b); return b;
  },
  forget(id) { bufCache.delete(id); this.stop(id); },
  isPlaying(id) { return playing.has(id); },
  async play(id) {
    const s = this.sounds().find(x => x.id === id); if (!s || !ac) return;
    if (ac.state !== 'running') ac.resume();
    if (playing.has(id) && this.V().sbMode !== 'overlap') { this.stop(id); return; }
    let b; try { b = await this.buffer(s); } catch (e) { toast('Não consegui tocar “' + s.name + '”: ' + e.message, 'err'); return; }
    const src = ac.createBufferSource(); src.buffer = b; src.loop = !!s.loop;
    const g = ac.createGain(); g.gain.value = s.vol ?? 1;
    src.connect(g).connect(sbBus);
    const list = playing.get(id) || []; list.push({ src, g }); playing.set(id, list);
    src.onended = () => { const l = playing.get(id); if (!l) return; const k = l.findIndex(x => x.src === src); if (k >= 0) l.splice(k, 1); if (!l.length) playing.delete(id); store.emit('sbPlaying'); };
    src.start();
    store.emit('sbPlaying');
  },
  stop(id) { const l = playing.get(id); if (!l) return; for (const { src } of l) try { src.stop(); } catch {} playing.delete(id); store.emit('sbPlaying'); },
  stopAll() { for (const id of [...playing.keys()]) this.stop(id); },
  applySb() {
    if (!ac) return; const V = this.V();
    sbBus.gain.setTargetAtTime(V.sbMute ? 0 : V.sbVol, ac.currentTime, .02);
    sbMon.gain.setTargetAtTime(V.sbMonitor ? 1 : 0, ac.currentTime, .02);
  },
  async addFiles(paths) {
    const V = this.V();
    for (const p of paths) {
      const name = p.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
      V.sounds.push({ id: uid('sd'), name, file: p, vol: 1, loop: false, accel: '', icon: 'music' });
    }
    store.commit('voice');
  },

  /* ---------- microfone virtual ---------- */
  async outputs() {
    const d = await navigator.mediaDevices.enumerateDevices();
    return d.filter(x => x.kind === 'audiooutput' && x.deviceId !== 'default' && x.deviceId !== 'communications');
  },
  async findCable() {
    const outs = await this.outputs();
    return outs.find(o => /CABLE Input|VB-Audio|Voicemeeter Input|Virtual Cable/i.test(o.label)) || null;
  },
  async setVmic() {
    const V = this.V();
    if (vmicSrc) { try { vmicSrc.disconnect(); } catch {} vmicSrc = null; }
    if (vmicCtx) { try { await vmicCtx.close(); } catch {} vmicCtx = null; }
    mixToVmic && mixToVmic.gain.setTargetAtTime(V.vmic.withMix ? 1 : 0, ac.currentTime, .02);
    store.rt.vmicOn = false;
    if (!V.vmic.on) { store.emit('voice'); return; }
    let dev = V.vmic.device ? (await this.outputs()).find(o => o.deviceId === V.vmic.device) : await this.findCable();
    if (!dev) { store.rt.vmicError = 'Cabo de áudio virtual não encontrado'; store.emit('voice'); return; }
    try {
      vmicCtx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive', sinkId: dev.deviceId });
      vmicSrc = vmicCtx.createMediaStreamSource(vmicDest.stream);
      vmicSrc.connect(vmicCtx.destination);
      if (vmicCtx.state !== 'running') vmicCtx.resume();
      store.rt.vmicOn = true; store.rt.vmicError = ''; store.rt.vmicLabel = dev.label;
    } catch (e) { store.rt.vmicError = e.message; toast('Microfone virtual: ' + e.message, 'err'); }
    store.emit('voice');
  }
};

// atalhos: um por voz e um por som
export function voiceHotkeys() {
  const V = store.p.voice, out = [];
  for (const [id, accel] of Object.entries(V.keys || {})) if (accel) out.push({ action: 'voice:' + id, accel, global: true });
  for (const s of V.sounds) if (s.accel) out.push({ action: 'sound:' + s.id, accel: s.accel, global: true });
  return out;
}
export function voiceToast(v) { toast(I(v.icon || 'audio-lines', 'Voz: ' + v.name), 'ok', 1600); }
