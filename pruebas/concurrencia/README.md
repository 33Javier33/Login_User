# Prueba de concurrencia (muchas personas reservando a la vez)

**NO correr contra la base real**: crea reservas de prueba. Se corre en un
PostgreSQL local (o una copia/branch de Supabase) con `cabanas_setup.sql` aplicado.

```bash
psql -d prueba -f ../../sql/cabanas_setup.sql
psql -d prueba -f ayudantes.sql
pgbench -n -d prueba -c 90 -j 16 -t 1  -f 1_mismas_fechas.sql
pgbench -n -d prueba -c 90 -j 16 -t 1  -f 2_apartar_mismas_fechas.sql
pgbench -n -d prueba -c 80 -j 16 -T 30 -f 3_carga_mixta.sql
pgbench -n -d prueba -c 50 -j 16 -t 1  -f 4_ataque_misma_ip.sql
psql -d prueba -f resultados.sql
```

## Resultado (PostgreSQL 16, 3-dic-2026)

| Prueba | Simultáneos | Resultado |
|---|---|---|
| 1. 90 personas envían la misma cabaña y fechas (5 rondas) | 90 | **1 reserva por ronda**, 89 rechazadas con el mensaje correcto, 0 errores |
| 2. 90 personas eligen las mismas fechas (apartar, 3 rondas) | 90 | **1 aparta**, 89 ven "otra persona está reservando", 0 errores |
| 3. Carga mixta 30 s + 300 solicitudes vencidas anulándose | 80 | 52.894 operaciones (≈1.760/s, 45 ms promedio, p95 ≈ 55 ms), **0 deadlocks, 0 choques de fechas**, 300/300 vencidas anuladas |
| 4. Ataque: 50 solicitudes simultáneas desde la misma conexión (7-dic-2026) | 50 | **solo 4 pasan** (límite por hora), el resto recibe "Demasiados intentos desde tu conexión" |

Invariante comprobada en todas: nunca quedan dos reservas activas que se crucen en la misma cabaña.
