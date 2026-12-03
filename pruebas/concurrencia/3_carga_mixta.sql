-- Tráfico sostenido: elegir fechas al azar (apartar) y reservar, en las 3 cabañas.
\set cab random(1, 3)
\set dia random(1, 120)
\set noches random(1, 5)
\set tel random(10000000, 99999999)
\set ses random(100000000, 999999999)
select t_retener('T3', (array['bosque-nativo','vista-volcan','refugio-lago'])[:cab], current_date + :dia, :noches, 'sesionT3c' || lpad(:client_id::text, 4, '0') || 'n' || :ses);
select t_reservar('T3', (array['bosque-nativo','vista-volcan','refugio-lago'])[:cab], current_date + :dia, :noches, 'sesionT3c' || lpad(:client_id::text, 4, '0') || 'n' || :ses, '+569' || :tel);
