// Batalla de Rectas: la pantalla. Las reglas viven en logic.js y la máquina en ai.js.
import * as G from './logic.js';
import { decidir, candidatas } from './ai.js';
import { SUPABASE } from './config.js';

const $ = id => document.getElementById(id);
const COLORES = { portaaviones: '#8592a0', fragata: '#b7c4ce', submarino: '#3b4c58', lancha: '#f08a3c' };
const DURACION = 40;
const EN_LINEA = !!(SUPABASE && SUPABASE.url && SUPABASE.clave);

let S = null;
let opciones = { rango: 1, nivel: 'normal', reloj: true, modo: 'maquina', apodo: '' };
let prepFlota = null;
let prepSel = 'portaaviones', prepDir = 0, prepAyuda = '';
let ui = nuevaUI(1);
let msgs = { jugador: '', maquina: '' };
let nuevos = { radar: null, mia: null };
let sel = null;
let finTurno = 0, relojId = null, maqId = null;
let sala = null;      // { codigo, token } de la partida en línea
let salaInfo = null;  // sala encontrada con un código, antes de entrar
let clase = null;     // { codigo, token } de la clase que maneja el profesor (modo aula)
let ultimoEvento = 0, versionVista = -1, pollId = null, finMostrado = false, ocupado = false;

function nuevaUI(rango) {
  return { forma: rango === 1 ? 'y' : rango >= 4 ? 'libre' : 'mx', rafaga: false, torpedo: false,
           c: { an: '0', a2n: '2', mn: '1', md: '1', bn: '0', bd: '1', b2n: '2', b2d: '1',
                x1n: '0', y1n: '0', x2n: '1', y2n: '2', libre: '2x + 3y = 6', libre2: '2x + 3y = 12', t1: 'y = x + 1', t2: 'y = -x + 3', pred: '' } };
}

try { Object.assign(opciones, JSON.parse(localStorage.getItem('batalla-rectas-opciones') || '{}')); } catch {}
const guardarOpciones = () => { try { localStorage.setItem('batalla-rectas-opciones', JSON.stringify(opciones)); } catch {} };
const guardarSala = () => { try { sala ? localStorage.setItem('batalla-rectas-sala', JSON.stringify(sala)) : localStorage.removeItem('batalla-rectas-sala'); } catch {} };
if (EN_LINEA) { try { sala = JSON.parse(localStorage.getItem('batalla-rectas-sala') || 'null'); } catch {} }
const guardarClase = () => { try { clase ? localStorage.setItem('batalla-rectas-clase', JSON.stringify(clase)) : localStorage.removeItem('batalla-rectas-clase'); } catch {} };
if (EN_LINEA) { try { clase = JSON.parse(localStorage.getItem('batalla-rectas-clase') || 'null'); } catch {} }
// ---------- sonido ----------
// Efectos cortos en sonidos/*.mp3 (hechos con ElevenLabs y guardados como archivos: la página no lleva ninguna clave).
// Si un archivo falta, el juego sigue en silencio.
let sonidoOn = true;
try { sonidoOn = localStorage.getItem('batalla-rectas-sonido') !== 'no'; } catch {}
const audios = {};
function sonido(nombre, retraso = 0) {
  if (!sonidoOn || typeof Audio === 'undefined') return;
  const tocar = () => {
    if (!sonidoOn) return;
    try {
      audios[nombre] ||= new Audio(`sonidos/${nombre}.mp3`);
      const a = audios[nombre].cloneNode();
      a.volume = 0.6;
      const p = a.play();
      if (p && p.catch) p.catch(() => {});
    } catch {}
  };
  retraso ? setTimeout(tocar, retraso) : tocar();
}
// Un disparo suena en dos tiempos: la salida (recta o torpedo) y el resultado.
function sonidoDisparo(res) {
  if (!res || !res.puntos) return;
  sonido(res.tipo === 'torpedo' ? 'torpedo' : 'disparo');
  const pts = res.puntos;
  const fin = res.hundidos?.length ? 'hundido' : pts.some(p => p.res === 'tocado') ? 'tocado' : pts.some(p => p.res === 'eco') ? 'eco' : 'agua';
  sonido(fin, 450);
}
function pintarSonido() {
  const b = document.getElementById('silencio');
  if (!b) return;
  b.textContent = sonidoOn ? 'Sonido: sí' : 'Sonido: no';
  b.setAttribute('aria-pressed', String(!sonidoOn));
}
document.getElementById('silencio')?.addEventListener('click', () => {
  sonidoOn = !sonidoOn;
  try { localStorage.setItem('batalla-rectas-sonido', sonidoOn ? 'si' : 'no'); } catch {}
  pintarSonido();
  if (sonidoOn) sonido('turno');
});
pintarSonido();

const reloj = seg => `${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, '0')}`;
const enLineaAhora = () => S?.modo === 'linea';
const nombreRival = () => enLineaAhora() ? (S.rivalNombre || 'Tu rival') : 'La máquina';

// ---------- servidor (Supabase) ----------
async function rpc(fn, args) {
  const h = { 'Content-Type': 'application/json', apikey: SUPABASE.clave };
  if (!SUPABASE.clave.startsWith('sb_')) h.Authorization = `Bearer ${SUPABASE.clave}`;
  let r;
  try { r = await fetch(`${SUPABASE.url.replace(/\/+$/, '')}/rest/v1/rpc/${fn}`, { method: 'POST', headers: h, body: JSON.stringify(args) }); }
  catch { throw new Error('No pude conectarme con el servidor. Revisa tu conexión a internet.'); }
  const t = await r.text();
  let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
  if (!r.ok) throw new Error(j?.message || `El servidor respondió con un error (${r.status}).`);
  return j;
}
const limpiaFlota = f => f.map(b => ({ id: b.id, celdas: b.celdas }));

// ---------- dibujo del tablero ----------
const S_CELDA = 40, MARGEN = 30;
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function segmento(l, N) {
  const lo = -N - 0.5, hi = N + 0.5;
  if (l.v) return [[l.a, lo], [l.a, hi]];
  const m = G.valor(l.m), b = G.valor(l.b);
  if (m === 0) return [[lo, b], [hi, b]];
  const x1 = (lo - b) / m, x2 = (hi - b) / m;
  const a = Math.max(lo, Math.min(x1, x2)), c = Math.min(hi, Math.max(x1, x2));
  if (a > c) return null;
  return [[a, m * a + b], [c, m * c + b]];
}

// ---------- dibujo naval ----------
// Cada barco se dibuja visto desde arriba, a lo largo de sus celdas: popa en la primera, proa en la última.
// En coordenadas locales: x va de 0 (centro de la primera celda) a len (centro de la última); y cruza el casco.
function cascoDe(id, len) {
  if (id === 'portaaviones') { const h = 15; return { h, d: `M -19 ${-h + 3} L -15 ${-h} L ${len + 6} ${-h} L ${len + 19} ${-h + 7} L ${len + 19} ${h - 7} L ${len + 6} ${h} L -15 ${h} L -19 ${h - 3} Z` }; }
  if (id === 'fragata') { const h = 11; return { h, d: `M -17 ${-h + 3} L ${len * .55} ${-h} Q ${len + 12} ${-h + 1} ${len + 22} 0 Q ${len + 12} ${h - 1} ${len * .55} ${h} L -17 ${h - 3} Q -19 0 -17 ${-h + 3} Z` }; }
  if (id === 'submarino') { const h = 9; return { h, d: `M -17 0 Q -17 ${-h} ${len * .2} ${-h} L ${len * .78} ${-h} Q ${len + 21} ${-h} ${len + 21} 0 Q ${len + 21} ${h} ${len * .78} ${h} L ${len * .2} ${h} Q -17 ${h} -17 0 Z` }; }
  const h = 9; return { h, d: `M -15 ${-h + 1} L ${len} ${-h} Q ${len + 16} ${-h / 2} ${len + 19} 0 Q ${len + 16} ${h / 2} ${len} ${h} L -15 ${h - 1} Z` };
}
function detalleDe(id, len, h, mar) {
  if (id === 'portaaviones') {
    const isla = len * .58;
    return `<path d="M -12 0 L ${len + 14} 0" stroke="#e9f1f6" stroke-width="1.6" stroke-dasharray="7 6" opacity=".8"/>
      <path d="M -10 ${h - 4} L ${len * .55} ${-h + 4}" stroke="#ffd166" stroke-width="1.2" opacity=".75"/>
      <rect x="${isla}" y="${-h - 1}" width="17" height="8" rx="1.5" fill="#46525c" stroke="#1b252d" stroke-width="1.2"/>
      <circle cx="${isla + 12}" cy="${-h + 3}" r="2.4" fill="none" stroke="#9fe7f2" stroke-width="1.2"/>
      ${[len * .15, len * .42, len * .85].map(x => `<path d="M ${x - 5} 5 L ${x + 5} 5 M ${x + 3} 2 L ${x + 3} 8 M ${x - 4} 3.5 L ${x - 4} 6.5" stroke="#c3ced6" stroke-width="1.6" stroke-linecap="round"/>`).join('')}`;
  }
  if (id === 'fragata') {
    return `<rect x="${len * .28}" y="-6" width="${len * .4}" height="12" rx="2" fill="#8d9aa5" stroke="#26313a" stroke-width="1.1"/>
      <rect x="${len * .4}" y="-3.5" width="7" height="7" rx="1.5" fill="#3a454e"/>
      <path d="M ${len * .55} -9 L ${len * .55} 9" stroke="#26313a" stroke-width="1.4"/>
      <circle cx="${len + 3}" cy="0" r="4.2" fill="#6f7c87" stroke="#26313a" stroke-width="1.1"/><path d="M ${len + 6} 0 L ${len + 15} 0" stroke="#26313a" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="-7" cy="0" r="6.5" fill="none" stroke="#e9f1f6" stroke-width="1.2" opacity=".85"/><path d="M -9.5 -3 L -9.5 3 M -4.5 -3 L -4.5 3 M -9.5 0 L -4.5 0" stroke="#e9f1f6" stroke-width="1.1"/>`;
  }
  if (id === 'submarino') {
    const v = len * .55;
    return `<ellipse cx="${len * .45}" cy="0" rx="${len * .5 + 22}" ry="${h + 5}" fill="none" stroke="#bfe9f5" stroke-width="1" stroke-dasharray="3 5" opacity="${mar ? .35 : 0}"/>
      <rect x="${v}" y="-4" width="17" height="8" rx="4" fill="#1d2930" stroke="#6b8796" stroke-width="1.1"/>
      <path d="M ${v + 5} -8 L ${v + 5} 8" stroke="#6b8796" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M -13 ${-h - 3} L -6 ${-h + 1} M -13 ${h + 3} L -6 ${h - 1}" stroke="#6b8796" stroke-width="2" stroke-linecap="round"/>
      <path d="M ${len * .05} 0 L ${len * .5} 0" stroke="#4f6573" stroke-width="1" opacity=".7"/>`;
  }
  return `${mar ? `<path d="M -15 -5 L -36 -13 M -15 5 L -36 13" stroke="#ffffff" stroke-width="1.6" opacity=".35" stroke-linecap="round"/>` : ''}
    <path d="M -13 ${h - 2.5} L ${len + 6} ${h - 2.5}" stroke="#e0641f" stroke-width="2"/>
    <path d="M ${len * .38} -6 Q ${len * .72} 0 ${len * .38} 6" fill="none" stroke="#5fc6e3" stroke-width="3" stroke-linecap="round"/>
    <rect x="-8" y="-4" width="${len * .3 + 6}" height="8" rx="2" fill="#c9d3da" stroke="#8a969f" stroke-width="1"/>`;
}
function barcoSVG(b, X, Y, opts = {}) {
  const [x0, y0] = b.celdas[0], [x1, y1] = b.celdas[b.celdas.length - 1];
  const px = X(x0), py = Y(y0), qx = X(x1), qy = Y(y1);
  const len = Math.hypot(qx - px, qy - py), ang = Math.atan2(qy - py, qx - px) * 180 / Math.PI;
  const { h, d } = cascoDe(b.id, len);
  const fondo = b.id === 'submarino' ? `url(#${opts.pid}sub)` : b.id === 'lancha' ? `url(#${opts.pid}blanco)` : b.id === 'portaaviones' ? `url(#${opts.pid}cubierta)` : `url(#${opts.pid}acero)`;
  const hundido = !!b.hundido;
  const nuevo = hundido && opts.nuevoHundido?.includes(b.id);
  let extra = '';
  if (hundido) {
    extra = `<path d="${d}" fill="#06131d" opacity=".45"/>
      <path d="M ${len * .3} ${-h} L ${len * .38} -2 L ${len * .3} 3 L ${len * .42} ${h}" fill="none" stroke="#ff5d4a" stroke-width="1.6" opacity=".9"/>
      ${opts.radar ? `<path d="${d}" fill="none" stroke="#ff5d4a" stroke-width="2"/>` : ''}
      ${[len * .2, len * .6, len * .9].map((x, k) => `<circle class="burbuja" style="animation-delay:${k * .7}s" cx="${x}" cy="${(k % 2 ? 1 : -1) * (h + 4)}" r="2.2" fill="none" stroke="#bfe9f5" stroke-width="1"/>`).join('')}`;
  }
  return `<g transform="translate(${px} ${py}) rotate(${ang})"><g class="${nuevo ? 'hunde' : ''}" ${hundido ? 'style="filter:saturate(.25) brightness(.7)"' : ''}>
    <path d="${d}" transform="translate(2 3)" fill="#000" opacity=".35"/>
    <path d="${d}" fill="${fondo}" stroke="#141d24" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="${d}" fill="none" stroke="#ffffff" stroke-width=".8" opacity=".18" transform="translate(0 -1)"/>
    ${detalleDe(b.id, len, h, !opts.radar)}
    ${extra}</g></g>`;
}

// Un tablero: radar (aguas del rival, con barrido) o mar (tu flota, con oleaje). El plano cartesiano siempre se ve:
// cuadrícula, ejes numerados y un punto en cada coordenada entera.
const SIN_MOVIMIENTO = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
function dibujar(svg, o) {
  const { N } = o, pid = svg.id, radar = !!o.rayados;
  const X = x => MARGEN + (x + N) * S_CELDA, Y = y => MARGEN + (N - y) * S_CELDA;
  const W = 2 * N * S_CELDA + 2 * MARGEN;
  const cx = X(0), cy = Y(0), lado = 2 * N * S_CELDA + S_CELDA, x0 = X(-N) - S_CELDA / 2, y0 = Y(N) - S_CELDA / 2;
  svg.setAttribute('viewBox', `0 0 ${W} ${W}`);
  const cRej = radar ? 'rgba(94,230,190,.2)' : 'rgba(220,240,255,.13)';
  const cEje = radar ? 'rgba(140,255,215,.85)' : 'rgba(230,244,255,.75)';
  const cTxt = radar ? '#bff7e4' : '#dcecf7';
  let h = `<defs>
    <radialGradient id="${pid}fondo" cx="50%" cy="50%" r="70%">${radar
      ? '<stop offset="0" stop-color="#0d4a3e"/><stop offset=".55" stop-color="#072b26"/><stop offset="1" stop-color="#031512"/>'
      : '<stop offset="0" stop-color="#16639a"/><stop offset=".6" stop-color="#0c3f66"/><stop offset="1" stop-color="#06233b"/>'}</radialGradient>
    <linearGradient id="${pid}barrido" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5ee6be" stop-opacity="0"/><stop offset="1" stop-color="#5ee6be" stop-opacity=".32"/></linearGradient>
    <linearGradient id="${pid}acero" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b3c0ca"/><stop offset=".5" stop-color="#8794a0"/><stop offset="1" stop-color="#5d6a75"/></linearGradient>
    <linearGradient id="${pid}cubierta" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7c8893"/><stop offset=".5" stop-color="#5d6973"/><stop offset="1" stop-color="#47525b"/></linearGradient>
    <linearGradient id="${pid}sub" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#55697a"/><stop offset=".5" stop-color="#2f3e4a"/><stop offset="1" stop-color="#1b252d"/></linearGradient>
    <linearGradient id="${pid}blanco" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#c8d2d9"/></linearGradient>
    <radialGradient id="${pid}fuego"><stop offset="0" stop-color="#fff3b0"/><stop offset=".45" stop-color="#ffb13b"/><stop offset="1" stop-color="#ff4a2f" stop-opacity="0"/></radialGradient>
    <clipPath id="${pid}c"><rect x="${x0}" y="${y0}" width="${lado}" height="${lado}" rx="8"/></clipPath>
  </defs>
  <rect x="0" y="0" width="${W}" height="${W}" fill="#04101a"/>
  <rect x="${x0}" y="${y0}" width="${lado}" height="${lado}" rx="8" fill="url(#${pid}fondo)"/>`;
  // ambiente: anillos y barrido del radar, u oleaje del mar
  h += `<g clip-path="url(#${pid}c)">`;
  if (radar) {
    for (let k = 2; k <= 2 * N; k += 2) h += `<circle cx="${cx}" cy="${cy}" r="${k * S_CELDA}" fill="none" stroke="rgba(94,230,190,.1)" stroke-width="1.5"/>`;
    const R = lado;
    h += SIN_MOVIMIENTO ? '' : `<g class="barridoG" style="transform-box:view-box;transform-origin:${cx}px ${cy}px;animation:barrido 7s linear infinite">
      <path d="M ${cx} ${cy} L ${cx + R} ${cy} A ${R} ${R} 0 0 0 ${cx + R * Math.cos(.6)} ${cy - R * Math.sin(.6)} Z" fill="url(#${pid}barrido)" transform="rotate(34 ${cx} ${cy})"/>
      <path d="M ${cx} ${cy} L ${cx + R} ${cy}" stroke="#7dffd8" stroke-width="2" opacity=".45"/></g>`;
  } else {
    let olas = '';
    for (let fy = y0 + 14; fy < y0 + lado; fy += 30) {
      let d = `M ${x0 - 120} ${fy}`;
      for (let fx = x0 - 120; fx < x0 + lado + 240; fx += 60) d += ` q 15 -6 30 0 t 30 0`;
      olas += `<path d="${d}" fill="none" stroke="rgba(190,230,255,.09)" stroke-width="2"/>`;
    }
    h += `<g class="olasG" style="${SIN_MOVIMIENTO ? '' : 'animation:olas 9s linear infinite'}">${olas}</g>`;
  }
  h += '</g>';
  // cuadrícula, ejes y puntos enteros
  for (let i = -N; i <= N; i++) {
    const ej = i === 0;
    const st = ej ? `stroke="${cEje}" stroke-width="2.4"` : `stroke="${cRej}" stroke-width="1"`;
    h += `<line x1="${X(i)}" y1="${y0}" x2="${X(i)}" y2="${y0 + lado}" ${st}/><line x1="${x0}" y1="${Y(i)}" x2="${x0 + lado}" y2="${Y(i)}" ${st}/>`;
  }
  for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) h += `<circle cx="${X(i)}" cy="${Y(j)}" r="1.8" fill="${radar ? 'rgba(160,255,225,.45)' : 'rgba(230,244,255,.4)'}"/>`;
  const paso = N > 4 ? 2 : 1, fs = N > 4 ? 18 : 17;
  const etiqueta = (x, y, t, anc) => `<text x="${x}" y="${y}" font-size="${fs}" text-anchor="${anc}" fill="${cTxt}" stroke="#04101a" stroke-width="4" paint-order="stroke" font-family="Chakra Petch, Barlow, sans-serif" font-weight="500">${t}</text>`;
  for (let i = -N; i <= N; i++) {
    if (i === 0 || i % paso) continue;
    const t = i < 0 ? '−' + Math.abs(i) : i;
    h += etiqueta(X(i), Y(0) + fs + 3, t, 'middle') + etiqueta(X(0) - 7, Y(i) + fs / 3, t, 'end');
  }
  h += etiqueta(X(0) - 7, Y(0) + fs + 3, '0', 'end');
  h += `<text x="${x0 + lado - 6}" y="${Y(0) - 8}" font-size="20" text-anchor="end" fill="${cEje}" font-style="italic" font-weight="700">x</text>`;
  h += `<text x="${X(0) + 8}" y="${y0 + 18}" font-size="20" fill="${cEje}" font-style="italic" font-weight="700">y</text>`;

  // barcos
  const nuevoHundido = o.animar?.hundidos || [];
  for (const b of o.barcos || []) h += barcoSVG(b, X, Y, { pid, radar, nuevoHundido });

  // últimos disparos
  const lineaSVG = (l, color, extra = '') => {
    const sg = segmento(l, N);
    if (!sg) return '';
    return `<line x1="${X(sg[0][0])}" y1="${Y(sg[0][1])}" x2="${X(sg[1][0])}" y2="${Y(sg[1][1])}" stroke="${color}" ${extra} stroke-linecap="round" clip-path="url(#${pid}c)"/>`;
  };
  const cTiro = radar ? '#ffb84d' : '#ff7a5c';
  for (const l of o.ultimo || []) {
    h += lineaSVG(l, cTiro, `stroke-width="7" opacity=".18" ${o.animar ? 'class="trazo"' : ''}`);
    h += lineaSVG(l, cTiro, `stroke-width="2.6" opacity=".85" ${o.animar ? 'class="trazo"' : ''}`);
  }

  // marcas: agua, eco, tocado (fuego) y hundido
  const nuevas = new Set((o.animar?.puntos || []).map(p => G.k(p.x, p.y)));
  for (const [kk, m] of Object.entries(o.marcas || {})) {
    const [x, y] = kk.split(',').map(Number);
    const px = X(x), py = Y(y), nueva = nuevas.has(kk), cls = nueva ? ' class="pop"' : '';
    if (m === 'agua') {
      h += `<g${cls} opacity=".8"><circle cx="${px}" cy="${py}" r="6.5" fill="none" stroke="${radar ? '#7fe9ff' : '#e9f6ff'}" stroke-width="1.8"/><circle cx="${px}" cy="${py}" r="2" fill="${radar ? '#7fe9ff' : '#e9f6ff'}"/></g>`;
      if (nueva) h += `<circle class="onda" cx="${px}" cy="${py}" r="9" fill="none" stroke="#bff3ff" stroke-width="2"/>`;
    } else if (m === 'eco') {
      h += `<g${cls} fill="none" stroke="#c4a3ff" stroke-width="2.2"><circle cx="${px}" cy="${py}" r="5"/><circle cx="${px}" cy="${py}" r="11" stroke-dasharray="4 4"/><circle cx="${px}" cy="${py}" r="16" stroke-dasharray="3 6" opacity=".6"/></g>`;
      if (nueva) h += `<circle class="onda" cx="${px}" cy="${py}" r="10" fill="none" stroke="#c4a3ff" stroke-width="2"/>`;
    } else {
      const hund = m === 'hundido';
      const estrella = Array.from({ length: 16 }, (_, k) => { const a = k * Math.PI / 8, rr = k % 2 ? 5 : 12; return `${(px + rr * Math.cos(a)).toFixed(1)},${(py + rr * Math.sin(a)).toFixed(1)}`; }).join(' ');
      h += `<g${cls}>${hund ? `<circle cx="${px}" cy="${py}" r="8.5" fill="rgba(42,12,10,0.55)" stroke="#ff5d4a" stroke-width="2"/><path d="M ${px - 4.5} ${py - 4.5} L ${px + 4.5} ${py + 4.5} M ${px + 4.5} ${py - 4.5} L ${px - 4.5} ${py + 4.5}" stroke="#ff8a75" stroke-width="2.2" stroke-linecap="round"/>`
        : `<circle cx="${px}" cy="${py}" r="15" fill="url(#${pid}fuego)" class="fuego"/><polygon points="${estrella}" fill="#ff6a3d" stroke="#ffd166" stroke-width="1.4"/>`}</g>`;
      if (nueva) h += `<circle class="onda" cx="${px}" cy="${py}" r="10" fill="none" stroke="#ffb84d" stroke-width="3"/>`;
    }
  }

  // vista previa del disparo
  if (o.preview) {
    if (o.preview.verRecta) for (const l of o.preview.lineas) h += lineaSVG(l, '#4fd6e8', 'stroke-width="3" stroke-dasharray="10 7"');
    for (const [x, y] of o.preview.puntos) h += `<circle cx="${X(x)}" cy="${Y(y)}" r="12" fill="#4fd6e8" fill-opacity=".22" stroke="#4fd6e8" stroke-width="2.4"/>`;
  }
  for (const [x, y] of o.resaltar || []) h += `<circle cx="${X(x)}" cy="${Y(y)}" r="17" fill="none" stroke="#ffb84d" stroke-width="2.4" stroke-dasharray="5 4"/>`;
  if (o.sel) h += `<circle cx="${X(o.sel[0])}" cy="${Y(o.sel[1])}" r="16" fill="none" stroke="#ffffff" stroke-width="2" stroke-dasharray="2 4"/>`;
  svg.innerHTML = h;
  svg._geo = { N, W };
}

// ---------- lectura de la recta escrita ----------
const RANGO = () => G.RANGOS[S ? S.rango : opciones.rango];

function leerNum(id, nombre, conFrac) {
  const n = (ui.c[id + 'n'] ?? '').trim().replace(/[−–]/g, '-');
  if (!/^-?\d+$/.test(n)) return { error: `Escribe un número entero en ${nombre}.` };
  let d = 1;
  if (conFrac) {
    const t = (ui.c[id + 'd'] ?? '').trim();
    if (t !== '') {
      if (!/^\d+$/.test(t) || +t < 1 || +t > G.LIMITES.den) return { error: `El denominador de ${nombre} va de 1 a ${G.LIMITES.den}.` };
      d = +t;
    }
  }
  return { f: G.fr(+n, d) };
}

function leerDos(pre) {
  const v = [];
  for (const id of ['x1', 'y1', 'x2', 'y2']) {
    const r = leerNum(pre + id, `${id[0]}${id[1] === '1' ? '₁' : '₂'}`, false);
    if (r.error) return r;
    v.push(r.f.n);
  }
  return G.rectaPorDosPuntos(...v);
}

function leer() {
  const R = RANGO(), fracs = R.fracciones;
  if (ui.torpedo) {
    const a = G.leerEcuacion(ui.c.t1), b = G.leerEcuacion(ui.c.t2);
    if (a.error) return { error: `Primera recta: ${a.error}` };
    if (b.error) return { error: `Segunda recta: ${b.error}` };
    const p = G.cruce(a.linea, b.linea, S.N);
    if (p.error) return { error: p.error, lineas: [a.linea, b.linea] };
    return { lineas: [a.linea, b.linea], torpedo: p };
  }
  const forma = ui.forma;
  const out = [];
  let texto = null;
  if (forma === 'libre' || forma === 'dos') {
    const r = forma === 'libre' ? G.leerEcuacion(ui.c.libre) : leerDos('');
    if (r.error) return r;
    out.push(r.linea);
    texto = forma === 'libre' ? ui.c.libre : `por (${ui.c.x1n}, ${ui.c.y1n}) y (${ui.c.x2n}, ${ui.c.y2n})`;
    if (ui.rafaga) {
      const r2 = G.leerEcuacion(ui.c.libre2);
      if (r2.error) return { error: `Segunda recta: ${r2.error}` };
      out.push(r2.linea);
    }
  } else {
    const ids = forma === 'x' ? ['a', 'a2'] : ['b', 'b2'];
    let m = null;
    if (forma === 'mx') { const r = leerNum('m', 'm', fracs); if (r.error) return r; m = r.f; }
    for (let i = 0; i < (ui.rafaga ? 2 : 1); i++) {
      const r = leerNum(ids[i], forma === 'x' ? 'a' : 'b', forma !== 'x' && fracs);
      if (r.error) return r;
      if (forma === 'x') { if (r.f.d !== 1) return { error: 'En x = a, a es entero.' }; out.push(G.vertical(r.f.n)); }
      else if (forma === 'y') out.push(G.horizontal(r.f));
      else out.push(G.conPendiente(m, r.f));
    }
  }
  const err = out.length === 2 ? G.validarRafaga(out[0], out[1], S.rango) : G.validar(out[0], S.rango);
  if (err) return { error: err, lineas: out };
  return { lineas: out, texto: texto ? G.limpiaTexto(texto) : null };
}

// ---------- pantalla de preparación ----------
function renderPrep() {
  $('prep').hidden = false; $('juego').hidden = true; $('fin').hidden = true;
  if (salaInfo) opciones.rango = salaInfo.rango;
  const N = G.RANGOS[opciones.rango].N;
  if (!prepFlota || prepFlota.some(b => b.celdas.some(([x, y]) => Math.abs(x) > N || Math.abs(y) > N))) prepFlota = G.colocarFlota(N);
  const elegido = prepFlota.find(b => b.id === prepSel);
  dibujar($('prepMapa'), { N, barcos: prepFlota, resaltar: elegido ? elegido.celdas : [] });
  $('prepBarcos').innerHTML = G.FLOTA.map(f => {
    const puesto = prepFlota.some(b => b.id === f.id);
    return `<button type="button" data-barco="${f.id}" aria-pressed="${prepSel === f.id}"><i style="background:${COLORES[f.id]}"></i><span>${f.nombre} (${f.largo})<small>${puesto ? 'en el tablero' : 'sin colocar'}</small></span></button>`;
  }).join('');
  for (const i of document.querySelectorAll('input[name=dir]')) i.checked = +i.value === prepDir;
  const sp = G.especDe(prepSel);
  $('prepAyuda').textContent = prepAyuda || (elegido
    ? `Elegiste ${G.articulo(prepSel)} ${sp.nombre.toLowerCase()}. Toca otro punto para moverl${prepSel === 'fragata' || prepSel === 'lancha' ? 'a' : 'o'} o cambia su dirección.`
    : `Toca el punto donde empieza ${G.articulo(prepSel)} ${sp.nombre.toLowerCase()}.`);
  $('opRango').innerHTML = Object.keys(G.RANGOS).map(Number).map(r => {
    const R = G.RANGOS[r];
    return `<label><input type="radio" name="rango" value="${r}" ${opciones.rango === r ? 'checked' : ''} ${salaInfo ? 'disabled' : ''}><span>${r}. ${R.nombre}<small>${esc(R.resumen)}</small></span></label>`;
  }).join('');
  for (const i of document.querySelectorAll('input[name=nivel]')) i.checked = i.value === opciones.nivel;
  for (const i of document.querySelectorAll('input[name=modo]')) i.checked = i.value === opciones.modo;
  for (const i of document.querySelectorAll('input[name=tam]')) { i.checked = +i.value === (opciones.tam || 1); i.disabled = !!salaInfo; }
  $('opTam').closest('fieldset').hidden = !!salaInfo;
  $('opReloj').checked = !!opciones.reloj;
  const linea = opciones.modo === 'linea', profe = opciones.modo === 'aula';
  const deClase = !!salaInfo?.aula;
  const lista = G.flotaCompleta(prepFlota, N);
  $('hojaFlota').hidden = profe || deClase;
  $('opMaquina').hidden = linea || profe;
  $('accMaquina').hidden = linea || profe;
  $('sinLinea').hidden = !((linea || profe) && !EN_LINEA);
  $('opLinea').hidden = !(linea && EN_LINEA);
  $('opAula').hidden = !(profe && EN_LINEA);
  $('chkReloj').hidden = !!salaInfo || profe;
  $('fsRango').hidden = deClase;
  for (const i of document.querySelectorAll('input[name=flotas]')) i.checked = +i.value === (opciones.flotas || 2);
  $('opMinutos').value = opciones.minutos || 12;
  $('opRelojAula').checked = opciones.relojAula !== false;
  $('volverClase').hidden = !clase;
  if (clase) $('volverClase').textContent = `Volver a la clase ${clase.codigo}`;
  $('crearSala').hidden = deClase;
  $('apodo').value = opciones.apodo || '';
  $('empezar').disabled = !lista;
  $('crearSala').disabled = !lista || !!salaInfo;
  const equipos = salaInfo && (salaInfo.tam || 1) > 1;
  $('entrarSala').hidden = !salaInfo || equipos;
  $('entrarSala').disabled = !lista && !deClase;
  $('entrarSala').textContent = deClase ? 'Entrar a la clase' : 'Entrar';
  $('salaInfo').hidden = !(linea && salaInfo);
  const eqs = $('equiposSala');
  eqs.hidden = !(linea && equipos);
  if (deClase) {
    $('salaInfo').textContent = `Clase ${salaInfo.codigo}, rango ${salaInfo.rango} (${G.RANGOS[salaInfo.rango].nombre}), ${salaInfo.flotas} flotas. `
      + (salaInfo.estado === 'esperando' ? 'Escribe tu apodo y pulsa Entrar a la clase. El juego te pone en una flota.' : 'La partida ya empezó, pero todavía puedes entrar: escribe tu apodo y pulsa Entrar a la clase.');
  } else if (salaInfo) {
    const seg = (salaInfo.tam || 1) > 1 ? 60 : 40;
    const formato = (salaInfo.tam || 1) > 1 ? `${salaInfo.tam} contra ${salaInfo.tam}, ` : '';
    $('salaInfo').textContent = `Sala ${salaInfo.codigo}, creada por ${salaInfo.anfitrion}. ${formato}rango ${salaInfo.rango} (${G.RANGOS[salaInfo.rango].nombre}), ${salaInfo.reloj ? `con reloj de ${seg} segundos` : 'sin reloj'}. `
      + (equipos ? 'Escoge tu equipo. Si eres el primero de tu equipo, coloca la flota antes de entrar; si no, tu equipo usa la flota que ya colocaron.' : 'Coloca tu flota y pulsa Entrar.');
  }
  if (equipos) {
    eqs.innerHTML = (salaInfo.equipos || []).map(q => {
      const quien = q.miembros.length ? q.miembros.map(esc).join(', ') : 'nadie todavía';
      const lleno = q.libres <= 0;
      const necesita = !q.tiene_flota && !lista;
      return `<div class="propuesta"><span><b>Equipo ${q.lado}</b>: ${quien}${lleno ? ' (completo)' : ` · ${q.libres} ${q.libres === 1 ? 'puesto libre' : 'puestos libres'}`}</span>`
        + `<button class="btn pri" type="button" data-lado="${q.lado}" ${lleno || necesita ? 'disabled' : ''}>Entrar al equipo ${q.lado}</button></div>`;
    }).join('');
  }
  const faltan = G.FLOTA.filter(f => !prepFlota.some(b => b.id === f.id)).map(f => f.nombre.toLowerCase());
  $('faltan').textContent = lista || profe || deClase || (equipos && (salaInfo.equipos || []).some(q => q.tiene_flota && q.libres > 0)) ? '' : `Antes de empezar, coloca: ${faltan.join(', ')}.`;
}

function puntoDe(svg, e) {
  const g = svg._geo;
  if (!g) return null;
  const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
  const q = pt.matrixTransform(svg.getScreenCTM().inverse());
  const x = Math.round((q.x - MARGEN) / S_CELDA - g.N), y = Math.round(g.N - (q.y - MARGEN) / S_CELDA);
  return Math.abs(x) > g.N || Math.abs(y) > g.N ? null : [x, y];
}

function ponerBarco(id, celdas) {
  const N = G.RANGOS[opciones.rango].N;
  const err = G.validarColocacion(prepFlota, id, celdas, N);
  if (err) { prepAyuda = err; return false; }
  prepFlota = prepFlota.filter(b => b.id !== id).concat({ id, celdas, golpes: celdas.map(() => false), hundido: false });
  prepFlota.sort((a, b) => G.FLOTA.findIndex(f => f.id === a.id) - G.FLOTA.findIndex(f => f.id === b.id));
  prepAyuda = '';
  return true;
}

$('prepMapa').addEventListener('click', e => {
  const p = puntoDe($('prepMapa'), e);
  if (!p) return;
  const tocado = prepFlota.find(b => b.celdas.some(([x, y]) => x === p[0] && y === p[1]));
  if (tocado && tocado.id !== prepSel) { prepSel = tocado.id; prepAyuda = ''; return renderPrep(); }
  if (ponerBarco(prepSel, G.celdasBarco(p[0], p[1], G.especDe(prepSel).largo, prepDir))) {
    const sig = G.FLOTA.find(f => !prepFlota.some(b => b.id === f.id));
    if (sig) prepSel = sig.id;
  }
  renderPrep();
});
$('prepBarcos').addEventListener('click', e => {
  const b = e.target.closest('[data-barco]');
  if (!b) return;
  prepSel = b.dataset.barco; prepAyuda = '';
  const puesto = prepFlota.find(x => x.id === prepSel);
  if (puesto) {
    const [[x0, y0], [x1, y1]] = puesto.celdas;
    prepDir = G.dirs.findIndex(([dx, dy]) => dx === x1 - x0 && dy === y1 - y0);
  }
  renderPrep();
});
$('prepDir').addEventListener('change', e => {
  prepDir = +e.target.value;
  const puesto = prepFlota.find(b => b.id === prepSel);
  if (puesto) {
    const [x0, y0] = puesto.celdas[0];
    if (!ponerBarco(prepSel, G.celdasBarco(x0, y0, puesto.celdas.length, prepDir))) prepAyuda += ' No lo pude girar ahí: toca otro punto para ponerlo en esta dirección.';
  }
  renderPrep();
});
$('vaciar').addEventListener('click', () => { prepFlota = []; prepSel = 'portaaviones'; prepAyuda = ''; renderPrep(); });

$('opRango').addEventListener('change', e => {
  if (salaInfo) return;
  opciones.rango = +e.target.value; guardarOpciones();
  renderPrep();
  setTimeout(() => candidatas(opciones.rango), 50);
});
$('opNivel').addEventListener('change', e => { opciones.nivel = e.target.value; guardarOpciones(); });
$('opReloj').addEventListener('change', e => { opciones.reloj = e.target.checked; guardarOpciones(); });
$('reubicar').addEventListener('click', () => { prepFlota = G.colocarFlota(G.RANGOS[opciones.rango].N); prepAyuda = ''; renderPrep(); });
$('empezar').addEventListener('click', () => {
  if (!G.flotaCompleta(prepFlota, G.RANGOS[opciones.rango].N)) return;
  S = G.crearPartida(opciones);
  S.modo = 'maquina';
  S.lados.jugador.flota = prepFlota.map(b => ({ ...b, golpes: b.celdas.map(() => false), hundido: false }));
  G.comenzar(S);
  ui = nuevaUI(S.rango);
  msgs = { jugador: 'Escribe tu primera recta. Empiezas con 16 de energía.', maquina: '' };
  nuevos = { radar: null, mia: null }; sel = null;
  candidatas(S.rango);
  renderJuego(true);
  iniciarReloj();
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

// ---------- partida en línea ----------
$('opTam').addEventListener('change', e => { opciones.tam = +e.target.value; guardarOpciones(); });
$('opModo').addEventListener('change', e => { opciones.modo = e.target.value; guardarOpciones(); $('prepError').textContent = ''; renderPrep(); });
$('apodo').addEventListener('input', e => { opciones.apodo = e.target.value; guardarOpciones(); });
$('codigoSala').addEventListener('input', () => { if (salaInfo) { salaInfo = null; renderPrep(); } });
$('codigoSala').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('buscarSala').click(); } });
const errorPrep = e => { $('prepError').textContent = e.message || String(e); };
function apodoValido() {
  const a = (opciones.apodo || '').trim();
  if (!a) { $('prepError').textContent = 'Escribe tu apodo antes de jugar en línea.'; $('apodo').focus(); return null; }
  return a;
}
$('crearSala').addEventListener('click', async () => {
  const apodo = apodoValido();
  if (!apodo || ocupado) return;
  $('prepError').textContent = ''; ocupado = true; $('crearSala').disabled = true;
  try {
    const r = await rpc('br_crear_sala', { p_apodo: apodo, p_rango: opciones.rango, p_reloj: !!opciones.reloj, p_flota: limpiaFlota(prepFlota), p_tam: opciones.tam || 1 });
    sala = { codigo: r.codigo, token: r.token }; guardarSala();
    await entrarEnLinea();
  } catch (e) { errorPrep(e); } finally { ocupado = false; if (!S) renderPrep(); }
});
$('buscarSala').addEventListener('click', async () => {
  const c = $('codigoSala').value.trim().toUpperCase();
  $('prepError').textContent = '';
  if (!/^[A-Z]{4}$/.test(c)) { $('prepError').textContent = 'El código tiene 4 letras.'; return; }
  try {
    const i = await rpc('br_info_sala', { p_codigo: c });
    if (i.aula && i.estado === 'fin') throw new Error('Esa clase ya terminó.');
    if (!i.aula && i.estado !== 'esperando') throw new Error((i.tam || 1) > 1 ? 'Esa sala ya está llena.' : 'Esa sala ya tiene dos jugadores.');
    salaInfo = i;
  } catch (e) { salaInfo = null; errorPrep(e); }
  renderPrep();
});
async function unirse(lado) {
  const apodo = apodoValido();
  if (!apodo || !salaInfo || ocupado) return;
  $('prepError').textContent = ''; ocupado = true; $('entrarSala').disabled = true;
  const eq = lado ? (salaInfo.equipos || []).find(q => q.lado === lado) : null;
  const conFlota = !eq || !eq.tiene_flota;
  try {
    if (salaInfo.aula) {
      const r = await rpc('br_aula_unirse', { p_codigo: salaInfo.codigo, p_apodo: apodo });
      sala = { codigo: r.codigo, token: r.token }; guardarSala(); salaInfo = null;
      await entrarEnLinea();
      return;
    }
    const args = { p_codigo: salaInfo.codigo, p_apodo: apodo, p_flota: conFlota ? limpiaFlota(prepFlota) : null };
    if (lado) args.p_lado = lado;
    const r = await rpc('br_unirse', args);
    sala = { codigo: r.codigo, token: r.token }; guardarSala(); salaInfo = null;
    await entrarEnLinea();
  } catch (e) {
    errorPrep(e);
    try { if (salaInfo) salaInfo = await rpc('br_info_sala', { p_codigo: salaInfo.codigo }); } catch {}
  } finally { ocupado = false; if (!S) renderPrep(); }
}
$('entrarSala').addEventListener('click', () => unirse(null));
$('equiposSala').addEventListener('click', e => { const b = e.target.closest('button[data-lado]'); if (b) unirse(+b.dataset.lado); });

function textoEvento(ev, miLado, rival, miApodo, tam) {
  const yo = ev.lado === miLado;
  const sujeto = yo && ev.datos?.por && ev.datos.por !== miApodo ? ev.datos.por : null;
  if (ev.tipo === 'frase') return `${ev.datos?.apodo || '?'}: ${G.FRASES[ev.datos?.frase] || ''}`;
  if (ev.tipo === 'pasar') return sujeto ? `${sujeto} pasó el turno del equipo.` : yo ? 'Pasaste el turno.' : `${rival} pasó el turno.`;
  if (ev.tipo === 'fin_tiempo') return 'Se acabó el tiempo de la clase.';
  if (ev.tipo === 'tiempo') return yo ? ((tam || 1) > 1 ? 'Se acabó el tiempo de tu equipo y pasó el turno.' : 'Se acabó tu tiempo y pasó el turno.') : `Se acabó el tiempo de ${rival} y pasó el turno.`;
  if (ev.tipo === 'sonar') return G.resumenSonar({ ...ev.datos, lado: yo ? 'jugador' : 'maquina', otro: rival, sujeto });
  return G.resumenDisparo({ tipo: ev.tipo, ...ev.datos, lado: yo ? 'jugador' : 'maquina', otro: rival, sujeto });
}

function desdeServidor(E) {
  const rival = E.rival?.apodo || 'Tu rival';
  const lado = l => ({ flota: l?.flota || [], marcas: l?.marcas || {}, energia: l?.energia ?? 0, cartas: l?.cartas ?? 0,
                       disparos: l?.disparos ?? 0, gasto: l?.gasto ?? 0, tocados: l?.tocados ?? 0, informes: l?.informes || [] });
  const riv = lado(E.rival); riv.flota = E.rival?.barcos || [];
  return {
    modo: 'linea', v: 1, rango: E.rango, nivel: 'normal', reloj: E.reloj, N: G.RANGOS[E.rango].N, codigo: E.codigo,
    fase: E.estado, turno: E.mi_turno ? 'jugador' : 'maquina', ronda: E.ronda,
    ganador: E.ganador === 'yo' ? 'jugador' : E.ganador === 'rival' ? 'maquina' : null,
    lados: { jugador: lado(E.yo), maquina: riv },
    ultimo: { jugador: E.yo?.ultimo || null, maquina: E.rival?.ultimo || null },
    rivalNombre: E.rival?.apodo || null,
    tam: E.tam || 1, miApodo: E.apodo, puesto: E.puesto, miLado: E.lado,
    miembros: E.miembros || {}, capitan: E.capitan, soyCapitan: !!E.soy_capitan, propuestas: E.propuestas || [],
    segTurno: E.segundos_turno || 40,
    aula: E.aula || null, empate: E.ganador === 'empate',
    chat: E.eventos.filter(ev => ev.tipo === 'frase').map(ev => textoEvento(ev, E.lado, rival)),
    log: E.eventos.filter(ev => ev.tipo !== 'frase').map(ev => ({ lado: ev.lado === E.lado ? 'jugador' : 'maquina', texto: textoEvento(ev, E.lado, rival, E.apodo, E.tam) })),
  };
}

async function entrarEnLinea() {
  S = null; ultimoEvento = 0; versionVista = -1; finMostrado = false;
  msgs = { jugador: '', maquina: '' }; nuevos = { radar: null, mia: null }; sel = null;
  await refrescar(true);
  clearInterval(pollId);
  pollId = setInterval(() => { refrescar(false).catch(() => {}); }, 1500);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

let refrescando = false, pedidos = 0, aplicado = 0;
async function refrescar(forzar) {
  if (!sala || (refrescando && !forzar)) return;
  refrescando = true;
  const mio = ++pedidos;
  let E;
  try { E = await rpc('br_estado', { p_codigo: sala.codigo, p_token: sala.token }); }
  catch (e) {
    refrescando = false;
    if (/No encontré/.test(e.message)) { salirDeSala(); $('prepError').textContent = 'Esa sala ya no existe.'; return; }
    if (S) { $('costo').textContent = e.message; return; }
    throw e;
  }
  refrescando = false;
  if (mio < aplicado || !sala) return; // llegó tarde una respuesta vieja
  aplicado = mio;
  const ultimoId = E.eventos.at(-1)?.id || 0;
  if (!forzar && S && E.version === versionVista && ultimoId === ultimoEvento) { relojLinea(E); return; }
  const antes = S;
  if (!antes) ui = nuevaUI(E.rango);
  S = desdeServidor(E);
  if (antes) {
    for (const ev of E.eventos) {
      if (ev.id <= ultimoEvento || ev.tipo === 'frase') continue;
      if (ev.lado === E.lado) {
        // jugada de un compañero de equipo
        if (ev.datos?.por && ev.datos.por !== E.apodo) {
          msgs.jugador = textoEvento(ev, E.lado, S.rivalNombre || 'Tu rival', E.apodo, E.tam);
          if (ev.tipo === 'disparo' || ev.tipo === 'torpedo') nuevos.radar = { ...ev.datos, tipo: ev.tipo, lado: 'jugador' };
        }
        continue;
      }
      msgs.maquina = textoEvento(ev, E.lado, S.rivalNombre || 'Tu rival', E.apodo, E.tam);
      if (ev.tipo === 'disparo' || ev.tipo === 'torpedo') nuevos.mia = { ...ev.datos, tipo: ev.tipo, lado: 'maquina' };
      if (ev.tipo === 'sonar') sonido('sonar');
    }
    if (S.aula && antes.fase !== S.fase && S.fase === 'pausa') msgs.jugador = 'El profesor pausó la partida.';
    else if (S.aula && antes.fase === 'pausa' && S.fase === 'jugando') msgs.jugador = S.turno === 'jugador' ? textoCapitan() : 'La partida sigue.';
    else if (antes.fase === 'esperando' && S.fase === 'jugando') msgs.jugador = S.tam > 1 ? `¡Ya están todos! ${textoCapitan()}` : `${S.rivalNombre} entró a la sala. Empiezas tú: escribe tu primera recta.`;
    else if (S.tam > 1 && S.fase === 'jugando' && antes.turno !== 'jugador' && S.turno === 'jugador') msgs.jugador = textoCapitan();
  } else if (S.aula && S.fase === 'esperando') msgs.jugador = `Estás en la Flota ${S.aula.flota}. La partida empieza cuando el profesor la inicie.`;
  else if (S.aula && S.fase === 'pausa') msgs.jugador = 'El profesor pausó la partida.';
  else if (S.fase === 'esperando') msgs.jugador = S.tam > 1 ? 'Comparte el código de la sala. La partida empieza cuando estén todos.' : 'Comparte el código de la sala con tu rival. La partida empieza cuando entre.';
  else if (S.tam > 1 && S.fase === 'jugando') msgs.jugador = S.turno === 'jugador' ? textoCapitan() : `Ahora juega ${S.rivalNombre}.`;
  else if (S.fase === 'jugando' && E.eventos.length === 0) msgs.jugador = S.turno === 'jugador' ? 'Empiezas tú: escribe tu primera recta.' : `Entraste a la sala de ${S.rivalNombre}. Empieza ${S.rivalNombre}.`;
  if (antes && S.fase === 'jugando' && S.turno === 'jugador' && (antes.turno !== 'jugador' || antes.fase !== 'jugando')) sonido('turno', 900);
  ultimoEvento = ultimoId; versionVista = E.version;
  renderJuego(!antes || forzar);
  relojLinea(E);
  if (S.fase === 'fin' && !finMostrado) { finMostrado = true; fin(); }
}

function salirDeSala() {
  clearInterval(pollId); pollId = null; pararReloj();
  sala = null; guardarSala(); S = null;
  renderPrep();
}

// ---------- pantalla de juego ----------
const miTurno = () => S && S.fase === 'jugando' && S.turno === 'jugador';
// En equipos solo dispara el capitán del turno; los demás le proponen rectas.
const enEquipo = () => enLineaAhora() && S.tam > 1;
const puedoDisparar = () => miTurno() && (!enEquipo() || S.soyCapitan);
const proponiendo = () => miTurno() && enEquipo() && !S.soyCapitan;
const nombreCapitan = () => S.miembros?.[S.miLado]?.[(S.capitan || 1) - 1] || '?';
const textoCapitan = () => S.soyCapitan ? 'Te toca ser capitán: escoge una recta de tu equipo o escribe la tuya, y dispara.'
  : `Turno de tu equipo. Capitán: ${nombreCapitan()}. Escribe una recta y proponla.`;

function numW(id, frac, nombre) {
  const v = esc(ui.c[id + 'n'] ?? ''), d = esc(ui.c[id + 'd'] ?? '1');
  return `<span class="num"><button type="button" class="sg" data-sg="${id}" aria-label="Cambiar el signo de ${nombre}">±</button>
    <span class="frac ${frac ? 'con-den' : ''}"><input id="f-${id}n" data-c="${id}n" type="text" inputmode="numeric" autocomplete="off" maxlength="4" aria-label="${nombre}${frac ? ', numerador' : ''}" value="${v}">${frac ? `<input class="den" id="f-${id}d" data-c="${id}d" type="text" inputmode="numeric" autocomplete="off" maxlength="1" aria-label="${nombre}, denominador" value="${d}">` : ''}</span></span>`;
}

function textoW(key, nombre, ph) {
  return `<input class="libre" id="f-${key}" data-c="${key}" type="text" autocomplete="off" spellcheck="false" maxlength="40" aria-label="${nombre}" placeholder="${ph}" value="${esc(ui.c[key] ?? '')}">`;
}

function renderEcu() {
  const R = RANGO(), fr = R.fracciones, f = ui.forma;
  $('formas').hidden = ui.torpedo;
  $('formas').innerHTML = R.formas.map(x => {
    const t = { x: 'x = a', y: 'y = b', mx: 'y = mx + b', dos: 'Por dos puntos', libre: 'Escribir la ecuación' }[x];
    return `<label><input type="radio" name="forma" value="${x}" ${f === x ? 'checked' : ''}>${t}</label>`;
  }).join('');
  if (ui.torpedo) {
    $('ecu1').innerHTML = `<span class="t">1.</span>${textoW('t1', 'Primera recta del torpedo', 'y = 2x − 3')}`;
    $('ecu2').innerHTML = `<span class="t">2.</span>${textoW('t2', 'Segunda recta del torpedo', 'x + y = 3')}`;
    $('ecu2').hidden = false;
    return;
  }
  if (f === 'x') $('ecu1').innerHTML = `<span class="t">x =</span>${numW('a', false, 'a')}`;
  else if (f === 'y') $('ecu1').innerHTML = `<span class="t">y =</span>${numW('b', fr, 'b')}`;
  else if (f === 'mx') $('ecu1').innerHTML = `<span class="t">y =</span>${numW('m', fr, 'm')}<span class="t">x +</span>${numW('b', fr, 'b')}`;
  else if (f === 'dos') $('ecu1').innerHTML = `<span class="t">por (</span>${numW('x1', false, 'x₁')}<span class="t">,</span>${numW('y1', false, 'y₁')}<span class="t">) y (</span>${numW('x2', false, 'x₂')}<span class="t">,</span>${numW('y2', false, 'y₂')}<span class="t">)</span>`;
  else $('ecu1').innerHTML = textoW('libre', 'Ecuación de la recta', '2x + 3y = 6  o  y − 1 = 2(x − 3)');
  $('ecu2').hidden = !ui.rafaga;
  if (ui.rafaga) {
    if (f === 'x') $('ecu2').innerHTML = `<span class="t">y otra: x =</span>${numW('a2', false, 'la segunda a')}`;
    else if (f === 'y') $('ecu2').innerHTML = `<span class="t">y otra: y =</span>${numW('b2', fr, 'el segundo b')}`;
    else if (f === 'mx') $('ecu2').innerHTML = `<span class="t">y otra: y = <span id="mEco"></span>x +</span>${numW('b2', fr, 'el segundo b')}`;
    else $('ecu2').innerHTML = `<span class="t">y otra, paralela:</span>${textoW('libre2', 'Segunda recta, paralela', '2x + 3y = 12')}`;
  }
}

function previa() {
  if (!miTurno()) return { r: null };
  const r = leer();
  if (!r.lineas) return { r };
  const pts = new Map();
  for (const l of r.lineas) for (const p of G.puntosDe(l, S.N)) pts.set(G.k(...p), p);
  const c = r.lineas.length ? G.costoDisparo(r.lineas, S.N) : 0;
  return { r, puntos: [...pts.values()], c };
}

function actualizar() {
  if (!S) return;
  const L = S.lados.jugador, R = RANGO();
  const p = previa();
  const r = p.r;
  let txt = '', puede = false;
  if (!miTurno()) txt = S.fase === 'pausa' ? 'Pausa: el profesor detuvo la partida.' : S.fase === 'jugando' ? `${nombreRival()} está apuntando…` : S.fase === 'esperando' ? (S.aula ? 'Cuando el profesor empiece, podrás proponer rectas.' : enEquipo() ? 'Cuando estén todos, empieza la partida.' : 'Cuando entre tu rival, podrás disparar.') : '';
  else if (r.error && !r.lineas?.length) txt = `<span class="error">${esc(r.error)}</span>`;
  else if (r.error) txt = `<span class="error">${esc(r.error)}</span>`;
  else if (ui.torpedo) {
    txt = `Las rectas se cruzan en un punto entero. El torpedo cuesta <b>${G.PODERES.torpedo.costo}</b> de energía y una carta, y no gasta tu turno.`;
    if (L.energia < G.PODERES.torpedo.costo) txt += ` <span class="error">Tienes ${L.energia}: no te alcanza.</span>`;
    else puede = true;
  } else if (R.ayuda === 'nada') {
    txt = 'La recta está bien escrita. En este rango no se muestra el costo: calcúlalo tú.';
    puede = true;
  } else {
    const costos = r.lineas.map(l => G.costo(l, S.N));
    const despejada = r.texto ? ` Despejada: ${esc(G.fmtRecta(r.lineas[0]))}.` : '';
    txt = r.lineas.length === 2
      ? `Tocan <b>${costos[0]}</b> y <b>${costos[1]}</b> puntos. Con la ráfaga pagas solo la más cara: <b>${p.c}</b> de energía.`
      : R.ayuda === 'costo' ? `Cuesta <b>${p.c}</b> de energía.` : `Toca <b>${p.c}</b> ${p.c === 1 ? 'punto entero' : 'puntos enteros'}, así que cuesta <b>${p.c}</b> de energía.${despejada}`;
    if (p.c > L.energia) txt += ` <span class="error">Tienes ${L.energia}: no te alcanza.</span>`;
    else puede = true;
  }
  $('costo').innerHTML = txt;
  if (proponiendo() && puede) txt += ` Propónsela a ${esc(nombreCapitan())}, que es quien dispara en este turno.`;
  if (proponiendo() && !puede && r && !r.error && r.lineas?.length && !ui.torpedo) { puede = true; txt += ' Igual puedes proponerla.'; }
  if (proponiendo() && S.aula && r?.error && !ui.torpedo && escribioAlgo()) puede = true; // en clase, una recta mal escrita va al reporte
  $('costo').innerHTML = txt;
  $('disparar').disabled = !puede;
  $('disparar').textContent = ui.torpedo ? 'Lanzar torpedo' : proponiendo() ? 'Proponer esta recta' : 'Disparar';
  $('pasar').disabled = !puedoDisparar();
  const so = $('sonar');
  so.disabled = !(puedoDisparar() && !ui.torpedo && !ui.rafaga && r && !r.error && r.lineas?.length === 1 && !r.lineas[0].v && L.cartas > 0 && L.energia >= G.PODERES.sonar.costo);
  const me = $('mEco'); if (me) me.textContent = r?.lineas?.[0] && !r.lineas[0].v ? G.fmtFr(r.lineas[0].m) : 'm';
  // energía
  const gasta = puede ? (ui.torpedo ? G.PODERES.torpedo.costo : R.ayuda === 'nada' ? 0 : p.c) : 0;
  $('enNum').textContent = L.energia;
  $('barra').innerHTML = Array.from({ length: G.ENERGIA.max }, (_, i) => {
    let c = i < L.energia ? (i >= L.energia - gasta ? 'gasta' : 'lleno') : '';
    if (i === 7) c += ' mitad';
    return `<i class="${c}"></i>`;
  }).join('');
  // radar
  const M = S.lados.maquina;
  dibujar($('radar'), {
    N: S.N, marcas: M.marcas, rayados: true,
    barcos: M.flota.filter(b => b.hundido || S.fase === 'fin'),
    ultimo: S.ultimo.jugador || [], animar: nuevos.radar,
    preview: (r?.lineas?.length && !r.error && !ui.torpedo && (R.ayuda === 'recta' || R.ayuda === 'puntos')) ? { lineas: r.lineas, puntos: p.puntos, verRecta: R.ayuda === 'recta' } : null,
    sel,
  });
  sonidoDisparo(nuevos.radar);
  nuevos.radar = null;
}

function renderJuego(completo) {
  $('prep').hidden = true; $('juego').hidden = false;
  const L = S.lados.jugador, M = S.lados.maquina, R = RANGO();
  if (completo) renderEcu();
  const rival = nombreRival();
  $('turno').textContent = S.fase === 'pausa' ? 'Pausa' : S.aula && S.fase === 'esperando' ? 'Esperando al profesor' : S.fase === 'esperando' ? (enEquipo() ? 'Esperando a los demás jugadores' : 'Esperando a tu rival') : S.fase !== 'jugando' ? 'Partida terminada'
    : miTurno() ? (enEquipo() ? (S.soyCapitan ? `Eres el capitán · ronda ${S.ronda}` : `Turno de tu equipo · capitán: ${nombreCapitan()}`) : `Tu turno · ronda ${S.ronda}`) : `Turno de ${rival}…`;
  const bn = $('salaBanner');
  bn.hidden = !enLineaAhora();
  if (enLineaAhora() && S.aula) bn.innerHTML = `Clase <b>${esc(S.aula.codigo)}</b> · Flota ${S.aula.flota} contra Flota ${S.aula.flota_rival}`
    + (S.aula.restante != null ? ` · quedan ${reloj(S.aula.restante)}` : '');
  else if (enLineaAhora()) bn.innerHTML = `Sala <b>${esc(S.codigo)}</b> ${S.fase === 'esperando'
    ? (enEquipo() ? ((f) => `· ${S.tam} contra ${S.tam}. ${f === 1 ? 'Falta 1 jugador' : `Faltan ${f} jugadores`}. Pásales este código.`)(2 * S.tam - [1, 2].reduce((a, l) => a + (S.miembros[l]?.length || 0), 0)) : '· Pásale este código a tu rival para que entre.') + ' <button class="btn" type="button" id="copiar">Copiar código</button>'
    : `· contra ${esc(rival)}`}`;
  $('titMia').textContent = `Tu tablero (donde dispara ${enLineaAhora() ? rival : 'la máquina'})`;
  $('turno').classList.toggle('maq', S.turno === 'maquina' && S.fase === 'jugando');
  const pod = R.poderes || [];
  const rf = $('rafaga');
  rf.hidden = !(pod.includes('rafaga') && (L.cartas > 0 || ui.rafaga)) || ui.torpedo;
  rf.textContent = ui.rafaga ? 'Quitar la ráfaga' : 'Ráfaga paralela';
  rf.disabled = !miTurno();
  $('sonar').hidden = !(pod.includes('sonar') && L.cartas > 0) || ui.torpedo || ui.rafaga || proponiendo();
  $('sonar').textContent = `Sonar con esta recta (${G.PODERES.sonar.costo})`;
  const tp = $('torpedo');
  tp.hidden = !(pod.includes('torpedo') && (L.cartas > 0 || ui.torpedo)) || ui.rafaga || proponiendo();
  tp.textContent = ui.torpedo ? 'Volver a disparar rectas' : `Torpedo de cruce (${G.PODERES.torpedo.costo})`;
  tp.disabled = !puedoDisparar();
  $('cartasInfo').hidden = !R.cartas;
  $('cartasInfo').textContent = `Cartas de poder: ${L.cartas}. Ganas una cada vez que hundes un barco.${pod.includes('sonar') ? ' El sonar y el torpedo no gastan tu turno.' : ''}`;
  $('predCampo').hidden = !R.bono || ui.torpedo || proponiendo();
  if (completo) $('prediccion').value = '';
  const infs = L.informes || [];
  $('informes').hidden = !infs.length;
  $('informes').innerHTML = infs.length ? `<b>Informes del espía</b>: cada par de ecuaciones se cruza en un punto con un barco de ${esc(enLineaAhora() ? nombreRival() : 'la máquina')}.<ul>${infs.map(f =>
    `<li>${esc(G.fmtRecta(f.lineas[0]))} &nbsp;y&nbsp; ${esc(G.fmtGeneral(f.lineas[1]))}</li>`).join('')}</ul>` : '';
  $('msg').innerHTML = [msgs.jugador && `<p>${esc(msgs.jugador)}</p>`, msgs.maquina && `<p style="color:var(--soft)">${esc(msgs.maquina)}</p>`].filter(Boolean).join('');
  const item = (b, mostrarGolpes) => {
    const sp = G.especDe(b.id), g = b.golpes.filter(Boolean).length;
    return `<li class="${b.hundido ? 'h' : ''}">${sp.nombre} (${sp.largo})${mostrarGolpes && !b.hundido && g ? ` · ${g} tocado${g > 1 ? 's' : ''}` : ''}</li>`;
  };
  $('listaRival').innerHTML = G.FLOTA.map(f => item({ id: f.id, golpes: [], hundido: M.flota.some(b => b.id === f.id && b.hundido) }, false)).join('');
  $('listaMia').innerHTML = L.flota.map(b => item(b, true)).join('');
  dibujar($('miflota'), { N: S.N, marcas: L.marcas, barcos: L.flota, ultimo: S.ultimo.maquina || [], animar: nuevos.mia });
  if (nuevos.mia && !nuevos.radar) sonidoDisparo(nuevos.mia); // si ambos llegan juntos, suena el mío
  nuevos.mia = null;
  $('log').innerHTML = S.log.slice().reverse().slice(0, 40).map(e => `<li class="${e.lado}">${esc(e.texto)}</li>`).join('');
  renderEquipo();
  actualizar();
}

function renderEquipo() {
  const eq = enEquipo();
  $('equipoPanel').hidden = !eq;
  if (!eq) return;
  const mios = S.miembros[S.miLado] || [], suyos = S.miembros[3 - S.miLado] || [];
  const cap = S.fase === 'jugando' && S.turno === 'jugador' ? S.capitan : null;
  const nombre = (a, i) => `${esc(a)}${a === S.miApodo ? ' (tú)' : ''}${cap === i + 1 ? ' · <b>capitán de este turno</b>' : ''}`;
  $('equipoInfo').innerHTML = `<b>${S.aula ? `Tu flota (Flota ${S.aula.flota})` : 'Tu equipo'}</b>: ${mios.map(nombre).join(', ') || 'solo tú'}.<br><b>${esc(S.rivalNombre || 'Equipo rival')}</b>: ${suyos.map(esc).join(', ') || 'nadie todavía'}.`
    + (S.fase === 'jugando' ? `<br>El capitán cambia cada turno de tu ${S.aula ? 'flota' : 'equipo'}.` : '');
  const props = S.turno === 'jugador' && S.fase === 'jugando' ? S.propuestas : [];
  $('propuestas').innerHTML = props.length ? `<h3>Rectas propuestas</h3>` + props.map(p => {
    const recta = p.lineas.map(l => G.fmtRecta(l)).join(' y ');
    const escrita = p.texto && p.lineas.length === 1 ? `${esc(p.texto)}, o sea ${esc(recta)}` : esc(recta);
    const costo = p.costo != null ? ` · cuesta ${p.costo}` : '';
    const boton = S.soyCapitan ? `<button class="btn pri" type="button" data-prop="${p.puesto}">Disparar esta</button>` : '';
    return `<div class="propuesta"><span><b>${esc(p.apodo)}</b>: ${escrita}${costo}</span>${boton}</div>`;
  }).join('') : (miTurno() ? `<p style="color:var(--soft)">${S.soyCapitan ? 'Todavía nadie te propone una recta. Puedes esperar o disparar la tuya.' : 'Tu propuesta le aparece al capitán.'}</p>` : '');
  $('frases').innerHTML = G.FRASES.map((f, i) => `<button type="button" data-frase="${i}">${esc(f)}</button>`).join('');
  $('chat').innerHTML = S.chat.slice().reverse().slice(0, 12).map(t => `<li>${esc(t)}</li>`).join('');
}

function escribioAlgo() {
  return Object.entries(ui.c).some(([k, v]) => String(v ?? '').trim() && !/d$/.test(k));
}
// Lo que el estudiante escribió, tal cual, para el reporte de una recta mal escrita.
function textoEscrito() {
  const v = k => { const n = String(ui.c[k + 'n'] ?? '').trim() || '?', d = String(ui.c[k + 'd'] ?? '1').trim(); return d && d !== '1' ? `${n}/${d}` : n; };
  const t = ui.forma === 'libre' ? [ui.c.libre, ui.c.libre2].filter(Boolean).join(' ; ')
    : ui.forma === 'dos' ? `por (${v('x1')}, ${v('y1')}) y (${v('x2')}, ${v('y2')})`
    : ui.forma === 'x' ? `x = ${v('a')}` : ui.forma === 'y' ? `y = ${v('b')}` : `y = (${v('m')})x + (${v('b')})`;
  return t.slice(0, 60);
}
async function proponer() {
  const r = leer();
  if (ui.torpedo) return;
  if (r.error && S.aula) {
    ocupado = true;
    try { await rpc('br_intento', { p_codigo: sala.codigo, p_token: sala.token, p_texto: textoEscrito(), p_forma: ui.forma, p_error: r.error }); }
    catch {}
    finally { ocupado = false; }
    msgs.jugador = `Esa recta todavía no está bien escrita: ${r.error} Corrígela y proponla otra vez.`;
    renderJuego(false);
    return;
  }
  if (r.error || !r.lineas) return;
  ocupado = true; $('disparar').disabled = true;
  try {
    await rpc('br_proponer', { p_codigo: sala.codigo, p_token: sala.token, p_lineas: r.lineas, p_texto: r.texto || null, p_forma: ui.forma });
    msgs.jugador = `Le propusiste ${r.lineas.map(l => G.fmtRecta(l)).join(' y ')} a ${nombreCapitan()}. Puedes cambiarla cuando quieras: vale la última.`;
    await refrescar(true);
  } catch (e) { $('costo').textContent = e.message; }
  finally { ocupado = false; if (S) actualizar(); }
}

async function dispararLineas(lineas, texto, forma, de) {
  const R = RANGO();
  const pt = ($('prediccion').value || '').trim();
  const prediccion = R.bono && /^\d{1,2}$/.test(pt) ? +pt : null;
  ocupado = true; $('disparar').disabled = true;
  try {
    const res = await rpc('br_disparar', { p_codigo: sala.codigo, p_token: sala.token, p_lineas: lineas, p_prediccion: prediccion, p_texto: texto || null, p_forma: forma || null, p_de: de ?? null });
    msgs.jugador = explicar({ ...res, tipo: 'disparo', texto, lado: 'jugador' }); msgs.maquina = '';
    nuevos.radar = { ...res, lado: 'jugador' };
    ui.rafaga = false;
    await refrescar(true);
  } catch (e) { $('costo').textContent = e.message; }
  finally { ocupado = false; if (S) actualizar(); }
}

function explicar(res) {
  let t = G.resumenDisparo({ ...res, otro: nombreRival() });
  if (res.lado === 'jugador' && res.puntos.some(p => p.res === 'eco')) t += ' El eco avisa que ahí hay un submarino: solo lo daña una recta inclinada.';
  return t;
}

async function jugadorDispara() {
  if (!miTurno() || ocupado) return;
  if (proponiendo()) return proponer();
  if (S.fase !== 'jugando') return;
  const r = leer();
  if (r.error || !r.lineas) return;
  const R = RANGO();
  if (ui.torpedo) return jugadorTorpedo(r);
  if (R.ayuda !== 'nada' && G.costoDisparo(r.lineas, S.N) > S.lados.jugador.energia) return;
  const pt = ($('prediccion').value || '').trim();
  const prediccion = R.bono && /^\d{1,2}$/.test(pt) ? +pt : null;
  if (enLineaAhora()) {
    ocupado = true; $('disparar').disabled = true;
    try {
      const res = await rpc('br_disparar', { p_codigo: sala.codigo, p_token: sala.token, p_lineas: r.lineas, p_prediccion: prediccion, p_texto: r.texto, p_forma: ui.forma });
      msgs.jugador = explicar({ ...res, tipo: 'disparo', texto: r.texto, lado: 'jugador' }); msgs.maquina = '';
      nuevos.radar = { ...res, lado: 'jugador' };
      ui.rafaga = false;
      await refrescar(true);
    } catch (e) { $('costo').textContent = e.message; }
    finally { ocupado = false; if (S) actualizar(); }
    return;
  }
  let res;
  try { res = G.disparar(S, r.lineas, { prediccion, texto: r.texto }); }
  catch (e) { $('costo').innerHTML = `<span class="error">${esc(e.message)}</span>`; return; }
  pararReloj();
  msgs.jugador = explicar(res); msgs.maquina = '';
  nuevos.radar = res;
  if (S.fase === 'fin') { ui.rafaga = false; renderJuego(true); return fin(); }
  G.terminarTurno(S);
  const habiaRafaga = ui.rafaga; ui.rafaga = false;
  renderJuego(habiaRafaga);
  programarMaquina();
}

async function jugadorTorpedo(r) {
  if (enLineaAhora()) {
    ocupado = true; $('disparar').disabled = true;
    try {
      const res = await rpc('br_torpedo', { p_codigo: sala.codigo, p_token: sala.token, p_lineas: r.lineas });
      msgs.jugador = explicar({ ...res, tipo: 'torpedo', lado: 'jugador' }); msgs.maquina = '';
      nuevos.radar = { ...res, tipo: 'torpedo', lado: 'jugador' };
      ui.torpedo = false;
      await refrescar(true);
    } catch (e) { $('costo').textContent = e.message; }
    finally { ocupado = false; if (S) actualizar(); }
    return;
  }
  let res;
  try { res = G.torpedo(S, r.lineas[0], r.lineas[1]); }
  catch (e) { $('costo').innerHTML = `<span class="error">${esc(e.message)}</span>`; return; }
  msgs.jugador = explicar(res) + (S.fase === 'jugando' ? ' Todavía puedes disparar en este turno.' : '');
  nuevos.radar = res;
  ui.torpedo = false;
  renderJuego(true);
  if (S.fase === 'fin') fin();
}

async function jugadorSonar() {
  if (!puedoDisparar() || ocupado) return;
  const r = leer();
  if (r.error || !r.lineas || r.lineas.length !== 1) return;
  let res;
  if (enLineaAhora()) {
    ocupado = true;
    try { res = await rpc('br_sonar', { p_codigo: sala.codigo, p_token: sala.token, p_linea: r.lineas[0] }); }
    catch (e) { $('costo').textContent = e.message; ocupado = false; return; }
    ocupado = false;
    msgs.jugador = G.resumenSonar({ lado: 'jugador', linea: res.linea, cuenta: res.cuenta }) + ' Todavía puedes disparar en este turno.';
    sonido('sonar');
    await refrescar(true);
    return;
  }
  try { res = G.sonar(S, r.lineas[0]); }
  catch (e) { $('costo').innerHTML = `<span class="error">${esc(e.message)}</span>`; return; }
  msgs.jugador = G.resumenSonar(res) + ' Todavía puedes disparar en este turno.';
  sonido('sonar');
  renderJuego(false);
}

async function jugadorPasa(porTiempo) {
  if (!puedoDisparar() || ocupado) return;
  if (enLineaAhora()) {
    if (porTiempo) return; // el servidor pasa el turno solo
    ocupado = true;
    try { await rpc('br_pasar', { p_codigo: sala.codigo, p_token: sala.token }); msgs.jugador = 'Pasaste el turno y guardas la energía.'; msgs.maquina = ''; ui.rafaga = false; await refrescar(true); }
    catch (e) { $('costo').textContent = e.message; }
    finally { ocupado = false; }
    return;
  }
  pararReloj();
  if (porTiempo) { S.log.push({ lado: 'jugador', texto: 'Se acabó tu tiempo y pasó el turno.', ronda: S.ronda }); G.terminarTurno(S); msgs.jugador = 'Se acabó tu tiempo. Guardas la energía para el próximo turno.'; }
  else { G.pasar(S); msgs.jugador = 'Pasaste el turno y guardas la energía.'; }
  msgs.maquina = '';
  const habia = ui.rafaga; ui.rafaga = false;
  renderJuego(habia);
  programarMaquina();
}

function programarMaquina() { clearTimeout(maqId); maqId = setTimeout(turnoMaquina, 1100); }

function turnoMaquina() {
  if (!S || S.fase !== 'jugando' || S.turno !== 'maquina') return;
  let d = decidir(S);
  const extras = [];
  while (d.torpedo) {
    const t = G.torpedo(S, ...d.torpedo);
    extras.push(explicar(t)); nuevos.mia = t;
    if (S.fase === 'fin') { msgs.maquina = extras.join(' '); renderJuego(false); return fin(); }
    d = decidir(S);
  }
  if (d.pasar) { G.pasar(S); msgs.maquina = [...extras, 'La máquina pasó el turno para guardar energía.'].join(' '); }
  else {
    const res = G.disparar(S, d.lineas, { prediccion: d.prediccion });
    msgs.maquina = [...extras, explicar(res)].join(' ');
    nuevos.mia = res;
    if (S.fase === 'fin') { renderJuego(false); return fin(); }
    G.terminarTurno(S);
  }
  renderJuego(false);
  iniciarReloj();
}

// ---------- reloj ----------
function pararReloj() { clearInterval(relojId); relojId = null; $('reloj').textContent = ''; }
function arrancarTic() {
  clearInterval(relojId);
  const tic = () => {
    const s = Math.max(0, Math.ceil((finTurno - Date.now()) / 1000));
    $('reloj').textContent = `${s} s`;
    $('reloj').classList.toggle('poco', s <= 10);
    if (s <= 0) {
      if (enLineaAhora()) { clearInterval(relojId); relojId = null; } // el servidor pasa el turno
      else jugadorPasa(true);
    }
  };
  tic();
  relojId = setInterval(tic, 250);
}
function iniciarReloj() {
  pararReloj();
  if (!S || !S.reloj || !miTurno()) return;
  finTurno = Date.now() + DURACION * 1000;
  arrancarTic();
}
function relojLinea(E) {
  if (E.estado !== 'jugando' || !E.reloj || E.segundos == null) { pararReloj(); return; }
  const nuevo = Date.now() + E.segundos * 1000;
  if (!relojId || Math.abs(nuevo - finTurno) > 2000) { finTurno = nuevo; arrancarTic(); }
}

// ---------- fin ----------
function fin() {
  pararReloj();
  const gano = S.ganador === 'jugador';
  if (!S.empate) sonido(gano ? 'victoria' : 'derrota', 1200);
  const rival = nombreRival();
  const porTiempo = S.aula && S.lados.jugador.tocados < 12 && S.lados.maquina.tocados < 12;
  $('finTit').textContent = porTiempo
    ? (S.empate ? `Se acabó el tiempo: empate, con ${S.lados.jugador.tocados} puntos tocados cada flota.`
      : gano ? `¡Ganó tu flota! Se acabó el tiempo y tocaron más puntos que la ${rival}.` : `Ganó la ${rival}: se acabó el tiempo y tocó más puntos.`)
    : S.aula ? (gano ? `¡Ganó tu flota! Hundieron la ${rival}.` : `Ganó la ${rival}. Esta vez hundió a tu flota.`)
    : gano ? `¡Ganaste! Hundiste la flota de ${enLineaAhora() ? rival : 'la máquina'}.` : `Ganó ${enLineaAhora() ? rival : 'la máquina'}. Esta vez hundió tu flota.`;
  $('thRival').textContent = enLineaAhora() ? rival : 'Máquina';
  $('thYo').textContent = S.aula ? 'Tu flota' : enEquipo() ? 'Tu equipo' : 'Tú';
  const M = S.lados.maquina;
  dibujar($('finMapa'), { N: S.N, marcas: M.marcas, barcos: M.flota, rayados: true, ultimo: [] });
  const J = S.lados.jugador;
  $('finTabla').innerHTML = [
    ['Disparos', J.disparos, M.disparos],
    ['Energía gastada', J.gasto, M.gasto],
    ['Puntos de barco tocados', `${J.tocados} de 12`, `${M.tocados} de 12`],
    ['Energía por punto tocado', J.tocados ? (J.gasto / J.tocados).toFixed(1) : '–', M.tocados ? (M.gasto / M.tocados).toFixed(1) : '–'],
  ].map(r => `<tr><th>${r[0]}</th><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('');
  $('fin').hidden = false;
  $('otra').focus();
}
$('otra').addEventListener('click', () => { if (enLineaAhora()) return salirDeSala(); S = null; $('fin').hidden = true; renderPrep(); });
$('abandonar').addEventListener('click', () => { if (enLineaAhora()) return salirDeSala(); pararReloj(); clearTimeout(maqId); S = null; renderPrep(); });

// ---------- eventos del panel ----------
const panel = $('juego');
panel.addEventListener('input', e => {
  const c = e.target.dataset?.c;
  if (!c) return;
  ui.c[c] = e.target.value;
  actualizar();
});
panel.addEventListener('change', e => {
  if (e.target.name === 'forma') { ui.forma = e.target.value; renderEcu(); actualizar(); }
});
panel.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset?.c) { e.preventDefault(); jugadorDispara(); } });
panel.addEventListener('click', e => {
  const sg = e.target.closest('[data-sg]');
  if (sg) {
    const key = sg.dataset.sg + 'n', v = (ui.c[key] || '').trim();
    ui.c[key] = v.startsWith('-') ? v.slice(1) : '-' + (v || '0');
    const inp = $('f-' + key); if (inp) inp.value = ui.c[key];
    actualizar();
  }
});
$('disparar').addEventListener('click', jugadorDispara);
$('salaBanner').addEventListener('click', async e => {
  if (e.target.id !== 'copiar' || !S) return;
  try { await navigator.clipboard.writeText(S.codigo); e.target.textContent = 'Copiado'; }
  catch { e.target.textContent = `El código es ${S.codigo}`; }
});
$('pasar').addEventListener('click', () => jugadorPasa(false));
$('rafaga').addEventListener('click', () => {
  ui.rafaga = !ui.rafaga; ui.torpedo = false;
  if (ui.rafaga && ui.forma === 'dos') ui.forma = 'libre';
  renderJuego(true);
});
$('torpedo').addEventListener('click', () => { ui.torpedo = !ui.torpedo; ui.rafaga = false; renderJuego(true); });
$('sonar').addEventListener('click', jugadorSonar);
$('propuestas').addEventListener('click', e => {
  const b = e.target.closest('button[data-prop]');
  if (!b || !puedoDisparar() || ocupado) return;
  const p = S.propuestas.find(q => q.puesto === +b.dataset.prop);
  if (p) dispararLineas(p.lineas, p.texto, p.forma, p.puesto);
});
let fraseHasta = 0;
$('frases').addEventListener('click', async e => {
  const b = e.target.closest('button[data-frase]');
  if (!b || !sala || Date.now() < fraseHasta) return;
  fraseHasta = Date.now() + 2000;
  try { await rpc('br_frase', { p_codigo: sala.codigo, p_token: sala.token, p_frase: +b.dataset.frase }); await refrescar(true); }
  catch (e2) { $('costo').textContent = e2.message; }
});
$('radar').addEventListener('click', e => {
  if (!S) return;
  const p = puntoDe($('radar'), e);
  if (!p) return;
  const [x, y] = sel = p;
  const m = S.lados.maquina.marcas[G.k(x, y)];
  const nom = { agua: 'agua', tocado: 'tocado', hundido: 'barco hundido', eco: 'eco de submarino' }[m] || 'sin disparar';
  $('coord').textContent = `Punto ${G.fmtPunto(x, y)}: ${nom}.`;
  actualizar();
});


// ---------- modo aula: pantalla del profesor ----------
// La pantalla del profesor se proyecta: muestra las partidas sin la posición de los barcos (solo los hundidos),
// quién es el capitán, las propuestas (si el profesor las abre) y el reloj de la clase.
const NOMBRE_FORMA = { x: 'x = a', y: 'y = b', mx: 'y = mx + b', dos: 'Por dos puntos', libre: 'Ecuación escrita', torpedo: 'Torpedo de cruce', sonar: 'Sonar' };
const COMPETENCIA = { x: 'Interpretación y representación', y: 'Interpretación y representación', mx: 'Formulación y ejecución',
  dos: 'Formulación y ejecución', libre: 'Formulación y ejecución', torpedo: 'Formulación y ejecución', sonar: 'Formulación y ejecución' };
let A = null, aPoll = null, aTic = null, aVersion = -1, aFinTurno = {}, aFinClase = null, aAbiertas = new Set(), aBorrarHasta = 0, aOcupado = false;

$('opFlotas').addEventListener('change', e => { opciones.flotas = +e.target.value; guardarOpciones(); });
$('opMinutos').addEventListener('change', e => { const v = Math.round(+e.target.value); opciones.minutos = v >= 3 && v <= 60 ? v : 12; guardarOpciones(); renderPrep(); });
$('opRelojAula').addEventListener('change', e => { opciones.relojAula = e.target.checked; guardarOpciones(); });
$('crearClase').addEventListener('click', async () => {
  if (ocupado) return;
  $('prepError').textContent = ''; ocupado = true; $('crearClase').disabled = true;
  try {
    const r = await rpc('br_aula_crear', { p_rango: opciones.rango, p_flotas: opciones.flotas || 2, p_minutos: opciones.minutos || 12, p_reloj: opciones.relojAula !== false });
    clase = { codigo: r.codigo, token: r.token }; guardarClase();
    await abrirClase();
  } catch (e) { errorPrep(e); } finally { ocupado = false; $('crearClase').disabled = false; }
});
$('volverClase').addEventListener('click', () => abrirClase().catch(errorPrep));

async function abrirClase() {
  A = null; aVersion = -1; aAbiertas = new Set();
  $('prep').hidden = true; $('juego').hidden = true; $('aula').hidden = false;
  $('aInforme').hidden = true; $('aError').textContent = '';
  await refrescarClase(true);
  clearInterval(aPoll); aPoll = setInterval(() => refrescarClase(false).catch(() => {}), 2000);
  clearInterval(aTic); aTic = setInterval(ticClase, 250);
  window.scrollTo({ top: 0 });
}
function cerrarClase(borrada) {
  clearInterval(aPoll); clearInterval(aTic); aPoll = aTic = null; A = null;
  if (borrada) { clase = null; guardarClase(); }
  $('aula').hidden = true; renderPrep();
}
async function refrescarClase(forzar) {
  if (!clase) return;
  let E;
  try { E = await rpc('br_aula_estado', { p_codigo: clase.codigo, p_token: clase.token }); }
  catch (e) {
    if (/No encontré esa clase/.test(e.message)) { cerrarClase(true); $('prepError').textContent = 'Esa clase ya no existe.'; return; }
    $('aError').textContent = e.message; return;
  }
  $('aError').textContent = '';
  const ahora = Date.now();
  aFinClase = E.restante != null ? ahora + E.restante * 1000 : null;
  aFinTurno = {};
  for (const P of E.partidas) if (P.segundos != null) aFinTurno[P.par] = ahora + P.segundos * 1000;
  const antes = A;
  A = E;
  if (antes) for (const P of E.partidas) {
    const viejo = antes.partidas.find(q => q.par === P.par)?.eventos?.at(-1)?.id || 0;
    const nuevo = (P.eventos || []).filter(ev => ev.id > viejo && (ev.tipo === 'disparo' || ev.tipo === 'torpedo')).at(-1);
    if (nuevo) sonidoDisparo({ ...nuevo.datos, tipo: nuevo.tipo });
  }
  if (antes && antes.estado !== 'fin' && E.estado === 'fin') sonido('victoria', 600);
  if (!forzar && antes && E.version === aVersion) return;
  aVersion = E.version;
  renderClase();
  if (E.estado === 'fin' && antes && antes.estado !== 'fin') mostrarInforme().catch(e => { $('aError').textContent = e.message; });
}
function ticClase() {
  if (!A) return;
  const ahora = Date.now();
  const restante = aFinClase && A.estado === 'jugando' ? Math.max(0, Math.ceil((aFinClase - ahora) / 1000)) : A.restante;
  $('aReloj').textContent = A.estado === 'esperando' ? reloj(A.minutos * 60) : restante != null ? reloj(restante) : '0:00';
  for (const P of A.partidas) {
    const el = document.querySelector(`[data-seg="${P.par}"]`);
    if (!el) continue;
    if (P.segundos == null) { el.textContent = ''; continue; }
    el.textContent = A.estado === 'jugando' ? ` · ${Math.max(0, Math.ceil((aFinTurno[P.par] - ahora) / 1000))} s` : ` · ${P.segundos} s`;
  }
}
const nombreFlota = n => `Flota ${n}`;
function lineasTexto(lineas, texto) {
  const recta = lineas.map(l => G.fmtRecta(l)).join(' y ');
  return texto && lineas.length === 1 && texto !== recta ? `${texto}, o sea ${recta}` : recta;
}
function renderClase() {
  const E = A, N = G.RANGOS[E.rango].N;
  $('aCodigo').textContent = E.codigo;
  const sitio = window.location.origin + window.location.pathname;
  $('aDonde').innerHTML = `Entren a <b>${esc(sitio)}</b>, escojan <i>Otra persona en línea</i>, escriban el código <b>${esc(E.codigo)}</b> y un apodo. Rango ${E.rango} (${esc(G.RANGOS[E.rango].nombre)}).`;
  const n = E.alumnos.length;
  $('aRelojTit').textContent = E.estado === 'esperando' ? `Partida de ${E.minutos} minutos` : E.estado === 'pausa' ? 'En pausa' : E.estado === 'fin' ? 'Terminó' : 'Quedan';
  $('aEstado').textContent = E.estado === 'esperando' ? `${n} ${n === 1 ? 'estudiante ha entrado' : 'estudiantes han entrado'}. Cuando estén todos, pulsa Empezar la partida. Los que lleguen tarde entran a la flota con menos gente.`
    : E.estado === 'pausa' ? 'Partida en pausa: nadie puede disparar. Buen momento para discutir una propuesta.'
    : E.estado === 'fin' ? 'La partida terminó. Descarga el reporte antes de borrar la clase.'
    : `${n} estudiantes jugando.`;
  $('aEmpezar').hidden = E.estado !== 'esperando';
  $('aPausa').hidden = !['jugando', 'pausa'].includes(E.estado);
  $('aPausa').textContent = E.estado === 'pausa' ? 'Seguir' : 'Pausar';
  $('aTerminar').hidden = !['jugando', 'pausa'].includes(E.estado);
  $('aReporte').hidden = $('aDetalle').hidden = E.estado === 'esperando';
  // propuesta en grande
  const d = E.destacada, dz = $('aDestacada');
  dz.hidden = !d;
  if (d) {
    const P = E.partidas.find(q => q.par === d.par);
    const blanco = P?.lados.find(l => l.flota !== d.flota);
    dz.innerHTML = `<p style="margin:0 0 8px">Propuesta de <b>${esc(d.apodo)}</b> (${nombreFlota(d.flota)}): <b>${esc(lineasTexto(d.lineas, d.texto))}</b></p>
      <div class="dosRadares"><figure><figcaption>Así pasaría por las aguas de la ${nombreFlota(blanco?.flota ?? '')}</figcaption><svg id="aRadarDest"></svg></figure></div>
      <div class="acciones"><button class="btn" type="button" id="aQuitar">Quitar de la pantalla</button></div>`;
    const pts = new Map();
    for (const l of d.lineas) for (const p of G.puntosDe(l, N)) pts.set(G.k(...p), p);
    dibujar($('aRadarDest'), { N, marcas: blanco?.marcas || {}, rayados: true, barcos: blanco?.barcos || [], ultimo: [], preview: { lineas: d.lineas, puntos: [...pts.values()], verRecta: true } });
  }
  // partidas
  const box = $('aPartidas');
  box.classList.toggle('dos', E.partidas.length > 1);
  box.innerHTML = E.estado === 'esperando' ? '' : E.partidas.map(P => {
    const [L1, L2] = P.lados;
    if (!L1 || !L2) return '';
    const enTurno = P.lados.find(l => l.lado === P.turno);
    const titulo = `${nombreFlota(L1.flota)} contra ${nombreFlota(L2.flota)}`;
    const estado = P.estado === 'fin'
      ? (P.ganador === 0 ? 'Terminó en empate.' : `Ganó la ${nombreFlota(P.lados.find(l => l.lado === P.ganador).flota)}.`)
      : `Turno de la ${nombreFlota(enTurno.flota)} · capitán: <b>${esc(P.capitan || '?')}</b><span data-seg="${P.par}"></span>`;
    const fig = (agua, tira) => `<figure><figcaption>Aguas de la ${nombreFlota(agua.flota)} · la ${nombreFlota(tira.flota)} tocó ${tira.tocados} de 12 · energía ${tira.energia}</figcaption><svg id="aRadar${P.par}_${agua.lado}"></svg></figure>`;
    const props = P.propuestas || [];
    const abierta = aAbiertas.has(P.par);
    const lista = props.length ? props.map(p => `<div class="propuesta"><span><b>${esc(p.apodo)}</b>: ${esc(lineasTexto(p.lineas, p.texto))}</span><button class="btn" type="button" data-destacar="${P.par}:${p.puesto}">Mostrar en grande</button></div>`).join('') : '<p class="nota">Todavía no hay propuestas en este turno.</p>';
    const evs = (P.eventos || []).slice().reverse().slice(0, 5).map(ev => {
      const de = P.lados.find(l => l.lado === ev.lado);
      return `<li>${esc(textoEvento({ ...ev, datos: { ...ev.datos, neutral: true } }, -1, de ? nombreFlota(de.flota) : '?', null, 40))}</li>`;
    }).join('');
    return `<div class="hoja"><h2 style="margin-top:0">${titulo}</h2>
      <p>${estado}${P.estado !== 'fin' ? ` <button class="btn" type="button" data-saltar="${P.par}">Pasar al siguiente capitán</button>` : ''}</p>
      <div class="dosRadares">${fig(L2, L1)}${fig(L1, L2)}</div>
      ${P.estado !== 'fin' ? `<p><button class="btn" type="button" data-props="${P.par}">${abierta ? 'Ocultar' : 'Ver'} las propuestas de la ${nombreFlota(enTurno.flota)} (${props.length})</button></p>${abierta ? lista : ''}` : ''}
      <h3>Últimas jugadas</h3><ol class="log">${evs}</ol></div>`;
  }).join('');
  for (const P of E.partidas) for (const Ld of P.lados) {
    const svg = $(`aRadar${P.par}_${Ld.lado}`);
    if (!svg) continue;
    const otro = P.lados.find(l => l.lado !== Ld.lado);
    dibujar(svg, { N, marcas: Ld.marcas, rayados: true, barcos: Ld.barcos, ultimo: otro?.ultimo || [] });
  }
  // estudiantes por flota
  const porFlota = Array.from({ length: E.flotas }, (_, i) => E.alumnos.filter(a => a.flota === i + 1));
  $('aAlumnos').innerHTML = `<h2 style="margin-top:0">Estudiantes (${n})</h2><div class="flotasLista">${porFlota.map((l, i) =>
    `<div><b>${nombreFlota(i + 1)}</b> (${l.length})<br>${l.map(a => esc(a.apodo)).join(', ') || '<span class="nota">nadie todavía</span>'}</div>`).join('')}</div>`;
  ticClase();
}

async function accionClase(fn, args) {
  if (aOcupado) return;
  aOcupado = true; $('aError').textContent = '';
  try { await rpc(fn, { p_codigo: clase.codigo, p_token: clase.token, ...args }); await refrescarClase(true); }
  catch (e) { $('aError').textContent = e.message; }
  finally { aOcupado = false; }
}
$('aEmpezar').addEventListener('click', () => {
  if (!A) return;
  const N = G.RANGOS[A.rango].N;
  // flotas al azar: la pantalla del profesor no las muestra
  const flotas = Array.from({ length: A.flotas }, () => limpiaFlota(G.colocarFlota(N)));
  accionClase('br_aula_empezar', { p_flotas: flotas });
});
$('aPausa').addEventListener('click', () => A && accionClase('br_aula_pausa', { p_pausar: A.estado === 'jugando' }));
$('aTerminar').addEventListener('click', () => accionClase('br_aula_terminar', {}).then(() => mostrarInforme()).catch(() => {}));
$('aPartidas').addEventListener('click', e => {
  const s = e.target.closest('[data-saltar]'), d = e.target.closest('[data-destacar]'), p = e.target.closest('[data-props]');
  if (s) accionClase('br_aula_saltar', { p_par: +s.dataset.saltar });
  if (d) { const [par, puesto] = d.dataset.destacar.split(':').map(Number); accionClase('br_aula_destacar', { p_par: par, p_puesto: puesto }); }
  if (p) { const k = +p.dataset.props; aAbiertas.has(k) ? aAbiertas.delete(k) : aAbiertas.add(k); renderClase(); }
});
$('aDestacada').addEventListener('click', e => { if (e.target.id === 'aQuitar') accionClase('br_aula_destacar', { p_par: 0, p_puesto: null }); });
$('aSalir').addEventListener('click', () => cerrarClase(false));
$('aBorrar').addEventListener('click', async () => {
  const b = $('aBorrar');
  if (Date.now() > aBorrarHasta) {
    aBorrarHasta = Date.now() + 5000; b.textContent = 'Toca otra vez para borrar todo';
    setTimeout(() => { if (Date.now() >= aBorrarHasta) b.textContent = 'Borrar la clase'; }, 5100);
    return;
  }
  aBorrarHasta = 0; b.textContent = 'Borrar la clase';
  try { await rpc('br_aula_borrar', { p_codigo: clase.codigo, p_token: clase.token }); cerrarClase(true); $('prepError').textContent = 'Borraste la clase, sus partidas y el registro de los estudiantes.'; }
  catch (e) { $('aError').textContent = e.message; }
});

// ---------- reporte ----------
function resumenAlumnos(R) {
  const filas = new Map(R.alumnos.map(a => [a.apodo, { apodo: a.apodo, flota: a.flota, propuestas: 0, bien: 0, mal: 0, disparos: 0, suyasDisparadas: 0, tocados: 0, formas: {}, competencias: {} }]));
  const fila = (ap, fl) => { if (!filas.has(ap)) filas.set(ap, { apodo: ap, flota: fl, propuestas: 0, bien: 0, mal: 0, disparos: 0, suyasDisparadas: 0, tocados: 0, formas: {}, competencias: {} }); return filas.get(ap); };
  for (const r of R.registro) {
    const f = fila(r.apodo, r.flota);
    const cuenta = forma => { if (!forma) return; f.formas[forma] = (f.formas[forma] || 0) + 1; const c = COMPETENCIA[forma]; if (c) f.competencias[c] = (f.competencias[c] || 0) + 1; };
    if (r.tipo === 'intento') { f.mal++; cuenta(r.forma); }
    else if (r.tipo === 'propuesta') { f.propuestas++; f.bien++; cuenta(r.forma); }
    else {
      f.disparos++;
      const autor = r.de ? fila(r.de, r.flota) : f;
      autor.suyasDisparadas++; autor.tocados += r.tocados || 0;
      if (!r.de) { f.bien++; cuenta(r.forma); }
    }
  }
  return [...filas.values()].sort((a, b) => a.flota - b.flota || a.apodo.localeCompare(b.apodo));
}
const listaFormas = o => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${NOMBRE_FORMA[k] || k} (${v})`).join(', ');
const masPracticada = o => Object.entries(o).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
async function traerReporte() { return rpc('br_aula_reporte', { p_codigo: clase.codigo, p_token: clase.token }); }
async function mostrarInforme() {
  const R = await traerReporte(), filas = resumenAlumnos(R);
  const el = $('aInforme');
  el.hidden = false;
  el.innerHTML = `<h2 style="margin-top:0">Reporte por estudiante</h2>
    <p class="nota">Rectas escritas = propuestas, rectas mal escritas que intentaron proponer y rectas propias que dispararon como capitán. La competencia del Icfes sale de la forma de cada recta.</p>
    <div style="overflow-x:auto"><table class="tabla"><thead><tr><th>Apodo</th><th>Flota</th><th>Bien escritas</th><th>Mal escritas</th><th>Disparos como capitán</th><th>Sus rectas disparadas</th><th>Puntos tocados</th><th>Formas</th></tr></thead><tbody>
    ${filas.map(f => `<tr><td>${esc(f.apodo)}</td><td>${f.flota}</td><td>${f.bien}</td><td>${f.mal}</td><td>${f.disparos}</td><td>${f.suyasDisparadas}</td><td>${f.tocados}</td><td>${esc(listaFormas(f.formas))}</td></tr>`).join('')}
    </tbody></table></div>`;
}
function bajarCSV(nombre, filas) {
  const celda = v => { const t = String(v ?? ''); return /[";\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const csv = '\ufeff' + filas.map(f => f.map(celda).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
$('aReporte').addEventListener('click', async () => {
  try {
    const R = await traerReporte(), filas = resumenAlumnos(R);
    bajarCSV(`batalla-de-rectas-${R.codigo}-reporte.csv`, [
      ['Apodo', 'Flota', 'Rectas escritas', 'Bien escritas', 'Mal escritas', 'Propuestas al capitán', 'Disparos como capitán', 'Sus rectas disparadas', 'Puntos tocados con sus rectas', 'Formas usadas', 'Competencia más practicada'],
      ...filas.map(f => [f.apodo, f.flota, f.bien + f.mal, f.bien, f.mal, f.propuestas, f.disparos, f.suyasDisparadas, f.tocados, listaFormas(f.formas), masPracticada(f.competencias)])]);
    await mostrarInforme();
  } catch (e) { $('aError').textContent = e.message; }
});
$('aDetalle').addEventListener('click', async () => {
  try {
    const R = await traerReporte();
    const TIPO = { propuesta: 'Propuesta', intento: 'Mal escrita', disparo: 'Disparo', torpedo: 'Torpedo', sonar: 'Sonar' };
    bajarCSV(`batalla-de-rectas-${R.codigo}-detalle.csv`, [
      ['Hora', 'Apodo', 'Flota', 'Jugada', 'Forma', 'Recta', 'Bien escrita', 'Error', 'Recta escrita por', 'Puntos tocados', 'Competencia'],
      ...R.registro.map(r => [new Date(r.creado).toLocaleTimeString('es-CO'), r.apodo, r.flota, TIPO[r.tipo] || r.tipo, NOMBRE_FORMA[r.forma] || r.forma || '',
        r.texto || '', r.valida ? 'sí' : 'no', r.error || '', r.de || '', r.tocados ?? '', COMPETENCIA[r.forma] || ''])]);
  } catch (e) { $('aError').textContent = e.message; }
});

// ---------- arranque y recarga en caliente ----------
function arrancar(d) {
  if (EN_LINEA && clase && !sala) {
    abrirClase().catch(() => { cerrarClase(false); });
    return;
  }
  if (EN_LINEA && sala) {
    entrarEnLinea().catch(() => { sala = null; guardarSala(); S = null; renderPrep(); });
    return;
  }
  if (d?.S?.modo === 'linea') d = { ...d, S: null };
  if (d && d.S) {
    ({ S, ui, opciones, prepFlota, msgs } = { ...{ ui, opciones, prepFlota, msgs }, ...d });
  }
  if (S) {
    candidatas(S.rango);
    renderJuego(true);
    if (S.fase === 'fin') fin();
    else if (S.turno === 'maquina') programarMaquina();
    else iniciarReloj();
  } else {
    if (d?.opciones) opciones = d.opciones;
    renderPrep();
  }
}
window.claude?.hot?.snapshot?.(() => JSON.parse(JSON.stringify({ S, ui, opciones, prepFlota, msgs })));
window.claude?.hot?.ready ? window.claude.hot.ready(arrancar) : arrancar(window.claude?.hot?.data ?? {});
