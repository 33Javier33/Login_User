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

// ============================================================
// DATOS BANCARIOS (se guardan como texto "Etiqueta: valor" por línea,
// así lo antiguo sigue funcionando y el huésped lo ve ordenado)
// ============================================================
const BANCOS_CL = ['BancoEstado', 'Banco de Chile', 'Banco Santander', 'Banco BCI', 'Scotiabank', 'Banco Itaú', 'Banco BICE',
    'Banco Security', 'Banco Falabella', 'Banco Ripley', 'Banco Consorcio', 'Banco Internacional', 'Coopeuch', 'Tenpo',
    'Mercado Pago', 'MACH', 'Prepago Los Héroes', 'HSBC'];
const TIPOS_CUENTA = ['Cuenta RUT', 'Cuenta corriente', 'Cuenta vista', 'Cuenta de ahorro', 'Chequera electrónica'];
const CAMPOS_BANCO = [
    ['banco', 'Banco'], ['tipo', 'Tipo de cuenta'], ['numero', 'N° de cuenta'],
    ['titular', 'Titular'], ['rut', 'RUT'], ['correo', 'Correo'], ['nota', 'Nota']
];

function armarDatosPago(d) {
    return CAMPOS_BANCO.filter(([k]) => (d[k] || '').trim()).map(([k, l]) => `${l}: ${d[k].trim()}`).join('\n');
}

// Lee el texto guardado (nuevo o escrito a mano antes) y lo separa en campos
function leerDatosPago(texto) {
    const d = { banco: '', tipo: '', numero: '', titular: '', rut: '', correo: '', nota: '' };
    const extra = [];
    String(texto || '').split('\n').map(l => l.trim()).filter(Boolean).forEach(l => {
        const m = l.match(/^([^:]{2,30}):\s*(.*)$/);
        const k = m ? m[1].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() : '';
        const v = m ? m[2].trim() : l;
        if (!m) {
            // Líneas sin "Etiqueta:" (escritas a mano antes): reconocer banco, tipo, número, RUT y correo
            const plano = l.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\bcta\.?\b/g, 'cuenta').replace(/\s+/g, '');
            const llave = b => b.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, '');
            const banco = !d.banco && (BANCOS_CL.find(b => plano.includes(llave(b))) ||
                                       BANCOS_CL.find(b => /^banco./i.test(b) && llave(b).replace(/^banco(de)?/, '').length > 2 && plano.includes(llave(b).replace(/^banco(de)?/, ''))));
            const tipo = !d.tipo && TIPOS_CUENTA.find(t => plano.includes(t.toLowerCase().replace(/\s+/g, '')));
            const rut = l.match(/\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/);
            const mail = l.match(/[^@\s]+@[^@\s]+\.[^@\s]+/);
            let usado = false;
            if (banco) { d.banco = banco; usado = true; }
            if (tipo) { d.tipo = tipo; usado = true; }
            if (rut && !d.rut) { d.rut = rut[0]; usado = true; }
            else if (mail && !d.correo) { d.correo = mail[0]; usado = true; }
            const num = !rut && l.replace(/[^\d\s-]/g, ' ').match(/\d[\d-]{5,}/);
            if (num && !d.numero && (tipo || banco || /cuenta|cta|n[°º]|numero|nro/i.test(l))) { d.numero = num[0]; usado = true; }
            else if (num && usado) extra.push(l);          // por si acaso: no perder nada
            if (!usado) extra.push(l);
            return;
        }
        if (!v || /^\.+$/.test(v)) return;
        if (/^banco$|entidad/.test(k)) d.banco = v;
        else if (/tipo/.test(k)) d.tipo = v;
        else if (/n.? ?de cuenta|numero|nro|^cuenta$|n°/.test(k)) d.numero = v;
        else if (/titular|nombre/.test(k)) d.titular = v;
        else if (/rut/.test(k)) d.rut = v;
        else if (/correo|e-?mail|mail/.test(k)) d.correo = v;
        else if (/nota|asunto|importante/.test(k)) d.nota = v;
        else extra.push(l);
    });
    if (extra.length) d.nota = [d.nota, ...extra].filter(Boolean).join(' · ');
    return d;
}

// RUT chileno: formato 12.345.678-9 y dígito verificador
function limpiarRut(r) { return String(r || '').replace(/[^0-9kK]/g, '').toUpperCase(); }
function formatearRut(r) {
    const c = limpiarRut(r);
    if (c.length < 2) return c;
    const cuerpo = c.slice(0, -1), dv = c.slice(-1);
    return cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + dv;
}
function rutValido(r) {
    const c = limpiarRut(r);
    if (!/^\d{7,8}[0-9K]$/.test(c)) return false;
    let suma = 0, mul = 2;
    for (let i = c.length - 2; i >= 0; i--) { suma += +c[i] * mul; mul = mul === 7 ? 2 : mul + 1; }
    const res = 11 - (suma % 11);
    const dv = res === 11 ? '0' : res === 10 ? 'K' : String(res);
    return dv === c.slice(-1);
}

// Muestra los datos bancarios como filas con botón "Copiar" (página pública y vista previa)
function htmlDatosPago(texto, conCopiar = true) {
    const d = leerDatosPago(texto);
    const filas = CAMPOS_BANCO.filter(([k]) => k !== 'nota' && d[k]).map(([k, l]) => `
        <div class="flex items-center justify-between gap-2 py-1.5 border-b border-amber-200/70 last:border-0">
            <span class="text-amber-800/80 text-xs">${l}</span>
            <span class="flex items-center gap-1.5 min-w-0"><strong class="truncate ${k === 'numero' || k === 'rut' ? 'font-mono' : ''}">${esc(d[k])}</strong>
            ${conCopiar && ['numero', 'rut', 'correo', 'titular'].includes(k) ? `<button type="button" class="shrink-0 w-7 h-7 rounded-lg bg-white/70 hover:bg-white border border-amber-200 text-amber-800" title="Copiar" data-copiar="${esc(d[k])}"><i class="fa-regular fa-copy text-xs pointer-events-none"></i></button>` : ''}</span>
        </div>`).join('');
    return (filas || '<p class="text-xs">Aún no hay datos bancarios.</p>') +
        (d.nota ? `<p class="text-xs mt-2"><i class="fa-solid fa-circle-info mr-1"></i>${esc(d.nota)}</p>` : '') +
        (conCopiar && filas ? `<button type="button" class="mt-2 w-full py-2 rounded-lg bg-white/70 hover:bg-white border border-amber-200 text-xs font-semibold" data-copiar="${esc(armarDatosPago(d))}"><i class="fa-regular fa-copy mr-1 pointer-events-none"></i>Copiar todos los datos</button>` : '');
}
document.addEventListener('click', e => {
    const b = e.target.closest('[data-copiar]');
    if (b) copiarTexto(b.dataset.copiar, 'Copiado');
});
