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
-- Abono (se paga para reservar) y saldo (total - abono, al terminar la estadía)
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
create policy cab_resenas_enviar on public.cab_resenas for insert to anon, authenticated with check (aprobada = false);
create policy cab_resenas_admin  on public.cab_resenas for all    to authenticated
    using (public.cab_es_admin()) with check (public.cab_es_admin());

-- ═══════════════════════════════════════════════════════════════════════
-- FUNCIONES PÚBLICAS
-- ═══════════════════════════════════════════════════════════════════════

-- Fechas ocupadas (sin datos personales)
create or replace function public.cab_ocupacion()
returns table (cabana_id text, checkin date, checkout date)
language sql stable security definer
set search_path = public
as $$
    select r.cabana_id, r.checkin, r.checkout
      from public.cab_reservas r
     where r.estado in ('pendiente','confirmada')
       and r.checkout >= (now() at time zone 'America/Santiago')::date
     order by r.cabana_id, r.checkin;
$$;
revoke all on function public.cab_ocupacion() from public;
grant execute on function public.cab_ocupacion() to anon, authenticated;

-- Crear reserva desde la página pública
drop function if exists public.cab_crear_reserva(jsonb);
create or replace function public.cab_crear_reserva(p jsonb)
returns table (codigo text, total int, noches int, abono_monto int, abono_pct int)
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

    -- Evitar dos reservas simultáneas de la misma cabaña
    perform pg_advisory_xact_lock(hashtext('cab_reserva_' || v_cab.id));
    if exists (select 1 from public.cab_reservas r
                where r.cabana_id = v_cab.id
                  and r.estado in ('pendiente','confirmada')
                  and r.checkin < v_out and r.checkout > v_in) then
        raise exception 'Esas fechas ya están tomadas en %. Elige otro rango.', v_cab.nombre;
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

    return query select v_codigo, v_total, v_noches, v_abono, v_pct;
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

drop policy if exists cab_abonos_subir on storage.objects;
drop policy if exists cab_abonos_admin on storage.objects;
create policy cab_abonos_subir on storage.objects for insert to anon, authenticated
    with check (bucket_id = 'abonos');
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
    if length(v_tel) < 8 then raise exception 'Escribe el teléfono con el que hiciste la reserva.'; end if;
    select r.id into v_id from public.cab_reservas r
     where upper(r.codigo) = upper(btrim(coalesce(p_codigo, '')))
       and right(regexp_replace(r.telefono, '\D', '', 'g'), 8) = right(v_tel, 8)
       and r.estado in ('pendiente', 'confirmada');
    if v_id is null then raise exception 'No encontramos una reserva pendiente con ese código y teléfono.'; end if;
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
Toda la coordinación se realiza por WhatsApp ({whatsapp}) o correo ({email}).$pol$,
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

## 5. Cancelaciones
Las condiciones de cancelación y devolución de abonos se informan al confirmar la reserva por WhatsApp.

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
-- TIEMPO REAL (opcional): las páginas abiertas ya se actualizan con el aviso
-- que manda el admin al guardar; esto agrega los cambios nativos de las tablas.
-- ═══════════════════════════════════════════════════════════════════════
do $$
declare t text;
begin
    foreach t in array array['cab_ajustes','cab_cabanas','cab_enlaces','cab_resenas','cab_reservas'] loop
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
