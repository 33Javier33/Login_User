-- 50 peticiones simultáneas desde la MISMA conexión (simula un ataque), cada una
-- con fechas distintas: solo 4 deben pasar (límite: 4 solicitudes por hora por conexión).
\set tel random(10000000, 99999999)
select set_config('request.headers', '{"x-forwarded-for":"9.9.9.9"}', false);
select t_reservar('T4', (array['bosque-nativo','vista-volcan','refugio-lago'])[1 + :client_id % 3], current_date + 200 + :client_id * 3, 1, 'sesionT4c' || lpad(:client_id::text, 6, '0') || 'xxxxxxxxxx', '+569' || :tel);
