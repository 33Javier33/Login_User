-- 90 personas eligen las mismas fechas en el formulario al mismo tiempo. Solo 1 las aparta.
select t_retener('T2', 'vista-volcan', current_date + 7, 2, 'sesionT2cliente' || lpad(:client_id::text, 6, '0') || 'xxxxxxxx');
