// Pruebas de supabase/esquema.sql contra un Postgres local.
// Uso: PG_URL=postgres://usuario:clave@127.0.0.1/base PG_MODULE=/ruta/a/pg node --test pruebas/servidor.test.mjs
// El usuario necesita poder hacer "set role anon" (el rol que usa el navegador en Supabase) y, para la prueba
// del reloj, poder cambiar br_salas sin RLS (por ejemplo: grant all on br_salas to usuario; alter role usuario bypassrls).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../logic.js';
import { decidir } from '../ai.js';
const pg = (await import(process.env.PG_MODULE || 'pg')).default;
const db = new pg.Client({ connectionString: process.env.PG_URL });
await db.connect();
const rngSeed = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// llamada como la haría el navegador: con el rol anon
async function rpc(fn, args) {
  await db.query('set role anon');
  try {
    const nombres = Object.keys(args);
    const sql = `select ${fn}(${nombres.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`;
    const vals = Object.values(args).map(v => (v && typeof v === 'object') ? JSON.stringify(v) : v);
    return (await db.query(sql, vals)).rows[0].r;
  } finally { await db.query('reset role'); }
}
const limpia = f => f.map(b => ({ id: b.id, celdas: b.celdas }));

test('el navegador no puede leer las tablas ni las funciones internas', async () => {
  await db.query('set role anon');
  try {
    await assert.rejects(db.query('select * from br_jugadores'), /permission denied/);
    await assert.rejects(db.query("select br_cambiar_turno('ABCD')"), /permission denied/);
  } finally { await db.query('reset role'); }
});

test('el servidor rechaza flotas mal puestas', async () => {
  const f = G.colocarFlota(6, rngSeed(1));
  await assert.rejects(rpc('br_crear_sala', { p_apodo: 'Ana', p_rango: 2, p_reloj: false, p_flota: limpia(f).slice(0, 3) }), /4 barcos/);
  const mala = limpia(f); mala[3] = { id: 'lancha', celdas: [[6, 6], [7, 6]] };
  await assert.rejects(rpc('br_crear_sala', { p_apodo: 'Ana', p_rango: 2, p_reloj: false, p_flota: mala }), /se sale|tocarse/);
  const pegada = [
    { id: 'portaaviones', celdas: [[0, 0], [1, 0], [2, 0], [3, 0]] },
    { id: 'fragata', celdas: [[0, 1], [1, 1], [2, 1]] },
    { id: 'submarino', celdas: [[-5, -5], [-4, -5], [-3, -5]] },
    { id: 'lancha', celdas: [[5, 5], [5, 4]] }];
  await assert.rejects(rpc('br_crear_sala', { p_apodo: 'Ana', p_rango: 2, p_reloj: false, p_flota: pegada }), /tocarse/);
  const torcida = structuredClone(pegada); torcida[1].celdas = [[0, 3], [1, 3], [3, 3]];
  await assert.rejects(rpc('br_crear_sala', { p_apodo: 'Ana', p_rango: 2, p_reloj: false, p_flota: torcida }), /línea/);
  await assert.rejects(rpc('br_crear_sala', { p_apodo: '', p_rango: 2, p_reloj: false, p_flota: limpia(f) }), /apodo/);
});

test('turnos, energía, código equivocado y una sala llena', async () => {
  const a = await rpc('br_crear_sala', { p_apodo: 'Ana', p_rango: 2, p_reloj: false, p_flota: limpia(G.colocarFlota(6, rngSeed(2))) });
  assert.match(a.codigo, /^[A-Z]{4}$/);
  const info = await rpc('br_info_sala', { p_codigo: a.codigo.toLowerCase() });
  assert.equal(info.rango, 2); assert.equal(info.anfitrion, 'Ana'); assert.equal(info.estado, 'esperando');
  const b = await rpc('br_unirse', { p_codigo: a.codigo, p_apodo: 'Beto', p_flota: limpia(G.colocarFlota(6, rngSeed(3))) });
  await assert.rejects(rpc('br_unirse', { p_codigo: a.codigo, p_apodo: 'Caro', p_flota: limpia(G.colocarFlota(6, rngSeed(4))) }), /llena/);
  await assert.rejects(rpc('br_estado', { p_codigo: a.codigo, p_token: '00000000-0000-0000-0000-000000000000' }), /No encontré/);
  const ea = await rpc('br_estado', { p_codigo: a.codigo, p_token: a.token });
  assert.equal(ea.mi_turno, true); assert.equal(ea.yo.energia, 16); assert.equal(ea.rival.apodo, 'Beto');
  assert.deepEqual(ea.rival.barcos, []); // la flota rival no viaja al navegador
  assert.equal(JSON.stringify(ea).includes(b.token), false);
  await assert.rejects(rpc('br_disparar', { p_codigo: a.codigo, p_token: b.token, p_lineas: [G.vertical(0)] }), /No es tu turno/);
  await assert.rejects(rpc('br_disparar', { p_codigo: a.codigo, p_token: a.token, p_lineas: [G.conPendiente(G.fr(1, 2), G.fr(0))] }), /enteros/);
  await assert.rejects(rpc('br_disparar', { p_codigo: a.codigo, p_token: a.token, p_lineas: [G.vertical(0), G.vertical(1)] }), /ráfagas/);
  await rpc('br_disparar', { p_codigo: a.codigo, p_token: a.token, p_lineas: [G.horizontal(G.fr(0))] });
  await rpc('br_pasar', { p_codigo: a.codigo, p_token: b.token });
  const ea2 = await rpc('br_estado', { p_codigo: a.codigo, p_token: a.token });
  assert.equal(ea2.yo.energia, 11); // 16 − 13 + 8
  await assert.rejects(rpc('br_disparar', { p_codigo: a.codigo, p_token: a.token, p_lineas: [G.horizontal(G.fr(1))] }), /cuesta 13/);
});

test('el reloj pasa el turno a los 40 segundos', async () => {
  const a = await rpc('br_crear_sala', { p_apodo: 'Ana', p_rango: 1, p_reloj: true, p_flota: limpia(G.colocarFlota(4, rngSeed(5))) });
  const b = await rpc('br_unirse', { p_codigo: a.codigo, p_apodo: 'Beto', p_flota: limpia(G.colocarFlota(4, rngSeed(6))) });
  let e = await rpc('br_estado', { p_codigo: a.codigo, p_token: b.token });
  assert.equal(e.mi_turno, false); assert.ok(e.segundos >= 39);
  await db.query("update br_salas set turno_desde = now() - interval '60 seconds' where codigo = $1", [a.codigo]);
  e = await rpc('br_estado', { p_codigo: a.codigo, p_token: b.token });
  assert.equal(e.mi_turno, true);
  assert.equal(e.eventos.at(-1).tipo, 'tiempo');
});

// La misma partida, jugada a la vez en el servidor y con las reglas del navegador: deben coincidir.
for (const rango of [1, 2, 3, 4, 5]) test(`el servidor y logic.js dan lo mismo en una partida entera (rango ${rango})`, async () => {
  const r = rngSeed(100 + rango);
  const S = G.crearPartida({ rango, rng: r, reloj: false });
  S.nivelDe = { jugador: 'dificil', maquina: 'normal' };
  const N = S.N;
  const a = await rpc('br_crear_sala', { p_apodo: 'Ana', p_rango: rango, p_reloj: false, p_flota: limpia(S.lados.jugador.flota) });
  const b = await rpc('br_unirse', { p_codigo: a.codigo, p_apodo: 'Beto', p_flota: limpia(S.lados.maquina.flota) });
  const tok = { jugador: a.token, maquina: b.token };
  G.comenzar(S);
  let jugadas = 0, rafagas = 0, torpedos = 0, bonos = 0;
  while (S.fase === 'jugando' && jugadas < 300) {
    const lado = S.turno;
    const d = decidir(S, r, lado);
    const orden = ps => ps.map(p => `${p.x},${p.y}:${p.res}`).sort().join(' ');
    if (d.torpedo) {
      torpedos++;
      const loc = G.torpedo(S, ...d.torpedo);
      const srv = await rpc('br_torpedo', { p_codigo: a.codigo, p_token: tok[lado], p_lineas: d.torpedo });
      assert.equal(orden(srv.puntos), orden(loc.puntos));
      assert.deepEqual(srv.hundidos, loc.hundidos);
    } else if (d.pasar) { G.pasar(S); await rpc('br_pasar', { p_codigo: a.codigo, p_token: tok[lado] }); }
    else {
      if (d.lineas.length === 2) rafagas++;
      const loc = G.disparar(S, d.lineas, { prediccion: d.prediccion });
      const srv = await rpc('br_disparar', { p_codigo: a.codigo, p_token: tok[lado], p_lineas: d.lineas, p_prediccion: d.prediccion ?? null, p_texto: null });
      assert.equal(srv.bono, loc.bono);
      if (loc.bono) bonos++;
      assert.equal(srv.costo, loc.costo);
      assert.equal(orden(srv.puntos), orden(loc.puntos));
      assert.deepEqual(srv.hundidos, loc.hundidos);
      if (S.fase === 'jugando') G.terminarTurno(S);
    }
    jugadas++;
    const e = await rpc('br_estado', { p_codigo: a.codigo, p_token: a.token });
    assert.deepEqual(e.yo.marcas, S.lados.jugador.marcas);
    assert.deepEqual(e.rival.marcas, S.lados.maquina.marcas);
    assert.equal(e.yo.energia, S.lados.jugador.energia);
    assert.equal(e.rival.energia, S.lados.maquina.energia);
    assert.equal(e.yo.cartas, S.lados.jugador.cartas);
    assert.equal(e.rival.cartas, S.lados.maquina.cartas);
    assert.equal(e.estado, S.fase === 'fin' ? 'fin' : 'jugando');
    assert.equal(e.yo.informes.length, S.lados.jugador.informes.length);
    for (const inf of e.yo.informes) { // cada informe se cruza en un barco del rival
      const p = G.cruce(inf.lineas[0], inf.lineas[1], N);
      assert.ok(S.lados.maquina.flota.some(b => b.celdas.some(([x, y]) => x === p.x && y === p.y)));
    }
    if (e.estado === 'jugando') { assert.equal(e.mi_turno, S.turno === 'jugador'); assert.equal(e.ronda, S.ronda); }
    else assert.equal(e.ganador, S.ganador === 'jugador' ? 'yo' : 'rival');
  }
  assert.equal(S.fase, 'fin');
  const fin = await rpc('br_estado', { p_codigo: a.codigo, p_token: b.token });
  assert.equal(fin.rival.barcos.length, 4); // al terminar se revela la flota
  console.log(`  rango ${rango}: ${jugadas} jugadas, ${rafagas} ráfagas, ${torpedos} torpedos, ${bonos} bonos, ganó ${S.ganador}`);
});

test('sonar en el servidor y denominadores grandes desde el rango 4', async () => {
  const f1 = [
    { id: 'portaaviones', celdas: [[-3, 3], [-2, 3], [-1, 3], [0, 3]] },
    { id: 'fragata', celdas: [[2, 0], [3, 1], [4, 2]] },
    { id: 'submarino', celdas: [[-3, -1], [-2, -1], [-1, -1]] },
    { id: 'lancha', celdas: [[2, -3], [2, -4]] }];
  const a = await rpc('br_crear_sala', { p_apodo: 'Ana', p_rango: 4, p_reloj: false, p_flota: limpia(G.colocarFlota(6, rngSeed(8))) });
  const b = await rpc('br_unirse', { p_codigo: a.codigo, p_apodo: 'Beto', p_flota: f1 });
  await assert.rejects(rpc('br_sonar', { p_codigo: a.codigo, p_token: a.token, p_linea: G.horizontal(G.fr(0)) }), /cartas/);
  await db.query('update br_jugadores set cartas = 1 where codigo = $1 and lado = 1', [a.codigo]);
  await assert.rejects(rpc('br_sonar', { p_codigo: a.codigo, p_token: a.token, p_linea: G.vertical(0) }), /vertical/);
  const r = await rpc('br_sonar', { p_codigo: a.codigo, p_token: a.token, p_linea: G.horizontal(G.fr(0)) });
  assert.equal(r.cuenta, 6);
  const e = await rpc('br_estado', { p_codigo: a.codigo, p_token: a.token });
  assert.equal(e.mi_turno, true); assert.equal(e.yo.energia, 13); assert.equal(e.yo.cartas, 0);
  await assert.rejects(rpc('br_torpedo', { p_codigo: a.codigo, p_token: a.token, p_lineas: [G.conPendiente(G.fr(1), G.fr(1)), G.conPendiente(G.fr(-1), G.fr(-3))] }), /Almirante/);
  const l7 = G.leerEcuacion('7y = x + 14').linea;
  await rpc('br_disparar', { p_codigo: a.codigo, p_token: a.token, p_lineas: [l7], p_prediccion: null, p_texto: '7y = x + 14' });
  const e2 = await rpc('br_estado', { p_codigo: a.codigo, p_token: b.token });
  assert.equal(e2.eventos.at(-1).datos.texto, '7y = x + 14');
  const c = await rpc('br_crear_sala', { p_apodo: 'Caro', p_rango: 3, p_reloj: false, p_flota: limpia(G.colocarFlota(6, rngSeed(9))) });
  await rpc('br_unirse', { p_codigo: c.codigo, p_apodo: 'Dani', p_flota: f1 });
  await assert.rejects(rpc('br_disparar', { p_codigo: c.codigo, p_token: c.token, p_lineas: [l7], p_prediccion: null, p_texto: null }), /hasta 6/);
});

test('modo equipos 2 contra 2: flota compartida, capitán que rota, propuestas y frases del equipo', async () => {
  const a = await rpc('br_crear_sala', { p_apodo: 'Ana', p_rango: 2, p_reloj: false, p_flota: limpia(G.colocarFlota(6, rngSeed(21))), p_tam: 2 });
  let info = await rpc('br_info_sala', { p_codigo: a.codigo });
  assert.equal(info.tam, 2);
  assert.deepEqual(info.equipos.map(e => [e.lado, e.libres, e.tiene_flota]), [[1, 1, true], [2, 2, false]]);
  assert.equal(info.equipos[0].nombre, 'Equipo de Ana');
  await assert.rejects(rpc('br_unirse', { p_codigo: a.codigo, p_apodo: 'ana', p_flota: null, p_lado: 1 }), /apodo/);
  const b = await rpc('br_unirse', { p_codigo: a.codigo, p_apodo: 'Beto', p_flota: null, p_lado: 1 });
  assert.equal(b.lado, 1); assert.equal(b.puesto, 2);
  await assert.rejects(rpc('br_unirse', { p_codigo: a.codigo, p_apodo: 'Caro', p_flota: null, p_lado: 1 }), /completo/);
  await assert.rejects(rpc('br_unirse', { p_codigo: a.codigo, p_apodo: 'Caro', p_flota: null, p_lado: 2 }), /flota/);
  const c = await rpc('br_unirse', { p_codigo: a.codigo, p_apodo: 'Caro', p_flota: limpia(G.colocarFlota(6, rngSeed(22))), p_lado: 2 });
  let ea = await rpc('br_estado', { p_codigo: a.codigo, p_token: a.token });
  assert.equal(ea.estado, 'esperando');
  const d = await rpc('br_unirse', { p_codigo: a.codigo, p_apodo: 'Dani', p_flota: null, p_lado: null });
  assert.equal(d.lado, 2);
  await assert.rejects(rpc('br_unirse', { p_codigo: a.codigo, p_apodo: 'Eva', p_flota: null, p_lado: null }), /llena/);
  ea = await rpc('br_estado', { p_codigo: a.codigo, p_token: a.token });
  const eb = await rpc('br_estado', { p_codigo: a.codigo, p_token: b.token });
  assert.equal(ea.estado, 'jugando'); assert.equal(ea.soy_capitan, true); assert.equal(eb.soy_capitan, false); assert.equal(eb.mi_turno, true);
  assert.equal(ea.segundos_turno, 60);
  assert.deepEqual(ea.miembros, { 1: ['Ana', 'Beto'], 2: ['Caro', 'Dani'] });
  assert.equal(ea.rival.apodo, 'Equipo de Caro');
  assert.deepEqual(ea.yo.flota, eb.yo.flota); // la flota es del equipo
  // Beto no dispara: propone
  await assert.rejects(rpc('br_disparar', { p_codigo: a.codigo, p_token: b.token, p_lineas: [G.vertical(0)], p_prediccion: null, p_texto: null }), /capitán/);
  await assert.rejects(rpc('br_proponer', { p_codigo: a.codigo, p_token: c.token, p_lineas: [G.vertical(0)], p_texto: null }), /turno de tu equipo/);
  await rpc('br_proponer', { p_codigo: a.codigo, p_token: b.token, p_lineas: [G.conPendiente(G.fr(2), G.fr(-3))], p_texto: 'y = 2x - 3' });
  await rpc('br_frase', { p_codigo: a.codigo, p_token: b.token, p_frase: 5 });
  await assert.rejects(rpc('br_frase', { p_codigo: a.codigo, p_token: b.token, p_frase: 1 }), /Espera/);
  ea = await rpc('br_estado', { p_codigo: a.codigo, p_token: a.token });
  assert.equal(ea.propuestas.length, 1);
  assert.equal(ea.propuestas[0].apodo, 'Beto'); assert.equal(ea.propuestas[0].costo, 6); assert.equal(ea.propuestas[0].texto, 'y = 2x - 3');
  assert.equal(ea.eventos.at(-1).tipo, 'frase');
  let ec = await rpc('br_estado', { p_codigo: a.codigo, p_token: c.token });
  assert.equal(ec.propuestas.length, 0);
  assert.equal(ec.eventos.filter(e => e.tipo === 'frase').length, 0); // las frases son solo del equipo
  // Ana dispara la propuesta de Beto
  await rpc('br_disparar', { p_codigo: a.codigo, p_token: a.token, p_lineas: ea.propuestas[0].lineas, p_prediccion: null, p_texto: ea.propuestas[0].texto });
  ec = await rpc('br_estado', { p_codigo: a.codigo, p_token: c.token });
  assert.equal(ec.mi_turno, true); assert.equal(ec.soy_capitan, true);
  assert.equal(ec.eventos.at(-1).datos.por, 'Ana');
  await rpc('br_pasar', { p_codigo: a.codigo, p_token: c.token });
  // segundo turno del equipo 1: el capitán ahora es Beto
  ea = await rpc('br_estado', { p_codigo: a.codigo, p_token: a.token });
  assert.equal(ea.capitan, 2); assert.equal(ea.soy_capitan, false); assert.equal(ea.propuestas.length, 0);
  await assert.rejects(rpc('br_pasar', { p_codigo: a.codigo, p_token: a.token }), /capitán/);
  await rpc('br_pasar', { p_codigo: a.codigo, p_token: b.token });
  const ed = await rpc('br_estado', { p_codigo: a.codigo, p_token: d.token });
  assert.equal(ed.soy_capitan, true); // segundo turno del equipo 2: Dani
});

test('modo aula: clase de 4 flotas, capitán que rota, pausa, saltar capitán, fin por tiempo y reporte', async () => {
  const P = await rpc('br_aula_crear', { p_rango: 2, p_flotas: 4, p_minutos: 12, p_reloj: true });
  assert.match(P.codigo, /^[A-Z]{4}$/);
  const info = await rpc('br_info_sala', { p_codigo: P.codigo.toLowerCase() });
  assert.equal(info.aula, true); assert.equal(info.flotas, 4); assert.equal(info.alumnos, 0);
  const nombres = ['Ana', 'Beto', 'Caro', 'Dani', 'Eva', 'Fito', 'Gabi', 'Hugo', 'Iris'];
  const al = {};
  for (const n of nombres) al[n] = await rpc('br_aula_unirse', { p_codigo: P.codigo, p_apodo: n });
  assert.deepEqual(nombres.map(n => al[n].flota), [1, 2, 3, 4, 1, 2, 3, 4, 1]); // se reparten parejo
  await assert.rejects(rpc('br_aula_unirse', { p_codigo: P.codigo, p_apodo: 'ana' }), /apodo/);
  await assert.rejects(rpc('br_unirse', { p_codigo: al.Ana.codigo, p_apodo: 'Zoe', p_flota: null, p_lado: null }), /No hay ninguna sala/);
  await assert.rejects(rpc('br_aula_estado', { p_codigo: P.codigo, p_token: al.Ana.token }), /No encontré esa clase/);
  let ea = await rpc('br_estado', { p_codigo: al.Ana.codigo, p_token: al.Ana.token });
  assert.equal(ea.estado, 'esperando'); assert.equal(ea.aula.flota, 1); assert.equal(ea.aula.flota_rival, 2);
  // el profesor empieza con flotas al azar
  const flotas = [31, 32, 33, 34].map(k => limpia(G.colocarFlota(6, rngSeed(k))));
  await assert.rejects(rpc('br_aula_empezar', { p_codigo: P.codigo, p_token: P.token, p_flotas: flotas.slice(0, 3) }), /Faltan/);
  await rpc('br_aula_empezar', { p_codigo: P.codigo, p_token: P.token, p_flotas: flotas });
  let E = await rpc('br_aula_estado', { p_codigo: P.codigo, p_token: P.token });
  assert.equal(E.estado, 'jugando'); assert.equal(E.partidas.length, 2); assert.ok(E.restante > 700);
  assert.equal(E.partidas[0].capitan, 'Ana'); assert.equal(E.partidas[1].capitan, 'Caro');
  assert.deepEqual(E.partidas[0].lados[0].barcos, []); // el proyector no muestra barcos sin hundir
  assert.equal(E.partidas[0].lados[1].nombre, 'Flota 2');
  // Iris (flota 1) propone; una mal escrita va al reporte
  ea = await rpc('br_estado', { p_codigo: al.Ana.codigo, p_token: al.Ana.token });
  assert.equal(ea.soy_capitan, true); assert.equal(ea.segundos_turno, 60);
  await rpc('br_intento', { p_codigo: al.Iris.codigo, p_token: al.Iris.token, p_texto: 'y = 2x +', p_forma: 'libre', p_error: 'Falta un número.' });
  await rpc('br_proponer', { p_codigo: al.Iris.codigo, p_token: al.Iris.token, p_lineas: [G.conPendiente(G.fr(1), G.fr(0))], p_texto: null, p_forma: 'mx' });
  E = await rpc('br_aula_estado', { p_codigo: P.codigo, p_token: P.token });
  assert.equal(E.partidas[0].propuestas[0].apodo, 'Iris');
  await rpc('br_aula_destacar', { p_codigo: P.codigo, p_token: P.token, p_par: 0, p_puesto: E.partidas[0].propuestas[0].puesto });
  E = await rpc('br_aula_estado', { p_codigo: P.codigo, p_token: P.token });
  assert.equal(E.destacada.apodo, 'Iris'); assert.equal(E.destacada.flota, 1);
  // pausa: nadie dispara
  await rpc('br_aula_pausa', { p_codigo: P.codigo, p_token: P.token, p_pausar: true });
  await assert.rejects(rpc('br_disparar', { p_codigo: al.Ana.codigo, p_token: al.Ana.token, p_lineas: [G.vertical(0)], p_prediccion: null, p_texto: null, p_forma: 'x', p_de: null }), /pausó/);
  ea = await rpc('br_estado', { p_codigo: al.Ana.codigo, p_token: al.Ana.token });
  assert.equal(ea.estado, 'pausa'); assert.equal(ea.aula.estado, 'pausa');
  await rpc('br_aula_pausa', { p_codigo: P.codigo, p_token: P.token, p_pausar: false });
  // Ana dispara la propuesta de Iris
  await rpc('br_disparar', { p_codigo: al.Ana.codigo, p_token: al.Ana.token, p_lineas: E.partidas[0].propuestas[0].lineas, p_prediccion: null, p_texto: null, p_forma: 'mx', p_de: al.Iris.puesto });
  // flota 2: el capitán es Beto; el profesor lo salta y queda Fito
  let eb = await rpc('br_estado', { p_codigo: al.Beto.codigo, p_token: al.Beto.token });
  assert.equal(eb.soy_capitan, true);
  await rpc('br_aula_saltar', { p_codigo: P.codigo, p_token: P.token, p_par: 0 });
  eb = await rpc('br_estado', { p_codigo: al.Beto.codigo, p_token: al.Beto.token });
  assert.equal(eb.soy_capitan, false);
  const ef = await rpc('br_estado', { p_codigo: al.Fito.codigo, p_token: al.Fito.token });
  assert.equal(ef.soy_capitan, true);
  await rpc('br_pasar', { p_codigo: al.Fito.codigo, p_token: al.Fito.token });
  // segundo turno de la flota 1: capitán Eva (puesto 2), luego Iris, luego otra vez Ana
  ea = await rpc('br_estado', { p_codigo: al.Eva.codigo, p_token: al.Eva.token });
  assert.equal(ea.soy_capitan, true);
  // alguien que llega tarde entra a la flota con menos gente
  const tarde = await rpc('br_aula_unirse', { p_codigo: P.codigo, p_apodo: 'Juli' });
  assert.equal(tarde.flota, 2);
  // se acaba el tiempo: gana quien tocó más; la otra partida empata
  await db.query("update br_aulas set fin_en = now() - interval '1 second' where codigo = $1", [P.codigo]);
  E = await rpc('br_aula_estado', { p_codigo: P.codigo, p_token: P.token });
  assert.equal(E.estado, 'fin');
  const t1 = E.partidas[0].lados[0].tocados, t2 = E.partidas[0].lados[1].tocados;
  assert.equal(E.partidas[0].ganador, t1 > t2 ? 1 : t2 > t1 ? 2 : 0);
  assert.equal(E.partidas[1].ganador, 0);
  assert.ok(E.partidas[0].lados[0].barcos.length === 4); // al final se ven las flotas
  const ec = await rpc('br_estado', { p_codigo: al.Caro.codigo, p_token: al.Caro.token });
  assert.equal(ec.ganador, 'empate');
  await assert.rejects(rpc('br_aula_unirse', { p_codigo: P.codigo, p_apodo: 'Kiko' }), /terminó/);
  // reporte
  const R = await rpc('br_aula_reporte', { p_codigo: P.codigo, p_token: P.token });
  assert.equal(R.alumnos.length, 10);
  const deIris = R.registro.filter(r => r.apodo === 'Iris');
  assert.deepEqual(deIris.map(r => [r.tipo, r.valida, r.forma]), [['intento', false, 'libre'], ['propuesta', true, 'mx']]);
  assert.equal(deIris[0].error, 'Falta un número.');
  assert.equal(deIris[1].texto, 'y = x');
  const disp = R.registro.find(r => r.tipo === 'disparo');
  assert.equal(disp.apodo, 'Ana'); assert.equal(disp.de, 'Iris'); assert.equal(typeof disp.tocados, 'number');
  assert.ok(Object.keys(R.registro[0]).every(k => ['apodo', 'flota', 'tipo', 'forma', 'texto', 'valida', 'error', 'de', 'tocados', 'creado'].includes(k)));
  // borrar la clase borra todo
  await rpc('br_aula_borrar', { p_codigo: P.codigo, p_token: P.token });
  await assert.rejects(rpc('br_info_sala', { p_codigo: P.codigo }), /No hay ninguna sala/);
  assert.equal((await db.query('select count(*)::int n from br_registro where aula = $1', [P.codigo])).rows[0].n, 0);
  assert.equal((await db.query('select count(*)::int n from br_salas where aula = $1', [P.codigo])).rows[0].n, 0);
});

test.after(() => db.end());
