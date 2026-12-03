-- 90 personas pulsan "Enviar" al mismo tiempo, misma cabaña y fechas. Debe ganar 1.
\set tel random(10000000, 99999999)
select t_reservar('T1', 'bosque-nativo', current_date + 10, 3, 'sesionT1cliente' || lpad(:client_id::text, 6, '0') || 'xxxxxxxx', '+569' || :tel);
