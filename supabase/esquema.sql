-- Batalla de Rectas: juego en línea (1 contra 1, equipos y modo aula).
-- Pega todo este archivo en el SQL Editor de tu proyecto de Supabase y pulsa Run.
-- Se puede correr otra vez sin problema: borra y vuelve a crear las tablas y funciones del juego
-- (las partidas en curso se pierden).
--
-- Cómo protege las flotas: las tablas tienen RLS activado y ninguna política, así que desde el
-- navegador nadie puede leerlas. El navegador solo llama a las funciones br_* de abajo, que corren
-- en el servidor, revisan turno y energía, y devuelven tocado, agua o eco. La flota rival solo se
-- revela cuando un barco se hunde o cuando termina la partida.
--
-- Datos de estudiantes (modo aula): solo se guarda el apodo que cada uno escribe y lo que juega.
-- No hay correo, nombre completo ni cuenta. Las clases y salas se borran solas después de un día,
-- y el profesor puede borrar su clase en cuanto descarga el reporte.

drop table if exists br_registro, br_propuestas, br_miembros, br_eventos, br_jugadores, br_salas, br_aulas cascade;
drop function if exists br_disparar(text, uuid, jsonb, int, text, text, int);
drop function if exists br_proponer(text, uuid, jsonb, text);
drop function if exists br_proponer(text, uuid, jsonb, text, text);
drop function if exists br_disparar(text, uuid, jsonb);
drop function if exists br_disparar(text, uuid, jsonb, int, text);
drop function if exists br_crear_sala(text, int, boolean, jsonb);
drop function if exists br_unirse(text, text, jsonb);
drop function if exists br_resolver(text, int, jsonb, int, text, jsonb, int, int, text);
drop function if exists br_yo(text, uuid);

-- Una clase del modo aula: el profesor la maneja con su token; tiene 1 o 2 salas (2 o 4 flotas).
create table br_aulas (
  codigo      text primary key,
  token_profe uuid not null default gen_random_uuid() unique,
  rango       int  not null check (rango between 1 and 5),
  flotas      int  not null check (flotas in (2, 4)),
  minutos     int  not null default 12 check (minutos between 3 and 60),
  estado      text not null default 'esperando' check (estado in ('esperando','jugando','pausa','fin')),
  fin_en      timestamptz,             -- cuándo se acaba el tiempo de la clase
  pausa_desde timestamptz,
  destacada   jsonb,                   -- propuesta que el profesor muestra en grande
  version     int not null default 0,
  creada      timestamptz not null default now()
);

create table br_salas (
  codigo      text primary key,
  rango       int  not null check (rango between 1 and 5),
  reloj       boolean not null default true,
  estado      text not null default 'esperando' check (estado in ('esperando','jugando','pausa','fin')),
  turno       int check (turno in (1,2)),
  turno_desde timestamptz,
  ronda       int not null default 0,
  ganador     int,                 -- 1 o 2; 0 es empate (modo aula, cuando se acaba el tiempo)
  version     int not null default 0,
  tam         int not null default 1 check (tam between 1 and 40),  -- jugadores por equipo: 1 es el 1 contra 1; 40 en el modo aula
  aula        text references br_aulas on delete cascade,             -- si la sala es parte de una clase
  par         int not null default 0,                                  -- en la clase: 0 juegan las flotas 1 y 2, 1 juegan la 3 y la 4
  creada      timestamptz not null default now()
);

-- Un renglón por lado (jugador en el 1 contra 1, equipo en el modo equipos): flota, energía y cartas compartidas.
create table br_jugadores (
  codigo   text not null references br_salas on delete cascade,
  lado     int  not null check (lado in (1,2)),
  apodo    text not null,                -- el apodo del jugador, o "Equipo de <apodo>"
  turnos   int not null default 0,       -- turnos que ha tenido este lado: decide quién es el capitán
  flota    jsonb not null,               -- [{id, celdas:[[x,y],...], golpes:[bool,...], hundido}]
  marcas   jsonb not null default '{}',  -- lo que el rival ya sabe de esta flota: {"x,y": "agua"|"tocado"|"eco"|"hundido"}
  energia  int not null default 8,
  cartas   int not null default 0,
  disparos int not null default 0,
  gasto    int not null default 0,
  tocados  int not null default 0,
  ultimo   jsonb,
  informes jsonb not null default '[]',  -- informes del espía (rango 5): pares de rectas que se cruzan en un barco del rival
  salto    int not null default 0,       -- capitanes saltados por el profesor
  primary key (codigo, lado)
);

-- Las personas de cada lado. En el 1 contra 1 hay una por lado.
create table br_miembros (
  codigo  text not null references br_salas on delete cascade,
  lado    int  not null check (lado in (1,2)),
  puesto  int  not null check (puesto between 1 and 40),
  token   uuid not null default gen_random_uuid() unique,
  apodo   text not null,
  primary key (codigo, lado, puesto)
);

-- Rectas que los miembros de un equipo le proponen al capitán del turno.
create table br_propuestas (
  codigo  text not null references br_salas on delete cascade,
  lado    int  not null,
  turno   int  not null,
  puesto  int  not null,
  lineas  jsonb not null,
  texto   text,
  forma   text,
  creado  timestamptz not null default now(),
  primary key (codigo, lado, turno, puesto)
);

-- Modo aula: lo que escribe cada estudiante, para el reporte del profesor. Solo el apodo, nada más.
create table br_registro (
  id      bigserial primary key,
  aula    text not null references br_aulas on delete cascade,
  apodo   text not null,
  flota   int  not null,
  tipo    text not null,     -- propuesta | intento (mal escrita) | disparo | torpedo | sonar
  forma   text,              -- x | y | mx | dos | libre | torpedo | sonar
  texto   text,
  valida  boolean not null,
  error   text,
  de      text,              -- en un disparo: quién escribió la recta (si el capitán disparó una propuesta)
  tocados int,
  creado  timestamptz not null default now()
);
create index on br_registro (aula, id);

create table br_eventos (
  id      bigserial primary key,
  codigo  text not null references br_salas on delete cascade,
  lado    int not null,
  tipo    text not null,     -- disparo | torpedo | sonar | pasar | tiempo | frase
  datos   jsonb,
  solo_lado int,             -- si no es nulo, solo lo ve ese lado (las frases del equipo)
  creado  timestamptz not null default now()
);
create index on br_eventos (codigo, id);

alter table br_salas enable row level security;
alter table br_jugadores enable row level security;
alter table br_eventos enable row level security;
alter table br_miembros enable row level security;
alter table br_propuestas enable row level security;
alter table br_aulas enable row level security;
alter table br_registro enable row level security;
revoke all on br_salas, br_jugadores, br_eventos, br_miembros, br_propuestas, br_aulas, br_registro from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on br_salas, br_jugadores, br_eventos, br_miembros, br_propuestas, br_aulas, br_registro from anon, authenticated';
  end if;
end $$;

-- ---------- reglas ----------
create or replace function br_n(p_rango int) returns int language sql immutable as $$
  select case when p_rango = 1 then 4 else 6 end $$;

create or replace function br_nombre_rango(p_rango int) returns text language sql immutable as $$
  select (array['Grumete','Marinero','Contramaestre','Capitán','Almirante'])[p_rango] $$;

create or replace function br_gcd(a int, b int) returns int language plpgsql immutable as $$
declare t int;
begin
  a := abs(a); b := abs(b);
  while b <> 0 loop t := b; b := a % b; a := t; end loop;
  return greatest(a, 1);
end $$;

create or replace function br_entero(v jsonb, nombre text) returns int language plpgsql immutable as $$
begin
  if v is null or jsonb_typeof(v) <> 'number' or (v::text) !~ '^-?\d{1,5}$' then
    raise exception 'Recta inválida: % tiene que ser un número entero.', nombre;
  end if;
  return (v::text)::int;
end $$;

-- Revisa una recta y la devuelve con las fracciones simplificadas.
create or replace function br_normalizar_recta(l jsonb, p_rango int) returns jsonb language plpgsql immutable as $$
declare a int; mn int; md int; bn int; bd int; g int; lim int;
begin
  if l is null or jsonb_typeof(l) <> 'object' then raise exception 'Recta inválida.'; end if;
  if l->'v' = 'true'::jsonb then
    a := br_entero(l->'a', 'a');
    return jsonb_build_object('v', true, 'a', a);
  end if;
  mn := br_entero(l->'m'->'n', 'm'); md := br_entero(l->'m'->'d', 'el denominador de m');
  bn := br_entero(l->'b'->'n', 'b'); bd := br_entero(l->'b'->'d', 'el denominador de b');
  if md < 1 or bd < 1 then raise exception 'Los denominadores tienen que ser positivos.'; end if;
  g := br_gcd(mn, md); mn := mn / g; md := md / g;
  g := br_gcd(bn, bd); bn := bn / g; bd := bd / g;
  if mn = 0 then md := 1; end if;
  if bn = 0 then bd := 1; end if;
  if abs(mn) > 20 * md then raise exception 'La pendiente va de −20 a 20.'; end if;
  if abs(bn) > 200 * bd then raise exception 'El intercepto va de −200 a 200.'; end if;
  if p_rango = 1 and mn <> 0 then
    raise exception 'En el rango Grumete solo se disparan rectas x = a o y = b.';
  end if;
  if p_rango < 3 and (md <> 1 or bd <> 1) then
    raise exception 'En el rango %, m y b son números enteros.', br_nombre_rango(p_rango);
  end if;
  lim := 6;
  if p_rango >= 4 then lim := 100; end if;
  if md > lim or bd > lim then raise exception 'Los denominadores van hasta %.', lim; end if;
  return jsonb_build_object('v', false, 'm', jsonb_build_object('n', mn, 'd', md), 'b', jsonb_build_object('n', bn, 'd', bd));
end $$;

-- Puntos enteros del tablero [-n, n] x [-n, n] por los que pasa la recta, con cuentas exactas.
create or replace function br_puntos(l jsonb, n int) returns table (x int, y int) language plpgsql immutable as $$
declare a int; mn int; md int; bn int; bd int; den int; num int;
begin
  if l->'v' = 'true'::jsonb then
    a := (l->>'a')::int;
    if abs(a) > n then return; end if;
    for yy in -n..n loop x := a; y := yy; return next; end loop;
    return;
  end if;
  mn := (l->'m'->>'n')::int; md := (l->'m'->>'d')::int;
  bn := (l->'b'->>'n')::int; bd := (l->'b'->>'d')::int;
  den := md * bd;
  for xx in -n..n loop
    num := mn * xx * bd + bn * md;
    if num % den = 0 and abs(num / den) <= n then x := xx; y := num / den; return next; end if;
  end loop;
end $$;

create or replace function br_costo(l jsonb, n int) returns int language sql immutable as $$
  select count(*)::int from br_puntos(l, n) $$;

-- Una recta normalizada como texto, para el reporte: x = 3, y = 2x − 1, y = (1/2)x + 3/4.
create or replace function br_fr(n bigint, d bigint) returns text language sql immutable as $$
  select case when d = 1 then n::text else n::text || '/' || d::text end $$;
create or replace function br_texto_recta(l jsonb) returns text language plpgsql immutable as $$
declare mn bigint; md bigint; bn bigint; bd bigint; t text;
begin
  if l->'v' = 'true'::jsonb then return 'x = ' || (l->>'a'); end if;
  mn := (l->'m'->>'n')::bigint; md := (l->'m'->>'d')::bigint; bn := (l->'b'->>'n')::bigint; bd := (l->'b'->>'d')::bigint;
  if mn = 0 then return 'y = ' || br_fr(bn, bd); end if;
  t := 'y = ' || case when mn = 1 and md = 1 then '' when mn = -1 and md = 1 then '-' when md = 1 then mn::text
                      else '(' || br_fr(mn, md) || ')' end || 'x';
  if bn > 0 then t := t || ' + ' || br_fr(bn, bd); elsif bn < 0 then t := t || ' - ' || br_fr(-bn, bd); end if;
  return t;
end $$;

create or replace function br_inclinada(l jsonb) returns boolean language sql immutable as $$
  select l->'v' <> 'true'::jsonb and (l->'m'->>'n')::int <> 0 $$;

create or replace function br_clave_pendiente(l jsonb) returns text language sql immutable as $$
  select case when l->'v' = 'true'::jsonb then 'v' else (l->'m'->>'n') || '/' || (l->'m'->>'d') end $$;

-- Revisa una flota: 4 barcos (4, 3, 3 y 2 puntos), en línea recta horizontal, vertical o diagonal,
-- dentro del tablero y sin tocarse. Devuelve la flota limpia, con golpes en falso.
create or replace function br_validar_flota(f jsonb, n int) returns jsonb language plpgsql immutable as $$
declare
  specs jsonb := '{"portaaviones":4,"fragata":3,"submarino":3,"lancha":2}';
  b jsonb; c jsonb; out jsonb := '[]'; vistos text[] := '{}';
  id text; largo int; x int; y int; x0 int; y0 int; dx int; dy int; i int;
  todas int[][] := '{}'; duenos int[] := '{}'; k int := 0; j int;
begin
  if f is null or jsonb_typeof(f) <> 'array' or jsonb_array_length(f) <> 4 then
    raise exception 'La flota tiene que tener 4 barcos.';
  end if;
  for b in select * from jsonb_array_elements(f) loop
    id := b->>'id';
    if id is null or not specs ? id or id = any(vistos) then raise exception 'Barco desconocido o repetido.'; end if;
    vistos := vistos || id;
    largo := (specs->>id)::int;
    if jsonb_typeof(b->'celdas') <> 'array' or jsonb_array_length(b->'celdas') <> largo then
      raise exception 'El barco % no tiene % puntos.', id, largo;
    end if;
    i := 0;
    for c in select * from jsonb_array_elements(b->'celdas') loop
      x := br_entero(c->0, 'x'); y := br_entero(c->1, 'y');
      if abs(x) > n or abs(y) > n then raise exception 'Un barco se sale del tablero.'; end if;
      if i = 0 then x0 := x; y0 := y;
      elsif i = 1 then
        dx := x - x0; dy := y - y0;
        if greatest(abs(dx), abs(dy)) <> 1 then raise exception 'Cada barco va en línea horizontal, vertical o diagonal.'; end if;
      elsif x <> x0 + i * dx or y <> y0 + i * dy then raise exception 'Cada barco va en línea horizontal, vertical o diagonal.';
      end if;
      k := k + 1;
      todas := todas || array[[x, y]];
      duenos := duenos || jsonb_array_length(out);
      i := i + 1;
    end loop;
    out := out || jsonb_build_array(jsonb_build_object('id', id, 'celdas', b->'celdas',
             'golpes', (select jsonb_agg(false) from generate_series(1, largo)), 'hundido', false));
  end loop;
  for i in 1..k loop
    for j in i + 1..k loop
      if duenos[i] <> duenos[j] and abs(todas[i][1] - todas[j][1]) <= 1 and abs(todas[i][2] - todas[j][2]) <= 1 then
        raise exception 'Los barcos no pueden tocarse, ni en diagonal.';
      end if;
    end loop;
  end loop;
  return out;
end $$;

create or replace function br_codigo_nuevo() returns text language plpgsql volatile as $$
declare letras text := 'ABCDEFGHJKLMNPQRSTUVWXYZ'; c text; i int;
begin
  loop
    c := '';
    for i in 1..4 loop c := c || substr(letras, 1 + floor(random() * length(letras))::int, 1); end loop;
    exit when not exists (select 1 from br_salas where codigo = c) and not exists (select 1 from br_aulas where codigo = c);
  end loop;
  return c;
end $$;

create or replace function br_apodo(p text) returns text language plpgsql immutable as $$
begin
  p := btrim(coalesce(p, ''));
  if length(p) < 1 or length(p) > 16 then raise exception 'El apodo va de 1 a 16 letras.'; end if;
  return p;
end $$;

-- Cambia el turno y le da 8 de energía (hasta 16) a quien le toca.
create or replace function br_cambiar_turno(p_codigo text) returns void language plpgsql as $$
declare nuevo int;
begin
  update br_salas set turno = 3 - turno, turno_desde = now(), version = version + 1,
         ronda = ronda + case when turno = 2 then 1 else 0 end
   where codigo = p_codigo returning turno into nuevo;
  update br_jugadores set energia = least(16, energia + 8), turnos = turnos + 1 where codigo = p_codigo and lado = nuevo;
end $$;

-- Segundos por turno: 40 en el 1 contra 1, 60 en equipos (hay que proponer y escoger).
create or replace function br_segundos(p_tam int) returns int language sql immutable as $$
  select case when p_tam > 1 then 60 else 40 end $$;

-- Puesto del capitán de un lado en su turno actual: rota en cada turno del equipo.
create or replace function br_capitan(p_turnos int, p_tam int) returns int language sql immutable as $$
  select ((greatest(p_turnos, 1) - 1) % p_tam) + 1 $$;

-- Cuántas personas rotan como capitán en un lado: el tamaño del equipo, o los estudiantes de esa flota en el aula.
create or replace function br_rotan(p_codigo text, p_lado int) returns int language sql stable as $$
  select case when s.aula is null then s.tam
              else greatest(1, (select count(*)::int from br_miembros m where m.codigo = s.codigo and m.lado = p_lado)) end
    from br_salas s where s.codigo = p_codigo $$;

-- Número de flota en la clase (1 a 4); fuera del aula es el lado.
create or replace function br_flota(p_codigo text, p_lado int) returns int language sql stable as $$
  select s.par * 2 + p_lado from br_salas s where s.codigo = p_codigo $$;

create or replace function br_frases() returns text[] language sql immutable as $$
  select array['Esa sale muy cara', 'Prueba con pendiente negativa', 'Prueba con pendiente positiva',
               'Busquemos una recta empinada', 'Ahí ya disparamos', '¡Buena! Dispara esa',
               'Usemos una carta', 'Guardemos energía'] $$;

-- Si el turno pasó de 40 segundos (y la sala tiene reloj), lo pasa.
create or replace function br_aplicar_tiempo(p_codigo text) returns void language plpgsql as $$
declare s br_salas;
begin
  select * into s from br_salas where codigo = p_codigo for update;
  if s.aula is not null then perform br_aula_revisar(s.aula); select * into s from br_salas where codigo = p_codigo; end if;
  if s.estado = 'jugando' and s.reloj and now() > s.turno_desde + make_interval(secs => br_segundos(s.tam) + 1) then
    insert into br_eventos (codigo, lado, tipo) values (p_codigo, s.turno, 'tiempo');
    perform br_cambiar_turno(p_codigo);
  end if;
end $$;

-- Modo aula: si se acabó el tiempo de la clase, termina las salas que sigan en juego.
-- Gana la flota que haya tocado más puntos; si empatan, ganador = 0.
create or replace function br_aula_cerrar(p_aula text) returns void language plpgsql as $$
declare s br_salas; t1 int; t2 int;
begin
  for s in select * from br_salas where aula = p_aula and estado in ('jugando', 'pausa') loop
    select tocados into t1 from br_jugadores where codigo = s.codigo and lado = 1;
    select tocados into t2 from br_jugadores where codigo = s.codigo and lado = 2;
    update br_salas set estado = 'fin', ganador = case when t1 > t2 then 1 when t2 > t1 then 2 else 0 end, version = version + 1
     where codigo = s.codigo;
    insert into br_eventos (codigo, lado, tipo) values (s.codigo, s.turno, 'fin_tiempo');
  end loop;
  update br_aulas set estado = 'fin', destacada = null, version = version + 1 where codigo = p_aula and estado <> 'fin';
end $$;

create or replace function br_aula_revisar(p_aula text) returns void language plpgsql as $$
declare a br_aulas;
begin
  select * into a from br_aulas where codigo = p_aula for update;
  if a.estado = 'jugando' and now() >= a.fin_en then perform br_aula_cerrar(p_aula);
  elsif a.estado in ('jugando', 'pausa') and not exists (select 1 from br_salas where aula = p_aula and estado <> 'fin') then
    update br_aulas set estado = 'fin', destacada = null, version = version + 1 where codigo = p_aula;
  end if;
end $$;

-- Modo aula: guarda una jugada para el reporte (solo si la sala es de una clase).
create or replace function br_registrar(p_sala text, p_lado int, p_apodo text, p_tipo text, p_forma text, p_texto text,
                                        p_valida boolean, p_error text, p_de text, p_tocados int) returns void language plpgsql as $$
declare s br_salas;
begin
  select * into s from br_salas where codigo = p_sala;
  if s.aula is null then return; end if;
  insert into br_registro (aula, apodo, flota, tipo, forma, texto, valida, error, de, tocados)
    values (s.aula, p_apodo, s.par * 2 + p_lado, p_tipo, left(p_forma, 10), left(p_texto, 60), p_valida, left(p_error, 120), p_de, p_tocados);
end $$;

create or replace function br_miembro(p_codigo text, p_token uuid) returns br_miembros language plpgsql as $$
declare m br_miembros;
begin
  select * into m from br_miembros where codigo = upper(p_codigo) and token = p_token;
  if not found then raise exception 'No encontré tu lugar en esa sala.'; end if;
  return m;
end $$;

-- El lado (jugador o equipo) de quien tiene ese token.
create or replace function br_yo(p_codigo text, p_token uuid) returns br_jugadores language plpgsql as $$
declare m br_miembros; j br_jugadores;
begin
  m := br_miembro(p_codigo, p_token);
  select * into j from br_jugadores where codigo = m.codigo and lado = m.lado;
  return j;
end $$;

-- ---------- funciones que llama el navegador ----------

-- Lo público de una sala, para quien va a entrar: rango, reloj, formato y puestos libres.
create or replace function br_info_sala(p_codigo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s br_salas; a text; eq jsonb; au br_aulas;
begin
  select * into au from br_aulas where codigo = upper(btrim(p_codigo));
  if found then
    return jsonb_build_object('aula', true, 'codigo', au.codigo, 'rango', au.rango, 'flotas', au.flotas, 'minutos', au.minutos,
             'estado', au.estado, 'alumnos', (select count(*) from br_miembros m join br_salas x on x.codigo = m.codigo where x.aula = au.codigo));
  end if;
  select * into s from br_salas where codigo = upper(btrim(p_codigo));
  if not found or s.aula is not null then raise exception 'No hay ninguna sala con el código %.', upper(btrim(p_codigo)); end if;
  select apodo into a from br_miembros where codigo = s.codigo and lado = 1 and puesto = 1;
  select jsonb_agg(jsonb_build_object('lado', l, 'nombre', (select apodo from br_jugadores where codigo = s.codigo and lado = l),
           'miembros', coalesce((select jsonb_agg(apodo order by puesto) from br_miembros where codigo = s.codigo and lado = l), '[]'),
           'libres', s.tam - (select count(*) from br_miembros where codigo = s.codigo and lado = l),
           'tiene_flota', exists (select 1 from br_jugadores where codigo = s.codigo and lado = l)) order by l)
    into eq from generate_series(1, 2) l;
  return jsonb_build_object('codigo', s.codigo, 'rango', s.rango, 'reloj', s.reloj, 'estado', s.estado, 'anfitrion', a,
                            'tam', s.tam, 'equipos', eq);
end $$;

create or replace function br_crear_sala(p_apodo text, p_rango int, p_reloj boolean, p_flota jsonb, p_tam int default 1) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c text; t uuid; fl jsonb; ap text;
begin
  if p_rango not between 1 and 5 then raise exception 'El rango va de 1 a 5.'; end if;
  if coalesce(p_tam, 1) not between 1 and 3 then raise exception 'Los equipos son de 1, 2 o 3 personas.'; end if;
  delete from br_salas where creada < now() - interval '1 day';
  fl := br_validar_flota(p_flota, br_n(p_rango));
  ap := br_apodo(p_apodo);
  c := br_codigo_nuevo();
  insert into br_salas (codigo, rango, reloj, tam) values (c, p_rango, coalesce(p_reloj, true), coalesce(p_tam, 1));
  insert into br_jugadores (codigo, lado, apodo, flota)
    values (c, 1, case when coalesce(p_tam, 1) > 1 then 'Equipo de ' || ap else ap end, fl);
  insert into br_miembros (codigo, lado, puesto, apodo) values (c, 1, 1, ap) returning token into t;
  return jsonb_build_object('codigo', c, 'token', t, 'lado', 1, 'puesto', 1);
end $$;

-- Entra a una sala. En el modo equipos, p_lado escoge equipo; quien entra primero a un equipo pone su flota.
create or replace function br_unirse(p_codigo text, p_apodo text, p_flota jsonb default null, p_lado int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s br_salas; t uuid; fl jsonb; l int; n int; ap text; total int;
begin
  select * into s from br_salas where codigo = upper(btrim(p_codigo)) for update;
  if not found or s.aula is not null then raise exception 'No hay ninguna sala con el código %.', upper(btrim(p_codigo)); end if;
  if s.estado <> 'esperando' then raise exception 'Esa sala ya está llena.'; end if;
  ap := br_apodo(p_apodo);
  if s.tam = 1 then l := 2;
  elsif p_lado in (1, 2) then l := p_lado;
  else
    select g into l from generate_series(1, 2) g
     order by (select count(*) from br_miembros where codigo = s.codigo and lado = g), g limit 1;
  end if;
  select count(*) into n from br_miembros where codigo = s.codigo and lado = l;
  if n >= s.tam then raise exception 'Ese equipo ya está completo.'; end if;
  if exists (select 1 from br_miembros where codigo = s.codigo and lower(apodo) = lower(ap)) then
    raise exception 'Ya hay alguien con ese apodo en la sala. Escoge otro.';
  end if;
  if not exists (select 1 from br_jugadores where codigo = s.codigo and lado = l) then
    if p_flota is null then raise exception 'Eres el primero de tu equipo: coloca la flota antes de entrar.'; end if;
    fl := br_validar_flota(p_flota, br_n(s.rango));
    insert into br_jugadores (codigo, lado, apodo, flota)
      values (s.codigo, l, case when s.tam > 1 then 'Equipo de ' || ap else ap end, fl);
  end if;
  insert into br_miembros (codigo, lado, puesto, apodo) values (s.codigo, l, n + 1, ap) returning token into t;
  select count(*) into total from br_miembros where codigo = s.codigo;
  if total = 2 * s.tam then
    update br_salas set estado = 'jugando', turno = 1, turno_desde = now(), ronda = 1, version = version + 1 where codigo = s.codigo;
    update br_jugadores set energia = 16, turnos = 1 where codigo = s.codigo and lado = 1;
  else
    update br_salas set version = version + 1 where codigo = s.codigo;
  end if;
  return jsonb_build_object('codigo', s.codigo, 'token', t, 'lado', l, 'puesto', n + 1);
end $$;

create or replace function br_estado(p_codigo text, p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me br_miembros; yo br_jugadores; ri br_jugadores; s br_salas; ev jsonb; hund jsonb; cap int; props jsonb; miem jsonb;
        au br_aulas; aula jsonb;
begin
  me := br_miembro(p_codigo, p_token);
  perform br_aplicar_tiempo(me.codigo);
  select * into s from br_salas where codigo = me.codigo;
  select * into yo from br_jugadores where codigo = me.codigo and lado = me.lado;
  select * into ri from br_jugadores where codigo = me.codigo and lado = 3 - me.lado;
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'lado', e.lado, 'tipo', e.tipo, 'datos', e.datos) order by e.id), '[]')
    into ev from (select * from br_eventos where codigo = me.codigo and (solo_lado is null or solo_lado = me.lado)
                   order by id desc limit 40) e;
  if ri.codigo is not null then
    select coalesce(jsonb_agg(b), '[]') into hund from jsonb_array_elements(ri.flota) b
     where s.estado = 'fin' or (b->>'hundido')::boolean;
  end if;
  cap := br_capitan(coalesce(yo.turnos, 0) + coalesce(yo.salto, 0), br_rotan(s.codigo, me.lado));
  if s.aula is not null then
    select * into au from br_aulas where codigo = s.aula;
    aula := jsonb_build_object('codigo', au.codigo, 'estado', au.estado, 'flota', s.par * 2 + me.lado, 'flota_rival', s.par * 2 + 3 - me.lado,
              'restante', case when au.estado = 'jugando' then greatest(0, floor(extract(epoch from au.fin_en - now()))::int)
                               when au.estado = 'pausa' then greatest(0, floor(extract(epoch from au.fin_en - au.pausa_desde))::int) end,
              'minutos', au.minutos);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('puesto', p.puesto, 'apodo', m.apodo, 'lineas', p.lineas, 'texto', p.texto, 'forma', p.forma,
           'costo', case when s.rango <= 4 then (select max(br_costo(e, br_n(s.rango))) from jsonb_array_elements(p.lineas) e) end)
           order by p.creado), '[]')
    into props from br_propuestas p join br_miembros m on m.codigo = p.codigo and m.lado = p.lado and m.puesto = p.puesto
   where p.codigo = s.codigo and p.lado = me.lado and p.turno = yo.turnos and s.turno = me.lado;
  select jsonb_build_object('1', coalesce((select jsonb_agg(apodo order by puesto) from br_miembros where codigo = s.codigo and lado = 1), '[]'),
                            '2', coalesce((select jsonb_agg(apodo order by puesto) from br_miembros where codigo = s.codigo and lado = 2), '[]'))
    into miem;
  return jsonb_build_object(
    'codigo', s.codigo, 'rango', s.rango, 'reloj', s.reloj, 'estado', s.estado, 'version', s.version, 'tam', s.tam,
    'lado', me.lado, 'puesto', me.puesto, 'apodo', me.apodo, 'miembros', miem,
    'capitan', case when yo.codigo is null then null else cap end,
    'soy_capitan', s.estado = 'jugando' and s.turno = me.lado and cap = me.puesto,
    'mi_turno', s.estado = 'jugando' and s.turno = me.lado, 'ronda', s.ronda,
    'segundos', case when s.estado = 'jugando' and s.reloj then greatest(0, br_segundos(s.tam) - floor(extract(epoch from now() - s.turno_desde))::int) end,
    'segundos_turno', br_segundos(s.tam),
    'ganador', case when s.ganador is null then null when s.ganador = 0 then 'empate' when s.ganador = me.lado then 'yo' else 'rival' end,
    'aula', aula,
    'propuestas', props,
    'yo', case when yo.codigo is null then null else jsonb_build_object('apodo', yo.apodo, 'flota', yo.flota, 'marcas', yo.marcas, 'energia', yo.energia,
          'cartas', yo.cartas, 'disparos', yo.disparos, 'gasto', yo.gasto, 'tocados', yo.tocados, 'ultimo', yo.ultimo,
          'informes', yo.informes) end,
    'rival', case when ri.codigo is null then null else jsonb_build_object('apodo', ri.apodo, 'barcos', hund, 'marcas', ri.marcas,
          'energia', ri.energia, 'cartas', ri.cartas, 'disparos', ri.disparos, 'gasto', ri.gasto, 'tocados', ri.tocados, 'ultimo', ri.ultimo) end,
    'eventos', ev);
end $$;

-- Un miembro del equipo le propone una recta al capitán del turno (una propuesta por persona y turno; la última vale).
create or replace function br_proponer(p_codigo text, p_token uuid, p_lineas jsonb, p_texto text default null, p_forma text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me br_miembros; s br_salas; yo br_jugadores; l jsonb; lineas jsonb := '[]'; n int;
begin
  me := br_miembro(p_codigo, p_token);
  perform br_aplicar_tiempo(me.codigo);
  select * into s from br_salas where codigo = me.codigo for update;
  if s.tam = 1 then raise exception 'Las propuestas son del modo equipos.'; end if;
  if s.estado <> 'jugando' or s.turno <> me.lado then raise exception 'Solo se propone en el turno de tu equipo.'; end if;
  select * into yo from br_jugadores where codigo = s.codigo and lado = me.lado;
  n := br_n(s.rango);
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) not in (1, 2) then raise exception 'Propón una o dos rectas.'; end if;
  for l in select * from jsonb_array_elements(p_lineas) loop
    l := br_normalizar_recta(l, s.rango);
    if br_costo(l, n) = 0 then raise exception 'Esa recta no toca ningún punto entero del tablero.'; end if;
    lineas := lineas || jsonb_build_array(l);
  end loop;
  insert into br_propuestas (codigo, lado, turno, puesto, lineas, texto, forma)
    values (s.codigo, me.lado, yo.turnos, me.puesto, lineas, nullif(left(regexp_replace(btrim(coalesce(p_texto, '')), '\s+', ' ', 'g'), 40), ''), left(p_forma, 10))
    on conflict (codigo, lado, turno, puesto) do update set lineas = excluded.lineas, texto = excluded.texto, forma = excluded.forma, creado = now();
  perform br_registrar(s.codigo, me.lado, me.apodo, 'propuesta', p_forma,
                       coalesce(nullif(btrim(coalesce(p_texto, '')), ''), (select string_agg(br_texto_recta(e), ' y ') from jsonb_array_elements(lineas) e)),
                       true, null, null, null);
  update br_salas set version = version + 1 where codigo = s.codigo;
  return jsonb_build_object('lineas', lineas);
end $$;

-- Modo aula: una recta mal escrita que el estudiante intentó proponer. Va al reporte, nada más.
create or replace function br_intento(p_codigo text, p_token uuid, p_texto text, p_forma text, p_error text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me br_miembros; s br_salas;
begin
  me := br_miembro(p_codigo, p_token);
  select * into s from br_salas where codigo = me.codigo;
  if s.aula is null then return '{}'::jsonb; end if;
  if exists (select 1 from br_registro r where r.aula = s.aula and r.apodo = me.apodo and r.creado > now() - interval '1 second') then
    return '{}'::jsonb;
  end if;
  perform br_registrar(s.codigo, me.lado, me.apodo, 'intento', p_forma, nullif(btrim(coalesce(p_texto, '')), ''), false, p_error, null, null);
  return '{}'::jsonb;
end $$;

-- Frase ya escrita para el equipo: solo la ve tu equipo.
create or replace function br_frase(p_codigo text, p_token uuid, p_frase int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me br_miembros;
begin
  me := br_miembro(p_codigo, p_token);
  if p_frase is null or p_frase < 0 or p_frase >= array_length(br_frases(), 1) then raise exception 'Frase desconocida.'; end if;
  if exists (select 1 from br_eventos where codigo = me.codigo and tipo = 'frase' and datos->>'apodo' = me.apodo
              and creado > now() - interval '2 seconds') then
    raise exception 'Espera un momento antes de mandar otra frase.';
  end if;
  insert into br_eventos (codigo, lado, tipo, datos, solo_lado)
    values (me.codigo, me.lado, 'frase', jsonb_build_object('apodo', me.apodo, 'frase', p_frase), me.lado);
  update br_salas set version = version + 1 where codigo = me.codigo;
  return '{}'::jsonb;
end $$;

-- Informe del espía: dos rectas de pendiente entera que se cruzan en un punto de barco sin tocar de esa flota.
create or replace function br_informe(fl jsonb) returns jsonb language plpgsql volatile as $$
declare libres int[][] := '{}'; b jsonb; j int; k int; x int; y int; m1 int; m2 int; ms int[] := array[1,-1,2,-2,3,-3];
begin
  for b in select * from jsonb_array_elements(fl) loop
    for j in 0..jsonb_array_length(b->'celdas') - 1 loop
      if not (b->'golpes'->>j)::boolean then
        libres := libres || array[[(b->'celdas'->j->>0)::int, (b->'celdas'->j->>1)::int]];
      end if;
    end loop;
  end loop;
  if coalesce(array_length(libres, 1), 0) = 0 then return null; end if;
  k := 1 + floor(random() * array_length(libres, 1))::int;
  x := libres[k][1]; y := libres[k][2];
  m1 := ms[1 + floor(random() * 6)::int];
  loop m2 := ms[1 + floor(random() * 6)::int]; exit when m2 <> m1; end loop;
  return jsonb_build_object('lineas', jsonb_build_array(
    jsonb_build_object('v', false, 'm', jsonb_build_object('n', m1, 'd', 1), 'b', jsonb_build_object('n', y - m1 * x, 'd', 1)),
    jsonb_build_object('v', false, 'm', jsonb_build_object('n', m2, 'd', 1), 'b', jsonb_build_object('n', y - m2 * x, 'd', 1))));
end $$;

-- Pega en una lista de puntos [{x, y, incl}] de la flota rival y lleva las cuentas. Lo usan el disparo y el torpedo.
create or replace function br_resolver(p_codigo text, p_lado int, p_puntos jsonb, p_costo int, p_tipo text,
                                       p_lineas jsonb, p_cartas int, p_bono int, p_texto text, p_por text) returns jsonb language plpgsql as $$
declare
  s br_salas; ri br_jugadores; yo br_jugadores; p jsonb; px int; py int; incl boolean;
  fl jsonb; v_marcas jsonb; i int; j int; b jsonb; res text; puntos jsonb := '[]';
  hundidos jsonb := '[]'; ganadas int := 0; toc int := 0; gano boolean; nuevos_inf jsonb := '[]'; inf jsonb; h int;
begin
  select * into s from br_salas where codigo = p_codigo;
  select * into yo from br_jugadores where codigo = p_codigo and lado = p_lado;
  select * into ri from br_jugadores where codigo = p_codigo and lado = 3 - p_lado;
  fl := ri.flota; v_marcas := ri.marcas;
  for p in select * from jsonb_array_elements(p_puntos) loop
    px := (p->>'x')::int; py := (p->>'y')::int; incl := (p->>'incl')::boolean;
    res := 'agua';
    for i in 0..jsonb_array_length(fl) - 1 loop
      b := fl->i;
      for j in 0..jsonb_array_length(b->'celdas') - 1 loop
        if (b->'celdas'->j->>0)::int = px and (b->'celdas'->j->>1)::int = py then
          if (b->'golpes'->>j)::boolean then res := 'repetido';
          elsif b->>'id' = 'submarino' and s.rango >= 2 and not incl then res := 'eco';
          else
            res := 'tocado'; toc := toc + 1;
            fl := jsonb_set(fl, array[i::text, 'golpes', j::text], 'true');
          end if;
        end if;
      end loop;
    end loop;
    if res <> 'repetido' then v_marcas := v_marcas || jsonb_build_object(px || ',' || py, res); end if;
    puntos := puntos || jsonb_build_array(jsonb_build_object('x', px, 'y', py, 'res', res));
  end loop;

  for i in 0..jsonb_array_length(fl) - 1 loop
    b := fl->i;
    if not (b->>'hundido')::boolean and not exists (select 1 from jsonb_array_elements(b->'golpes') g where g = 'false'::jsonb) then
      fl := jsonb_set(fl, array[i::text, 'hundido'], 'true');
      for j in 0..jsonb_array_length(b->'celdas') - 1 loop
        v_marcas := v_marcas || jsonb_build_object((b->'celdas'->j->>0) || ',' || (b->'celdas'->j->>1), 'hundido');
      end loop;
      hundidos := hundidos || to_jsonb(b->>'id');
      if s.rango >= 3 then ganadas := ganadas + 1; end if;
    end if;
  end loop;

  gano := not exists (select 1 from jsonb_array_elements(fl) bb where not (bb->>'hundido')::boolean);
  -- rango 5: quien pierde un barco recibe un informe del espía sobre la flota del atacante
  if s.rango = 5 and not gano then
    for h in 1..jsonb_array_length(hundidos) loop
      inf := br_informe(yo.flota);
      if inf is not null then nuevos_inf := nuevos_inf || jsonb_build_array(inf); end if;
    end loop;
  end if;
  update br_jugadores set flota = fl, marcas = v_marcas, informes = informes || nuevos_inf where codigo = p_codigo and lado = ri.lado;
  update br_jugadores set energia = least(16, energia - p_costo + p_bono), disparos = disparos + 1, gasto = gasto + p_costo,
         tocados = tocados + toc, cartas = cartas + ganadas - p_cartas, ultimo = p_lineas
   where codigo = p_codigo and lado = p_lado;
  insert into br_eventos (codigo, lado, tipo, datos)
    values (p_codigo, p_lado, p_tipo, jsonb_build_object('lineas', p_lineas, 'costo', p_costo, 'puntos', puntos,
            'hundidos', hundidos, 'bono', p_bono, 'texto', p_texto, 'por', p_por));
  if gano then
    update br_salas set estado = 'fin', ganador = p_lado, version = version + 1 where codigo = p_codigo;
  elsif p_tipo = 'disparo' then
    perform br_cambiar_turno(p_codigo);
  else
    update br_salas set version = version + 1 where codigo = p_codigo;
  end if;
  return jsonb_build_object('lineas', p_lineas, 'costo', p_costo, 'puntos', puntos, 'hundidos', hundidos, 'bono', p_bono, 'gano', gano);
end $$;

-- Revisa que sea tu turno y bloquea la sala. Devuelve la sala.
-- Revisa que sea el turno de tu lado y que tú seas quien dispara (el capitán, en equipos). Bloquea la sala.
create or replace function br_mi_turno(p_codigo text, p_token uuid) returns br_salas language plpgsql as $$
declare me br_miembros; yo br_jugadores; s br_salas;
begin
  me := br_miembro(p_codigo, p_token);
  perform br_aplicar_tiempo(me.codigo);
  select * into s from br_salas where codigo = me.codigo for update;
  if s.estado = 'pausa' then raise exception 'El profesor pausó la partida.'; end if;
  if s.estado <> 'jugando' then raise exception 'La partida no está en juego.'; end if;
  if s.turno <> me.lado then raise exception 'No es tu turno.'; end if;
  perform 1 from br_jugadores where codigo = s.codigo for update;
  select * into yo from br_jugadores where codigo = s.codigo and lado = me.lado;
  if br_capitan(yo.turnos + yo.salto, br_rotan(s.codigo, me.lado)) <> me.puesto then raise exception 'En este turno dispara el capitán. Tú puedes proponerle una recta.'; end if;
  return s;
end $$;

create or replace function br_disparar(p_codigo text, p_token uuid, p_lineas jsonb, p_prediccion int default null, p_texto text default null,
                                       p_forma text default null, p_de int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s br_salas; yo br_jugadores; n int; lineas jsonb := '[]'; l jsonb; c int := 0; pts jsonb; bono int := 0; txt text;
        me br_miembros; r jsonb; autor text;
begin
  s := br_mi_turno(p_codigo, p_token);
  yo := br_yo(p_codigo, p_token);
  n := br_n(s.rango);
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) not in (1, 2) then raise exception 'Envía una o dos rectas.'; end if;
  for l in select * from jsonb_array_elements(p_lineas) loop
    l := br_normalizar_recta(l, s.rango);
    if br_costo(l, n) = 0 then raise exception 'Esa recta no toca ningún punto entero del tablero, así que no se puede disparar.'; end if;
    c := greatest(c, br_costo(l, n));
    lineas := lineas || jsonb_build_array(l);
  end loop;
  if jsonb_array_length(lineas) = 2 then
    if s.rango < 3 or yo.cartas < 1 then raise exception 'No tienes ráfagas paralelas.'; end if;
    if br_clave_pendiente(lineas->0) <> br_clave_pendiente(lineas->1) then raise exception 'Las dos rectas de la ráfaga tienen que tener la misma pendiente.'; end if;
    if lineas->0 = lineas->1 then raise exception 'Las dos rectas de la ráfaga tienen que ser distintas.'; end if;
  end if;
  if c > yo.energia then
    if s.rango = 5 then raise exception 'No te alcanza la energía para esa recta.'; end if;
    raise exception 'Esa recta cuesta % y tienes % de energía.', c, yo.energia;
  end if;
  if s.rango = 5 and p_prediccion = c then bono := 2; end if;
  select coalesce(jsonb_agg(jsonb_build_object('x', q.x, 'y', q.y, 'incl', q.incl) order by q.x, q.y), '[]') into pts from (
    select pp.x, pp.y, bool_or(br_inclinada(e)) as incl
      from jsonb_array_elements(lineas) e, lateral br_puntos(e, n) pp group by pp.x, pp.y) q;
  txt := nullif(left(regexp_replace(btrim(coalesce(p_texto, '')), '\s+', ' ', 'g'), 40), '');
  me := br_miembro(p_codigo, p_token);
  r := br_resolver(s.codigo, yo.lado, pts, c, 'disparo', lineas,
                   case when jsonb_array_length(lineas) = 2 then 1 else 0 end, bono, txt, me.apodo);
  if s.aula is not null then
    if p_de is not null and p_de <> me.puesto then
      select apodo into autor from br_miembros where codigo = s.codigo and lado = me.lado and puesto = p_de;
    end if;
    perform br_registrar(s.codigo, me.lado, me.apodo, 'disparo', p_forma,
                         coalesce(txt, (select string_agg(br_texto_recta(e), ' y ') from jsonb_array_elements(lineas) e)), true, null, autor,
                         (select count(*)::int from jsonb_array_elements(r->'puntos') q where q->>'res' = 'tocado'));
  end if;
  return r;
end $$;

-- Torpedo de cruce (rango 5): pega solo donde se cruzan dos rectas inclinadas. No gasta el turno.
create or replace function br_torpedo(p_codigo text, p_token uuid, p_lineas jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s br_salas; yo br_jugadores; n int; l1 jsonb; l2 jsonb;
        m1n bigint; m1d bigint; b1n bigint; b1d bigint; m2n bigint; m2d bigint; b2n bigint; b2d bigint;
        xn bigint; xd bigint; x bigint; yn bigint; yd bigint; y bigint;
begin
  s := br_mi_turno(p_codigo, p_token);
  yo := br_yo(p_codigo, p_token);
  n := br_n(s.rango);
  if s.rango < 5 then raise exception 'El torpedo de cruce se usa en el rango Almirante.'; end if;
  if yo.cartas < 1 then raise exception 'No tienes cartas para el torpedo.'; end if;
  if yo.energia < 2 then raise exception 'El torpedo cuesta 2 de energía.'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) <> 2 then raise exception 'El torpedo necesita dos rectas.'; end if;
  l1 := br_normalizar_recta(p_lineas->0, s.rango); l2 := br_normalizar_recta(p_lineas->1, s.rango);
  if not br_inclinada(l1) or not br_inclinada(l2) then raise exception 'El torpedo de cruce necesita dos rectas inclinadas.'; end if;
  m1n := (l1->'m'->>'n')::bigint; m1d := (l1->'m'->>'d')::bigint; b1n := (l1->'b'->>'n')::bigint; b1d := (l1->'b'->>'d')::bigint;
  m2n := (l2->'m'->>'n')::bigint; m2d := (l2->'m'->>'d')::bigint; b2n := (l2->'b'->>'n')::bigint; b2d := (l2->'b'->>'d')::bigint;
  -- x = (b2 − b1) / (m1 − m2)
  xn := (b2n * b1d - b1n * b2d) * (m1d * m2d);
  xd := (b1d * b2d) * (m1n * m2d - m2n * m1d);
  if xd = 0 then raise exception 'Esas rectas son paralelas: no se cruzan.'; end if;
  if xn % xd <> 0 then raise exception 'Las rectas no se cruzan en un punto entero.'; end if;
  x := xn / xd;
  yn := m1n * x * b1d + b1n * m1d; yd := m1d * b1d;
  if yn % yd <> 0 then raise exception 'Las rectas no se cruzan en un punto entero.'; end if;
  y := yn / yd;
  if abs(x) > n or abs(y) > n then raise exception 'Las rectas se cruzan fuera del tablero.'; end if;
  return br_torpedo_fin(s, yo.lado, br_miembro(p_codigo, p_token), x, y, l1, l2);
end $$;

create or replace function br_torpedo_fin(s br_salas, p_lado int, me br_miembros, x bigint, y bigint, l1 jsonb, l2 jsonb) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  r := br_resolver(s.codigo, p_lado, jsonb_build_array(jsonb_build_object('x', x, 'y', y, 'incl', true)), 2, 'torpedo',
                   jsonb_build_array(l1, l2), 1, 0, null, me.apodo);
  perform br_registrar(s.codigo, p_lado, me.apodo, 'torpedo', 'torpedo', br_texto_recta(l1) || ' y ' || br_texto_recta(l2), true, null, null,
                       (select count(*)::int from jsonb_array_elements(r->'puntos') q where q->>'res' = 'tocado'));
  return r;
end $$;

-- Sonar (rangos 4 y 5): cuenta los puntos de barco rival sin tocar que quedan por encima de la recta. No gasta el turno.
create or replace function br_sonar(p_codigo text, p_token uuid, p_linea jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s br_salas; yo br_jugadores; ri br_jugadores; l jsonb; b jsonb; j int; cuenta int := 0;
        mn bigint; md bigint; bn bigint; bd bigint; x bigint; y bigint;
begin
  s := br_mi_turno(p_codigo, p_token);
  yo := br_yo(p_codigo, p_token);
  select * into ri from br_jugadores where codigo = s.codigo and lado = 3 - yo.lado;
  if s.rango < 4 then raise exception 'El sonar se usa desde el rango Capitán.'; end if;
  if yo.cartas < 1 then raise exception 'No tienes cartas para el sonar.'; end if;
  if yo.energia < 3 then raise exception 'El sonar cuesta 3 de energía.'; end if;
  if p_linea->'v' = 'true'::jsonb then raise exception 'El sonar necesita una recta que no sea vertical, para saber qué queda por encima.'; end if;
  l := br_normalizar_recta(p_linea, s.rango);
  mn := (l->'m'->>'n')::bigint; md := (l->'m'->>'d')::bigint; bn := (l->'b'->>'n')::bigint; bd := (l->'b'->>'d')::bigint;
  for b in select * from jsonb_array_elements(ri.flota) loop
    for j in 0..jsonb_array_length(b->'celdas') - 1 loop
      x := (b->'celdas'->j->>0)::bigint; y := (b->'celdas'->j->>1)::bigint;
      if not (b->'golpes'->>j)::boolean and y * md * bd > mn * x * bd + bn * md then cuenta := cuenta + 1; end if;
    end loop;
  end loop;
  update br_jugadores set cartas = cartas - 1, energia = energia - 3, gasto = gasto + 3 where codigo = s.codigo and lado = yo.lado;
  insert into br_eventos (codigo, lado, tipo, datos) values (s.codigo, yo.lado, 'sonar', jsonb_build_object('linea', l, 'cuenta', cuenta, 'por', (br_miembro(p_codigo, p_token)).apodo));
  perform br_registrar(s.codigo, yo.lado, (br_miembro(p_codigo, p_token)).apodo, 'sonar', 'sonar', br_texto_recta(l), true, null, null, null);
  update br_salas set version = version + 1 where codigo = s.codigo;
  return jsonb_build_object('linea', l, 'cuenta', cuenta);
end $$;

create or replace function br_pasar(p_codigo text, p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s br_salas;
begin
  s := br_mi_turno(p_codigo, p_token);
  insert into br_eventos (codigo, lado, tipo, datos) values (s.codigo, s.turno, 'pasar', jsonb_build_object('por', (br_miembro(p_codigo, p_token)).apodo));
  perform br_cambiar_turno(s.codigo);
  return '{}'::jsonb;
end $$;


-- ---------- modo aula ----------
-- El profesor crea la clase. Los estudiantes entran con el código y un apodo; el juego los reparte en las flotas.
-- Con 2 flotas hay una partida (1 contra 2); con 4 hay dos a la vez (1 contra 2 y 3 contra 4).

create or replace function br_aula_profe(p_codigo text, p_token uuid) returns br_aulas language plpgsql as $$
declare a br_aulas;
begin
  select * into a from br_aulas where codigo = upper(btrim(p_codigo)) and token_profe = p_token for update;
  if not found then raise exception 'No encontré esa clase.'; end if;
  return a;
end $$;

create or replace function br_aula_crear(p_rango int, p_flotas int, p_minutos int default 12, p_reloj boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c text; t uuid; k int;
begin
  if p_rango not between 1 and 5 then raise exception 'El rango va de 1 a 5.'; end if;
  if p_flotas not in (2, 4) then raise exception 'La clase se divide en 2 o 4 flotas.'; end if;
  if coalesce(p_minutos, 12) not between 3 and 60 then raise exception 'La partida dura de 3 a 60 minutos.'; end if;
  delete from br_aulas where creada < now() - interval '1 day';
  delete from br_salas where creada < now() - interval '1 day';
  c := br_codigo_nuevo();
  insert into br_aulas (codigo, rango, flotas, minutos) values (c, p_rango, p_flotas, coalesce(p_minutos, 12)) returning token_profe into t;
  for k in 0 .. p_flotas / 2 - 1 loop
    insert into br_salas (codigo, rango, reloj, tam, aula, par) values (br_codigo_nuevo(), p_rango, coalesce(p_reloj, true), 40, c, k);
  end loop;
  return jsonb_build_object('codigo', c, 'token', t);
end $$;

-- Un estudiante entra a la clase con su apodo. Va a la flota con menos gente. Se puede entrar aunque la partida ya empezó.
create or replace function br_aula_unirse(p_codigo text, p_apodo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a br_aulas; ap text; s br_salas; l int; n int; t uuid; best int := null; f int; cnt int;
begin
  select * into a from br_aulas where codigo = upper(btrim(p_codigo)) for update;
  if not found then raise exception 'No hay ninguna clase con el código %.', upper(btrim(p_codigo)); end if;
  if a.estado = 'fin' then raise exception 'Esa clase ya terminó.'; end if;
  ap := br_apodo(p_apodo);
  if exists (select 1 from br_miembros m join br_salas x on x.codigo = m.codigo where x.aula = a.codigo and lower(m.apodo) = lower(ap)) then
    raise exception 'Ya hay alguien con ese apodo en la clase. Escoge otro.';
  end if;
  for f in 1 .. a.flotas loop
    select count(*) into cnt from br_miembros m join br_salas x on x.codigo = m.codigo
     where x.aula = a.codigo and x.par = (f - 1) / 2 and m.lado = (f - 1) % 2 + 1;
    if best is null or cnt < n then best := f; n := cnt; end if;
  end loop;
  if n >= 40 then raise exception 'La clase ya está llena.'; end if;
  select * into s from br_salas where aula = a.codigo and par = (best - 1) / 2 for update;
  l := (best - 1) % 2 + 1;
  insert into br_miembros (codigo, lado, puesto, apodo) values (s.codigo, l, n + 1, ap) returning token into t;
  update br_salas set version = version + 1 where codigo = s.codigo;
  update br_aulas set version = version + 1 where codigo = a.codigo;
  return jsonb_build_object('codigo', s.codigo, 'token', t, 'lado', l, 'puesto', n + 1, 'aula', a.codigo, 'flota', best);
end $$;

-- El profesor empieza: manda una flota al azar por cada flota de la clase (su pantalla no las muestra).
create or replace function br_aula_empezar(p_codigo text, p_token uuid, p_flotas jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a br_aulas; s br_salas; f int; l int;
begin
  a := br_aula_profe(p_codigo, p_token);
  if a.estado <> 'esperando' then raise exception 'La partida ya empezó.'; end if;
  if jsonb_typeof(p_flotas) <> 'array' or jsonb_array_length(p_flotas) <> a.flotas then raise exception 'Faltan flotas.'; end if;
  for f in 1 .. a.flotas loop
    if not exists (select 1 from br_miembros m join br_salas x on x.codigo = m.codigo
                    where x.aula = a.codigo and x.par = (f - 1) / 2 and m.lado = (f - 1) % 2 + 1) then
      raise exception 'La flota % todavía no tiene estudiantes.', f;
    end if;
  end loop;
  for s in select * from br_salas where aula = a.codigo loop
    for l in 1 .. 2 loop
      f := s.par * 2 + l;
      insert into br_jugadores (codigo, lado, apodo, flota, energia, turnos)
        values (s.codigo, l, 'Flota ' || f, br_validar_flota(p_flotas->(f - 1), br_n(a.rango)), case when l = 1 then 16 else 8 end, case when l = 1 then 1 else 0 end);
    end loop;
    update br_salas set estado = 'jugando', turno = 1, turno_desde = now(), ronda = 1, version = version + 1 where codigo = s.codigo;
  end loop;
  update br_aulas set estado = 'jugando', fin_en = now() + make_interval(mins => a.minutos), version = version + 1 where codigo = a.codigo;
  return '{}'::jsonb;
end $$;

-- Pausar o seguir. Al seguir, el reloj de la clase y el del turno siguen donde iban.
create or replace function br_aula_pausa(p_codigo text, p_token uuid, p_pausar boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a br_aulas; d interval;
begin
  a := br_aula_profe(p_codigo, p_token);
  perform br_aula_revisar(a.codigo);
  select * into a from br_aulas where codigo = a.codigo;
  if p_pausar and a.estado = 'jugando' then
    update br_aulas set estado = 'pausa', pausa_desde = now(), version = version + 1 where codigo = a.codigo;
    update br_salas set estado = 'pausa', version = version + 1 where aula = a.codigo and estado = 'jugando';
  elsif not p_pausar and a.estado = 'pausa' then
    d := now() - a.pausa_desde;
    update br_aulas set estado = 'jugando', fin_en = fin_en + d, pausa_desde = null, version = version + 1 where codigo = a.codigo;
    update br_salas set estado = 'jugando', turno_desde = turno_desde + d, version = version + 1 where aula = a.codigo and estado = 'pausa';
  end if;
  return '{}'::jsonb;
end $$;

-- Pasa el turno de capitán al siguiente estudiante de la flota (por si el capitán no está mirando el celular).
create or replace function br_aula_saltar(p_codigo text, p_token uuid, p_par int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a br_aulas; s br_salas;
begin
  a := br_aula_profe(p_codigo, p_token);
  select * into s from br_salas where aula = a.codigo and par = p_par for update;
  if s.estado not in ('jugando', 'pausa') then raise exception 'Esa partida no está en juego.'; end if;
  update br_jugadores set salto = salto + 1 where codigo = s.codigo and lado = s.turno;
  update br_salas set turno_desde = case when estado = 'jugando' then now() else turno_desde end, version = version + 1 where codigo = s.codigo;
  return '{}'::jsonb;
end $$;

-- Muestra en grande una propuesta de la flota que está en turno (p_puesto nulo la quita).
create or replace function br_aula_destacar(p_codigo text, p_token uuid, p_par int, p_puesto int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a br_aulas; s br_salas; d jsonb;
begin
  a := br_aula_profe(p_codigo, p_token);
  if p_puesto is not null then
    select * into s from br_salas where aula = a.codigo and par = p_par;
    select jsonb_build_object('par', p_par, 'flota', s.par * 2 + p.lado, 'apodo', m.apodo, 'lineas', p.lineas, 'texto', p.texto) into d
      from br_propuestas p join br_miembros m on m.codigo = p.codigo and m.lado = p.lado and m.puesto = p.puesto
      join br_jugadores j on j.codigo = p.codigo and j.lado = p.lado
     where p.codigo = s.codigo and p.lado = s.turno and p.turno = j.turnos and p.puesto = p_puesto;
    if d is null then raise exception 'Esa propuesta ya no está.'; end if;
  end if;
  update br_aulas set destacada = d, version = version + 1 where codigo = a.codigo;
  return '{}'::jsonb;
end $$;

create or replace function br_aula_terminar(p_codigo text, p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a br_aulas;
begin
  a := br_aula_profe(p_codigo, p_token);
  if a.estado = 'esperando' then raise exception 'La partida todavía no empieza.'; end if;
  perform br_aula_cerrar(a.codigo);
  return '{}'::jsonb;
end $$;

-- Lo que proyecta el profesor: las partidas sin la posición de los barcos (solo los hundidos), los estudiantes y el reloj.
create or replace function br_aula_estado(p_codigo text, p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a br_aulas; s br_salas; partidas jsonb := '[]'; alumnos jsonb; lados jsonb; j br_jugadores; cap int; capn text;
        props jsonb; ev jsonb; l int;
begin
  a := br_aula_profe(p_codigo, p_token);
  for s in select * from br_salas where aula = a.codigo order by par loop perform br_aplicar_tiempo(s.codigo); end loop;
  select * into a from br_aulas where codigo = a.codigo;
  for s in select * from br_salas where aula = a.codigo order by par loop
    lados := '[]'; capn := null; props := '[]';
    for l in 1 .. 2 loop
      select * into j from br_jugadores where codigo = s.codigo and lado = l;
      if j.codigo is not null then
        lados := lados || jsonb_build_array(jsonb_build_object('lado', l, 'flota', s.par * 2 + l, 'nombre', j.apodo, 'marcas', j.marcas,
                   'energia', j.energia, 'cartas', j.cartas, 'tocados', j.tocados, 'disparos', j.disparos, 'gasto', j.gasto, 'ultimo', j.ultimo,
                   'barcos', coalesce((select jsonb_agg(b) from jsonb_array_elements(j.flota) b where s.estado = 'fin' or (b->>'hundido')::boolean), '[]')));
        if s.turno = l and s.estado in ('jugando', 'pausa') then
          cap := br_capitan(j.turnos + j.salto, br_rotan(s.codigo, l));
          select apodo into capn from br_miembros where codigo = s.codigo and lado = l and puesto = cap;
          select coalesce(jsonb_agg(jsonb_build_object('puesto', p.puesto, 'apodo', m.apodo, 'lineas', p.lineas, 'texto', p.texto) order by p.creado), '[]')
            into props from br_propuestas p join br_miembros m on m.codigo = p.codigo and m.lado = p.lado and m.puesto = p.puesto
           where p.codigo = s.codigo and p.lado = l and p.turno = j.turnos;
        end if;
      end if;
    end loop;
    select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'lado', e.lado, 'tipo', e.tipo, 'datos', e.datos) order by e.id), '[]')
      into ev from (select * from br_eventos where codigo = s.codigo and tipo <> 'frase' order by id desc limit 8) e;
    partidas := partidas || jsonb_build_array(jsonb_build_object('par', s.par, 'estado', s.estado, 'turno', s.turno, 'ronda', s.ronda,
      'ganador', s.ganador, 'version', s.version, 'capitan', capn, 'propuestas', props, 'lados', lados, 'eventos', ev,
      'segundos', case when s.estado = 'jugando' and s.reloj then greatest(0, br_segundos(s.tam) - floor(extract(epoch from now() - s.turno_desde))::int)
                       when s.estado = 'pausa' and s.reloj then greatest(0, br_segundos(s.tam) - floor(extract(epoch from a.pausa_desde - s.turno_desde))::int) end));
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('flota', x.par * 2 + m.lado, 'apodo', m.apodo, 'puesto', m.puesto) order by x.par, m.lado, m.puesto), '[]')
    into alumnos from br_miembros m join br_salas x on x.codigo = m.codigo where x.aula = a.codigo;
  return jsonb_build_object('codigo', a.codigo, 'rango', a.rango, 'flotas', a.flotas, 'minutos', a.minutos, 'estado', a.estado,
    'reloj', (select reloj from br_salas where aula = a.codigo limit 1),
    'restante', case when a.estado = 'jugando' then greatest(0, floor(extract(epoch from a.fin_en - now()))::int)
                     when a.estado = 'pausa' then greatest(0, floor(extract(epoch from a.fin_en - a.pausa_desde))::int) end,
    'destacada', a.destacada, 'alumnos', alumnos, 'partidas', partidas,
    'version', a.version + coalesce((select sum(version) from br_salas where aula = a.codigo), 0));
end $$;

-- El reporte: lo que escribió cada estudiante. Solo apodos.
create or replace function br_aula_reporte(p_codigo text, p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a br_aulas;
begin
  a := br_aula_profe(p_codigo, p_token);
  return jsonb_build_object('codigo', a.codigo, 'rango', a.rango,
    'alumnos', coalesce((select jsonb_agg(jsonb_build_object('flota', x.par * 2 + m.lado, 'apodo', m.apodo) order by x.par, m.lado, m.puesto)
                           from br_miembros m join br_salas x on x.codigo = m.codigo where x.aula = a.codigo), '[]'),
    'registro', coalesce((select jsonb_agg(jsonb_build_object('apodo', r.apodo, 'flota', r.flota, 'tipo', r.tipo, 'forma', r.forma, 'texto', r.texto,
                           'valida', r.valida, 'error', r.error, 'de', r.de, 'tocados', r.tocados, 'creado', r.creado) order by r.id)
                           from br_registro r where r.aula = a.codigo), '[]'));
end $$;

-- Borra la clase, sus partidas y su registro.
create or replace function br_aula_borrar(p_codigo text, p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a br_aulas;
begin
  a := br_aula_profe(p_codigo, p_token);
  delete from br_aulas where codigo = a.codigo;
  return '{}'::jsonb;
end $$;

-- Solo estas funciones br_ quedan abiertas al navegador: las del juego (info_sala, crear_sala, unirse, estado, disparar,
-- torpedo, sonar, pasar, proponer, frase, intento) y las del modo aula (aula_crear, aula_unirse, aula_empezar, aula_pausa,
-- aula_saltar, aula_destacar, aula_terminar, aula_estado, aula_reporte, aula_borrar). Las demás funciones br_ quedan
-- cerradas. No toca ninguna otra función de tu proyecto.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
            where ns.nspname = 'public' and p.proname like 'br\_%' loop
    execute format('revoke execute on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke execute on function %s from anon, authenticated', f.sig);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function br_info_sala(text), br_crear_sala(text, int, boolean, jsonb, int), br_unirse(text, text, jsonb, int),
             br_estado(text, uuid), br_disparar(text, uuid, jsonb, int, text, text, int), br_torpedo(text, uuid, jsonb),
             br_sonar(text, uuid, jsonb), br_pasar(text, uuid), br_proponer(text, uuid, jsonb, text, text), br_frase(text, uuid, int),
             br_intento(text, uuid, text, text, text),
             br_aula_crear(int, int, int, boolean), br_aula_unirse(text, text), br_aula_empezar(text, uuid, jsonb),
             br_aula_pausa(text, uuid, boolean), br_aula_saltar(text, uuid, int), br_aula_destacar(text, uuid, int, int),
             br_aula_terminar(text, uuid), br_aula_estado(text, uuid), br_aula_reporte(text, uuid), br_aula_borrar(text, uuid)
             to anon, authenticated';
  end if;
end $$;
