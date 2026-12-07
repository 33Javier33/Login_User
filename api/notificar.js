// ============================================================
// Envía las notificaciones push (Vercel Serverless Function)
//
// La llama la BASE DE DATOS (trigger + pg_net) cuando llega una reserva,
// un comprobante o una cancelación. Trae un token que solo la base conoce;
// con él se piden a Supabase las llaves VAPID y los dispositivos suscritos.
// Este archivo no guarda ningún secreto (el repositorio es público).
// ============================================================
const webpush = require('web-push');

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

module.exports = async (req, res) => {
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'usar POST' });
    let b = req.body || {};
    if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
    const rol = b.rol === 'cliente' ? 'cliente' : 'admin';
    // Filtro barato: un token con otro formato ni siquiera consulta la base
    if (!/^[a-f0-9]{64}$/.test(String(b.token || ''))) return res.status(403).json({ ok: false, error: 'no autorizado' });

    let datos;
    try {
        datos = await rpc('cab_push_datos', { p_token: String(b.token || ''), p_rol: rol, p_reserva: b.reserva_id || null });
    } catch (e) {
        return res.status(403).json({ ok: false, error: 'no autorizado' });
    }
    if (!datos || !datos.publica || !datos.privada) return res.status(200).json({ ok: false, error: 'faltan llaves VAPID' });

    webpush.setVapidDetails('mailto:' + (datos.contacto || 'reservas@example.com'), datos.publica, datos.privada);
    const mensaje = JSON.stringify({
        titulo: String(b.titulo || 'Aviso de reservas').slice(0, 120),
        cuerpo: String(b.cuerpo || '').slice(0, 400),
        url: /^\/[^/]/.test(b.url || '') || b.url === '/' ? b.url : '/admin.html#reservas',
        tag: String(b.tag || '').slice(0, 60)
    });

    const subs = Array.isArray(datos.subs) ? datos.subs : [];
    const resultados = await Promise.all(subs.map(async s => {
        try {
            await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, mensaje,
                                           { TTL: 4 * 24 * 3600, urgency: 'high' });
            return 'ok';
        } catch (e) {
            // 404/410: el dispositivo ya no existe (app desinstalada, permiso quitado) → se borra
            if (e.statusCode === 404 || e.statusCode === 410) {
                try { await rpc('cab_push_borrar', { p_token: String(b.token), p_endpoint: s.endpoint }); } catch {}
                return 'borrado';
            }
            return 'error ' + (e.statusCode || e.message);
        }
    }));
    res.status(200).json({ ok: true, enviados: resultados.filter(x => x === 'ok').length, total: subs.length, resultados });
};
