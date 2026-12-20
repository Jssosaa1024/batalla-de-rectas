// Partidas máquina contra máquina: cuántas rondas duran y si el nivel difícil le gana al fácil.
import * as G from '../logic.js';
import { decidir } from '../ai.js';
const rngSeed = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

function jugar(rango, nj, nm, seed) {
  const r = rngSeed(seed);
  const S = G.crearPartida({ rango, rng: r });
  S.nivelDe = { jugador: nj, maquina: nm };
  G.comenzar(S);
  let ms = 0, n = 0, torpedos = 0;
  while (S.fase === 'jugando' && S.ronda < 200) {
    const t0 = performance.now();
    const d = decidir(S, r, S.turno);
    ms += performance.now() - t0; n++;
    if (d.torpedo) { G.torpedo(S, ...d.torpedo); torpedos++; continue; }
    if (d.pasar) G.pasar(S); else { G.disparar(S, d.lineas, { prediccion: d.prediccion }); if (S.fase === 'jugando') G.terminarTurno(S); }
  }
  return { ronda: S.ronda, ganador: S.ganador, ms: ms / n, torpedos, informes: S.lados.jugador.informes.length + S.lados.maquina.informes.length };
}
const niveles = ['facil', 'normal', 'dificil'];
const RANGOS_SIM = (process.argv[2] || '1,2,3,4,5').split(',').map(Number);
for (const rango of RANGOS_SIM) {
  for (const nv of niveles) {
    const res = Array.from({ length: 40 }, (_, i) => jugar(rango, nv, nv, 1000 + i));
    const rondas = res.map(x => x.ronda).sort((a, b) => a - b);
    console.log(`rango ${rango} ${nv} vs ${nv}: rondas mediana ${rondas[20]} (min ${rondas[0]}, max ${rondas[39]}), ms/decisión ${(res.reduce((s, x) => s + x.ms, 0) / 40).toFixed(1)}, torpedos ${res.reduce((s, x) => s + x.torpedos, 0)}, informes ${res.reduce((s, x) => s + x.informes, 0)}`);
  }
  for (const [a, b] of [['facil', 'normal'], ['normal', 'dificil'], ['facil', 'dificil']]) {
    let ganaB = 0;
    for (let i = 0; i < 60; i++) {
      const sw = i % 2; // alternar quién empieza
      const g = jugar(rango, sw ? b : a, sw ? a : b, 5000 + i);
      if ((g.ganador === 'jugador') === !!sw) ganaB++;
    }
    console.log(`  rango ${rango}: ${b} le gana a ${a} ${ganaB}/60`);
  }
}
