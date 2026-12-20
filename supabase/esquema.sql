-- Batalla de Rectas: 1 contra 1 en línea.
-- Pega todo este archivo en el SQL Editor de tu proyecto de Supabase y pulsa Run.
-- Se puede correr otra vez sin problema: borra y vuelve a crear las tablas y funciones del juego
-- (las partidas en curso se pierden).
--
-- Cómo protege las flotas: las tablas tienen RLS activado y ninguna política, así que desde el
-- navegador nadie puede leerlas. El navegador solo llama a las funciones br_* de abajo, que corren
-- en el servidor, revisan turno y energía, y devuelven tocado, agua o eco. La flota rival solo se
-- revela cuando un barco se hunde o cuando termina la partida.

drop table if exists br_propuestas, br_miembros, br_eventos, br_jugadores, br_salas cascade;
drop function if exists br_disparar(text, uuid, jsonb);
drop function if exists br_disparar(text, uuid, jsonb, int, text);
drop function if exists br_crear_sala(text, int, boolean, jsonb);
drop function if exists br_unirse(text, text, jsonb);
drop function if exists br_resolver(text, int, jsonb, int, text, jsonb, int, int, text);
drop function if exists br_yo(text, uuid);

create table br_salas (
  codigo      text primary key,
  rango       int  not null check (rango between 1 and 5),
  reloj       boolean not null default true,
  estado      text not null default 'esperando' check (estado in ('esperando','jugando','fin')),
  turno       int check (turno in (1,2)),
  turno_desde timestamptz,
  ronda       int not null default 0,
  ganador     int,
  version     int not null default 0,
  tam         int not null default 1 check (tam between 1 and 3),  -- jugadores por equipo: 1 es el 1 contra 1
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
  primary key (codigo, lado)
);

-- Las personas de cada lado. En el 1 contra 1 hay una por lado.
create table br_miembros (
  codigo  text not null references br_salas on delete cascade,
  lado    int  not null check (lado in (1,2)),
  puesto  int  not null check (puesto between 1 and 3),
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
  creado  timestamptz not null default now(),
  primary key (codigo, lado, turno, puesto)
);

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
revoke all on br_salas, br_jugadores, br_eventos, br_miembros, br_propuestas from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on br_salas, br_jugadores, br_eventos, br_miembros, br_propuestas from anon, authenticated';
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
    exit when not exists (select 1 from br_salas where codigo = c);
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

create or replace function br_frases() returns text[] language sql immutable as $$
  select array['Esa sale muy cara', 'Prueba con pendiente negativa', 'Prueba con pendiente positiva',
               'Busquemos una recta empinada', 'Ahí ya disparamos', '¡Buena! Dispara esa',
               'Usemos una carta', 'Guardemos energía'] $$;

-- Si el turno pasó de 40 segundos (y la sala tiene reloj), lo pasa.
create or replace function br_aplicar_tiempo(p_codigo text) returns void language plpgsql as $$
declare s br_salas;
begin
  select * into s from br_salas where codigo = p_codigo for update;
  if s.estado = 'jugando' and s.reloj and now() > s.turno_desde + make_interval(secs => br_segundos(s.tam) + 1) then
    insert into br_eventos (codigo, lado, tipo) values (p_codigo, s.turno, 'tiempo');
    perform br_cambiar_turno(p_codigo);
  end if;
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
declare s br_salas; a text; eq jsonb;
begin
  select * into s from br_salas where codigo = upper(btrim(p_codigo));
  if not found then raise exception 'No hay ninguna sala con el código %.', upper(btrim(p_codigo)); end if;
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
  if not found then raise exception 'No hay ninguna sala con el código %.', upper(btrim(p_codigo)); end if;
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
  cap := br_capitan(coalesce(yo.turnos, 0), s.tam);
  select coalesce(jsonb_agg(jsonb_build_object('puesto', p.puesto, 'apodo', m.apodo, 'lineas', p.lineas, 'texto', p.texto,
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
    'ganador', case when s.ganador is null then null when s.ganador = me.lado then 'yo' else 'rival' end,
    'propuestas', props,
    'yo', case when yo.codigo is null then null else jsonb_build_object('apodo', yo.apodo, 'flota', yo.flota, 'marcas', yo.marcas, 'energia', yo.energia,
          'cartas', yo.cartas, 'disparos', yo.disparos, 'gasto', yo.gasto, 'tocados', yo.tocados, 'ultimo', yo.ultimo,
          'informes', yo.informes) end,
    'rival', case when ri.codigo is null then null else jsonb_build_object('apodo', ri.apodo, 'barcos', hund, 'marcas', ri.marcas,
          'energia', ri.energia, 'cartas', ri.cartas, 'disparos', ri.disparos, 'gasto', ri.gasto, 'tocados', ri.tocados, 'ultimo', ri.ultimo) end,
    'eventos', ev);
end $$;

-- Un miembro del equipo le propone una recta al capitán del turno (una propuesta por persona y turno; la última vale).
create or replace function br_proponer(p_codigo text, p_token uuid, p_lineas jsonb, p_texto text default null) returns jsonb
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
  insert into br_propuestas (codigo, lado, turno, puesto, lineas, texto)
    values (s.codigo, me.lado, yo.turnos, me.puesto, lineas, nullif(left(regexp_replace(btrim(coalesce(p_texto, '')), '\s+', ' ', 'g'), 40), ''))
    on conflict (codigo, lado, turno, puesto) do update set lineas = excluded.lineas, texto = excluded.texto, creado = now();
  update br_salas set version = version + 1 where codigo = s.codigo;
  return jsonb_build_object('lineas', lineas);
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
  if s.estado <> 'jugando' then raise exception 'La partida no está en juego.'; end if;
  if s.turno <> me.lado then raise exception 'No es tu turno.'; end if;
  perform 1 from br_jugadores where codigo = s.codigo for update;
  select * into yo from br_jugadores where codigo = s.codigo and lado = me.lado;
  if br_capitan(yo.turnos, s.tam) <> me.puesto then raise exception 'En este turno dispara el capitán. Tú puedes proponerle una recta.'; end if;
  return s;
end $$;

create or replace function br_disparar(p_codigo text, p_token uuid, p_lineas jsonb, p_prediccion int default null, p_texto text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s br_salas; yo br_jugadores; n int; lineas jsonb := '[]'; l jsonb; c int := 0; pts jsonb; bono int := 0; txt text;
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
  return br_resolver(s.codigo, yo.lado, pts, c, 'disparo', lineas,
                     case when jsonb_array_length(lineas) = 2 then 1 else 0 end, bono, txt, (br_miembro(p_codigo, p_token)).apodo);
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
  return br_resolver(s.codigo, yo.lado, jsonb_build_array(jsonb_build_object('x', x, 'y', y, 'incl', true)), 2, 'torpedo',
                     jsonb_build_array(l1, l2), 1, 0, null, (br_miembro(p_codigo, p_token)).apodo);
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

-- Solo diez funciones br_ quedan abiertas al navegador (info_sala, crear_sala, unirse, estado, disparar, torpedo, sonar,
-- pasar, proponer y frase). Las demás funciones br_ quedan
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
             br_estado(text, uuid), br_disparar(text, uuid, jsonb, int, text), br_torpedo(text, uuid, jsonb),
             br_sonar(text, uuid, jsonb), br_pasar(text, uuid), br_proponer(text, uuid, jsonb, text), br_frase(text, uuid, int)
             to anon, authenticated';
  end if;
end $$;
