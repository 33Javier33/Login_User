// ============================================================
// CABAÑAS — utilidades compartidas (página pública y administrador)
// ============================================================

// Escapa texto para insertarlo en HTML (evita que un nombre o comentario
// con <script> se ejecute en la página).
function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatCLP(n) {
    return '$' + Number(n || 0).toLocaleString('es-CL') + ' CLP';
}

// Fecha local YYYY-MM-DD (toISOString usa UTC y en Chile de noche da "mañana").
function isoLocal(d) {
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function sumarDias(iso, dias) {
    const [y, m, d] = iso.split('-').map(Number);
    return isoLocal(new Date(y, m - 1, d + dias));
}
function nochesEntre(a, b) {
    if (!a || !b) return 0;
    const [y1, m1, d1] = a.split('-').map(Number);
    const [y2, m2, d2] = b.split('-').map(Number);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}
function fechaCL(iso) {
    return iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '--/--/----';
}
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

// Solo dígitos, para wa.me
function soloDigitos(v) { return String(v || '').replace(/\D/g, ''); }
function linkWhatsApp(numero, texto) {
    const n = soloDigitos(numero);
    if (!n) return '';
    return `https://wa.me/${n}${texto ? '?text=' + encodeURIComponent(texto) : ''}`;
}
function urlSegura(u) {
    return /^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '';
}

// Iconos disponibles para enlaces externos
const ICONOS_ENLACE = {
    airbnb:    { fa: 'fa-brands fa-airbnb',    nombre: 'Airbnb' },
    booking:   { fa: 'fa-solid fa-b',          nombre: 'Booking' },
    instagram: { fa: 'fa-brands fa-instagram', nombre: 'Instagram' },
    facebook:  { fa: 'fa-brands fa-facebook',  nombre: 'Facebook' },
    tiktok:    { fa: 'fa-brands fa-tiktok',    nombre: 'TikTok' },
    youtube:   { fa: 'fa-brands fa-youtube',   nombre: 'YouTube' },
    google:    { fa: 'fa-brands fa-google',    nombre: 'Google' },
    mapa:      { fa: 'fa-solid fa-map-location-dot', nombre: 'Mapa' },
    web:       { fa: 'fa-solid fa-globe',      nombre: 'Sitio web' }
};
function iconoEnlace(k) { return (ICONOS_ENLACE[k] || ICONOS_ENLACE.web).fa; }

// Convierte el texto de políticas/contrato (con "## Título" y párrafos) a HTML
// seguro, reemplazando {nombre_sitio}, {whatsapp} y {email}.
function textoLegalHTML(texto, aj) {
    const wa = aj && aj.whatsapp ? '+' + soloDigitos(aj.whatsapp) : 'nuestro WhatsApp';
    const reemplazos = {
        '{nombre_sitio}': (aj && aj.nombre_sitio) || 'el Refugio',
        '{whatsapp}': wa,
        '{email}': (aj && aj.email) || 'nuestro correo',
        '{plazo_abono}': aj && Number(aj.plazo_abono_horas) > 0 ? `${aj.plazo_abono_horas} horas` : 'el plazo que indique el Anfitrión'
    };
    let t = String(texto || '');
    Object.entries(reemplazos).forEach(([k, v]) => { t = t.split(k).join(v); });
    return t.split(/\n{2,}/).map(bloque => {
        const lineas = bloque.split('\n');
        let html = '';
        lineas.forEach(l => {
            if (/^##\s+/.test(l)) html += `<h4 class="font-serif font-bold text-bosque-950 text-base mt-4 mb-1">${esc(l.replace(/^##\s+/, ''))}</h4>`;
            else if (l.trim()) html += `<p class="text-sm text-stone-700 leading-relaxed">${esc(l)}</p>`;
        });
        return html;
    }).join('');
}

function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return alert(message);
    const toast = document.createElement('div');
    const bg = type === 'success' ? 'bg-bosque-900 border-bosque-700 text-white'
             : type === 'error' ? 'bg-red-900 border-red-700 text-white'
             : 'bg-amber-900 border-amber-700 text-white';
    const icon = type === 'success' ? 'fa-circle-check text-emerald-400'
               : type === 'error' ? 'fa-circle-xmark text-red-300' : 'fa-circle-info text-amber-300';
    toast.className = `pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-2xl border shadow-xl text-xs sm:text-sm font-medium fade-in ${bg}`;
    toast.innerHTML = `<i class="fa-solid ${icon}"></i><span>${esc(message)}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transition = 'opacity 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

async function copiarTexto(text, okMsg) {
    try {
        await navigator.clipboard.writeText(text);
        showToast(okMsg);
    } catch {
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); showToast(okMsg); }
        catch { showToast('No se pudo copiar automáticamente', 'warning'); }
        ta.remove();
    }
}

// Mensaje de error legible desde Supabase / Postgres
function msgError(err) {
    if (!err) return 'Error desconocido';
    const m = err.message || String(err);
    if (/Failed to fetch|NetworkError/i.test(m)) return 'Sin conexión. Revisa tu internet e intenta de nuevo.';
    if (/row-level security|permission denied/i.test(m)) return 'No tienes permiso para esta acción (¿sesión de administrador vencida?).';
    if (/does not exist|schema cache/i.test(m)) return 'La base de datos aún no está preparada: falta correr cabanas_setup.sql en Supabase.';
    return m;
}

// ============================================================
// AVISOS EN VIVO ENTRE PANTALLAS
// Cuando el admin guarda algo, avisa por un canal de Supabase Realtime
// (broadcast: no necesita configurar nada en la base). Las páginas abiertas
// escuchan ese canal y se actualizan solas, sin recargar.
// ============================================================
const CANAL_CAMBIOS = 'cab-cambios';
let _canalCambios = null;
function canalCambios() {
    if (_canalCambios) return _canalCambios;
    _canalCambios = cabDb.channel(CANAL_CAMBIOS, { config: { broadcast: { self: false } } });
    return _canalCambios;
}
// Suscribirse UNA sola vez (los .on() se agregan antes de llamar a esto)
let _canalListo = null;
function canalSuscrito() {
    if (!_canalListo) {
        _canalListo = new Promise(res => {
            try { canalCambios().subscribe(est => { if (est === 'SUBSCRIBED') res(true); }); }
            catch (e) { res(false); }
            setTimeout(() => res(false), 8000);
        });
    }
    return _canalListo;
}
// Avisar a las demás pantallas: tipo = 'contenido' | 'reservas'
async function avisarCambio(tipo) {
    try {
        await canalSuscrito();
        await canalCambios().send({ type: 'broadcast', event: 'cambio', payload: { tipo, t: Date.now() } });
    } catch (e) { /* sin realtime: las páginas igual se refrescan solas cada minuto */ }
}

// Botón "Guardando…" → "✓ Guardado". Evita apretar dos veces.
// fn debe devolver true cuando se guardó bien.
async function guardando(btn, fn, textoOk = 'Guardado') {
    if (!btn || btn.dataset.ocupado) return;
    btn.dataset.ocupado = '1';
    const original = btn.innerHTML;
    const anchoMin = btn.offsetWidth;
    btn.style.minWidth = anchoMin + 'px';
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Guardando…';
    let ok = false;
    try { ok = (await fn()) === true; }
    catch (err) { showToast(msgError(err), 'error'); }
    if (ok) {
        btn.innerHTML = `<i class="fa-solid fa-check"></i> ${textoOk}`;
        btn.classList.add('!bg-emerald-600');
        await new Promise(r => setTimeout(r, 1600));
        btn.classList.remove('!bg-emerald-600');
    }
    if (btn.isConnected) { btn.innerHTML = original; btn.disabled = false; btn.style.minWidth = ''; }
    delete btn.dataset.ocupado;
    return ok;
}
