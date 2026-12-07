-- Resumen de la prueba
select prueba, tipo, count(*) intentos, count(*) filter (where ok) ok,
       count(*) filter (where detalle ilike '%deadlock%') deadlocks,
       count(*) filter (where not ok and detalle like 'Demasiados intentos%') bloqueadas_por_limite,
       count(*) filter (where not ok and detalle not in ('reservada','en_proceso','limite') and detalle not ilike '%otra persona%' and detalle not like 'Demasiados intentos%') errores_inesperados,
       round(avg(ms)) ms_promedio, round(percentile_cont(0.95) within group (order by ms)) ms_p95
  from t_res group by 1, 2 order by 1, 2;
-- DEBE dar 0: dos reservas activas cruzadas en la misma cabaña
select count(*) as choques_de_fechas from t_choques;
