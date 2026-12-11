# Cabañas Refugio del Llanquihue — página de reservas + administrador

Página pública de las cabañas con su panel de administración. (El panel anterior "SocioComision Premium" quedó en `dashboard.html`.) Usa como base de
datos **la misma de socios-comicion** (proyecto Supabase SOC `teemahksasdougehrcly`),
en tablas propias con prefijo `cab_` y un bucket de fotos propio (`cabanas`).
No toca ninguna tabla de socios.

| Archivo | Qué es |
|---|---|
| `index.html` | Página pública: cabañas, galería, solicitud de reserva, ubicación, comentarios, política y contrato |
| `admin.html` | Panel del anfitrión (entra con correo + clave de 6 números) |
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
2. **Clave del admin**: SQL Editor → pegar `sql/clave_admin.sql` → cambiar
   `123456` por tu clave de 6 números → *Run*.
3. Entrar a `/admin.html` con **carlospn.interactive@gmail.com** y esa clave.
   (La clave se puede cambiar después en *Contacto y textos*. Si se olvida, se
   vuelve a correr `sql/clave_admin.sql` con una nueva.)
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
- **Editar página (vista previa)**: abre la página en modo edición
  (`index.html?editar`, solo con sesión de admin). Se pincha cualquier texto y
  se escribe encima (también nombre, precio, frase, descripción y equipamiento
  de cada cabaña, y los textos de ejemplo de los campos). Al pinchar algo,
  abajo aparecen checks para mostrar u ocultar eso y la sección donde está.
  "Ofrecemos tinaja" apaga la tinaja en toda la página. Nada cambia hasta
  pulsar **Guardar**.
- **Abono**: en *Contacto y textos* se fija el % del total que se paga para
  reservar y los datos de transferencia. El huésped ve el abono y el saldo
  (total − abono, se paga al llegar, avisando antes al anfitrión). Al **Confirmar** se registra
  el abono recibido (monto, fecha, medio); al **Completar** se marca si se pagó
  el saldo.
- **Comprobante por correo**: al confirmar se envía automáticamente al cliente
  desde el Gmail del admin (Google Apps Script, gratis, 100 correos/día). Se
  conecta una vez en *Contacto y textos → Correo automático*. Cada reserva
  tiene botón para ver/imprimir el comprobante y para reenviarlo.
- **App instalable** (teléfono / computador): `manifest.json` (visitantes) y
  `manifest-admin.json` (admin), `sw.js`, íconos en `icons/`. Botón "Instalar
  app" en la página y en el admin (en iPhone: Safari → Compartir → Agregar a
  pantalla de inicio).
- **Notificaciones push** al admin cuando un cliente envía una reserva, sube
  el comprobante o cancela; y al cliente cuando se confirma o cancela su
  reserva. Las envía la base sola (trigger + `pg_net`) a la función de Vercel
  `api/notificar.js` (librería `web-push`). Las llaves VAPID se generan en el
  admin y viven solo en `cab_privado`. Se activan en el admin con el botón de
  la campana, en cada dispositivo. Respaldo: correo al admin si está conectado.
- **Cancelación por el cliente** ("Gestiona tu reserva" en la página): con
  24 h o más antes del check-in (15:00) se devuelve el abono; con menos, o el
  mismo día, no. La regla está en el contrato, la política, el formulario,
  el comprobante y los mensajes; el admin ve si corresponde devolver y marca
  "Ya lo devolví".
- **Mucha demanda (varias personas eligiendo las mismas fechas)**:
  1. Quien elige primero cabaña y fechas se las aparta 10 minutos mientras
     llena el formulario (`cab_retener`); los demás ven al instante "otra
     persona está reservando estas fechas" y no pueden enviarlas.
  2. Si el cliente no sube el comprobante dentro del plazo (Contacto y textos
     → *Plazo para subir el comprobante*, 24 h por defecto), la solicitud se
     anula sola y las fechas se liberan (se avisa al admin y al cliente).
  3. Al enviar, la base vuelve a revisar todo con un candado por cabaña: si
     dos personas envían en el mismo segundo, solo una queda.
- **Visitas** (pestaña del admin): contador anónimo de personas que entran
  (un número al azar por navegador; sin nombre, correo ni IP). Muestra en
  línea ahora, hoy, 7 y 30 días, gráfico diario, dispositivos, de dónde
  llegan y cuántos visitantes reservaron. No cuenta al admin ni el editor.
- **Prueba de concurrencia**: ver `pruebas/concurrencia/` (pgbench, 90
  personas a la vez; 0 choques de fechas, 0 deadlocks).
- **Seguridad (anti-abuso)**:
  - Límite de peticiones por conexión (IP que informa Supabase, tabla
    `cab_limites`): 4 solicitudes de reserva por hora y 10 por día; 12
    búsquedas por código cada 15 min (cancelar, ver datos, subir
    comprobante, avisos); 40 cambios de fechas cada 10 min y máximo 2
    fechas apartadas a la vez; 3 comentarios al día; 60 visitas cada 10 min.
  - Los datos bancarios ya no son públicos (`cab_privado.datos_pago`): el
    huésped los recibe solo al enviar su solicitud, después de revisar y
    confirmar sus datos, o con su código + teléfono.
  - Comprobantes: solo se pueden subir a la carpeta de una reserva real, 5
    archivos como máximo. Comentarios solo por función con límite.
- **Días bloqueados y sincronización con Airbnb/Booking** (pestaña
  Calendario): botón "Bloquear días" (o pinchar un día libre) con motivo;
  los días bloqueados no se pueden reservar en la página. Por cabaña se
  pegan los enlaces .ics de Airbnb/Booking (se importan solos: al mirar la
  página, máx. cada 15 min, y una vez al día con el cron de Vercel) y se
  copia el enlace "Exportar" para pegarlo en Airbnb/Booking. Función
  `api/ical.js`; tablas `cab_bloqueos` y `cab_ical_fuentes`.
- **Calendario**: calendario mensual normal (lunes a domingo). Arriba se
  eligen las cabañas a mostrar (cada una con su color). Pinchar una reserva
  muestra todos sus datos; pinchar un día libre crea una reserva ese día.
- **Comprobante del abono**: el cliente sube la foto/PDF de su transferencia
  (al reservar, o después con su código y teléfono). Para **Confirmar** hay que
  ver ese comprobante (o subirlo el admin) y marcar que el abono llegó.
- **Cancelar**: pide un motivo y abre WhatsApp con el aviso listo en el mismo
  clic (y manda correo si está conectado).
- **Textos de la página**: cambiar todos los títulos y textos de la página,
  la foto de portada y los horarios de llegada. Campo vacío = texto original.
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
- Solo el correo de `cab_admins`, con su clave, puede modificar algo o subir fotos.
- Todos los textos que escriben los visitantes se muestran escapados (sin HTML).
