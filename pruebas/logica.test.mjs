import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../logic.js';
import { decidir, candidatas } from '../ai.js';

const { fr, vertical, horizontal, conPendiente, puntosDe, fmtRecta, validar } = G;
const rngSeed = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const pts = l => puntosDe(l, 6).map(([x, y]) => `${x},${y}`).join(' ');

test('la tabla de costos del documento de diseño', () => {
  assert.equal(G.costo(horizontal(fr(0)), 6), 13);
  assert.equal(pts(conPendiente(fr(2), fr(-3))), '-1,-5 0,-3 1,-1 2,1 3,3 4,5');
  assert.equal(pts(conPendiente(fr(1, 3), fr(1))), '-6,-1 -3,0 0,1 3,2 6,3');
  assert.equal(pts(conPendiente(fr(3), fr(1))), '-2,-5 -1,-2 0,1 1,4');
  assert.equal(pts(conPendiente(fr(1, 5), fr(7, 5))), '-2,1 3,2');
  assert.equal(G.costo(vertical(7), 6), 0);
  assert.equal(G.costo(vertical(-4), 4), 9);
});

test('cómo se escriben las rectas', () => {
  assert.equal(fmtRecta(conPendiente(fr(2), fr(-3))), 'y = 2x − 3');
  assert.equal(fmtRecta(conPendiente(fr(-2, 3), fr(2))), 'y = −(2/3)x + 2');
  assert.equal(fmtRecta(conPendiente(fr(-1), fr(0))), 'y = −x');
  assert.equal(fmtRecta(conPendiente(fr(1, 5), fr(7, 5))), 'y = (1/5)x + 7/5');
  assert.equal(fmtRecta(vertical(-2)), 'x = −2');
  assert.equal(fmtRecta(horizontal(fr(0))), 'y = 0');
});

test('qué rectas se pueden disparar en cada rango', () => {
  assert.equal(validar(vertical(3), 1), null);
  assert.equal(validar(horizontal(fr(-4)), 1), null);
  assert.match(validar(conPendiente(fr(1), fr(0)), 1), /solo se disparan/);
  assert.match(validar(horizontal(fr(5)), 1), /no toca ningún punto/);
  assert.equal(validar(conPendiente(fr(2), fr(-3)), 2), null);
  assert.match(validar(conPendiente(fr(1, 2), fr(0)), 2), /enteros/);
  assert.equal(validar(conPendiente(fr(1, 5), fr(7, 5)), 3), null);
  assert.match(validar(conPendiente(fr(1, 7), fr(0)), 3), /denominadores/);
  assert.match(validar(conPendiente(fr(1, 2), fr(1, 4)), 3), /no toca/); // (2x+1)/4 nunca es entero
});

test('la flota suma 12 puntos, cabe en el tablero y sus barcos no se tocan', () => {
  for (const N of [4, 6]) for (let s = 1; s <= 300; s++) {
    const f = G.colocarFlota(N, rngSeed(s));
    const cel = f.flatMap(b => b.celdas);
    assert.equal(cel.length, 12);
    assert.ok(cel.every(([x, y]) => Math.abs(x) <= N && Math.abs(y) <= N));
    for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length; j++)
      for (const [a, b] of f[i].celdas) for (const [c, d] of f[j].celdas)
        assert.ok(Math.max(Math.abs(a - c), Math.abs(b - d)) >= 2, 'barcos tocándose');
    for (const b of f) { // cada barco es un trozo de recta: horizontal, vertical o diagonal
      const [[x0, y0], [x1, y1]] = b.celdas;
      const dx = x1 - x0, dy = y1 - y0;
      b.celdas.forEach(([x, y], i) => { assert.equal(x, x0 + i * dx); assert.equal(y, y0 + i * dy); });
    }
  }
});

function partidaFija(rango) {
  const S = G.crearPartida({ rango, rng: rngSeed(7) });
  // flota de la máquina a mano, para probar
  S.lados.maquina.flota = [
    { id: 'portaaviones', celdas: [[-3, 3], [-2, 3], [-1, 3], [0, 3]] },
    { id: 'fragata', celdas: [[2, 0], [3, 1], [4, 2]] },
    { id: 'submarino', celdas: [[-3, -1], [-2, -1], [-1, -1]] },
    { id: 'lancha', celdas: [[2, -3], [2, -4]] },
  ].map(b => ({ ...b, golpes: b.celdas.map(() => false), hundido: false }));
  G.comenzar(S);
  return S;
}

test('energía: empieza con 16, gana 8 por turno y no pasa de 16', () => {
  const S = partidaFija(2);
  assert.equal(S.lados.jugador.energia, 16);
  G.disparar(S, [horizontal(fr(5))]); // 13 puntos
  assert.equal(S.lados.jugador.energia, 3);
  assert.throws(() => G.disparar(S, [horizontal(fr(5))]), /cuesta 13/);
  G.terminarTurno(S); G.pasar(S);
  assert.equal(S.lados.jugador.energia, 11);
  G.pasar(S); G.pasar(S); G.pasar(S);
  assert.equal(S.lados.jugador.energia, 16);
});

test('el submarino: eco con rectas horizontales o verticales, daño con inclinadas (rango 2)', () => {
  const S = partidaFija(2);
  const r = G.disparar(S, [horizontal(fr(-1))]);
  assert.equal(r.puntos.filter(p => p.res === 'eco').length, 3);
  assert.equal(S.lados.maquina.marcas['-2,-1'], 'eco');
  assert.ok(S.lados.maquina.flota[2].golpes.every(g => !g));
  G.terminarTurno(S); G.pasar(S);
  S.lados.jugador.energia = 16;
  const r2 = G.disparar(S, [conPendiente(fr(1), fr(1))]); // y = x + 1 pasa por (-2,-1)
  assert.deepEqual(r2.puntos.filter(p => p.res === 'tocado').map(p => [p.x, p.y]), [[-2, -1]]);
});

test('en el rango 1 el submarino sí se daña con rectas horizontales', () => {
  const S = partidaFija(1);
  const r = G.disparar(S, [horizontal(fr(-1))]);
  assert.equal(r.puntos.filter(p => p.res === 'tocado').length, 3);
  assert.deepEqual(r.hundidos, ['submarino']);
  assert.equal(S.lados.jugador.cartas, 0); // sin cartas antes del rango 3
});

const tiro = (S, lineas) => { S.lados.jugador.energia = 16; const r = G.disparar(S, lineas); if (S.fase === 'jugando') { G.terminarTurno(S); G.pasar(S); } return r; };

test('hundir en rango 3 da una ráfaga paralela, que cobra solo la recta más cara', () => {
  const S = partidaFija(3);
  tiro(S, [vertical(2)]); // pega en la lancha y en la fragata
  assert.ok(S.lados.maquina.flota[3].hundido);
  assert.equal(S.lados.jugador.cartas, 1);
  S.lados.jugador.energia = 16;
  const a = conPendiente(fr(1), fr(-2)), b = conPendiente(fr(1), fr(2)); // paralelas
  const c = Math.max(G.costo(a, 6), G.costo(b, 6));
  const r3 = G.disparar(S, [a, b]);
  assert.equal(r3.costo, c);
  assert.equal(S.lados.jugador.energia, 16 - c);
  assert.ok(S.lados.maquina.flota[1].hundido); // y = x − 2 hundió la fragata: gasta una carta y gana otra
  assert.equal(S.lados.jugador.cartas, 1);
  assert.match(G.validarRafaga(a, conPendiente(fr(2), fr(0)), 3), /misma pendiente/);
  assert.match(G.validarRafaga(a, a, 3), /distintas/);
});

test('se gana al hundir los 12 puntos', () => {
  const S = partidaFija(2);
  tiro(S, [horizontal(fr(3))]);
  tiro(S, [conPendiente(fr(1), fr(-2))]);
  tiro(S, [vertical(2)]);
  tiro(S, [conPendiente(fr(1), fr(1))]);   // (-2,-1)
  tiro(S, [conPendiente(fr(1), fr(2))]);   // (-3,-1)
  assert.equal(S.fase, 'jugando');
  tiro(S, [conPendiente(fr(-1), fr(-2))]); // (-1,-1)
  assert.equal(S.fase, 'fin');
  assert.equal(S.ganador, 'jugador');
});

test('la máquina no mira tu flota: cambiarla sin cambiar lo que sabe no cambia su disparo', () => {
  for (const rango of [1, 2, 3, 4, 5]) for (const nivel of ['facil', 'normal', 'dificil']) {
    const S = G.crearPartida({ rango, nivel, rng: rngSeed(11) });
    G.comenzar(S); G.pasar(S);
    const d1 = decidir(S, rngSeed(5));
    S.lados.jugador.flota = G.colocarFlota(S.N, rngSeed(99));
    const d2 = decidir(S, rngSeed(5));
    assert.deepEqual(d1, d2);
  }
});

test('la máquina solo dispara rectas válidas que puede pagar', () => {
  for (const rango of [1, 2, 3, 4, 5]) for (const nivel of ['facil', 'normal', 'dificil']) {
    const S = G.crearPartida({ rango, nivel, rng: rngSeed(rango * 31) });
    G.comenzar(S); G.pasar(S);
    const r = rngSeed(3);
    for (let t = 0; t < 40 && S.fase === 'jugando'; t++) {
      let d = decidir(S, r);
      while (d.torpedo) { G.torpedo(S, ...d.torpedo); if (S.fase !== 'jugando') break; d = decidir(S, r); }
      if (S.fase !== 'jugando') break;
      if (d.pasar) G.pasar(S);
      else {
        const err = d.lineas.length === 2 ? G.validarRafaga(...d.lineas, rango) : G.validar(d.lineas[0], rango);
        assert.equal(err, null);
        assert.ok(G.costoDisparo(d.lineas, S.N) <= S.lados.maquina.energia);
        G.disparar(S, d.lineas, { prediccion: d.prediccion }); if (S.fase !== 'jugando') break; G.terminarTurno(S);
      }
      if (S.fase === 'jugando') G.pasar(S);
    }
  }
});

test('las rectas candidatas de la máquina respetan el rango', () => {
  assert.ok(candidatas(1).lista.every(c => !c.inclinada));
  assert.ok(candidatas(2).lista.every(c => c.linea.v || (c.linea.m.d === 1 && c.linea.b.d === 1)));
  assert.ok(candidatas(3).lista.some(c => !c.linea.v && c.linea.m.d === 5));
});

test('colocar barcos a mano', () => {
  const f = [{ id: 'lancha', celdas: [[0, 0], [1, 0]] }];
  assert.deepEqual(G.celdasBarco(-1, 2, 3, 3), [[-1, 2], [0, 1], [1, 0]]);
  assert.match(G.validarColocacion(f, 'fragata', G.celdasBarco(5, 0, 3, 0), 6), /se sale/);
  assert.match(G.validarColocacion(f, 'fragata', G.celdasBarco(2, 1, 3, 1), 6), /toca la lancha/);
  assert.equal(G.validarColocacion(f, 'fragata', G.celdasBarco(3, 0, 3, 1), 6), null);
  assert.equal(G.validarColocacion(f, 'lancha', G.celdasBarco(0, 1, 2, 0), 6), null); // moverse a sí misma no choca
  assert.equal(G.flotaCompleta(f, 6), false);
  assert.equal(G.flotaCompleta(G.colocarFlota(6), 6), true);
});

test('escritura libre: forma general, punto-pendiente y fracciones', () => {
  const l = t => { const r = G.leerEcuacion(t); return r.error ? 'ERROR' : fmtRecta(r.linea); };
  assert.equal(l('2x + 3y = 6'), 'y = −(2/3)x + 2');
  assert.equal(l('y - 1 = 2(x - 3)'), 'y = 2x − 5');
  assert.equal(l('y − 2 = −(1/2)(x + 4)'), 'y = −(1/2)x');
  assert.equal(l('x/3 - y = -1'), 'y = (1/3)x + 1');
  assert.equal(l('4 = x'), 'x = 4');
  assert.match(G.leerEcuacion('2x = 3').error, /no pasa por ningún punto entero/);
  assert.match(G.leerEcuacion('xy = 2').error, /lineal/);
  assert.match(G.leerEcuacion('y = 2x +').error, /incompleta/);
  assert.match(G.leerEcuacion('y = 0.5x').error, /decimales/);
  assert.equal(fmtRecta(G.rectaPorDosPuntos(-2, 1, 3, 2).linea), 'y = (1/5)x + 7/5');
  assert.equal(fmtRecta(G.rectaPorDosPuntos(2, -1, 2, 5).linea), 'x = 2');
  assert.match(G.rectaPorDosPuntos(1, 1, 1, 1).error, /mismo/);
  // desde el rango 4 los denominadores pueden pasar de 6
  const r = G.leerEcuacion('7y = x + 14').linea; // y = x/7 + 2
  assert.match(validar(r, 3), /denominadores/);
  assert.equal(validar(r, 4), null);
  assert.equal(G.fmtGeneral(conPendiente(fr(-2, 3), fr(2))), '2x + 3y = 6');
});

test('sonar: cuenta los puntos de barco sin tocar por encima de la recta, sin gastar el turno', () => {
  const S = partidaFija(4);
  S.lados.jugador.cartas = 1;
  const r = G.sonar(S, horizontal(fr(0))); // por encima de y = 0: portaaviones (4) y fragata (3,1) y (4,2)
  assert.equal(r.cuenta, 6);
  assert.equal(S.lados.jugador.energia, 13);
  assert.equal(S.lados.jugador.cartas, 0);
  assert.equal(S.turno, 'jugador');
  assert.throws(() => G.sonar(S, horizontal(fr(0))), /cartas/);
  S.lados.jugador.cartas = 1;
  assert.throws(() => G.sonar(S, vertical(1)), /vertical/);
  const S3 = partidaFija(3); S3.lados.jugador.cartas = 1;
  assert.throws(() => G.sonar(S3, horizontal(fr(0))), /Capitán/);
});

test('torpedo de cruce: pega solo en el cruce, si es un punto entero', () => {
  const S = partidaFija(5);
  S.lados.jugador.cartas = 2;
  assert.throws(() => G.torpedo(S, conPendiente(fr(1), fr(0)), conPendiente(fr(-1), fr(1))), /no es un punto entero/);
  assert.throws(() => G.torpedo(S, conPendiente(fr(1), fr(0)), conPendiente(fr(1), fr(1))), /paralelas/);
  assert.throws(() => G.torpedo(S, horizontal(fr(3)), conPendiente(fr(1), fr(1))), /inclinadas/);
  const r = G.torpedo(S, conPendiente(fr(1), fr(-1)), conPendiente(fr(-1), fr(3))); // se cruzan en (2, 1)? 2−1 = 1 y −2+3 = 1
  assert.deepEqual(r.puntos.map(p => [p.x, p.y, p.res]), [[2, 1, 'agua']]);
  const r2 = G.torpedo(S, conPendiente(fr(1), fr(1)), conPendiente(fr(-1), fr(-3))); // (−2, −1): el submarino
  assert.deepEqual(r2.puntos.map(p => [p.x, p.y, p.res]), [[-2, -1, 'tocado']]); // el torpedo va en rectas inclinadas
  assert.equal(S.lados.jugador.cartas, 0);
  assert.equal(S.lados.jugador.energia, 12);
  assert.equal(S.turno, 'jugador');
});

test('rango 5: informe del espía al perder un barco y bono por predecir el costo', () => {
  const S = partidaFija(5);
  const c = G.costo(vertical(2), 6);
  const r = G.disparar(S, [vertical(2)], { prediccion: c }); // hunde la lancha
  assert.equal(r.bono, 2);
  assert.equal(S.lados.jugador.energia, 16 - c + 2);
  assert.equal(S.lados.maquina.informes.length, 1); // la máquina perdió la lancha
  const inf = S.lados.maquina.informes[0];
  const p = G.cruce(inf.lineas[0], inf.lineas[1], 6);
  assert.ok(S.lados.jugador.flota.some(b => b.celdas.some(([x, y]) => x === p.x && y === p.y)), 'el cruce es un barco del jugador');
  const S4 = partidaFija(4);
  assert.equal(G.disparar(S4, [vertical(2)], { prediccion: c }).bono, 0); // el bono es solo del rango 5
  assert.equal(S4.lados.maquina.informes.length, 0);
});
