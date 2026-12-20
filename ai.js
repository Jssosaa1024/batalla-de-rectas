// La máquina rival. Solo ve lo que vería un jugador: las marcas de sus propios disparos
// sobre tu tablero y los barcos que ya hundió. Nunca lee tu flota.
import { RANGOS, FLOTA, dirs, fr, conPendiente, vertical, horizontal, puntosDe, clave, clavePendiente,
         esInclinada, especDe, k, cruce, PODERES } from './logic.js';

export const NIVELES = {
  facil: { nombre: 'Fácil' },
  normal: { nombre: 'Normal' },
  dificil: { nombre: 'Difícil' },
};

const cache = new Map();

// Todas las rectas que la máquina puede disparar en un rango, cada una con sus puntos.
export function candidatas(rango) {
  if (cache.has(rango)) return cache.get(rango);
  const R = RANGOS[rango], N = R.N, W = 2 * N + 1;
  const mapa = new Map();
  const add = l => {
    const pts = puntosDe(l, N);
    if (!pts.length) return;
    const key = clave(l);
    if (mapa.has(key)) return;
    mapa.set(key, { linea: l, celdas: pts.map(([x, y]) => (y + N) * W + (x + N)), costo: pts.length,
                    inclinada: esInclinada(l), pend: clavePendiente(l) });
  };
  for (let a = -N; a <= N; a++) add(vertical(a));
  for (let b = -N; b <= N; b++) add(horizontal(fr(b)));
  if (R.formas.includes('mx')) {
    const pendientes = [];
    const maxM = 2 * N + 1;
    for (let q = 1; q <= (R.fracciones ? 6 : 1); q++)
      for (let p = -maxM * q; p <= maxM * q; p++) {
        if (p === 0) continue;
        const m = fr(p, q);
        if (m.d === q) pendientes.push(m);
      }
    for (const m of pendientes)
      for (let x = -N; x <= N; x++)
        for (let y = -N; y <= N; y++)
          add(conPendiente(m, fr(y * m.d - m.n * x, m.d)));
  }
  const lista = [...mapa.values()];
  const porPend = new Map();
  for (const c of lista) { if (!porPend.has(c.pend)) porPend.set(c.pend, []); porPend.get(c.pend).push(c); }
  const res = { lista, porPend, N, W };
  cache.set(rango, res);
  return res;
}

// Lo que la máquina sabe de tu tablero.
export function conocimiento(S, lado = 'maquina') {
  const def = S.lados[lado === 'maquina' ? 'jugador' : 'maquina'];
  const N = S.N, W = 2 * N + 1;
  const estado = new Array(W * W).fill('u');
  for (const [kk, m] of Object.entries(def.marcas)) {
    const [x, y] = kk.split(',').map(Number);
    estado[(y + N) * W + (x + N)] = m;
  }
  const hundidos = def.flota.filter(b => b.hundido).map(b => b.id); // el rival anuncia qué barco se hundió
  const restantes = FLOTA.filter(f => !hundidos.includes(f.id));
  // informes del espía que recibió este lado: su cruce es un punto de barco rival
  const objetivos = [];
  for (const inf of S.lados[lado].informes || []) {
    const p = cruce(inf.lineas[0], inf.lineas[1], N);
    if (!p.error) objetivos.push((p.y + N) * W + (p.x + N));
  }
  return { N, W, estado, restantes, objetivos, subRegla: RANGOS[S.rango].subRegla };
}

function vecinos(i, N, W) {
  const x = (i % W) - N, y = Math.floor(i / W) - N, out = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    if (!dx && !dy) continue;
    const a = x + dx, b = y + dy;
    if (Math.abs(a) <= N && Math.abs(b) <= N) out.push((b + N) * W + (a + N));
  }
  return out;
}

function prohibidas(con) {
  const { estado, N, W } = con;
  const p = estado.map(s => s === 'agua' || s === 'hundido');
  estado.forEach((s, i) => { if (s === 'hundido') for (const v of vecinos(i, N, W)) p[v] = true; });
  return p;
}

// Densidad "fina": cuenta todas las posiciones posibles de cada barco que sigue a flote.
export function densidadFina(con) {
  const { estado, N, W, restantes, subRegla } = con;
  const proh = prohibidas(con);
  const ecos = [], toc = [];
  estado.forEach((s, i) => { if (s === 'eco') ecos.push(i); if (s === 'tocado') toc.push(i); });
  const dens = new Array(W * W).fill(0);
  for (const spec of restantes) {
    for (const [dx, dy] of dirs) for (let x0 = -N; x0 <= N; x0++) for (let y0 = -N; y0 <= N; y0++) {
      const cel = [];
      let ok = true;
      for (let j = 0; j < spec.largo; j++) {
        const x = x0 + j * dx, y = y0 + j * dy;
        if (Math.abs(x) > N || Math.abs(y) > N) { ok = false; break; }
        const i = (y + N) * W + (x + N);
        if (proh[i]) { ok = false; break; }
        cel.push(i);
      }
      if (!ok) continue;
      if (spec.sub && subRegla && ecos.length) { if (!ecos.every(e => cel.includes(e))) continue; }
      else if (!spec.sub && cel.some(i => estado[i] === 'eco')) continue;
      const h = cel.filter(i => estado[i] === 'tocado').length;
      let w = 1 + 40 * h * h;
      if (spec.sub && ecos.length) w *= 40;
      for (const i of cel) if (estado[i] === 'u') dens[i] += w;
    }
  }
  return normalizar(con, dens, toc.length + ecos.length);
}

// Densidad "simple": todo lo desconocido vale lo mismo, salvo junto a un barco tocado.
export function densidadSimple(con) {
  const { estado, N, W } = con;
  const proh = prohibidas(con);
  const dens = estado.map((s, i) => (s === 'u' && !proh[i]) ? 1 : 0);
  const toc = [];
  estado.forEach((s, i) => { if (s === 'tocado' || s === 'eco') toc.push(i); });
  for (const t of toc) for (const v of vecinos(t, N, W)) if (dens[v]) dens[v] += 5;
  // dos tocados seguidos: seguir la línea
  for (const a of toc) for (const b of toc) {
    if (a === b) continue;
    const ax = (a % W), ay = Math.floor(a / W), bx = (b % W), by = Math.floor(b / W);
    const dx = bx - ax, dy = by - ay;
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== 1) continue;
    const cx = bx + dx, cy = by + dy;
    if (cx < 0 || cy < 0 || cx >= W || cy >= W) continue;
    const c = cy * W + cx;
    if (dens[c]) dens[c] += 12;
  }
  return normalizar(con, dens, toc.length);
}

function normalizar(con, dens, conocidas) {
  const sumL = con.restantes.reduce((s, f) => s + f.largo, 0);
  const E = Math.max(0.5, sumL - conocidas);
  const tot = dens.reduce((a, b) => a + b, 0) || 1;
  return dens.map(d => Math.min(0.95, d / tot * E));
}

function valorLinea(c, prob, con) {
  let v = 0;
  for (const i of c.celdas) {
    const s = con.estado[i];
    if (s === 'u') v += prob[i];
    else if (s === 'eco' && c.inclinada && con.subRegla) v += 1;
  }
  return v;
}

const LAMBDA = 0.05;
const costoEfectivo = (c, energia) => Math.max(0, c - Math.max(0, energia - 8)); // lo que se perdería por el tope no cuenta

// Decide el disparo de la máquina. Devuelve { lineas } o { pasar: true }.
export function decidir(S, rng = Math.random, lado = 'maquina') {
  const L = S.lados[lado];
  const C = candidatas(S.rango);
  const con = conocimiento(S, lado);
  const nivel = S.nivelDe?.[lado] || S.nivel;
  const prob = nivel === 'dificil' ? densidadFina(con) : densidadSimple(con);
  for (const i of con.objetivos) if (con.estado[i] === 'u') prob[i] = 0.95;
  const R = RANGOS[S.rango];

  // torpedo de cruce (rango 5): no gasta el turno, así que se usa antes del disparo si hay un punto muy probable
  if (R.poderes.includes('torpedo') && L.cartas > 0 && L.energia >= PODERES.torpedo.costo + 4 && nivel !== 'facil') {
    let mejor = -1, valor = 0;
    prob.forEach((v, i) => { if (con.estado[i] === 'u' && v > valor) { valor = v; mejor = i; } });
    if (mejor >= 0 && valor >= 0.4) {
      const x = (mejor % con.W) - con.N, y = Math.floor(mejor / con.W) - con.N;
      return { torpedo: [conPendiente(fr(1), fr(y - x)), conPendiente(fr(-1), fr(y + x))] };
    }
  }
  const conPrediccion = d => {
    if (!R.bono || !d.lineas) return d;
    const c = Math.max(...d.lineas.map(l => puntosDe(l, con.N).length));
    const acierta = nivel === 'dificil' || rng() < (nivel === 'normal' ? 0.7 : 0.4);
    return { ...d, prediccion: acierta ? c : c + 1 };
  };
  const asequibles = C.lista.filter(c => c.costo <= L.energia);
  if (!asequibles.length) return { pasar: true };

  if (nivel === 'facil' && rng() < 0.55) {
    const baratas = asequibles.filter(c => c.costo <= 9 && valorLinea(c, prob, con) > 0);
    const pool = baratas.length ? baratas : asequibles;
    return conPrediccion({ lineas: [pool[Math.floor(rng() * pool.length)].linea] });
  }

  const puntuar = c => valorLinea(c, prob, con) - LAMBDA * costoEfectivo(c.costo, L.energia);
  let mejores = asequibles.map(c => ({ c, s: puntuar(c) + (nivel === 'facil' ? rng() * 0.3 : rng() * 1e-6) }));
  mejores.sort((a, b) => b.s - a.s);
  const mejor = mejores[0];

  // ráfaga paralela (rango 3)
  if (L.cartas > 0 && R.poderes.includes('rafaga') && nivel !== 'facil') {
    let par = null;
    for (const { c } of mejores.slice(0, 40)) {
      for (const d of C.porPend.get(c.pend) || []) {
        if (d === c) continue;
        const cMax = Math.max(c.costo, d.costo);
        if (cMax > L.energia) continue;
        const s = valorLinea(c, prob, con) + valorLinea(d, prob, con) - LAMBDA * costoEfectivo(cMax, L.energia);
        if (!par || s > par.s) par = { s, lineas: [c.linea, d.linea] };
      }
    }
    if (par && par.s > mejor.s + 0.15) return conPrediccion({ lineas: par.lineas });
  }
  if (valorLinea(mejor.c, prob, con) <= 0) return { pasar: true };
  return conPrediccion({ lineas: [mejor.c.linea] });
}
