# Cabañas Refugio del Llanquihue — página de reservas + administrador

Página pública de las cabañas con su panel de administración. (El panel anterior "SocioComision Premium" quedó en `dashboard.html`.) Usa como base de
datos **la misma de socios-comicion** (proyecto Supabase SOC `teemahksasdougehrcly`),
en tablas propias con prefijo `cab_` y un bucket de fotos propio (`cabanas`).
No toca ninguna tabla de socios.

| Archivo | Qué es |
|---|---|
| `index.html` | Página pública: cabañas, galería, solicitud de reserva, ubicación, comentarios, política y contrato |
| `admin.html` | Panel del anfitrión (entra con un código de 6 dígitos enviado al correo) |
| `js/publico.js` | Lógica de la página pública |
| `js/admin.js` | Lógica del panel |
| `js/comun.js` | Utilidades compartidas |
| `js/config.js` | URL y llave pública de Supabase (proyecto SOC) |
| `sql/cabanas_setup.sql` | Tablas, seguridad (RLS), funciones y bucket de fotos |

Una vez publicada, queda en `https://<tu-dominio>/` y el panel en
`https://<tu-dominio>/admin.html`.

## Puesta en marcha (una sola vez)

1. **Base de datos**: Supabase (proyecto SOC) → *SQL Editor* → pegar
   `sql/cabanas_setup.sql` → *Run*. Se puede repetir sin problema.
2. Entrar a `/admin.html`, escribir **carlospn.interactive@gmail.com** y pulsar
   *Enviar código*. Llega un correo: se escribe el código o se pulsa el enlace.
   No hay que crear el usuario a mano (se crea solo la primera vez) y ningún
   otro correo puede entrar.

   > Solo si el correo **no llega**: el correo de fábrica de Supabase tiene un
   > límite bajo por hora y a veces solo envía a miembros del equipo del
   > proyecto. En ese caso, configurar un SMTP en *Project Settings →
   > Authentication → SMTP Settings*.
   > Solo si el **enlace** del correo lleva a una página equivocada: agregar la
   > dirección del sitio en *Authentication → URL Configuration*.
3. Opcional: para que el correo muestre el código grande, en *Authentication →
   Email Templates → Magic Link* agregar `{{ .Token }}` al texto.
4. Entrar a `/admin.html` → pestaña **Contacto y textos** → poner el
   **número de WhatsApp** y el **correo**. Sin número, el botón de WhatsApp no aparece.
5. Revisar y ajustar la **Política de uso** y el **Contrato de reserva** (vienen
   con un texto base que conviene revisar con un abogado).
6. En **Cabañas y fotos** subir las fotos reales (las de ejemplo son de Unsplash).

> Recomendado: en *Authentication → Providers → Email* desactivar
> "Allow new users to sign up". Aunque alguien se registre, no puede hacer nada
> si su correo no está en `cab_admins`, pero así no se llenan usuarios basura.

## Cómo funciona una reserva

1. El huésped elige cabaña y fechas, acepta la política y el contrato, y envía.
2. La función `cab_crear_reserva` valida en el servidor (fechas, capacidad,
   choques con otras reservas), **calcula el total** y guarda la reserva como
   **pendiente**, junto con una copia del texto que aceptó.
3. Se le abre WhatsApp con el resumen dirigido al número configurado.
4. El anfitrión la ve en **Reservas** y la **Confirma** / **Cancela**; el panel
   ofrece avisarle al huésped por WhatsApp con un mensaje listo.

Las fechas de reservas pendientes y confirmadas aparecen ocupadas en la página.
Las reservas que llegan por Airbnb, Booking u otro medio se cargan con
**Nueva** en el panel para bloquear esas fechas.

## Panel del administrador

- **Reservas**: filtros por período, estado y cabaña; búsqueda; orden por
  llegada, por solicitud o por nombre; agrupadas por mes; confirmar, cancelar,
  completar, editar, nota interna, WhatsApp/correo al huésped, ver los textos que
  aceptó y exportar a CSV (Excel).
- **Cabañas y fotos**: crear/editar cabañas, precios, capacidad, equipamiento,
  subir fotos (se achican solas a 1600 px), ordenarlas, describirlas, ocultar
  cabañas.
- **Enlaces**: links a otras páginas donde están publicadas las cabañas
  (Airbnb, Booking, Instagram…), por cabaña o generales (pie de página).
- **Contacto y textos**: WhatsApp, correo, nombre, dirección, GPS, política de
  uso y contrato de reserva.
- **Reseñas**: los comentarios del público quedan ocultos hasta aprobarlos.

## Seguridad

- La llave de `js/config.js` es la pública (`anon`); lo que protege los datos son
  las políticas RLS del SQL.
- El público **no puede leer reservas** (nombres, teléfonos, correos). Solo ve
  fechas ocupadas mediante `cab_ocupacion()`.
- Solo el correo de `cab_admins`, después de ingresar el código de 6 dígitos que
  le llega por correo, puede modificar algo o subir fotos.
- Todos los textos que escriben los visitantes se muestran escapados (sin HTML).
