// ============================================================
// Calendarios iCal: sincronizar con Airbnb, Booking, etc.
//
//  POST { token }            → importa todos los calendarios externos (.ics) y los
//                              guarda como días bloqueados. La llama la BASE DE DATOS
//                              (que es la única que conoce el token).
//  GET  ?cabana=ID&k=CLAVE   → entrega nuestras reservas y bloqueos como .ics, para
//                              pegarlo en Airbnb/Booking ("Importar calendario").
//  GET  ?cron=1              → (cron diario de Vercel) pide a la base una sincronización.
//
// Este archivo no guarda secretos: el repositorio es público.
// ============================================================
const SB_URL = 'https://teemahksasdougehrcly.supabase.co';
const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRlZW1haGtzYXNkb3VnZWhyY2x5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyOTkwNjIsImV4cCI6MjA5Njg3NTA2Mn0.EIQ7gRcwf3zYgvGESKw3s5lnZMABN_EuNWsrJK3L1zk';

async function rpc(nombre, args) {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/${nombre}`, {
        method: 'POST',
        headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args)
    });
    if (!r.ok) throw Object.assign(new Error(`${nombre}: ${r.status}`), { status: r.status });
    const t = await r.text();
    return t ? JSON.parse(t) : null;
}

// ---------- Leer un .ics ----------
function aFecha(v) {
    // 20261220 | 20261220T150000Z | 20261220T150000
    const m = String(v || '').match(/(\d{4})(\d{2})(\d{2})/);
    return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
function sumarDia(iso) {
    const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
}
function leerIcs(texto) {
    // "desdoblar" líneas largas (las que siguen empiezan con espacio o tab)
    const lineas = String(texto).replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
    const eventos = [];
    let ev = null;
    for (const l of lineas) {
        if (l === 'BEGIN:VEVENT') { ev = {}; continue; }
        if (l === 'END:VEVENT') {
            if (ev && ev.desde && !/CANCELLED/i.test(ev.estado || '')) {
                const hasta = ev.hasta && ev.hasta > ev.desde ? ev.hasta : sumarDia(ev.desde);
                eventos.push({ uid: ev.uid || '', desde: ev.desde, hasta, resumen: (ev.resumen || '').slice(0, 60) });
            }
            ev = null; continue;
        }
        if (!ev) continue;
        const i = l.indexOf(':'); if (i < 0) continue;
        const nombre = l.slice(0, i).split(';')[0].toUpperCase(), valor = l.slice(i + 1).trim();
        if (nombre === 'DTSTART') ev.desde = aFecha(valor);
        else if (nombre === 'DTEND') ev.hasta = aFecha(valor);
        else if (nombre === 'UID') ev.uid = valor;
        else if (nombre === 'SUMMARY') ev.resumen = valor.replace(/\\,/g, ',');
        else if (nombre === 'STATUS') ev.estado = valor;
    }
    return eventos;
}

async function descargar(url) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 15000);
    try {
        const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'CabanasCalendario/1.0', Accept: 'text/calendar,*/*' } });
        if (!r.ok) throw new Error(`el calendario respondió ${r.status}`);
        const texto = await r.text();
        if (texto.length > 3_000_000) throw new Error('calendario demasiado grande');
        if (!/BEGIN:VCALENDAR/.test(texto)) throw new Error('el enlace no es un calendario .ics');
        return texto;
    } finally { clearTimeout(t); }
}

// ---------- Escribir un .ics ----------
const icsFecha = iso => iso.replace(/-/g, '');
function armarIcs(eventos, nombre) {
    const ahora = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const l = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Cabanas//Reservas//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
               `X-WR-CALNAME:${nombre}`];
    for (const e of eventos) {
        l.push('BEGIN:VEVENT', `UID:${e.uid}@cabanas`, `DTSTAMP:${ahora}`,
               `DTSTART;VALUE=DATE:${icsFecha(e.desde)}`, `DTEND;VALUE=DATE:${icsFecha(e.hasta)}`,
               `SUMMARY:${e.resumen}`, 'END:VEVENT');
    }
    l.push('END:VCALENDAR');
    return l.join('\r\n') + '\r\n';
}

module.exports = async (req, res) => {
    const q = req.query || {};
    try {
        // Exportar nuestro calendario
        if (req.method === 'GET' && q.cabana && q.k) {
            const ev = await rpc('cab_ical_exportar', { p_clave: String(q.k), p_cabana: String(q.cabana) });
            res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            return res.status(200).send(armarIcs(ev || [], 'Reservas ' + String(q.cabana)));
        }
        // Cron diario
        if (req.method === 'GET' && q.cron) {
            const ok = await rpc('cab_ical_pedir_sync', { p_forzar: false });
            return res.status(200).json({ ok: true, pedido: ok });
        }
        // Importar (la base manda el token)
        if (req.method === 'POST') {
            let b = req.body || {};
            if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
            const token = String(b.token || '');
            if (!/^[a-f0-9]{64}$/.test(token)) return res.status(403).json({ ok: false, error: 'no autorizado' });
            const fuentes = await rpc('cab_ical_fuentes_sync', { p_token: token });
            const resultado = [];
            for (const f of fuentes || []) {
                try {
                    const eventos = leerIcs(await descargar(f.url));
                    const n = await rpc('cab_ical_guardar', { p_token: token, p_fuente: f.id, p_eventos: eventos, p_error: '' });
                    resultado.push({ fuente: f.nombre, cabana: f.cabana_id, bloqueos: n });
                } catch (e) {
                    await rpc('cab_ical_guardar', { p_token: token, p_fuente: f.id, p_eventos: [], p_error: String(e.message || e) }).catch(() => {});
                    resultado.push({ fuente: f.nombre, cabana: f.cabana_id, error: String(e.message || e) });
                }
            }
            return res.status(200).json({ ok: true, resultado });
        }
        return res.status(405).json({ ok: false });
    } catch (e) {
        return res.status(e.status === 400 ? 403 : 500).json({ ok: false, error: e.status === 400 ? 'no autorizado' : 'error' });
    }
};

module.exports.leerIcs = leerIcs;      // para las pruebas
module.exports.armarIcs = armarIcs;
