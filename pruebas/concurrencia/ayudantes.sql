-- Registro de resultados de la prueba
create table if not exists t_res (id bigserial, ts timestamptz default clock_timestamp(), prueba text, tipo text, ok boolean, detalle text, ms numeric);
-- Igual que el botón "Enviar solicitud" de la página (como visitante anónimo)
create or replace function t_reservar(p_prueba text, p_cab text, p_in date, p_noches int, p_sesion text, p_tel text)
returns void language plpgsql as $$
declare t0 timestamptz := clock_timestamp(); v text;
begin
    begin
        set local role anon;
        select codigo into v from cab_crear_reserva(jsonb_build_object('sesion', p_sesion, 'cabana_id', p_cab,
            'checkin', p_in::text, 'checkout', (p_in + p_noches)::text, 'adultos', 1, 'nombre', 'Cliente ' || p_tel,
            'telefono', p_tel, 'email', 'c' || p_tel || '@x.cl', 'acepto_textos', true));
        reset role;
        insert into t_res(prueba, tipo, ok, detalle, ms) values (p_prueba, 'reserva', true, v, extract(epoch from clock_timestamp() - t0) * 1000);
    exception when others then
        reset role;
        insert into t_res(prueba, tipo, ok, detalle, ms) values (p_prueba, 'reserva', false, sqlerrm, extract(epoch from clock_timestamp() - t0) * 1000);
    end;
end $$;
-- Igual que elegir fechas en el formulario (apartar 10 min)
create or replace function t_retener(p_prueba text, p_cab text, p_in date, p_noches int, p_sesion text)
returns void language plpgsql as $$
declare t0 timestamptz := clock_timestamp(); r record;
begin
    begin
        set local role anon;
        select * into r from cab_retener(p_sesion, p_cab, p_in, p_in + p_noches);
        reset role;
        insert into t_res(prueba, tipo, ok, detalle, ms) values (p_prueba, 'apartar', r.ok, r.motivo, extract(epoch from clock_timestamp() - t0) * 1000);
    exception when others then
        reset role;
        insert into t_res(prueba, tipo, ok, detalle, ms) values (p_prueba, 'apartar', false, 'ERROR: ' || sqlerrm, extract(epoch from clock_timestamp() - t0) * 1000);
    end;
end $$;
-- Invariante: NUNCA dos reservas activas que se crucen en la misma cabaña
create or replace view t_choques as
select a.codigo a, b.codigo b, a.cabana_id, a.checkin a_in, a.checkout a_out, b.checkin b_in, b.checkout b_out
  from cab_reservas a join cab_reservas b
    on a.cabana_id = b.cabana_id and a.id < b.id
   and a.estado in ('pendiente','confirmada') and b.estado in ('pendiente','confirmada')
   and a.checkin < b.checkout and b.checkin < a.checkout;
