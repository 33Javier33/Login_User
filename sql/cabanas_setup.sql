-- ═══════════════════════════════════════════════════════════════════════
-- CABAÑAS REFUGIO DEL LLANQUIHUE — Tablas, seguridad y fotos
-- Proyecto SOC (teemahksasdougehrcly) — la misma base de socios-comicion.
--
-- Todo lleva el prefijo cab_ para no mezclarse con las tablas de socios.
--
-- CÓMO APLICARLO
--   1. Supabase → SQL Editor → pegar este archivo completo → Run.
--      Se puede repetir sin miedo: usa IF NOT EXISTS / OR REPLACE.
--   2. Correr sql/clave_admin.sql con tu clave de 6 números y entrar a
--      /admin.html con carlospn.interactive@gmail.com y esa clave.
--
-- SEGURIDAD (resumen)
--   · Cualquiera puede VER cabañas, fotos, enlaces, ajustes y reseñas
--     aprobadas — es lo que muestra la página pública.
--   · Nadie desde la página pública puede LEER las reservas (traen nombre,
--     teléfono y correo de los huéspedes). La página solo consulta las fechas
--     ocupadas con cab_ocupacion(), que no devuelve datos personales.
--   · Las reservas se crean únicamente con cab_crear_reserva(): valida fechas,
--     capacidad y choques, y calcula el total en el servidor (el navegador no
--     puede inventar el precio).
--   · Solo los correos listados en cab_admins, con sesión iniciada en
--     Supabase Auth (código de 6 dígitos al correo), pueden modificar algo.
-- ═══════════════════════════════════════════════════════════════════════

-- ── Administradores ─────────────────────────────────────────────────────
create table if not exists public.cab_admins (
    email   text primary key,
    creado  timestamptz not null default now()
);
alter table public.cab_admins enable row level security;
-- Sin políticas: nadie la lee ni la escribe desde la app. Se maneja aquí.

create or replace function public.cab_es_admin()
returns boolean
language sql stable security definer
set search_path = public, auth
as $$
    select exists (
        select 1
          from auth.users u
          join public.cab_admins a on lower(a.email) = lower(u.email)
         where u.id = auth.uid()
           and u.email_confirmed_at is not null
    );
$$;
revoke all on function public.cab_es_admin() from public;
grant execute on function public.cab_es_admin() to anon, authenticated;

-- ── Ajustes del sitio (una sola fila) ───────────────────────────────────
create table if not exists public.cab_ajustes (
    id                  int primary key default 1 check (id = 1),
    nombre_sitio        text not null default 'Refugio del Llanquihue',
    whatsapp            text not null default '',   -- solo dígitos, con código país: 56912345678
    email               text not null default '',
    direccion           text not null default '',
    gps_lat             numeric(9,6),
    gps_lng             numeric(9,6),
    politica_uso        text not null default '',
    contrato_reserva    text not null default '',
    textos_actualizados timestamptz not null default now(),
    actualizado         timestamptz not null default now()
);
alter table public.cab_ajustes enable row level security;
-- Textos editables de la página (títulos, portada, horarios…)
alter table public.cab_ajustes add column if not exists textos jsonb not null default '{}'::jsonb;
-- Abono para reservar: % del total. Datos de transferencia que ve el huésped.
alter table public.cab_ajustes add column if not exists abono_pct  int  not null default 30;
alter table public.cab_ajustes add column if not exists datos_pago text not null default '';
-- Horas que tiene el cliente para subir el comprobante del abono (0 = sin límite)
alter table public.cab_ajustes add column if not exists plazo_abono_horas int not null default 24;

-- ── Cabañas ─────────────────────────────────────────────────────────────
create table if not exists public.cab_cabanas (
    id              text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
    nombre          text not null,
    lema            text not null default '',
    descripcion     text not null default '',
    capacidad       int  not null default 2 check (capacidad between 1 and 30),
    dormitorios     int  not null default 1 check (dormitorios between 0 and 20),
    banos           int  not null default 1 check (banos between 0 and 20),
    precio_noche    int  not null default 0 check (precio_noche >= 0),
    aseo            int  not null default 0 check (aseo >= 0),
    etiqueta        text not null default 'Disponible',
    amenidades      jsonb not null default '[]'::jsonb,  -- [{icon, label}]
    fotos           jsonb not null default '[]'::jsonb,  -- [{url, path, caption}]
    activa          boolean not null default true,
    orden           int not null default 0,
    creado          timestamptz not null default now(),
    actualizado     timestamptz not null default now()
);
alter table public.cab_cabanas enable row level security;

-- ── Enlaces a otras páginas (Airbnb, Booking, Instagram…) ───────────────
-- cabana_id NULL = enlace general del refugio (se muestra en el pie).
create table if not exists public.cab_enlaces (
    id          uuid primary key default gen_random_uuid(),
    cabana_id   text references public.cab_cabanas(id) on delete cascade,
    titulo      text not null,
    url         text not null check (url ~* '^https?://'),
    icono       text not null default 'web',
    orden       int  not null default 0,
    activo      boolean not null default true,
    creado      timestamptz not null default now()
);
alter table public.cab_enlaces enable row level security;

-- ── Reservas ────────────────────────────────────────────────────────────
create table if not exists public.cab_reservas (
    id                uuid primary key default gen_random_uuid(),
    codigo            text not null unique,
    cabana_id         text not null references public.cab_cabanas(id) on delete restrict,
    cabana_nombre     text not null,
    checkin           date not null,
    checkout          date not null,
    noches            int  not null,
    hora_llegada      text not null default '',
    adultos           int  not null default 1,
    ninos             int  not null default 0,
    tinaja            boolean not null default false,
    nombre            text not null,
    telefono          text not null default '',
    email             text not null default '',
    notas             text not null default '',
    total             int  not null default 0,
    estado            text not null default 'pendiente'
                      check (estado in ('pendiente','confirmada','cancelada','completada')),
    origen            text not null default 'web'
                      check (origen in ('web','whatsapp','airbnb','booking','telefono','otro')),
    nota_admin        text not null default '',
    acepto_textos     boolean not null default false,
    acepto_at         timestamptz,
    textos_version    timestamptz,
    contrato_snapshot text not null default '',
    creado            timestamptz not null default now(),
    actualizado       timestamptz not null default now(),
    check (checkout > checkin)
);
create index if not exists cab_reservas_cabana_fechas on public.cab_reservas (cabana_id, checkin, checkout);
create index if not exists cab_reservas_estado on public.cab_reservas (estado);
alter table public.cab_reservas enable row level security;
-- Abono (se paga para reservar) y saldo (total - abono, se paga al llegar)
alter table public.cab_reservas add column if not exists abono_pct     int  not null default 0;
alter table public.cab_reservas add column if not exists abono_monto   int  not null default 0;   -- lo que corresponde pagar
alter table public.cab_reservas add column if not exists abono_pagado  int  not null default 0;   -- lo que efectivamente se recibió
alter table public.cab_reservas add column if not exists abono_fecha   date;
alter table public.cab_reservas add column if not exists abono_medio   text not null default '';
alter table public.cab_reservas add column if not exists saldo_pagado  boolean not null default false;
alter table public.cab_reservas add column if not exists comprobante_enviado_at timestamptz;
-- Comprobante de transferencia del abono (lo sube el cliente o el admin)
alter table public.cab_reservas add column if not exists abono_comprobante    text not null default '';
alter table public.cab_reservas add column if not exists abono_comprobante_at timestamptz;
alter table public.cab_reservas add column if not exists motivo_cancelacion   text not null default '';
-- Cancelación: quién canceló, cuándo, y si corresponde devolver el abono (regla de 24 h)
alter table public.cab_reservas add column if not exists cancelada_por         text not null default '';
alter table public.cab_reservas add column if not exists cancelada_at          timestamptz;
alter table public.cab_reservas add column if not exists reembolso_corresponde boolean;
alter table public.cab_reservas add column if not exists abono_devuelto        boolean not null default false;

-- Datos privados del admin (servicio de correo). Nadie más los puede leer.
create table if not exists public.cab_privado (
    id           int primary key default 1 check (id = 1),
    correo_url   text not null default '',
    correo_clave text not null default ''
);
alter table public.cab_privado enable row level security;
insert into public.cab_privado (id) values (1) on conflict (id) do nothing;

-- ── Reseñas (se publican solo cuando el administrador las aprueba) ──────
create table if not exists public.cab_resenas (
    id            uuid primary key default gen_random_uuid(),
    nombre        text not null check (char_length(nombre) between 2 and 80),
    cabana_nombre text not null default '' check (char_length(cabana_nombre) <= 120),
    calificacion  int  not null check (calificacion between 1 and 5),
    comentario    text not null check (char_length(comentario) between 5 and 1500),
    aprobada      boolean not null default false,
    creado        timestamptz not null default now()
);
alter table public.cab_resenas enable row level security;

-- ═══════════════════════════════════════════════════════════════════════
-- POLÍTICAS RLS
-- ═══════════════════════════════════════════════════════════════════════

-- Ajustes: todos leen, solo admin modifica
drop policy if exists cab_ajustes_leer   on public.cab_ajustes;
drop policy if exists cab_ajustes_admin  on public.cab_ajustes;
create policy cab_ajustes_leer  on public.cab_ajustes for select to anon, authenticated using (true);
create policy cab_ajustes_admin on public.cab_ajustes for all    to authenticated
    using (public.cab_es_admin()) with check (public.cab_es_admin());

-- Cabañas: todos leen las activas; admin todo
drop policy if exists cab_cabanas_leer  on public.cab_cabanas;
drop policy if exists cab_cabanas_admin on public.cab_cabanas;
create policy cab_cabanas_leer  on public.cab_cabanas for select to anon, authenticated using (activa or public.cab_es_admin());
create policy cab_cabanas_admin on public.cab_cabanas for all    to authenticated
    using (public.cab_es_admin()) with check (public.cab_es_admin());

-- Enlaces: todos leen los activos; admin todo
drop policy if exists cab_enlaces_leer  on public.cab_enlaces;
drop policy if exists cab_enlaces_admin on public.cab_enlaces;
create policy cab_enlaces_leer  on public.cab_enlaces for select to anon, authenticated using (activo or public.cab_es_admin());
create policy cab_enlaces_admin on public.cab_enlaces for all    to authenticated
    using (public.cab_es_admin()) with check (public.cab_es_admin());

-- Datos privados: SOLO admin
drop policy if exists cab_privado_admin on public.cab_privado;
create policy cab_privado_admin on public.cab_privado for all to authenticated
    using (public.cab_es_admin()) with check (public.cab_es_admin());

-- Reservas: SOLO admin. El público crea con cab_crear_reserva().
drop policy if exists cab_reservas_admin on public.cab_reservas;
create policy cab_reservas_admin on public.cab_reservas for all to authenticated
    using (public.cab_es_admin()) with check (public.cab_es_admin());

-- Reseñas: el público ve las aprobadas y puede enviar nuevas (quedan ocultas)
drop policy if exists cab_resenas_leer     on public.cab_resenas;
drop policy if exists cab_resenas_enviar   on public.cab_resenas;
drop policy if exists cab_resenas_admin    on public.cab_resenas;
create policy cab_resenas_leer   on public.cab_resenas for select to anon, authenticated using (aprobada or public.cab_es_admin());
-- (el público ya no inserta directo: usa cab_enviar_resena, que tiene límite)
create policy cab_resenas_admin  on public.cab_resenas for all    to authenticated
    using (public.cab_es_admin()) with check (public.cab_es_admin());

-- ═══════════════════════════════════════════════════════════════════════
-- FUNCIONES PÚBLICAS
-- ═══════════════════════════════════════════════════════════════════════

-- Fechas ocupadas (sin datos personales)
-- ═══════════════════════════════════════════════════════════════════════
-- SEGURIDAD: LÍMITE DE PETICIONES POR CONEXIÓN (anti-abuso / ataques)
-- Cuenta cuántas veces cada conexión (IP que informa Supabase) usa cada acción
-- en una ventana de tiempo. Al pasarse, la acción se rechaza con un mensaje.
-- ═══════════════════════════════════════════════════════════════════════
create table if not exists public.cab_limites (
    clave   text not null,
    ventana timestamptz not null,
    cuenta  int not null default 0,
    primary key (clave, ventana)
);
alter table public.cab_limites enable row level security;   -- sin políticas: solo por funciones

create or replace function public.cab_ip()
returns text language sql stable as $$
    select coalesce(
        nullif(btrim(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1)), ''),
        nullif(current_setting('request.headers', true)::json ->> 'x-real-ip', ''),
        'sin-ip');
$$;

-- true si todavía está dentro del límite (y lo cuenta); false si se pasó
create or replace function public.cab_dentro_limite(p_accion text, p_max int, p_minutos int)
returns boolean language plpgsql security definer set search_path = public as $$
declare
    v_ventana timestamptz := to_timestamp(floor(extract(epoch from now()) / (p_minutos * 60)) * (p_minutos * 60));
    v_cuenta int;
begin
    -- Sin IP conocida no se limita (si no, todos compartirían el mismo contador)
    if public.cab_ip() = 'sin-ip' then return true; end if;
    insert into public.cab_limites as l (clave, ventana, cuenta)
    values (p_accion || '|' || public.cab_ip(), v_ventana, 1)
    on conflict (clave, ventana) do update set cuenta = l.cuenta + 1
    returning cuenta into v_cuenta;
    if random() < 0.01 then delete from public.cab_limites where ventana < now() - interval '2 days'; end if;
    return v_cuenta <= p_max;
end;
$$;
revoke all on function public.cab_dentro_limite(text, int, int) from public, anon, authenticated;

create or replace function public.cab_limitar(p_accion text, p_max int, p_minutos int)
returns void language plpgsql security definer set search_path = public as $$
begin
    if not public.cab_dentro_limite(p_accion, p_max, p_minutos) then
        raise exception 'Demasiados intentos desde tu conexión. Espera unos minutos y vuelve a intentar.' using errcode = 'P0429';
    end if;
end;
$$;
revoke all on function public.cab_limitar(text, int, int) from public, anon, authenticated;

-- ═══════════════════════════════════════════════════════════════════════
-- MUCHA DEMANDA: varias personas eligiendo las mismas fechas a la vez
--  1) Quien elige primero unas fechas se las "aparta" 10 minutos mientras
--     llena el formulario (cab_retener). Los demás las ven "en proceso".
--  2) Una solicitud sin comprobante de abono se anula sola al vencer el
--     plazo (cab_ajustes.plazo_abono_horas) y las fechas se liberan.
--  3) cab_crear_reserva vuelve a revisar todo bajo un candado por cabaña:
--     aunque dos personas envíen en el mismo segundo, solo una gana.
-- ═══════════════════════════════════════════════════════════════════════
create table if not exists public.cab_retenciones (
    sesion     text primary key,
    cabana_id  text not null references public.cab_cabanas(id) on delete cascade,
    checkin    date not null,
    checkout   date not null,
    expira     timestamptz not null
);
alter table public.cab_retenciones add column if not exists ip text not null default '';
alter table public.cab_retenciones enable row level security;   -- sin políticas: solo por funciones
create index if not exists cab_retenciones_cab on public.cab_retenciones (cabana_id, checkin, checkout);

-- ═══════════════════════════════════════════════════════════════════════
-- DÍAS BLOQUEADOS (reservas de Airbnb, Booking, mantención, uso personal…)
-- origen 'manual' = los bloquea el admin; 'ical' = importados solos desde el
-- calendario de Airbnb/Booking (cab_ical_fuentes). 'hasta' es el día de salida
-- (no se incluye), igual que checkout en las reservas.
-- ═══════════════════════════════════════════════════════════════════════
create table if not exists public.cab_bloqueos (
    id         uuid primary key default gen_random_uuid(),
    cabana_id  text not null references public.cab_cabanas(id) on delete cascade,
    desde      date not null,
    hasta      date not null,
    motivo     text not null default '',
    origen     text not null default 'manual' check (origen in ('manual', 'ical')),
    fuente     text not null default '',
    uid        text not null default '',
    creado     timestamptz not null default now(),
    check (hasta > desde)
);
create index if not exists cab_bloqueos_cab on public.cab_bloqueos (cabana_id, desde, hasta);
alter table public.cab_bloqueos enable row level security;
drop policy if exists cab_bloqueos_admin on public.cab_bloqueos;
create policy cab_bloqueos_admin on public.cab_bloqueos for all to authenticated
    using (public.cab_es_admin()) with check (public.cab_es_admin());

-- Calendarios externos a importar (enlace .ics de Airbnb, Booking, etc.)
create table if not exists public.cab_ical_fuentes (
    id          uuid primary key default gen_random_uuid(),
    cabana_id   text not null references public.cab_cabanas(id) on delete cascade,
    nombre      text not null default 'Airbnb',
    url         text not null check (url ~* '^https://'),
    ultima_sync timestamptz,
    ultimo_error text not null default '',
    eventos     int not null default 0,
    creado      timestamptz not null default now()
);
alter table public.cab_ical_fuentes enable row level security;
drop policy if exists cab_ical_fuentes_admin on public.cab_ical_fuentes;
create policy cab_ical_fuentes_admin on public.cab_ical_fuentes for all to authenticated
    using (public.cab_es_admin()) with check (public.cab_es_admin());

create or replace function public.cab_limpiar_vencidas()
returns void language plpgsql security definer set search_path = public as $$
declare v_horas int;
begin
    delete from public.cab_retenciones where expira < now();
    select coalesce(plazo_abono_horas, 0) into v_horas from public.cab_ajustes where id = 1;
    if v_horas > 0 then
        update public.cab_reservas
           set estado = 'cancelada', cancelada_por = 'sistema', cancelada_at = now(),
               motivo_cancelacion = 'No se recibió el comprobante del abono dentro de ' || v_horas || ' horas'
         where estado = 'pendiente' and origen = 'web' and abono_monto > 0
           and coalesce(abono_comprobante, '') = '' and coalesce(abono_pagado, 0) = 0
           and creado < now() - make_interval(hours => v_horas);
    end if;
end;
$$;
revoke all on function public.cab_limpiar_vencidas() from public;
grant execute on function public.cab_limpiar_vencidas() to anon, authenticated;

-- Fechas ocupadas (sin datos personales). tipo = 'reservada' | 'en_proceso'
drop function if exists public.cab_ocupacion();
drop function if exists public.cab_ocupacion(text);
create or replace function public.cab_ocupacion(p_sesion text default null)
returns table (cabana_id text, checkin date, checkout date, tipo text, expira timestamptz)
language plpgsql security definer
set search_path = public
as $$
begin
    perform public.cab_limpiar_vencidas();
    perform public.cab_ical_pedir_sync(false);     -- trae lo nuevo de Airbnb/Booking (máx. cada 15 min)
    return query
    select r.cabana_id, r.checkin, r.checkout, 'reservada'::text, null::timestamptz
      from public.cab_reservas r
     where r.estado in ('pendiente','confirmada')
       and r.checkout >= (now() at time zone 'America/Santiago')::date
    union all
    select b.cabana_id, b.desde, b.hasta, 'reservada'::text, null::timestamptz
      from public.cab_bloqueos b
     where b.hasta >= (now() at time zone 'America/Santiago')::date
    union all
    select h.cabana_id, h.checkin, h.checkout, 'en_proceso'::text, h.expira
      from public.cab_retenciones h
     where h.expira > now() and h.sesion is distinct from p_sesion
     order by 1, 2;
end;
$$;
revoke all on function public.cab_ocupacion(text) from public;
grant execute on function public.cab_ocupacion(text) to anon, authenticated;

-- Apartar fechas mientras se llena el formulario (10 min). p_cabana null = soltar.
create or replace function public.cab_retener(p_sesion text, p_cabana text, p_checkin date, p_checkout date)
returns table (ok boolean, motivo text, expira timestamptz)
language plpgsql security definer set search_path = public as $$
declare v_exp timestamptz := now() + interval '10 minutes';
begin
    if coalesce(length(p_sesion), 0) not between 16 and 64 then raise exception 'sesión no válida'; end if;
    if p_cabana is null or p_checkin is null or p_checkout is null or p_checkout <= p_checkin
       or p_checkin < (now() at time zone 'America/Santiago')::date or p_checkout - p_checkin > 60 then
        delete from public.cab_retenciones where sesion = p_sesion;
        return query select true, ''::text, null::timestamptz; return;
    end if;
    -- Seguridad: máx. 40 cambios cada 10 min y 2 apartados a la vez por conexión
    if not public.cab_dentro_limite('apartar', 40, 10)
       or (public.cab_ip() <> 'sin-ip' and (select count(*) from public.cab_retenciones h
            where h.ip = public.cab_ip() and h.sesion <> p_sesion and h.expira > now()) >= 2) then
        return query select false, 'limite'::text, null::timestamptz; return;
    end if;
    perform pg_advisory_xact_lock(hashtext('cab_reserva_' || p_cabana));
    perform public.cab_limpiar_vencidas();
    if exists (select 1 from public.cab_reservas r
                where r.cabana_id = p_cabana and r.estado in ('pendiente','confirmada')
                  and r.checkin < p_checkout and r.checkout > p_checkin)
       or exists (select 1 from public.cab_bloqueos b
                where b.cabana_id = p_cabana and b.desde < p_checkout and b.hasta > p_checkin) then
        delete from public.cab_retenciones where sesion = p_sesion;
        return query select false, 'reservada'::text, null::timestamptz; return;
    end if;
    if exists (select 1 from public.cab_retenciones h
                where h.cabana_id = p_cabana and h.sesion <> p_sesion and h.expira > now()
                  and h.checkin < p_checkout and h.checkout > p_checkin) then
        delete from public.cab_retenciones where sesion = p_sesion;
        return query select false, 'en_proceso'::text,
            (select min(h.expira) from public.cab_retenciones h
              where h.cabana_id = p_cabana and h.sesion <> p_sesion and h.expira > now()
                and h.checkin < p_checkout and h.checkout > p_checkin);
        return;
    end if;
    insert into public.cab_retenciones as h (sesion, cabana_id, checkin, checkout, expira, ip)
    values (p_sesion, p_cabana, p_checkin, p_checkout, v_exp, public.cab_ip())
    on conflict (sesion) do update set cabana_id = excluded.cabana_id, checkin = excluded.checkin,
                                       checkout = excluded.checkout, expira = excluded.expira, ip = excluded.ip;
    return query select true, ''::text, v_exp;
end;
$$;
revoke all on function public.cab_retener(text, text, date, date) from public;
grant execute on function public.cab_retener(text, text, date, date) to anon, authenticated;

-- Crear reserva desde la página pública
drop function if exists public.cab_crear_reserva(jsonb);
create or replace function public.cab_crear_reserva(p jsonb)
returns table (codigo text, total int, noches int, abono_monto int, abono_pct int, datos_pago text)
language plpgsql security definer
set search_path = public
as $$
declare
    v_cab      public.cab_cabanas%rowtype;
    v_aj       public.cab_ajustes%rowtype;
    v_in       date;
    v_out      date;
    v_noches   int;
    v_adultos  int;
    v_ninos    int;
    v_nombre   text := btrim(coalesce(p->>'nombre',''));
    v_tel      text := btrim(coalesce(p->>'telefono',''));
    v_email    text := btrim(coalesce(p->>'email',''));
    v_notas    text := btrim(coalesce(p->>'notas',''));
    v_hora     text := btrim(coalesce(p->>'hora_llegada',''));
    v_hoy      date := (now() at time zone 'America/Santiago')::date;
    v_total    int;
    v_codigo   text;
    v_intentos int := 0;
    v_pct      int := 0;
    v_abono    int := 0;
begin
    -- Seguridad: máx. 4 solicitudes por hora y 10 por día desde una misma conexión
    perform public.cab_limitar('reserva_h', 4, 60);
    perform public.cab_limitar('reserva_d', 10, 1440);
    if coalesce((p->>'acepto_textos')::boolean, false) is not true then
        raise exception 'Debes aceptar la política de uso y el contrato de reserva.';
    end if;

    select * into v_cab from public.cab_cabanas where id = p->>'cabana_id' and activa;
    if not found then raise exception 'La cabaña seleccionada no está disponible.'; end if;

    begin
        v_in  := (p->>'checkin')::date;
        v_out := (p->>'checkout')::date;
        v_adultos := coalesce((p->>'adultos')::int, 1);
        v_ninos   := coalesce((p->>'ninos')::int, 0);
    exception when others then
        raise exception 'Datos de fechas o huéspedes inválidos.';
    end;

    if v_in is null or v_out is null then raise exception 'Indica las fechas de llegada y salida.'; end if;
    if v_in < v_hoy then raise exception 'La fecha de llegada no puede ser anterior a hoy.'; end if;
    if v_out <= v_in then raise exception 'La salida debe ser al menos un día después de la llegada.'; end if;
    if v_in > v_hoy + 540 then raise exception 'Solo se aceptan reservas hasta 18 meses adelante.'; end if;
    v_noches := v_out - v_in;
    if v_noches > 60 then raise exception 'Para estadías de más de 60 noches escríbenos por WhatsApp.'; end if;
    if v_adultos < 1 or v_ninos < 0 then raise exception 'Número de huéspedes inválido.'; end if;
    if v_adultos + v_ninos > v_cab.capacidad then
        raise exception '% admite máximo % personas.', v_cab.nombre, v_cab.capacidad;
    end if;

    if char_length(v_nombre) < 3 or char_length(v_nombre) > 100 then raise exception 'Ingresa tu nombre y apellido.'; end if;
    if regexp_replace(v_tel, '\D', '', 'g') !~ '^\d{8,15}$' then raise exception 'Ingresa un teléfono válido (con código de país).'; end if;
    if v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 150 then raise exception 'Ingresa un correo válido.'; end if;
    if char_length(v_notas) > 1000 then raise exception 'Las notas son demasiado largas (máx. 1000 caracteres).'; end if;
    if char_length(v_hora) > 120 then v_hora := left(v_hora, 120); end if;

    -- Freno anti-abuso: máx. 3 reservas pendientes por teléfono en 24 h
    if (select count(*) from public.cab_reservas r
         where regexp_replace(r.telefono, '\D', '', 'g') = regexp_replace(v_tel, '\D', '', 'g')
           and r.estado = 'pendiente'
           and r.creado > now() - interval '24 hours') >= 3 then
        raise exception 'Ya tienes varias solicitudes pendientes. Escríbenos por WhatsApp para confirmarlas.';
    end if;

    -- Evitar dos reservas simultáneas de la misma cabaña (candado por cabaña)
    perform pg_advisory_xact_lock(hashtext('cab_reserva_' || v_cab.id));
    perform public.cab_limpiar_vencidas();
    if exists (select 1 from public.cab_reservas r
                where r.cabana_id = v_cab.id
                  and r.estado in ('pendiente','confirmada')
                  and r.checkin < v_out and r.checkout > v_in) then
        raise exception 'Lo sentimos: otra persona acaba de reservar esas fechas en %. Elige otro rango.', v_cab.nombre;
    end if;
    if exists (select 1 from public.cab_bloqueos b
                where b.cabana_id = v_cab.id and b.desde < v_out and b.hasta > v_in) then
        raise exception 'Esas fechas no están disponibles en %. Elige otro rango.', v_cab.nombre;
    end if;
    -- Fechas apartadas por OTRA persona que está llenando el formulario
    if exists (select 1 from public.cab_retenciones h
                where h.cabana_id = v_cab.id and h.expira > now()
                  and h.sesion is distinct from nullif(p->>'sesion', '')
                  and h.checkin < v_out and h.checkout > v_in) then
        raise exception 'Otra persona está reservando esas fechas en % en este momento. Elige otras o espera unos minutos.', v_cab.nombre;
    end if;

    v_total := v_cab.precio_noche * v_noches + v_cab.aseo;
    select * into v_aj from public.cab_ajustes where id = 1;
    v_pct   := least(greatest(coalesce(v_aj.abono_pct, 0), 0), 100);
    v_abono := round(v_total * v_pct / 100.0)::int;

    loop
        v_codigo := 'RL-' || upper(substr(md5(gen_random_uuid()::text), 1, 6));
        exit when not exists (select 1 from public.cab_reservas r where r.codigo = v_codigo);
        v_intentos := v_intentos + 1;
        if v_intentos > 10 then raise exception 'No se pudo generar el código, intenta de nuevo.'; end if;
    end loop;

    insert into public.cab_reservas (
        codigo, cabana_id, cabana_nombre, checkin, checkout, noches, hora_llegada,
        adultos, ninos, tinaja, nombre, telefono, email, notas, total,
        estado, origen, acepto_textos, acepto_at, textos_version, contrato_snapshot,
        abono_pct, abono_monto
    ) values (
        v_codigo, v_cab.id, v_cab.nombre, v_in, v_out, v_noches, v_hora,
        v_adultos, v_ninos, coalesce((p->>'tinaja')::boolean, false), v_nombre, v_tel, v_email, v_notas, v_total,
        'pendiente', 'web', true, now(), v_aj.textos_actualizados,
        coalesce(v_aj.politica_uso, '') || E'\n\n──────────\n\n' || coalesce(v_aj.contrato_reserva, ''),
        v_pct, v_abono
    );

    delete from public.cab_retenciones where sesion = nullif(p->>'sesion', '');
    return query select v_codigo, v_total, v_noches, v_abono, v_pct,
        case when v_abono > 0 then (select pv.datos_pago from public.cab_privado pv where pv.id = 1) else '' end;
end;
$$;
revoke all on function public.cab_crear_reserva(jsonb) from public;
grant execute on function public.cab_crear_reserva(jsonb) to anon, authenticated;

-- Marca de "actualizado" y versión de textos
create or replace function public.cab_tocar_actualizado()
returns trigger language plpgsql as $$
begin
    new.actualizado := now();
    return new;
end;
$$;

create or replace function public.cab_ajustes_version()
returns trigger language plpgsql as $$
begin
    new.actualizado := now();
    if new.politica_uso is distinct from old.politica_uso
       or new.contrato_reserva is distinct from old.contrato_reserva then
        new.textos_actualizados := now();
    end if;
    return new;
end;
$$;
drop trigger if exists cab_ajustes_upd  on public.cab_ajustes;
drop trigger if exists cab_cabanas_upd  on public.cab_cabanas;
drop trigger if exists cab_reservas_upd on public.cab_reservas;
create trigger cab_ajustes_upd  before update on public.cab_ajustes  for each row execute function public.cab_ajustes_version();
create trigger cab_cabanas_upd  before update on public.cab_cabanas  for each row execute function public.cab_tocar_actualizado();
create trigger cab_reservas_upd before update on public.cab_reservas for each row execute function public.cab_tocar_actualizado();

-- ═══════════════════════════════════════════════════════════════════════
-- FOTOS: bucket público 'cabanas' (lectura pública, subida solo admin)
-- ═══════════════════════════════════════════════════════════════════════
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cabanas', 'cabanas', true, 8388608, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
   set public = true,
       file_size_limit = 8388608,
       allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists cab_fotos_subir     on storage.objects;
drop policy if exists cab_fotos_modificar on storage.objects;
drop policy if exists cab_fotos_borrar    on storage.objects;
create policy cab_fotos_subir on storage.objects for insert to authenticated
    with check (bucket_id = 'cabanas' and public.cab_es_admin());
create policy cab_fotos_modificar on storage.objects for update to authenticated
    using (bucket_id = 'cabanas' and public.cab_es_admin())
    with check (bucket_id = 'cabanas' and public.cab_es_admin());
create policy cab_fotos_borrar on storage.objects for delete to authenticated
    using (bucket_id = 'cabanas' and public.cab_es_admin());

-- ═══════════════════════════════════════════════════════════════════════
-- COMPROBANTES DE ABONO: bucket PRIVADO 'abonos'
-- El cliente puede SUBIR (no ver ni borrar). Solo el admin puede verlos.
-- ═══════════════════════════════════════════════════════════════════════
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('abonos', 'abonos', false, 6291456, array['image/jpeg','image/png','image/webp','image/heic','application/pdf'])
on conflict (id) do update
   set public = false, file_size_limit = 6291456,
       allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','application/pdf'];

-- Solo se puede subir dentro de la carpeta de una reserva que existe y espera
-- su abono, y como máximo 5 archivos por reserva (evita llenar el almacenamiento).
create or replace function public.cab_puede_subir_abono(p_nombre text)
returns boolean language sql stable security definer set search_path = public, storage as $$
    select exists (select 1 from public.cab_reservas r
                    where r.codigo = split_part(p_nombre, '/', 1)
                      and r.estado in ('pendiente', 'confirmada')
                      and r.creado > now() - interval '60 days')
       and (select count(*) from storage.objects o
             where o.bucket_id = 'abonos' and split_part(o.name, '/', 1) = split_part(p_nombre, '/', 1)) < 5;
$$;
grant execute on function public.cab_puede_subir_abono(text) to anon, authenticated;

drop policy if exists cab_abonos_subir on storage.objects;
drop policy if exists cab_abonos_admin on storage.objects;
create policy cab_abonos_subir on storage.objects for insert to anon, authenticated
    with check (bucket_id = 'abonos' and public.cab_puede_subir_abono(name));
create policy cab_abonos_admin on storage.objects for all to authenticated
    using (bucket_id = 'abonos' and public.cab_es_admin())
    with check (bucket_id = 'abonos' and public.cab_es_admin());

-- El cliente asocia el archivo subido a SU reserva (código + teléfono)
create or replace function public.cab_adjuntar_abono(p_codigo text, p_telefono text, p_path text)
returns boolean
language plpgsql security definer
set search_path = public, storage
as $$
declare
    v_id uuid;
    v_tel text := regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g');
begin
    perform public.cab_limitar('buscar', 12, 15);
    if length(v_tel) < 8 then raise exception 'Escribe el teléfono con el que hiciste la reserva.'; end if;
    select r.id into v_id from public.cab_reservas r
     where upper(r.codigo) = upper(btrim(coalesce(p_codigo, '')))
       and right(regexp_replace(r.telefono, '\D', '', 'g'), 8) = right(v_tel, 8)
       and r.estado in ('pendiente', 'confirmada');
    if v_id is null then return false; end if;   -- sin error: así el intento queda contado
    if not exists (select 1 from storage.objects o where o.bucket_id = 'abonos' and o.name = p_path) then
        raise exception 'No se encontró el archivo subido. Intenta de nuevo.';
    end if;
    update public.cab_reservas
       set abono_comprobante = p_path, abono_comprobante_at = now()
     where id = v_id;
    return true;
end;
$$;
revoke all on function public.cab_adjuntar_abono(text, text, text) from public;
grant execute on function public.cab_adjuntar_abono(text, text, text) to anon, authenticated;

-- ═══════════════════════════════════════════════════════════════════════
-- DATOS INICIALES (solo si no existen)
-- ═══════════════════════════════════════════════════════════════════════
insert into public.cab_ajustes (id, direccion, gps_lat, gps_lng, politica_uso, contrato_reserva)
values (
    1,
    'Parcela 14-B, Sector Río Pescado, Km 14 Ruta CH-225 (Camino Puerto Varas – Ensenada), Región de Los Lagos, Chile.',
    -41.298450, -72.812340,
$pol$## 1. Sobre este sitio
Este sitio es operado por {nombre_sitio} y tiene por objeto informar sobre nuestras cabañas y recibir solicitudes de reserva. Al usarlo aceptas esta política.

## 2. Solicitudes de reserva
Enviar el formulario NO constituye una reserva confirmada. La solicitud queda "pendiente" hasta que el anfitrión la confirme por WhatsApp ({whatsapp}) o correo ({email}). Las fechas quedan apartadas mientras la solicitud esté pendiente, y pueden liberarse si no se completa la confirmación.

## 3. Datos personales
Pedimos tu nombre, teléfono, correo y los datos de tu estadía solo para gestionar la reserva y comunicarnos contigo. No los vendemos ni los compartimos con terceros, salvo obligación legal. Se tratan conforme a la normativa chilena de protección de datos personales. Puedes pedir que los corrijamos o eliminemos escribiendo a {email}.

## 4. Comentarios
Los comentarios que publiques se revisan antes de mostrarse. Nos reservamos el derecho de no publicar contenido ofensivo, falso o ajeno a la estadía.

## 5. Enlaces externos
El sitio incluye enlaces a otras plataformas donde también publicamos nuestras cabañas. Cada una tiene sus propias condiciones y precios.

## 6. Contacto
Toda la coordinación se realiza por WhatsApp ({whatsapp}) o correo ({email}).

## 7. Cancelaciones y abono
Cancelando con 24 horas o más antes de la llegada (check-in 15:00), se devuelve el abono completo. Con menos de 24 horas, o el mismo día, el abono no se devuelve. El detalle está en el Contrato de reserva.$pol$,
$con$## Contrato de arriendo temporal de cabaña
Entre {nombre_sitio} (el "Anfitrión") y la persona que solicita la reserva (el "Huésped").

## 1. Objeto
El Anfitrión arrienda al Huésped la cabaña indicada en la reserva, amoblada y equipada, por las fechas indicadas, exclusivamente para fines de alojamiento turístico.

## 2. Confirmación y pago
La reserva queda confirmada cuando el Anfitrión la confirme por WhatsApp o correo, y se hayan cumplido las condiciones de pago o abono que se informen en ese momento. El total mostrado en el sitio es estimado; el monto definitivo se confirma por WhatsApp.

## 3. Horarios
Check-in desde las 15:00 hrs. Check-out hasta las 11:00 hrs. El horario de llegada informado se usa para preparar la cabaña y la tinaja.

## 4. Capacidad
No se puede superar la capacidad máxima de la cabaña. Las visitas deben ser informadas al Anfitrión.

## 5. Abono, cancelación y devolución del abono
Para reservar se paga un abono, que es un porcentaje del total indicado al reservar y se descuenta del valor de la estadía. El saldo se paga al llegar a la cabaña, avisando previamente al Anfitrión (por WhatsApp) la hora de llegada.
El Huésped puede cancelar desde la página (sección "Cancelar mi reserva") o avisando por WhatsApp ({whatsapp}).
Si cancela con 24 horas o más de anticipación a la llegada (el check-in es a las 15:00 del día de llegada), se le devuelve el abono completo.
Si cancela con menos de 24 horas de anticipación, o el mismo día de llegada, el abono NO se devuelve y queda a favor del Anfitrión como compensación por haber bloqueado las fechas.
Si el Huésped no llega y no avisa, tampoco hay devolución del abono.
Si es el Anfitrión quien cancela la reserva, devuelve el abono completo.
Después de enviar la solicitud, el Huésped tiene {plazo_abono} para subir el comprobante del abono. Si no lo hace, la solicitud se anula automáticamente y las fechas quedan libres para otras personas.

## 6. Cuidado de la cabaña
El Huésped se compromete a usar la cabaña, la tinaja y el equipamiento con cuidado, y responde por los daños causados durante su estadía. No se permite fumar dentro de la cabaña ni hacer fuego fuera de los lugares habilitados.

## 7. Mascotas, ruido y convivencia
Mascotas solo con autorización previa del Anfitrión. Se debe respetar el descanso de los demás huéspedes y el entorno natural.

## 8. Aceptación
Al marcar la casilla de aceptación y enviar la solicitud, el Huésped declara haber leído y aceptado este contrato y la política de uso del sitio.$con$
)
on conflict (id) do nothing;

insert into public.cab_cabanas (id, nombre, lema, capacidad, dormitorios, banos, precio_noche, aseo, etiqueta, amenidades, fotos, orden)
values
('bosque-nativo', 'Cabaña Bosque Nativo', 'Inmersa entre arrayanes y ulmos centenarios', 4, 2, 1, 85000, 15000, 'Disponible',
 '[{"icon":"fa-hot-tub-person","label":"Tinaja privada"},{"icon":"fa-fire-burner","label":"Estufa a leña"},{"icon":"fa-wifi","label":"Starlink 200Mb"},{"icon":"fa-car","label":"Estacionamiento"}]',
 '[{"url":"https://images.unsplash.com/photo-1587061949409-02df41d5e562?auto=format&fit=crop&w=1000&q=80","caption":"Fachada en madera de alerce y terraza techada rodeada de bosque nativo"},{"url":"https://images.unsplash.com/photo-1542718610-a1d656d1884c?auto=format&fit=crop&w=1000&q=80","caption":"Interior cálido con ventanales hacia el jardín austral"}]',
 1),
('vista-volcan', 'Cabaña Vista Volcán', 'Panorámica despejada al Volcán Osorno y Calbuco', 6, 3, 2, 115000, 20000, 'Últimas fechas',
 '[{"icon":"fa-hot-tub-person","label":"Tinaja con vista"},{"icon":"fa-fire","label":"Bosca doble cámara"},{"icon":"fa-kitchen-set","label":"Cocina equipada"},{"icon":"fa-wifi","label":"Starlink + SmartTV"}]',
 '[{"url":"https://images.unsplash.com/photo-1449158743715-0a90ebb6d2d8?auto=format&fit=crop&w=1000&q=80","caption":"Arquitectura tipo refugio alpino con gran luminosidad"},{"url":"https://images.unsplash.com/photo-1518732714860-b62714ce0c59?auto=format&fit=crop&w=1000&q=80","caption":"Estar principal con maderas nativas y calefacción"}]',
 2),
('refugio-lago', 'Refugio del Lago (Parejas)', 'Loft romántico íntimo con deck privado en altura', 2, 1, 1, 72000, 12000, 'Disponible',
 '[{"icon":"fa-hot-tub-person","label":"Tinaja exclusiva"},{"icon":"fa-mug-hot","label":"Cafetera Espresso"},{"icon":"fa-fire-burner","label":"Estufa a pellet"},{"icon":"fa-wifi","label":"Wi-Fi Starlink"}]',
 '[{"url":"https://images.unsplash.com/photo-1505843513577-22bb7d21e455?auto=format&fit=crop&w=1000&q=80","caption":"Refugio acogedor ideal para escapadas en pareja"},{"url":"https://images.unsplash.com/photo-1513694203232-719a280e022f?auto=format&fit=crop&w=1000&q=80","caption":"Dormitorio principal con textiles de lana chilota"}]',
 3)
on conflict (id) do nothing;

-- ═══════════════════════════════════════════════════════════════════════
-- ADMINISTRADOR — ingresa con un código de 6 dígitos que llega a su correo
-- ═══════════════════════════════════════════════════════════════════════
delete from public.cab_admins where email like 'CAMBIAR-POR-%';
insert into public.cab_admins (email) values ('carlospn.interactive@gmail.com')
on conflict (email) do nothing;

-- El login pregunta esto ANTES de pedir el código: solo se envía si el correo
-- escrito coincide con un administrador. Devuelve solo sí/no.
create or replace function public.cab_correo_autorizado(p_email text)
returns boolean
language sql stable security definer
set search_path = public
as $$
    select exists (select 1 from public.cab_admins where lower(email) = lower(btrim(coalesce(p_email, ''))));
$$;
revoke all on function public.cab_correo_autorizado(text) from public;
grant execute on function public.cab_correo_autorizado(text) to anon, authenticated;

-- ═══════════════════════════════════════════════════════════════════════
-- REGLA DE CANCELACIÓN (24 horas)
-- Se devuelve el abono si se avisa al menos 24 h antes del check-in (15:00
-- hora de Chile del día de llegada). Si no, el abono no se devuelve.
-- ═══════════════════════════════════════════════════════════════════════
create or replace function public.cab_limite_reembolso(p_checkin date)
returns timestamptz language sql immutable as $$
    select ((p_checkin + time '15:00') at time zone 'America/Santiago') - interval '24 hours';
$$;

-- El cliente consulta qué pasaría si cancela (no cambia nada)
create or replace function public.cab_consultar_cancelacion(p_codigo text, p_telefono text)
returns table (codigo text, nombre text, cabana_nombre text, checkin date, checkout date, estado text,
               abono_pagado int, abono_monto int, reembolsa boolean, limite timestamptz)
language plpgsql security definer set search_path = public as $$
begin
    perform public.cab_limitar('buscar', 12, 15);
    return query
    select r.codigo, split_part(r.nombre, ' ', 1), r.cabana_nombre, r.checkin, r.checkout, r.estado,
           r.abono_pagado, r.abono_monto, now() <= public.cab_limite_reembolso(r.checkin), public.cab_limite_reembolso(r.checkin)
      from public.cab_reservas r
     where upper(r.codigo) = upper(btrim(coalesce(p_codigo, '')))
       and length(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g')) >= 8
       and right(regexp_replace(r.telefono, '\D', '', 'g'), 8) = right(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g'), 8);
end;
$$;
revoke all on function public.cab_consultar_cancelacion(text, text) from public;
grant execute on function public.cab_consultar_cancelacion(text, text) to anon, authenticated;

-- El cliente cancela su reserva
create or replace function public.cab_cancelar_cliente(p_codigo text, p_telefono text, p_motivo text)
returns table (reembolsa boolean, abono int)
language plpgsql security definer set search_path = public as $$
declare r public.cab_reservas%rowtype; v_reemb boolean;
begin
    perform public.cab_limitar('buscar', 12, 15);
    select * into r from public.cab_reservas x
     where upper(x.codigo) = upper(btrim(coalesce(p_codigo, '')))
       and length(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g')) >= 8
       and right(regexp_replace(x.telefono, '\D', '', 'g'), 8) = right(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g'), 8)
     for update;
    if not found then return; end if;             -- 0 filas = no encontrada (el intento queda contado)
    if r.estado = 'cancelada' then raise exception 'Esta reserva ya estaba cancelada.'; end if;
    if r.estado = 'completada' or r.checkout <= (now() at time zone 'America/Santiago')::date then
        raise exception 'Esta estadía ya terminó. Escríbenos por WhatsApp.';
    end if;
    v_reemb := now() <= public.cab_limite_reembolso(r.checkin);
    update public.cab_reservas
       set estado = 'cancelada', cancelada_por = 'cliente', cancelada_at = now(),
           reembolso_corresponde = case when coalesce(r.abono_pagado, 0) > 0 then v_reemb else null end,
           motivo_cancelacion = left(btrim(coalesce(p_motivo, '')), 300)
     where id = r.id;
    return query select v_reemb, coalesce(r.abono_pagado, 0);
end;
$$;
revoke all on function public.cab_cancelar_cliente(text, text, text) from public;
grant execute on function public.cab_cancelar_cliente(text, text, text) to anon, authenticated;

-- Agregar la regla a los textos YA guardados (una sola vez; no duplica)
update public.cab_ajustes
   set contrato_reserva = case
         when contrato_reserva like '%## 5. Cancelaciones' || E'\n' || 'Las condiciones de cancelación y devolución de abonos se informan al confirmar la reserva por WhatsApp.%'
           then replace(contrato_reserva,
                '## 5. Cancelaciones' || E'\n' || 'Las condiciones de cancelación y devolución de abonos se informan al confirmar la reserva por WhatsApp.',
                $c$## 5. Abono, cancelación y devolución del abono
Para reservar se paga un abono, que es un porcentaje del total indicado al reservar y se descuenta del valor de la estadía. El saldo se paga al llegar a la cabaña, avisando previamente al Anfitrión (por WhatsApp) la hora de llegada.
El Huésped puede cancelar desde la página (sección "Cancelar mi reserva") o avisando por WhatsApp ({whatsapp}).
Si cancela con 24 horas o más de anticipación a la llegada (el check-in es a las 15:00 del día de llegada), se le devuelve el abono completo.
Si cancela con menos de 24 horas de anticipación, o el mismo día de llegada, el abono NO se devuelve y queda a favor del Anfitrión como compensación por haber bloqueado las fechas.
Si el Huésped no llega y no avisa, tampoco hay devolución del abono.
Si es el Anfitrión quien cancela la reserva, devuelve el abono completo.
Después de enviar la solicitud, el Huésped tiene {plazo_abono} para subir el comprobante del abono. Si no lo hace, la solicitud se anula automáticamente y las fechas quedan libres para otras personas.$c$)
         else contrato_reserva || E'\n\n' || $c$## 5. Abono, cancelación y devolución del abono
Para reservar se paga un abono, que es un porcentaje del total indicado al reservar y se descuenta del valor de la estadía. El saldo se paga al llegar a la cabaña, avisando previamente al Anfitrión (por WhatsApp) la hora de llegada.
El Huésped puede cancelar desde la página (sección "Cancelar mi reserva") o avisando por WhatsApp ({whatsapp}).
Si cancela con 24 horas o más de anticipación a la llegada (el check-in es a las 15:00 del día de llegada), se le devuelve el abono completo.
Si cancela con menos de 24 horas de anticipación, o el mismo día de llegada, el abono NO se devuelve y queda a favor del Anfitrión como compensación por haber bloqueado las fechas.
Si el Huésped no llega y no avisa, tampoco hay devolución del abono.
Si es el Anfitrión quien cancela la reserva, devuelve el abono completo.
Después de enviar la solicitud, el Huésped tiene {plazo_abono} para subir el comprobante del abono. Si no lo hace, la solicitud se anula automáticamente y las fechas quedan libres para otras personas.$c$ end
 where id = 1 and contrato_reserva not like '%Abono, cancelación y devolución del abono%';
update public.cab_ajustes
   set contrato_reserva = replace(contrato_reserva, $c$Si es el Anfitrión quien cancela la reserva, devuelve el abono completo.$c$, $c$Si es el Anfitrión quien cancela la reserva, devuelve el abono completo.
Después de enviar la solicitud, el Huésped tiene {plazo_abono} para subir el comprobante del abono. Si no lo hace, la solicitud se anula automáticamente y las fechas quedan libres para otras personas.$c$)
 where id = 1 and contrato_reserva like '%Si es el Anfitrión quien cancela la reserva, devuelve el abono completo.%' and contrato_reserva not like '%{plazo_abono}%';
update public.cab_ajustes
   set politica_uso = politica_uso || E'\n\n' || $c$## 7. Cancelaciones y abono
Cancelando con 24 horas o más antes de la llegada (check-in 15:00), se devuelve el abono completo. Con menos de 24 horas, o el mismo día, el abono no se devuelve. El detalle está en el Contrato de reserva.$c$
 where id = 1 and politica_uso not like '%Cancelaciones y abono%';

-- ═══════════════════════════════════════════════════════════════════════
-- NOTIFICACIONES (al teléfono / computador del admin, y al cliente)
-- La base avisa sola (trigger + pg_net) a la función de Vercel /api/notificar,
-- que envía la notificación push. Las llaves viven SOLO aquí (cab_privado).
-- ═══════════════════════════════════════════════════════════════════════
do $$ begin
    create extension if not exists pg_net;
exception when others then raise notice 'pg_net no disponible: actívalo en Database → Extensions';
end $$;

alter table public.cab_privado add column if not exists vapid_publica text not null default '';
alter table public.cab_privado add column if not exists vapid_privada text not null default '';
alter table public.cab_privado add column if not exists push_url      text not null default '';
alter table public.cab_privado add column if not exists push_token    text not null default '';
update public.cab_privado
   set push_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
 where push_token = '';

create table if not exists public.cab_push_subs (
    endpoint    text primary key,
    p256dh      text not null,
    auth        text not null,
    rol         text not null default 'admin' check (rol in ('admin', 'cliente')),
    reserva_id  uuid references public.cab_reservas(id) on delete cascade,
    dispositivo text not null default '',
    creado      timestamptz not null default now()
);
alter table public.cab_push_subs enable row level security;
drop policy if exists cab_push_subs_admin on public.cab_push_subs;
create policy cab_push_subs_admin on public.cab_push_subs for all to authenticated
    using (public.cab_es_admin()) with check (public.cab_es_admin());

-- Llave pública (la necesita el navegador para suscribirse)
create or replace function public.cab_push_clave_publica()
returns text language sql stable security definer set search_path = public as $$
    select vapid_publica from public.cab_privado where id = 1;
$$;
grant execute on function public.cab_push_clave_publica() to anon, authenticated;

-- El cliente activa avisos de SU reserva
create or replace function public.cab_push_cliente(p_codigo text, p_telefono text, p_sub jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
    perform public.cab_limitar('buscar', 12, 15);
    select r.id into v_id from public.cab_reservas r
     where upper(r.codigo) = upper(btrim(coalesce(p_codigo, '')))
       and right(regexp_replace(r.telefono, '\D', '', 'g'), 8) = right(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g'), 8);
    if v_id is null then return false; end if;
    if coalesce(p_sub->>'endpoint', '') !~ '^https://' then raise exception 'Suscripción no válida.'; end if;
    insert into public.cab_push_subs (endpoint, p256dh, auth, rol, reserva_id, dispositivo)
    values (p_sub->>'endpoint', p_sub->'keys'->>'p256dh', p_sub->'keys'->>'auth', 'cliente', v_id, left(coalesce(p_sub->>'dispositivo', ''), 120))
    on conflict (endpoint) do update set reserva_id = excluded.reserva_id, rol = 'cliente', p256dh = excluded.p256dh, auth = excluded.auth;
    return true;
end;
$$;
revoke all on function public.cab_push_cliente(text, text, jsonb) from public;
grant execute on function public.cab_push_cliente(text, text, jsonb) to anon, authenticated;

-- Solo la función de Vercel (con el token que le manda la base) obtiene llaves y destinatarios
create or replace function public.cab_push_datos(p_token text, p_rol text, p_reserva uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v public.cab_privado%rowtype;
begin
    select * into v from public.cab_privado where id = 1;
    if coalesce(p_token, '') = '' or p_token is distinct from v.push_token then raise exception 'token'; end if;
    return jsonb_build_object(
        'publica', v.vapid_publica, 'privada', v.vapid_privada,
        'contacto', coalesce((select email from public.cab_admins order by creado limit 1), ''),
        'subs', coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
                            from public.cab_push_subs s
                           where s.rol = coalesce(p_rol, 'admin')
                             and (p_rol is distinct from 'cliente' or s.reserva_id = p_reserva)), '[]'::jsonb));
end;
$$;
grant execute on function public.cab_push_datos(text, text, uuid) to anon, authenticated;

create or replace function public.cab_push_borrar(p_token text, p_endpoint text)
returns void language plpgsql security definer set search_path = public as $$
begin
    if coalesce(p_token, '') = '' or p_token is distinct from (select push_token from public.cab_privado where id = 1) then raise exception 'token'; end if;
    delete from public.cab_push_subs where endpoint = p_endpoint;
end;
$$;
grant execute on function public.cab_push_borrar(text, text) to anon, authenticated;

-- Envía el aviso (push y, si está conectado, correo al admin). Nunca bloquea la reserva.
create or replace function public.cab_enviar_aviso(p_rol text, p_reserva uuid, p_titulo text, p_cuerpo text, p_url text, p_tag text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.cab_privado%rowtype; v_sitio text; v_para text;
begin
    select * into v from public.cab_privado where id = 1;
    if v.push_url like 'https://%' and v.vapid_privada <> '' then
        perform net.http_post(
            url := v.push_url,
            body := jsonb_build_object('token', v.push_token, 'rol', p_rol, 'reserva_id', p_reserva,
                                       'titulo', p_titulo, 'cuerpo', p_cuerpo, 'url', p_url, 'tag', p_tag),
            headers := '{"Content-Type": "application/json"}'::jsonb,
            timeout_milliseconds := 10000);
    end if;
    -- Respaldo por correo para el admin (si el correo automático está conectado)
    if p_rol = 'admin' and v.correo_url like 'https://%' and v.correo_clave <> '' then
        v_sitio := regexp_replace(v.push_url, '/api/notificar$', '');
        v_para := coalesce((select email from public.cab_admins order by creado limit 1), '');
        if v_para <> '' then
            perform net.http_post(
                url := v.correo_url,
                body := jsonb_build_object('clave', v.correo_clave, 'para', v_para, 'asunto', '🔔 ' || p_titulo,
                        'nombre', 'Aviso de reservas',
                        'html', '<div style="font-family:Arial;padding:16px"><h2 style="color:#1d352c;margin:0 0 8px">' || p_titulo || '</h2><p style="font-size:15px">' || p_cuerpo || '</p>'
                                || case when v_sitio like 'https://%' then '<p><a href="' || v_sitio || p_url || '" style="color:#34644e;font-weight:bold">Abrir el administrador</a></p>' else '' end || '</div>'),
                headers := '{"Content-Type": "text/plain"}'::jsonb,
                timeout_milliseconds := 10000);
        end if;
    end if;
exception when others then
    raise notice 'aviso no enviado: %', sqlerrm;
end;
$$;
revoke all on function public.cab_enviar_aviso(text, uuid, text, text, text, text) from public, anon, authenticated;

create or replace function public.cab_trg_avisos()
returns trigger language plpgsql security definer set search_path = public as $$
declare
    v_clp   text;
    v_fecha text;
begin
    v_clp   := '$' || replace(to_char(new.total, 'FM999,999,999'), ',', '.');
    v_fecha := to_char(new.checkin, 'DD/MM') || ' al ' || to_char(new.checkout, 'DD/MM');
    if tg_op = 'INSERT' then
        if new.origen = 'web' then
            perform public.cab_enviar_aviso('admin', null, 'Nueva solicitud de reserva',
                new.nombre || ' · ' || new.cabana_nombre || ' · ' || v_fecha || ' · ' || v_clp,
                '/admin.html#reservas', 'res-' || new.codigo);
        end if;
        return new;
    end if;
    -- Comprobante de abono subido por el cliente
    if new.abono_comprobante <> '' and new.abono_comprobante is distinct from old.abono_comprobante and auth.uid() is null then
        perform public.cab_enviar_aviso('admin', null, 'Comprobante de abono recibido',
            new.nombre || ' (' || new.codigo || ') subió el comprobante. Revísalo para confirmar.',
            '/admin.html#reservas', 'abono-' || new.codigo);
    end if;
    if new.estado is distinct from old.estado then
        if new.estado = 'cancelada' and new.cancelada_por = 'sistema' then
            perform public.cab_enviar_aviso('admin', null, 'Solicitud anulada: no llegó el abono',
                new.nombre || ' · ' || new.cabana_nombre || ' · ' || v_fecha || '. Las fechas quedaron libres.',
                '/admin.html#reservas', 'venc-' || new.codigo);
            perform public.cab_enviar_aviso('cliente', new.id, 'Tu solicitud de reserva se anuló',
                'No recibimos el comprobante del abono a tiempo. Puedes volver a reservar si aún hay fechas.', '/', 'tu-' || new.codigo);
        elsif new.estado = 'cancelada' and new.cancelada_por = 'cliente' then
            perform public.cab_enviar_aviso('admin', null, 'El cliente CANCELÓ su reserva',
                new.nombre || ' · ' || new.cabana_nombre || ' · ' || v_fecha ||
                case when new.reembolso_corresponde is true then ' · Avisó con 24 h o más: corresponde DEVOLVER el abono.'
                     when new.reembolso_corresponde is false then ' · Avisó con menos de 24 h: el abono NO se devuelve.'
                     else '' end,
                '/admin.html#reservas', 'canc-' || new.codigo);
        elsif new.estado = 'confirmada' then
            perform public.cab_enviar_aviso('cliente', new.id, '¡Tu reserva está confirmada!',
                new.cabana_nombre || ' · ' || v_fecha || '. Te enviamos el comprobante. ¡Te esperamos!', '/', 'tu-' || new.codigo);
        elsif new.estado = 'cancelada' then
            perform public.cab_enviar_aviso('cliente', new.id, 'Tu reserva fue cancelada',
                new.cabana_nombre || ' · ' || v_fecha || '. Te contactaremos por WhatsApp.', '/', 'tu-' || new.codigo);
        end if;
    end if;
    return new;
exception when others then
    return new;   -- un aviso fallido jamás impide guardar la reserva
end;
$$;
drop trigger if exists cab_reservas_avisos on public.cab_reservas;
create trigger cab_reservas_avisos after insert or update on public.cab_reservas
    for each row execute function public.cab_trg_avisos();

-- ═══════════════════════════════════════════════════════════════════════
-- CONTADOR DE VISITAS (anónimo: un número al azar por navegador; sin nombre,
-- correo ni IP). Una fila por visitante y día. Solo el admin ve el resumen.
-- ═══════════════════════════════════════════════════════════════════════
create table if not exists public.cab_visitas (
    dia         date not null,
    visitante   text not null,
    vistas      int  not null default 1,
    primera     timestamptz not null default now(),
    ultima      timestamptz not null default now(),
    dispositivo text not null default '',
    origen      text not null default '',
    nuevo       boolean not null default false,
    primary key (dia, visitante)
);
create index if not exists cab_visitas_ultima on public.cab_visitas (ultima);
alter table public.cab_visitas enable row level security;   -- sin políticas: solo por funciones

-- La página la llama al abrirse (p_ping = false) y cada minuto mientras está abierta (p_ping = true)
create or replace function public.cab_registrar_visita(p_visitante text, p_dispositivo text, p_origen text, p_nuevo boolean, p_ping boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare v_dia date := (now() at time zone 'America/Santiago')::date;
begin
    if coalesce(length(p_visitante), 0) not between 16 and 64 then return; end if;
    if not public.cab_dentro_limite('visita', 60, 10) then return; end if;   -- en silencio
    insert into public.cab_visitas (dia, visitante, dispositivo, origen, nuevo, vistas)
    values (v_dia, p_visitante, left(coalesce(p_dispositivo, ''), 20), left(coalesce(p_origen, ''), 60), coalesce(p_nuevo, false),
            case when p_ping then 0 else 1 end)
    on conflict (dia, visitante) do update
       set ultima = now(),
           vistas = public.cab_visitas.vistas + case when p_ping then 0 else 1 end;
end;
$$;
revoke all on function public.cab_registrar_visita(text, text, text, boolean, boolean) from public;
grant execute on function public.cab_registrar_visita(text, text, text, boolean, boolean) to anon, authenticated;

-- Resumen para el panel (solo admin)
create or replace function public.cab_estadisticas_visitas(p_dias int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
    v_hoy date := (now() at time zone 'America/Santiago')::date;
    v_dias int := least(greatest(coalesce(p_dias, 30), 7), 365);
    v_desde date;
begin
    if not public.cab_es_admin() then raise exception 'no autorizado'; end if;
    v_desde := v_hoy - (v_dias - 1);
    return jsonb_build_object(
        'ahora',      (select count(*) from public.cab_visitas where ultima > now() - interval '3 minutes'),
        'hoy',        (select count(*) from public.cab_visitas where dia = v_hoy),
        'ayer',       (select count(*) from public.cab_visitas where dia = v_hoy - 1),
        'vistas_hoy', (select coalesce(sum(vistas), 0) from public.cab_visitas where dia = v_hoy),
        'd7',         (select count(distinct visitante) from public.cab_visitas where dia > v_hoy - 7),
        'd7_previo',  (select count(distinct visitante) from public.cab_visitas where dia between v_hoy - 13 and v_hoy - 7),
        'periodo',    (select count(distinct visitante) from public.cab_visitas where dia >= v_desde),
        'nuevos',     (select count(*) from public.cab_visitas where dia >= v_desde and nuevo),
        'total',      (select count(distinct visitante) from public.cab_visitas),
        'desde',      (select min(dia) from public.cab_visitas),
        'solicitudes',(select count(*) from public.cab_reservas where origen = 'web' and creado >= v_desde::timestamptz),
        'serie', (select coalesce(jsonb_agg(jsonb_build_object('dia', g::date, 'visitantes', coalesce(x.v, 0), 'vistas', coalesce(x.p, 0)) order by g), '[]'::jsonb)
                    from generate_series(v_desde, v_hoy, interval '1 day') g
                    left join (select dia, count(*) v, sum(vistas) p from public.cab_visitas where dia >= v_desde group by dia) x on x.dia = g::date),
        'dispositivos', (select coalesce(jsonb_object_agg(d, n), '{}'::jsonb) from
                    (select coalesce(nullif(dispositivo, ''), 'otro') d, count(distinct visitante) n from public.cab_visitas where dia >= v_desde group by 1) t),
        'origenes', (select coalesce(jsonb_agg(jsonb_build_object('origen', o, 'visitantes', n) order by n desc), '[]'::jsonb) from
                    (select coalesce(nullif(origen, ''), 'directo') o, count(distinct visitante) n from public.cab_visitas where dia >= v_desde
                      group by 1 order by 2 desc limit 8) t)
    );
end;
$$;
revoke all on function public.cab_estadisticas_visitas(int) from public;
grant execute on function public.cab_estadisticas_visitas(int) to authenticated;

-- Aviso de privacidad en la política (una sola vez)
update public.cab_ajustes
   set politica_uso = politica_uso || E'\n\n' || $c$## 8. Estadísticas de visitas
Contamos las visitas a la página de forma anónima (un número al azar guardado en tu navegador, sin nombre, correo ni dirección IP), solo para saber cuántas personas nos visitan.$c$
 where id = 1 and politica_uso not like '%Estadísticas de visitas%';

-- ═══════════════════════════════════════════════════════════════════════
-- DATOS BANCARIOS PRIVADOS: ya no son públicos. Se guardan en cab_privado
-- (solo admin) y el huésped los recibe SOLO al enviar su solicitud con
-- abono, o después con su código + teléfono (cab_datos_pago).
-- ═══════════════════════════════════════════════════════════════════════
alter table public.cab_privado add column if not exists datos_pago text not null default '';
update public.cab_privado pv set datos_pago = a.datos_pago
  from public.cab_ajustes a where a.id = 1 and pv.id = 1 and pv.datos_pago = '' and a.datos_pago <> '';
update public.cab_ajustes set datos_pago = '' where id = 1 and datos_pago <> ''
   and (select datos_pago from public.cab_privado where id = 1) <> '';

create or replace function public.cab_datos_pago(p_codigo text, p_telefono text)
returns text language plpgsql security definer set search_path = public as $$
declare v_ok boolean;
begin
    perform public.cab_limitar('buscar', 12, 15);
    select true into v_ok from public.cab_reservas r
     where upper(r.codigo) = upper(btrim(coalesce(p_codigo, '')))
       and length(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g')) >= 8
       and right(regexp_replace(r.telefono, '\D', '', 'g'), 8) = right(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g'), 8)
       and r.estado = 'pendiente' and r.abono_monto > 0;
    if v_ok is null then return null; end if;
    return (select datos_pago from public.cab_privado where id = 1);
end;
$$;
revoke all on function public.cab_datos_pago(text, text) from public;
grant execute on function public.cab_datos_pago(text, text) to anon, authenticated;

-- Enviar comentario (con límite: 3 por día por conexión)
create or replace function public.cab_enviar_resena(p_nombre text, p_cabana text, p_calificacion int, p_comentario text)
returns void language plpgsql security definer set search_path = public as $$
begin
    perform public.cab_limitar('resena', 3, 1440);
    insert into public.cab_resenas (nombre, cabana_nombre, calificacion, comentario, aprobada)
    values (left(btrim(coalesce(p_nombre, '')), 80), left(coalesce(p_cabana, ''), 120), p_calificacion, left(btrim(coalesce(p_comentario, '')), 1500), false);
end;
$$;
revoke all on function public.cab_enviar_resena(text, text, int, text) from public;
grant execute on function public.cab_enviar_resena(text, text, int, text) to anon, authenticated;

-- El saldo se paga AL LLEGAR (no al terminar la estadía): corregir contratos ya guardados
update public.cab_ajustes
   set contrato_reserva = replace(contrato_reserva, $c$El saldo se paga al terminar la estadía.$c$, $c$El saldo se paga al llegar a la cabaña, avisando previamente al Anfitrión (por WhatsApp) la hora de llegada.$c$)
 where id = 1 and contrato_reserva like '%El saldo se paga al terminar la estadía.%';

-- ═══════════════════════════════════════════════════════════════════════
-- SINCRONIZAR CON AIRBNB / BOOKING (calendarios iCal)
--  · Importar: la función de Vercel /api/ical descarga el .ics de cada fuente
--    y guarda sus fechas como bloqueos (se reemplazan en cada sincronización).
--  · Exportar: /api/ical?cabana=…&k=… entrega nuestras reservas y bloqueos
--    manuales en formato iCal, para pegarlo en Airbnb/Booking.
--  · Se sincroniza sola: cuando alguien mira la página (máx. cada 15 min) y
--    además una vez al día (cron de Vercel).
-- ═══════════════════════════════════════════════════════════════════════
alter table public.cab_privado add column if not exists ical_clave  text not null default '';
alter table public.cab_privado add column if not exists sitio_url   text not null default '';
alter table public.cab_privado add column if not exists ical_ultima timestamptz;
update public.cab_privado set ical_clave = replace(gen_random_uuid()::text, '-', '') where id = 1 and ical_clave = '';

-- Para la función de Vercel (con el token que solo conoce la base)
create or replace function public.cab_ical_fuentes_sync(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
    if coalesce(p_token, '') = '' or p_token is distinct from (select push_token from public.cab_privado where id = 1) then raise exception 'token'; end if;
    return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'cabana_id', f.cabana_id, 'nombre', f.nombre, 'url', f.url))
                       from public.cab_ical_fuentes f), '[]'::jsonb);
end;
$$;
grant execute on function public.cab_ical_fuentes_sync(text) to anon, authenticated;

-- Reemplaza los bloqueos importados de una fuente. p_eventos = [{uid, desde, hasta, resumen}]
create or replace function public.cab_ical_guardar(p_token text, p_fuente uuid, p_eventos jsonb, p_error text)
returns int language plpgsql security definer set search_path = public as $$
declare f public.cab_ical_fuentes%rowtype; n int := 0;
begin
    if coalesce(p_token, '') = '' or p_token is distinct from (select push_token from public.cab_privado where id = 1) then raise exception 'token'; end if;
    select * into f from public.cab_ical_fuentes where id = p_fuente;
    if not found then return 0; end if;
    if coalesce(p_error, '') <> '' then
        -- Si falla la descarga se CONSERVAN los bloqueos anteriores (más seguro)
        update public.cab_ical_fuentes set ultimo_error = left(p_error, 300), ultima_sync = now() where id = f.id;
        return -1;
    end if;
    delete from public.cab_bloqueos where origen = 'ical' and fuente = f.id::text;
    insert into public.cab_bloqueos (cabana_id, desde, hasta, motivo, origen, fuente, uid)
    select f.cabana_id, (e->>'desde')::date, (e->>'hasta')::date, left(f.nombre || coalesce(' · ' || nullif(e->>'resumen', ''), ''), 120), 'ical', f.id::text, left(coalesce(e->>'uid', ''), 200)
      from jsonb_array_elements(coalesce(p_eventos, '[]'::jsonb)) e
     where (e->>'hasta')::date > (e->>'desde')::date
       and (e->>'hasta')::date >= (now() at time zone 'America/Santiago')::date
       and (e->>'desde')::date <= (now() at time zone 'America/Santiago')::date + 730
     limit 1000;
    get diagnostics n = row_count;
    update public.cab_ical_fuentes set ultimo_error = '', ultima_sync = now(), eventos = n where id = f.id;
    return n;
end;
$$;
grant execute on function public.cab_ical_guardar(text, uuid, jsonb, text) to anon, authenticated;

-- Exportar (lo que Airbnb/Booking leen): solo fechas, sin datos personales
create or replace function public.cab_ical_exportar(p_clave text, p_cabana text)
returns table (uid text, desde date, hasta date, resumen text)
language plpgsql security definer set search_path = public as $$
begin
    if coalesce(p_clave, '') = '' or p_clave is distinct from (select ical_clave from public.cab_privado where id = 1) then raise exception 'clave'; end if;
    return query
    select 'reserva-' || r.id::text, r.checkin, r.checkout, 'Reservado'::text
      from public.cab_reservas r
     where r.cabana_id = p_cabana and r.estado in ('pendiente', 'confirmada')
       and r.checkout >= (now() at time zone 'America/Santiago')::date - 30
    union all
    select 'bloqueo-' || b.id::text, b.desde, b.hasta, 'No disponible'::text
      from public.cab_bloqueos b
     where b.cabana_id = p_cabana and b.origen = 'manual'          -- los importados no se devuelven (evita rebotes)
       and b.hasta >= (now() at time zone 'America/Santiago')::date - 30;
end;
$$;
grant execute on function public.cab_ical_exportar(text, text) to anon, authenticated;

-- Pide una sincronización (como mucho cada 15 min). La llama la base sola al
-- mirar la página, el cron diario de Vercel y el botón "Sincronizar ahora".
create or replace function public.cab_ical_pedir_sync(p_forzar boolean default false)
returns boolean language plpgsql security definer set search_path = public as $$
declare v public.cab_privado%rowtype;
begin
    select * into v from public.cab_privado where id = 1;
    if v.sitio_url not like 'https://%' or v.push_token = '' then return false; end if;
    if not exists (select 1 from public.cab_ical_fuentes) then return false; end if;
    if not coalesce(p_forzar and public.cab_es_admin(), false)
       and v.ical_ultima is not null and v.ical_ultima > now() - interval '15 minutes' then return false; end if;
    update public.cab_privado set ical_ultima = now() where id = 1;
    perform net.http_post(url := v.sitio_url || '/api/ical', body := jsonb_build_object('token', v.push_token),
                          headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 20000);
    return true;
exception when others then
    return false;   -- sin pg_net o sin red: no bloquea nada
end;
$$;
grant execute on function public.cab_ical_pedir_sync(boolean) to anon, authenticated;

-- ═══════════════════════════════════════════════════════════════════════
-- TIEMPO REAL (opcional): las páginas abiertas ya se actualizan con el aviso
-- que manda el admin al guardar; esto agrega los cambios nativos de las tablas.
-- ═══════════════════════════════════════════════════════════════════════
do $$
declare t text;
begin
    foreach t in array array['cab_ajustes','cab_cabanas','cab_enlaces','cab_resenas','cab_reservas','cab_bloqueos'] loop
        begin
            execute format('alter publication supabase_realtime add table public.%I', t);
        exception when duplicate_object or undefined_object then null;
        end;
    end loop;
end $$;

-- Comprobación rápida:
--   select * from public.cab_admins;
--   select * from public.cab_ocupacion();
--   select policyname, tablename from pg_policies where tablename like 'cab_%';
