# Batalla de Rectas

Batalla naval en el plano cartesiano: escondes tu flota en puntos enteros y disparas rectas.
Cada recta cuesta tanta energía como puntos enteros del tablero toque.

## Rangos

| Rango | Rectas | Ayuda | Cartas |
|---|---|---|---|
| 1. Grumete | x = a, y = b (tablero de −4 a 4) | se dibuja la recta | ninguna |
| 2. Marinero | y = mx + b con enteros | se dibuja la recta | ninguna |
| 3. Contramaestre | m y b fraccionarios (hasta sextos) | solo los puntos | ráfaga paralela |
| 4. Capitán | además, por dos puntos y escritura libre (2x + 3y = 6, y − 1 = 2(x − 3)) | solo el costo | ráfaga, sonar |
| 5. Almirante | todo lo anterior | ninguna; +2 de energía si predices el costo | ráfaga, sonar, torpedo de cruce; informe del espía |

Cada carta se gana hundiendo un barco rival. El sonar (3 de energía) cuenta los puntos de barco sin tocar
que quedan por encima de una recta. El torpedo de cruce (2 de energía) pega solo donde se cruzan dos
rectas inclinadas, si es un punto entero. Ninguno de los dos gasta el turno. En el rango 5, quien pierde
un barco recibe un informe del espía: dos ecuaciones que se cruzan en un barco del rival.

## Archivos

- `index.html`, `main.js`: la página del juego.
- `logic.js`: las reglas (rectas con fracciones exactas, energía, flota, submarino, ráfaga paralela).
- `ai.js`: la máquina rival, con tres niveles.
- `config.js`: los datos de tu proyecto de Supabase para el modo en línea. Vacío = solo contra la máquina.
- `supabase/esquema.sql`: tablas y funciones del modo en línea (1 contra 1 y por equipos).
- `pruebas/`: pruebas automáticas.

## Poner en marcha el modo en línea

El modo en línea no funciona dentro de claude.ai, porque esa página no puede conectarse a otros servidores.
Necesita estar en un sitio propio (por ejemplo GitHub Pages) y conectado a un proyecto de Supabase.

1. **Proyecto de Supabase.** Entra a supabase.com y crea un proyecto gratis. También sirve uno que ya
   tengas: el script solo crea tablas y funciones que empiezan con `br_` y no toca nada más.
2. **Base de datos.** En el proyecto abre **SQL Editor**, crea una consulta nueva, pega todo
   `supabase/esquema.sql` y pulsa **Run**. Cada vez que cambie `esquema.sql` hay que correrlo otra vez
   (borra las salas abiertas).
3. **Claves.** En **Project Settings > API Keys** copia la clave pública (la *publishable*, que empieza
   con `sb_publishable_`, o la *anon*). En **Project Settings > Data API** copia la **Project URL**.
   Pega las dos en `config.js`. La clave secreta (*secret* o *service_role*) nunca va en `config.js`.
4. **Sitio.** Sube `index.html`, `main.js`, `logic.js`, `ai.js` y `config.js` a un sitio estático.
   Con GitHub Pages: crea un repositorio público, sube esos archivos y en **Settings > Pages** escoge
   *Deploy from a branch*, rama `main`, carpeta `/ (root)`. A los pocos minutos GitHub te da la dirección.
   Abrir `index.html` con doble clic no funciona: tiene que abrirse desde una dirección web.
5. **Jugar.** Una persona escoge *Otra persona en línea*, pone su apodo, coloca su flota y pulsa
   *Crear una sala*. La otra escribe el código de 4 letras, pulsa *Buscar la sala*, coloca su flota y *Entrar*.

## Modo equipos (2 contra 2 y 3 contra 3)

- Quien crea la sala escoge el formato **2 contra 2** o **3 contra 3**. Los demás buscan la sala con el
  código y escogen el equipo 1 o el 2. La partida empieza cuando están todos.
- Cada equipo comparte una sola flota, una sola energía y las mismas cartas. La flota la coloca el primero
  que entra a cada equipo; los demás no necesitan colocarla.
- En cada turno de un equipo hay un **capitán**, y el puesto rota: primero el jugador 1, luego el 2, y así.
  Solo el capitán dispara, pasa o usa el sonar y el torpedo.
- Los demás escriben una recta y pulsan *Proponer esta recta*. Al capitán le aparecen las propuestas con
  el nombre de quien la mandó y un botón *Disparar esta*. También puede disparar la suya.
- Para hablar, cada equipo tiene ocho frases ya escritas (por ejemplo *Prueba con pendiente negativa*).
  Solo las ve tu equipo. No hay chat libre, para que sirva en el colegio sin moderar mensajes.
- Con reloj, el turno de equipo dura 60 segundos en vez de 40.

## Cómo se protegen las flotas

Las tablas tienen RLS activado y ninguna política, así que el navegador no puede leerlas. El navegador
solo llama a diez funciones (`br_info_sala`, `br_crear_sala`, `br_unirse`, `br_estado`, `br_disparar`,
`br_torpedo`, `br_sonar`, `br_pasar`, `br_proponer`, `br_frase`). El servidor revisa el turno, la energía y la recta, resuelve el disparo y devuelve tocado,
agua o eco. La flota rival solo se ve cuando un barco se hunde o cuando termina la partida.
Cada jugador entra con un apodo, sin correo ni cuenta. Las salas se borran solas después de un día.

## Pruebas

```
node --test pruebas/logica.test.mjs
PG_URL=postgres://usuario:clave@127.0.0.1/base node --test pruebas/servidor.test.mjs
node pruebas/simular.mjs
```

`servidor.test.mjs` necesita un Postgres con el esquema cargado, el paquete `pg` y un usuario que pueda
hacer `set role anon`. Juega partidas enteras en el servidor y con `logic.js` a la vez y revisa que
den exactamente lo mismo.
