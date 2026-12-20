// Batalla de Rectas: reglas del juego, sin nada de pantalla.
// Todas las cuentas usan fracciones exactas (numerador y denominador enteros).

// ayuda: 'recta' (se dibuja la recta), 'puntos' (solo los puntos que tocaría), 'costo' (solo el costo), 'nada'.
// poderes: cartas que se pueden usar en ese rango. Toda carta se gana igual: hundiendo un barco rival.
export const RANGOS = {
  1: { nombre: 'Grumete', N: 4, formas: ['x', 'y'], fracciones: false, ayuda: 'recta', cartas: false, subRegla: false, poderes: [],
       resumen: 'Rectas x = a y y = b. Tablero de −4 a 4. La recta se dibuja mientras la escribes.' },
  2: { nombre: 'Marinero', N: 6, formas: ['x', 'y', 'mx'], fracciones: false, ayuda: 'recta', cartas: false, subRegla: true, poderes: [],
       resumen: 'Suma y = mx + b con m y b enteros. Tablero de −6 a 6. La recta se dibuja mientras la escribes.' },
  3: { nombre: 'Contramaestre', N: 6, formas: ['x', 'y', 'mx'], fracciones: true, ayuda: 'puntos', cartas: true, subRegla: true, poderes: ['rafaga'],
       resumen: 'm y b pueden ser fracciones (denominador hasta 6). Solo ves los puntos que tocaría, no la recta. Al hundir un barco ganas una ráfaga paralela.' },
  4: { nombre: 'Capitán', N: 6, formas: ['x', 'y', 'mx', 'dos', 'libre'], fracciones: true, ayuda: 'costo', cartas: true, subRegla: true, poderes: ['rafaga', 'sonar'],
       resumen: 'Suma la recta por dos puntos y la escritura libre, como 2x + 3y = 6 o y − 1 = 2(x − 3). Solo ves el costo. Carta nueva: sonar.' },
  5: { nombre: 'Almirante', N: 6, formas: ['x', 'y', 'mx', 'dos', 'libre'], fracciones: true, ayuda: 'nada', cartas: true, subRegla: true,
       poderes: ['rafaga', 'sonar', 'torpedo'], informes: true, bono: true,
       resumen: 'Todo lo anterior y sin ayudas. Si predices el costo, ganas 2 de energía. Cartas nuevas: torpedo de cruce e informe del espía.' },
};
export const RANGO_MAX = 5;
export const PODERES = {
  rafaga: { nombre: 'Ráfaga paralela', costo: null },
  sonar: { nombre: 'Sonar', costo: 3 },
  torpedo: { nombre: 'Torpedo de cruce', costo: 2 },
};
export const BONO_PREDICCION = 2;

export const ENERGIA = { porTurno: 8, max: 16, inicial: 8 }; // el primer turno arranca con 8 + 8 = 16
export const LIMITES = { m: 20, b: 200, den: 6, denLibre: 100 };
export const limiteDen = rango => rango >= 4 ? LIMITES.denLibre : LIMITES.den;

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
    if (m.d > limiteDen(rango) || b.d > limiteDen(rango)) return `Los denominadores van hasta ${limiteDen(rango)}.`;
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
  return { flota: colocarFlota(N, rng), energia: ENERGIA.inicial, cartas: 0, marcas: {}, disparos: 0, gasto: 0, tocados: 0, informes: [] };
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
// opciones.prediccion: el costo que el jugador predijo (rango 5: si acierta, gana energía).
// No cambia el turno: después hay que llamar a terminarTurno.
export function disparar(S, lineas, opciones = {}) {
  if (S.fase !== 'jugando') throw new Error('La partida no está en juego');
  const atac = S.lados[S.turno];
  const R = RANGOS[S.rango];
  const err = lineas.length === 2 ? validarRafaga(lineas[0], lineas[1], S.rango) : validar(lineas[0], S.rango);
  if (err) throw new Error(err);
  if (lineas.length === 2 && (!R.poderes.includes('rafaga') || atac.cartas < 1)) throw new Error('No tienes ráfagas paralelas.');
  const c = costoDisparo(lineas, S.N);
  if (c > atac.energia) throw new Error(R.ayuda === 'nada' ? 'No te alcanza la energía para esa recta.' : `Esa recta cuesta ${c} y tienes ${atac.energia} de energía.`);
  const pts = new Map();
  for (const l of lineas) for (const [x, y] of puntosDe(l, S.N)) {
    const kk = k(x, y);
    const p = pts.get(kk) || { x, y, inclinada: false };
    p.inclinada = p.inclinada || esInclinada(l);
    pts.set(kk, p);
  }
  const acierto = !!R.bono && Number.isInteger(opciones.prediccion) && opciones.prediccion === c;
  return resolver(S, [...pts.values()], { tipo: 'disparo', lineas, costo: c, cartas: lineas.length === 2 ? 1 : 0, bono: acierto ? BONO_PREDICCION : 0, texto: opciones.texto });
}

// Pega en una lista de puntos del rival y lleva las cuentas del atacante.
function resolver(S, lista, { tipo, lineas, costo: c, cartas = 0, bono = 0, texto }) {
  const atac = S.lados[S.turno], def = S.lados[otro(S.turno)];
  const R = RANGOS[S.rango];
  const puntos = [];
  for (const p of lista) {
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
  atac.cartas -= cartas;
  atac.energia -= c;
  if (bono) atac.energia = Math.min(ENERGIA.max, atac.energia + bono);
  atac.disparos++;
  atac.gasto += c;
  S.ultimo[S.turno] = lineas;
  // informe del espía: quien pierde un barco recibe dos ecuaciones que se cruzan en un barco del atacante
  if (R.informes && hundidos.length && !def.flota.every(b => b.hundido)) {
    for (let i = 0; i < hundidos.length; i++) {
      const inf = informeEspia(atac.flota, S.N, S.rng || Math.random);
      if (inf) { def.informes = def.informes || []; def.informes.push(inf); }
    }
  }
  if (def.flota.every(b => b.hundido)) { S.fase = 'fin'; S.ganador = S.turno; }
  const res = { lado: S.turno, tipo, lineas, costo: c, puntos, hundidos, bono, texto, gano: S.fase === 'fin' };
  S.log.push({ lado: S.turno, texto: resumenDisparo(res), ronda: S.ronda });
  if (S.log.length > 60) S.log.shift();
  return res;
}

// ---------- cartas de los rangos 4 y 5 ----------
export const debajoOEncima = (l, x, y) => { // > 0 si (x, y) queda por encima de la recta
  const { m, b } = l;
  return y * m.d * b.d - (m.n * x * b.d + b.n * m.d);
};

// Sonar: cuenta los puntos de barco rival sin dañar que quedan por encima de la recta (y > mx + b).
// No gasta el turno: después todavía puedes disparar.
export function sonar(S, l) {
  if (S.fase !== 'jugando') throw new Error('La partida no está en juego');
  const atac = S.lados[S.turno], def = S.lados[otro(S.turno)];
  const R = RANGOS[S.rango];
  if (!R.poderes.includes('sonar')) throw new Error('El sonar se usa desde el rango Capitán.');
  if (atac.cartas < 1) throw new Error('No tienes cartas para el sonar.');
  if (atac.energia < PODERES.sonar.costo) throw new Error(`El sonar cuesta ${PODERES.sonar.costo} de energía.`);
  if (l.v) throw new Error('El sonar necesita una recta que no sea vertical, para saber qué queda por encima.');
  const err = validar(l, S.rango);
  if (err && !/no toca ningún punto/.test(err)) throw new Error(err);
  let cuenta = 0;
  for (const b of def.flota) b.celdas.forEach(([x, y], i) => { if (!b.golpes[i] && debajoOEncima(l, x, y) > 0) cuenta++; });
  atac.cartas--;
  atac.energia -= PODERES.sonar.costo;
  atac.gasto += PODERES.sonar.costo;
  const res = { lado: S.turno, tipo: 'sonar', linea: l, cuenta };
  S.log.push({ lado: S.turno, texto: resumenSonar(res), ronda: S.ronda });
  return res;
}

// Punto donde se cruzan dos rectas inclinadas, si es un punto entero del tablero.
export function cruce(l1, l2, N) {
  if (!esInclinada(l1) || !esInclinada(l2)) return { error: 'El torpedo de cruce necesita dos rectas inclinadas.' };
  const dm = frRestar(l1.m, l2.m);
  if (dm.n === 0) return { error: 'Esas rectas son paralelas: no se cruzan.' };
  const x = frMult(frRestar(l2.b, l1.b), fr(dm.d, dm.n));
  const y = fr(l1.m.n * x.n * l1.b.d + l1.b.n * l1.m.d * x.d, l1.m.d * l1.b.d * x.d);
  if (x.d !== 1 || y.d !== 1) return { error: `Se cruzan en (${fmtFr(x)}, ${fmtFr(y)}), que no es un punto entero.` };
  if (Math.abs(x.n) > N || Math.abs(y.n) > N) return { error: `Se cruzan en ${fmtPunto(x.n, y.n)}, fuera del tablero.` };
  return { x: x.n, y: y.n };
}

// Torpedo de cruce: pega solo en el cruce de dos rectas inclinadas. No gasta el turno.
export function torpedo(S, l1, l2) {
  if (S.fase !== 'jugando') throw new Error('La partida no está en juego');
  const atac = S.lados[S.turno];
  const R = RANGOS[S.rango];
  if (!R.poderes.includes('torpedo')) throw new Error('El torpedo de cruce se usa en el rango Almirante.');
  if (atac.cartas < 1) throw new Error('No tienes cartas para el torpedo.');
  if (atac.energia < PODERES.torpedo.costo) throw new Error(`El torpedo cuesta ${PODERES.torpedo.costo} de energía.`);
  for (const l of [l1, l2]) { const e = validar(l, S.rango); if (e && !/no toca ningún punto/.test(e)) throw new Error(e); }
  const p = cruce(l1, l2, S.N);
  if (p.error) throw new Error(p.error);
  return resolver(S, [{ x: p.x, y: p.y, inclinada: true }], { tipo: 'torpedo', lineas: [l1, l2], costo: PODERES.torpedo.costo, cartas: 1 });
}

// Dos rectas de pendiente entera que se cruzan en un punto de barco que todavía no ha sido tocado.
export function informeEspia(flota, N, rng = Math.random) {
  const libres = flota.flatMap(b => b.celdas.filter((_, i) => !b.golpes[i]));
  if (!libres.length) return null;
  const [x, y] = libres[Math.floor(rng() * libres.length)];
  const ms = [1, -1, 2, -2, 3, -3];
  const m1 = ms[Math.floor(rng() * ms.length)];
  let m2 = m1;
  while (m2 === m1) m2 = ms[Math.floor(rng() * ms.length)];
  return { lineas: [conPendiente(fr(m1), fr(y - m1 * x)), conPendiente(fr(m2), fr(y - m2 * x))] };
}

// Escribe una recta como ax + by = c con enteros (para el informe del espía).
export function fmtGeneral(l) {
  if (l.v) return fmtRecta(l);
  // y = (p/q)x + (r/s)  →  multiplicar por qs: p·s·x − q·s·y = −r·q
  let a = l.m.n * l.b.d, bb = -l.m.d * l.b.d, c = -l.b.n * l.m.d;
  const g = mcd(mcd(a, bb), c || 0) || 1;
  a /= g; bb /= g; c /= g;
  if (a < 0 || (a === 0 && bb < 0)) { a = -a; bb = -bb; c = -c; }
  const term = (coef, v, primero) => {
    if (coef === 0) return '';
    const s = coef < 0 ? (primero ? MENOS : ` ${MENOS} `) : (primero ? '' : ' + ');
    const n = Math.abs(coef) === 1 ? '' : Math.abs(coef);
    return `${s}${n}${v}`;
  };
  const izq = term(a, 'x', true) + term(bb, 'y', a === 0);
  return `${izq} = ${c < 0 ? MENOS + Math.abs(c) : c + 0}`;
}

// ---------- escritura libre ----------
// Lee una ecuación lineal en x y y, como "2x + 3y = 6", "y - 1 = 2(x - 3)" o "y = x/3 + 1".
export function leerEcuacion(texto) {
  const t = String(texto || '').replace(/[−–—]/g, '-').replace(/[·×]/g, '*').replace(/\s+/g, '').toLowerCase();
  if (!t) return { error: 'Escribe una ecuación, por ejemplo 2x + 3y = 6.' };
  if (/[.,]\d/.test(t)) return { error: 'Usa fracciones en vez de decimales, por ejemplo 1/2 en vez de 0,5.' };
  if (!/^[0-9xy+\-*/()=]+$/.test(t)) return { error: 'Solo se pueden usar números, x, y, +, −, *, /, paréntesis y =.' };
  const partes = t.split('=');
  if (partes.length !== 2 || !partes[0] || !partes[1]) return { error: 'La ecuación necesita un solo signo =, con algo a cada lado.' };
  let i = 0, src = '';
  const cero = () => ({ x: fr(0), y: fr(0), c: fr(0) });
  const suma = (a, b, sg = 1) => ({ x: frSum(a.x, b.x, sg), y: frSum(a.y, b.y, sg), c: frSum(a.c, b.c, sg) });
  const esCte = a => a.x.n === 0 && a.y.n === 0;
  const escala = (a, f) => ({ x: frMult(a.x, f), y: frMult(a.y, f), c: frMult(a.c, f) });
  const falla = m => { throw new Error(m); };
  function expr() {
    let v = termino();
    while (src[i] === '+' || src[i] === '-') { const sg = src[i++] === '-' ? -1 : 1; v = suma(v, termino(), sg); }
    return v;
  }
  function termino() {
    let v = factor();
    for (;;) {
      if (src[i] === '*') { i++; v = producto(v, factor()); }
      else if (src[i] === '/') {
        i++; const d = factor();
        if (!esCte(d) || d.c.n === 0) falla('Solo se puede dividir entre un número distinto de cero.');
        v = escala(v, fr(d.c.d, d.c.n));
      } else if (src[i] && /[0-9xy(]/.test(src[i])) v = producto(v, factor());
      else return v;
    }
  }
  function producto(a, b) {
    if (esCte(a)) return escala(b, a.c);
    if (esCte(b)) return escala(a, b.c);
    return falla('La ecuación tiene que ser lineal: no multipliques x ni y entre sí.');
  }
  function factor() {
    const ch = src[i];
    if (ch === '-') { i++; return escala(factor(), fr(-1)); }
    if (ch === '+') { i++; return factor(); }
    if (ch === '(') { i++; const v = expr(); if (src[i] !== ')') falla('Falta cerrar un paréntesis.'); i++; return v; }
    if (ch === 'x') { i++; return { ...cero(), x: fr(1) }; }
    if (ch === 'y') { i++; return { ...cero(), y: fr(1) }; }
    const m = /^\d{1,5}/.exec(src.slice(i));
    if (m) { i += m[0].length; return { ...cero(), c: fr(+m[0]) }; }
    return falla(ch ? `No entiendo "${ch}" en la ecuación.` : 'La ecuación quedó incompleta.');
  }
  try {
    src = partes[0]; i = 0; const L = expr(); if (i < src.length) falla(`No entiendo "${src[i]}" en la ecuación.`);
    src = partes[1]; i = 0; const Rr = expr(); if (i < src.length) falla(`No entiendo "${src[i]}" en la ecuación.`);
    const e = suma(L, Rr, -1); // a·x + b·y + c = 0
    if (e.x.n === 0 && e.y.n === 0) return { error: 'Esa ecuación no tiene x ni y: no es una recta.' };
    if (e.y.n === 0) {
      const a = frMult(e.c, fr(-e.x.d, e.x.n));
      if (a.d !== 1) return { error: `Es la recta x = ${fmtFr(a)}, que no pasa por ningún punto entero.` };
      return { linea: vertical(a.n) };
    }
    const inv = fr(-e.y.d, e.y.n);
    return { linea: conPendiente(frMult(e.x, inv), frMult(e.c, inv)) };
  } catch (err) { return { error: err.message }; }
}
function frSum(a, b, sg = 1) { return fr(a.n * b.d + sg * b.n * a.d, a.d * b.d); }

// Recta que pasa por dos puntos enteros.
export function rectaPorDosPuntos(x1, y1, x2, y2) {
  if (x1 === x2 && y1 === y2) return { error: 'Los dos puntos son el mismo: escribe dos puntos distintos.' };
  if (x1 === x2) return { linea: vertical(x1) };
  const m = fr(y2 - y1, x2 - x1);
  return { linea: conPendiente(m, fr(y1 * m.d - m.n * x1, m.d)) };
}

export function pasar(S) {
  S.log.push({ lado: S.turno, texto: S.turno === 'jugador' ? 'Pasaste el turno.' : 'La máquina pasó el turno.', ronda: S.ronda });
  terminarTurno(S);
}

const fmtP = (x, y) => `(${x < 0 ? MENOS + Math.abs(x) : x}, ${y < 0 ? MENOS + Math.abs(y) : y})`;
export const fmtPunto = fmtP;

export function resumenDisparo(r) {
  const otro = r.otro || 'La máquina';
  const yo = r.lado === 'jugador';
  const suj = yo && r.sujeto; // en equipos: el compañero que disparó
  const toc = r.puntos.filter(p => p.res === 'tocado').map(p => fmtP(p.x, p.y));
  const eco = r.puntos.filter(p => p.res === 'eco').map(p => fmtP(p.x, p.y));
  const agua = r.puntos.filter(p => p.res === 'agua').length;
  const partes = [];
  if (toc.length) partes.push(`tocado en ${toc.join(', ')}`);
  if (eco.length) partes.push(`eco en ${eco.join(', ')}`);
  if (agua) partes.push(`agua en ${agua} ${agua === 1 ? 'punto' : 'puntos'}`);
  if (!partes.length) partes.push('solo puntos ya tocados');
  let t;
  if (r.tipo === 'torpedo') {
    const p = r.puntos[0];
    t = `${suj ? `${suj} lanzó` : yo ? 'Lanzaste' : `${otro} lanzó`} un torpedo de cruce con ${r.lineas.map(fmtRecta).join(' y ')}, que se cruzan en ${fmtP(p.x, p.y)}: ${partes.join('; ')}.`;
  } else {
    const rectas = r.lineas.map(fmtRecta).join(' junto con ');
    const escrita = r.texto && r.lineas.length === 1 && limpiaTexto(r.texto) !== rectas ? `${limpiaTexto(r.texto)}, o sea ${rectas}` : rectas;
    t = `${suj ? `${suj} disparó` : yo ? 'Disparaste' : `${otro} disparó`} ${escrita} (costo ${r.costo}): ${partes.join('; ')}.`;
  }
  if (r.bono) t += suj ? ` ${suj} acertó el costo: +${r.bono} de energía para el equipo.` : yo ? ` Acertaste el costo: +${r.bono} de energía.` : ` ${otro} acertó el costo y ganó ${r.bono} de energía.`;
  for (const h of r.hundidos) t += ` ¡${suj ? 'Hundieron' : yo ? 'Hundiste' : `${otro} hundió`} ${yo || r.neutral ? articulo(h) : 'tu'} ${especDe(h).nombre.toLowerCase()}!`;
  return t;
}
export const limpiaTexto = t => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 40);

export function resumenSonar(r) {
  const otro = r.otro || 'La máquina';
  if (r.lado !== 'jugador') return `${otro} usó el sonar con ${fmtRecta(r.linea)}.`;
  const n = r.cuenta;
  return `${r.sujeto ? `${r.sujeto} usó el sonar. ` : ''}Sonar con ${fmtRecta(r.linea)}: ${n === 0 ? 'no queda ningún punto de barco' : n === 1 ? 'queda 1 punto de barco' : `quedan ${n} puntos de barco`} sin tocar por encima de la recta.`;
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

// Frases ya escritas del modo equipos (el servidor tiene la misma lista, en el mismo orden).
export const FRASES = ['Esa sale muy cara', 'Prueba con pendiente negativa', 'Prueba con pendiente positiva',
  'Busquemos una recta empinada', 'Ahí ya disparamos', '¡Buena! Dispara esa', 'Usemos una carta', 'Guardemos energía'];
