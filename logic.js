// Batalla de Rectas: reglas del juego, sin nada de pantalla.
// Todas las cuentas usan fracciones exactas (numerador y denominador enteros).

export const RANGOS = {
  1: { nombre: 'Grumete', N: 4, formas: ['x', 'y'], fracciones: false, verRecta: true, cartas: false, subRegla: false,
       resumen: 'Rectas x = a y y = b. Tablero de −4 a 4. La recta se dibuja mientras la escribes.' },
  2: { nombre: 'Marinero', N: 6, formas: ['x', 'y', 'mx'], fracciones: false, verRecta: true, cartas: false, subRegla: true,
       resumen: 'Suma y = mx + b con m y b enteros. Tablero de −6 a 6. La recta se dibuja mientras la escribes.' },
  3: { nombre: 'Contramaestre', N: 6, formas: ['x', 'y', 'mx'], fracciones: true, verRecta: false, cartas: true, subRegla: true,
       resumen: 'm y b pueden ser fracciones (denominador hasta 6). Solo ves los puntos que tocaría, no la recta. Al hundir un barco ganas una ráfaga paralela.' },
};

export const ENERGIA = { porTurno: 8, max: 16, inicial: 8 }; // el primer turno arranca con 8 + 8 = 16
export const LIMITES = { m: 20, b: 200, den: 6 };

export const FLOTA = [
  { id: 'portaaviones', nombre: 'Portaaviones', largo: 4 },
  { id: 'fragata', nombre: 'Fragata', largo: 3 },
  { id: 'submarino', nombre: 'Submarino', largo: 3, sub: true },
  { id: 'lancha', nombre: 'Lancha', largo: 2 },
];
export const PUNTOS_FLOTA = FLOTA.reduce((s, b) => s + b.largo, 0); // 12

// ---------- fracciones ----------
export function mcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; }
export function fr(n, d = 1) {
  if (!Number.isInteger(n) || !Number.isInteger(d) || d === 0) throw new Error('fracción inválida');
  if (d < 0) { n = -n; d = -d; }
  const g = mcd(n, d);
  return { n: n / g + 0, d: d / g };
}
export const valor = f => f.n / f.d;
export function frRestar(a, b) { return fr(a.n * b.d - b.n * a.d, a.d * b.d); }
export function frMult(a, b) { return fr(a.n * b.n, a.d * b.d); }

const MENOS = '−';
export function fmtFr(f) {
  const s = f.n < 0 ? MENOS : '';
  return f.d === 1 ? `${s}${Math.abs(f.n)}` : `${s}${Math.abs(f.n)}/${f.d}`;
}

// ---------- rectas ----------
export const vertical = a => ({ v: true, a });
export const conPendiente = (m, b) => ({ v: false, m, b });
export const horizontal = b => conPendiente(fr(0), b);

export const esVertical = l => l.v;
export const esHorizontal = l => !l.v && l.m.n === 0;
export const esInclinada = l => !l.v && l.m.n !== 0;
export const clave = l => l.v ? `v${l.a}` : `m${l.m.n}/${l.m.d}b${l.b.n}/${l.b.d}`;
export const clavePendiente = l => l.v ? 'v' : `${l.m.n}/${l.m.d}`;

export function fmtRecta(l) {
  if (l.v) return `x = ${l.a < 0 ? MENOS + Math.abs(l.a) : l.a}`;
  const { m, b } = l;
  if (m.n === 0) return `y = ${fmtFr(b)}`;
  let mx;
  const am = { n: Math.abs(m.n), d: m.d };
  if (am.n === 1 && am.d === 1) mx = 'x';
  else if (am.d === 1) mx = `${am.n}x`;
  else mx = `(${am.n}/${am.d})x`;
  let txt = `y = ${m.n < 0 ? MENOS : ''}${mx}`;
  if (b.n !== 0) txt += ` ${b.n < 0 ? MENOS : '+'} ${fmtFr({ n: Math.abs(b.n), d: b.d })}`;
  return txt;
}

// Puntos enteros del tablero [-N, N] x [-N, N] por los que pasa la recta, exactamente.
export function puntosDe(l, N) {
  const out = [];
  if (l.v) {
    if (!Number.isInteger(l.a) || Math.abs(l.a) > N) return out;
    for (let y = -N; y <= N; y++) out.push([l.a, y]);
    return out;
  }
  const { m, b } = l, den = m.d * b.d;
  for (let x = -N; x <= N; x++) {
    const num = m.n * x * b.d + b.n * m.d;
    if (num % den === 0) {
      const y = num / den;
      if (Math.abs(y) <= N) out.push([x, y + 0]);
    }
  }
  return out;
}
export const costo = (l, N) => puntosDe(l, N).length;

// Devuelve null si la recta se puede disparar en ese rango, o el motivo en palabras.
export function validar(l, rango) {
  const R = RANGOS[rango];
  if (l.v) {
    if (!Number.isInteger(l.a)) return 'En x = a, a tiene que ser un número entero.';
  } else {
    const { m, b } = l;
    if (Math.abs(valor(m)) > LIMITES.m) return `La pendiente va de −${LIMITES.m} a ${LIMITES.m}.`;
    if (Math.abs(valor(b)) > LIMITES.b) return `El intercepto va de −${LIMITES.b} a ${LIMITES.b}.`;
    if (!R.formas.includes('mx') && m.n !== 0) return `En el rango ${R.nombre} solo se disparan rectas x = a o y = b.`;
    if (!R.fracciones && (m.d !== 1 || b.d !== 1)) return `En el rango ${R.nombre}, m y b son números enteros.`;
    if (m.d > LIMITES.den || b.d > LIMITES.den) return `Los denominadores van hasta ${LIMITES.den}.`;
  }
  if (costo(l, R.N) === 0) return 'Esa recta no toca ningún punto entero del tablero, así que no se puede disparar.';
  return null;
}

export function validarRafaga(l1, l2, rango) {
  const e = validar(l1, rango) || validar(l2, rango);
  if (e) return e;
  if (clavePendiente(l1) !== clavePendiente(l2)) return 'Las dos rectas de la ráfaga tienen que tener la misma pendiente.';
  if (clave(l1) === clave(l2)) return 'Las dos rectas de la ráfaga tienen que ser distintas.';
  return null;
}

// ---------- flota ----------
const DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]];
export const dirs = DIRS;

export function colocarFlota(N, rng = Math.random) {
  const ri = (a, b) => a + Math.floor(rng() * (b - a + 1));
  for (let intento = 0; intento < 1000; intento++) {
    const barcos = [];
    let ok = true;
    for (const spec of FLOTA) {
      let puesto = null;
      for (let t = 0; t < 300 && !puesto; t++) {
        const [dx, dy] = DIRS[ri(0, 3)];
        const x0 = ri(-N, N), y0 = ri(-N, N);
        const celdas = [];
        for (let k = 0; k < spec.largo; k++) celdas.push([x0 + k * dx, y0 + k * dy]);
        if (celdas.some(([x, y]) => Math.abs(x) > N || Math.abs(y) > N)) continue;
        const choca = barcos.some(bb => bb.celdas.some(([a, b]) => celdas.some(([x, y]) => Math.abs(a - x) <= 1 && Math.abs(b - y) <= 1)));
        if (!choca) puesto = celdas;
      }
      if (!puesto) { ok = false; break; }
      barcos.push({ id: spec.id, celdas: puesto, golpes: puesto.map(() => false), hundido: false });
    }
    if (ok) return barcos;
  }
  throw new Error('No se pudo colocar la flota');
}

export const especDe = id => FLOTA.find(f => f.id === id);
export const k = (x, y) => `${x},${y}`;

// ---------- partida ----------
export function crearLado(N, rng) {
  return { flota: colocarFlota(N, rng), energia: ENERGIA.inicial, cartas: 0, marcas: {}, disparos: 0, gasto: 0, tocados: 0 };
}

export function crearPartida({ rango = 1, nivel = 'normal', reloj = true, rng = Math.random } = {}) {
  const N = RANGOS[rango].N;
  return {
    v: 1, rango, nivel, reloj, N,
    fase: 'preparar', turno: 'jugador', ronda: 0, ganador: null,
    lados: { jugador: crearLado(N, rng), maquina: crearLado(N, rng) },
    ultimo: { jugador: null, maquina: null },
    log: [],
  };
}

export const otro = lado => lado === 'jugador' ? 'maquina' : 'jugador';

export function iniciarTurno(S) {
  const L = S.lados[S.turno];
  L.energia = Math.min(ENERGIA.max, L.energia + ENERGIA.porTurno);
  if (S.turno === 'jugador') S.ronda++;
}

export function comenzar(S) {
  S.fase = 'jugando';
  S.turno = 'jugador';
  iniciarTurno(S);
}

export function terminarTurno(S) {
  if (S.fase !== 'jugando') return;
  S.turno = otro(S.turno);
  iniciarTurno(S);
}

export function costoDisparo(lineas, N) { return Math.max(...lineas.map(l => costo(l, N))); }

// Resuelve el disparo del lado que tiene el turno. lineas: una recta, o dos con la ráfaga paralela.
// No cambia el turno: después hay que llamar a terminarTurno.
export function disparar(S, lineas) {
  if (S.fase !== 'jugando') throw new Error('La partida no está en juego');
  const atac = S.lados[S.turno], def = S.lados[otro(S.turno)];
  const R = RANGOS[S.rango];
  const err = lineas.length === 2 ? validarRafaga(lineas[0], lineas[1], S.rango) : validar(lineas[0], S.rango);
  if (err) throw new Error(err);
  if (lineas.length === 2 && atac.cartas < 1) throw new Error('No tienes ráfagas paralelas.');
  const c = costoDisparo(lineas, S.N);
  if (c > atac.energia) throw new Error(`Esa recta cuesta ${c} y tienes ${atac.energia} de energía.`);

  // cada punto, con si alguna recta inclinada pasa por él
  const pts = new Map();
  for (const l of lineas) for (const [x, y] of puntosDe(l, S.N)) {
    const kk = k(x, y);
    const p = pts.get(kk) || { x, y, inclinada: false };
    p.inclinada = p.inclinada || esInclinada(l);
    pts.set(kk, p);
  }

  const puntos = [];
  for (const p of pts.values()) {
    const kk = k(p.x, p.y);
    let barco = null, idx = -1;
    for (const b of def.flota) {
      const i = b.celdas.findIndex(([x, y]) => x === p.x && y === p.y);
      if (i >= 0) { barco = b; idx = i; break; }
    }
    if (!barco) { def.marcas[kk] = 'agua'; puntos.push({ x: p.x, y: p.y, res: 'agua' }); continue; }
    const spec = especDe(barco.id);
    if (barco.golpes[idx]) { puntos.push({ x: p.x, y: p.y, res: 'repetido', barco: barco.id }); continue; }
    if (spec.sub && R.subRegla && !p.inclinada) {
      def.marcas[kk] = 'eco';
      puntos.push({ x: p.x, y: p.y, res: 'eco', barco: barco.id });
      continue;
    }
    barco.golpes[idx] = true;
    def.marcas[kk] = 'tocado';
    atac.tocados++;
    puntos.push({ x: p.x, y: p.y, res: 'tocado', barco: barco.id });
  }

  const hundidos = [];
  for (const b of def.flota) {
    if (!b.hundido && b.golpes.every(Boolean)) {
      b.hundido = true;
      for (const [x, y] of b.celdas) def.marcas[k(x, y)] = 'hundido';
      hundidos.push(b.id);
      if (R.cartas) atac.cartas++;
    }
  }
  if (lineas.length === 2) atac.cartas--;
  atac.energia -= c;
  atac.disparos++;
  atac.gasto += c;
  S.ultimo[S.turno] = lineas;

  if (def.flota.every(b => b.hundido)) { S.fase = 'fin'; S.ganador = S.turno; }
  const res = { lado: S.turno, lineas, costo: c, puntos, hundidos, gano: S.fase === 'fin' };
  S.log.push({ lado: S.turno, texto: resumenDisparo(res), ronda: S.ronda });
  if (S.log.length > 60) S.log.shift();
  return res;
}

export function pasar(S) {
  S.log.push({ lado: S.turno, texto: S.turno === 'jugador' ? 'Pasaste el turno.' : 'La máquina pasó el turno.', ronda: S.ronda });
  terminarTurno(S);
}

const fmtP = (x, y) => `(${x < 0 ? MENOS + Math.abs(x) : x}, ${y < 0 ? MENOS + Math.abs(y) : y})`;
export const fmtPunto = fmtP;

export function resumenDisparo(r) {
  const otro = r.otro || 'La máquina';
  const quien = r.lado === 'jugador' ? 'Disparaste' : `${otro} disparó`;
  const rectas = r.lineas.map(fmtRecta).join(' junto con ');
  const toc = r.puntos.filter(p => p.res === 'tocado').map(p => fmtP(p.x, p.y));
  const eco = r.puntos.filter(p => p.res === 'eco').map(p => fmtP(p.x, p.y));
  const agua = r.puntos.filter(p => p.res === 'agua').length;
  const partes = [];
  if (toc.length) partes.push(`tocado en ${toc.join(', ')}`);
  if (eco.length) partes.push(`eco en ${eco.join(', ')}`);
  if (agua) partes.push(`agua en ${agua} ${agua === 1 ? 'punto' : 'puntos'}`);
  if (!partes.length) partes.push('solo puntos ya tocados');
  let t = `${quien} ${rectas} (costo ${r.costo}): ${partes.join('; ')}.`;
  for (const h of r.hundidos) t += ` ¡${r.lado === 'jugador' ? 'Hundiste' : `${otro} hundió`} ${r.lado === 'jugador' ? articulo(h) : 'tu'} ${especDe(h).nombre.toLowerCase()}!`;
  return t;
}
const articulo = id => (id === 'fragata' || id === 'lancha') ? 'la' : 'el';
export { articulo };

// ---------- colocación a mano ----------
// Celdas de un barco de largo `largo` que empieza en (x, y) y sigue la dirección `dir` (índice en dirs).
export function celdasBarco(x, y, largo, dir) {
  const [dx, dy] = DIRS[dir];
  return Array.from({ length: largo }, (_, i) => [x + i * dx, y + i * dy]);
}

// null si el barco `id` cabe en esas celdas junto a los demás de `flota`; si no, el motivo en palabras.
export function validarColocacion(flota, id, celdas, N) {
  if (celdas.some(([x, y]) => Math.abs(x) > N || Math.abs(y) > N)) return 'Así se sale del tablero. Prueba otro punto o gíralo.';
  for (const b of flota) {
    if (b.id === id) continue;
    const toca = b.celdas.some(([a, c]) => celdas.some(([x, y]) => Math.abs(a - x) <= 1 && Math.abs(c - y) <= 1));
    if (toca) return `Así toca ${articulo(b.id)} ${especDe(b.id).nombre.toLowerCase()}. Los barcos no pueden tocarse, ni en diagonal.`;
  }
  return null;
}

export function flotaCompleta(flota, N) {
  return FLOTA.every(f => flota.some(b => b.id === f.id)) &&
    flota.every(b => !validarColocacion(flota, b.id, b.celdas, N));
}
