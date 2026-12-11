// ============================================================
// CABAÑAS — página pública
// Lee cabañas, enlaces, ajustes, reseñas y fechas ocupadas desde Supabase.
// Las reservas se envían con la función cab_crear_reserva (el servidor valida
// choques de fechas y calcula el total).
// ============================================================

const estado = {
    ajustes: {},
    cabanas: [],
    enlaces: [],
    ocupacion: [],
    resenas: [],
    fotoActiva: {},          // cabanaId -> índice de foto
    lightbox: { cabanaId: null, idx: 0 },
    legalActual: 'politica'
};
let ultimoResumen = '';

// Identifica a este visitante mientras llena el formulario (para apartar fechas)
const SESION = (() => {
    let s = sessionStorage.getItem('cab-sesion');
    if (!s) {
        s = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).replace(/-/g, '');
        sessionStorage.setItem('cab-sesion', s);
    }
    return s;
})();

const FOTO_VACIA = 'https://placehold.co/800x600/2a5040/eadcc3?text=Sin+foto';

// ==================== CARGA ====================
async function cargarTodo() {
    const [aj, cabs, enl, ocu, res] = await Promise.all([
        cabDb.from('cab_ajustes').select('*').eq('id', 1).maybeSingle(),
        cabDb.from('cab_cabanas').select('*').eq('activa', true).order('orden').order('nombre'),
        cabDb.from('cab_enlaces').select('*').eq('activo', true).order('orden'),
        cabDb.rpc('cab_ocupacion', { p_sesion: SESION }),
        cabDb.from('cab_resenas').select('id,nombre,cabana_nombre,calificacion,comentario,creado').eq('aprobada', true).order('creado', { ascending: false }).limit(30)
    ]);
    const err = aj.error || cabs.error || enl.error || ocu.error || res.error;
    if (err) throw err;
    estado.ajustes = aj.data || {};
    estado.cabanas = (cabs.data || []).map(c => ({ ...c, fotos: Array.isArray(c.fotos) ? c.fotos : [], amenidades: Array.isArray(c.amenidades) ? c.amenidades : [] }));
    estado.enlaces = enl.data || [];
    estado.ocupacion = ocu.data || [];
    estado.resenas = res.data || [];
}

async function recargarOcupacion() {
    const { data, error } = await cabDb.rpc('cab_ocupacion', { p_sesion: SESION });
    if (!error) estado.ocupacion = data || [];
}

// ==================== AJUSTES / CONTACTO ====================
function aplicarAjustes() {
    const aj = estado.ajustes;
    const nombre = aj.nombre_sitio || 'Refugio del Llanquihue';
    document.querySelectorAll('.js-nombre-sitio').forEach(el => { el.textContent = nombre; });
    document.getElementById('anio').textContent = new Date().getFullYear();

    const wa = soloDigitos(aj.whatsapp);
    const navWa = document.getElementById('nav-whatsapp');
    const ubWa = document.getElementById('ubicacion-whatsapp');
    if (wa) {
        navWa.href = linkWhatsApp(wa, `Hola! Quiero consultar por las cabañas de ${nombre}.`);
        navWa.classList.remove('hidden'); navWa.classList.add('inline-flex');
        ubWa.href = linkWhatsApp(wa, `Hola! Necesito ayuda con la ubicación de ${nombre}.`);
        ubWa.classList.remove('hidden');
    }

    document.getElementById('direccion-texto').textContent = aj.direccion || 'Puerto Varas, Región de Los Lagos, Chile.';
    const lat = Number(aj.gps_lat), lng = Number(aj.gps_lng);
    const hayGps = aj.gps_lat != null && aj.gps_lng != null && isFinite(lat) && isFinite(lng);
    const gpsBox = document.getElementById('gps-box');
    if (hayGps) {
        document.getElementById('gps-coords').textContent = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
        const d = 0.006;   // acercado al punto exacto
        document.getElementById('mapa-iframe').src =
            `https://www.openstreetmap.org/export/embed.html?bbox=${lng - d * 1.6}%2C${lat - d}%2C${lng + d * 1.6}%2C${lat + d}&layer=mapnik&marker=${lat}%2C${lng}`;
    } else {
        gpsBox.classList.add('hidden');
        document.getElementById('mapa-iframe').src = 'https://www.openstreetmap.org/export/embed.html?bbox=-73.0250%2C-41.3450%2C-72.7800%2C-41.2700&layer=mapnik';
    }
    pintarComoLlegar(hayGps ? lat : null, hayGps ? lng : null, aj.direccion || 'Puerto Varas', aj.nombre_sitio || 'Refugio del Llanquihue');

    // Pie: contacto
    const partes = [];
    if (wa) partes.push(`WhatsApp: <a class="text-stone-200 font-medium hover:underline" target="_blank" rel="noopener noreferrer" href="${esc(linkWhatsApp(wa))}">+${esc(wa)}</a>`);
    if (aj.email) partes.push(`Correo: <a class="text-stone-200 hover:underline" href="mailto:${esc(aj.email)}">${esc(aj.email)}</a>`);
    document.getElementById('footer-contacto').innerHTML = partes.length ? 'Contacto directo anfitrión: ' + partes.join(' • ') : '';

    // Pie: enlaces generales
    const generales = estado.enlaces.filter(e => !e.cabana_id && urlSegura(e.url));
    document.getElementById('footer-links').innerHTML = generales.map(e => `
        <a href="${esc(urlSegura(e.url))}" target="_blank" rel="noopener noreferrer"
           class="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-bosque-900 hover:bg-bosque-800 text-stone-200 text-xs font-semibold transition">
            <i class="${iconoEnlace(e.icono)}"></i><span>${esc(e.titulo)}</span>
        </a>`).join('');
}

// ==================== TEXTOS EDITABLES ====================
// Cada elemento con data-t="clave" muestra el texto guardado en el admin
// (cab_ajustes.textos). Si está vacío, queda el texto original de la página.
let TITULO_ORIGINAL = '';
// Modo edición: index.html?editar (solo para el administrador, ver js/editor.js)
const MODO_EDITOR = new URLSearchParams(location.search).has('editar');

// ¿Se ofrece tinaja? Se apaga desde el editor y desaparece de toda la página.
function abonoPct() {
    const p = Number((estado.ajustes || {}).abono_pct);
    return isFinite(p) && p > 0 ? Math.min(p, 100) : 0;
}

function hayTinaja() {
    const f = ((estado.ajustes && estado.ajustes.textos) || {}).funciones || {};
    return f.tinaja !== false;
}

// Oculta (o, en el editor, deja en gris) lo que el admin desmarcó.
function aplicarOcultos() {
    const t = (estado.ajustes && estado.ajustes.textos) || {};
    const ocultos = new Set(Array.isArray(t.ocultos) ? t.ocultos : []);
    const sinTinaja = !hayTinaja();
    const clase = MODO_EDITOR ? 'cab-off-ed' : 'cab-off';
    document.querySelectorAll('[data-t],[data-b]').forEach(el => {
        const off = ocultos.has(el.dataset.b) || ocultos.has(el.dataset.t) || (sinTinaja && el.dataset.f === 'tinaja');
        el.classList.toggle(clase, off);
    });
    if (sinTinaja) document.getElementById('hottub-ready').checked = false;
}

function aplicarTextos() {
    const t = (estado.ajustes && estado.ajustes.textos) || {};
    document.querySelectorAll('[data-t]').forEach(el => {
        if (el.dataset.def == null) el.dataset.def = el.textContent.replace(/\s+/g, ' ').trim();
        const v = t[el.dataset.t];
        const nuevo = typeof v === 'string' && v.trim() ? v.trim() : el.dataset.def;
        if (el.textContent.replace(/\s+/g, ' ').trim() !== nuevo && !MODO_EDITOR) el.textContent = nuevo;
        else if (MODO_EDITOR && typeof v === 'string' && v.trim()) el.textContent = v.trim();
    });
    document.querySelectorAll('[data-tp]').forEach(el => {
        if (el.dataset.def == null) el.dataset.def = el.placeholder;
        const v = t[el.dataset.tp];
        el.placeholder = typeof v === 'string' && v.trim() ? v.trim() : el.dataset.def;
    });
    if (!TITULO_ORIGINAL) TITULO_ORIGINAL = document.title;
    document.title = t.titulo_pestana || TITULO_ORIGINAL;
    aplicarOcultos();
    const hero = document.getElementById('hero-img');
    if (!hero.dataset.def) hero.dataset.def = hero.getAttribute('src');
    const img = urlSegura(t.img_portada) || hero.dataset.def;
    if (hero.getAttribute('src') !== img) hero.src = img;
    const horarios = String(t.horarios_llegada || '').split('\n').map(x => x.trim()).filter(Boolean);
    const selH = document.getElementById('arrival-time');
    if (!selH.dataset.def) selH.dataset.def = JSON.stringify([...selH.options].map(o => o.value));
    if (!horarios.length) horarios.push(...JSON.parse(selH.dataset.def));
    const actuales = [...selH.options].map(o => o.value);
    if (JSON.stringify(actuales) !== JSON.stringify(horarios)) {
        const sel = selH, antes = sel.value;
        sel.innerHTML = horarios.map(h => `<option value="${esc(h)}">${esc(h)}</option>`).join('');
        if (horarios.includes(antes)) sel.value = antes;
        else if (horarios.length > 1) sel.selectedIndex = 1;
    }
}

// ==================== ¿CÓMO QUIERES LLEGAR? (un toque) ====================
// Cada botón abre la app con el destino ya puesto (cuando la app lo permite).
// DiDi, Cabify e inDrive no tienen un enlace público para dejar el destino
// escrito: copiamos la dirección y abrimos la app para que solo la pegue.
const ES_ANDROID = /android/i.test(navigator.userAgent);
const ES_IOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const APPS_AUTO = {
    didi:    { nombre: 'DiDi',    android: 'com.didiglobal.passenger' },
    cabify:  { nombre: 'Cabify',  android: 'com.cabify.rider' },
    indrive: { nombre: 'inDrive', android: 'sinet.startup.inDriver' }
};
let DESTINO = { lat: null, lng: null, direccion: '', nombre: '' };

function textoDestino() {
    const d = DESTINO;
    return d.lat != null ? `${d.direccion} (GPS: ${d.lat.toFixed(6)}, ${d.lng.toFixed(6)})` : d.direccion;
}
function linkMapa() {
    const d = DESTINO;
    return d.lat != null ? `https://www.google.com/maps/search/?api=1&query=${d.lat},${d.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d.direccion)}`;
}

function pintarComoLlegar(lat, lng, direccion, nombre) {
    DESTINO = { lat, lng, direccion, nombre };
    const destino = lat != null ? `${lat},${lng}` : encodeURIComponent(direccion);
    const set = (id, url) => { const el = document.getElementById(id); if (el) el.href = url; };
    // Manejando
    set('mapa-externo', `https://www.google.com/maps/dir/?api=1&destination=${destino}&travelmode=driving`);
    set('mapa-waze', lat != null ? `https://waze.com/ul?ll=${lat},${lng}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent(direccion)}&navigate=yes`);
    set('ir-apple', lat != null ? `https://maps.apple.com/?daddr=${lat},${lng}&dirflg=d&q=${encodeURIComponent(nombre)}` : `https://maps.apple.com/?daddr=${encodeURIComponent(direccion)}&dirflg=d`);
    // Uber: destino ya cargado (abre la app si está instalada; si no, la web)
    const uber = new URL('https://m.uber.com/ul/');
    uber.searchParams.set('action', 'setPickup');
    uber.searchParams.set('pickup', 'my_location');
    if (lat != null) { uber.searchParams.set('dropoff[latitude]', lat); uber.searchParams.set('dropoff[longitude]', lng); }
    uber.searchParams.set('dropoff[nickname]', nombre);
    uber.searchParams.set('dropoff[formatted_address]', direccion);
    set('ir-uber', uber.toString());
    // Transporte público
    set('ir-bus', `https://www.google.com/maps/dir/?api=1&destination=${destino}&travelmode=transit`);
}

document.addEventListener('click', async e => {
    const app = e.target.closest('[data-app]');
    if (app && !MODO_EDITOR) {
        e.preventDefault();
        const a = APPS_AUTO[app.dataset.app];
        await copiarSilencioso(textoDestino());
        if (ES_ANDROID) {
            showToast(`Dirección copiada. En ${a.nombre}, toca "¿A dónde vas?" y pégala.`);
            // Abre la app si está instalada; si no, la tienda para instalarla
            setTimeout(() => { location.href = `intent://#Intent;package=${a.android};S.browser_fallback_url=${encodeURIComponent('https://play.google.com/store/apps/details?id=' + a.android)};end`; }, 900);
        } else if (ES_IOS) {
            avisoApp(a.nombre, 'Abre la app de ' + a.nombre + ', toca "¿A dónde vas?" y pega la dirección (mantén presionado → Pegar).');
        } else {
            avisoApp(a.nombre, `Pide el ${a.nombre} desde tu teléfono: abre la app y pega la dirección como destino.`);
        }
        return;
    }
    if (e.target.closest('#ir-copiar') && !MODO_EDITOR) {
        await copiarSilencioso(textoDestino());
        showToast('Dirección copiada');
    }
    if (e.target.closest('#ir-compartir') && !MODO_EDITOR) {
        const texto = `${DESTINO.nombre}\n${DESTINO.direccion}\n${linkMapa()}`;
        if (navigator.share) {
            try { await navigator.share({ title: DESTINO.nombre, text: `${DESTINO.nombre} — ${DESTINO.direccion}`, url: linkMapa() }); } catch (err) { /* cancelado */ }
        } else {
            window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
        }
    }
});
function avisoApp(nombre, texto) {
    showToast(`Dirección copiada para ${nombre}`);
    setTimeout(() => showToast(texto, 'warning'), 400);
}
async function copiarSilencioso(t) {
    try { await navigator.clipboard.writeText(t); }
    catch {
        const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch {} ta.remove();
    }
}

// ==================== CABAÑAS ====================
function fotosDe(c) { return c.fotos.length ? c.fotos : [{ url: FOTO_VACIA, caption: c.nombre }]; }

function renderCabanas() {
    const grid = document.getElementById('cabins-grid');
    const select = document.getElementById('cabin-select');
    const reviewSel = document.getElementById('review-cabin');
    const previo = select.value;

    if (!estado.cabanas.length) {
        grid.innerHTML = `<div class="lg:col-span-3 text-center py-16 text-stone-500 text-sm">Pronto publicaremos nuestras cabañas.</div>`;
        select.innerHTML = '<option value="">Sin cabañas disponibles</option>';
        reviewSel.innerHTML = '<option value="">—</option>';
        return;
    }

    select.innerHTML = estado.cabanas.map(c =>
        `<option value="${esc(c.id)}">${esc(c.nombre)} — ${formatCLP(c.precio_noche)} / noche (Máx. ${c.capacidad} pers.)</option>`).join('');
    if (previo && estado.cabanas.some(c => c.id === previo)) select.value = previo;
    reviewSel.innerHTML = '<option value="">(Sin especificar)</option>' +
        estado.cabanas.map(c => `<option value="${esc(c.nombre)}">${esc(c.nombre)}</option>`).join('');

    grid.innerHTML = estado.cabanas.map(c => {
        const fotos = fotosDe(c);
        const idx = Math.min(estado.fotoActiva[c.id] || 0, fotos.length - 1);
        const actual = fotos[idx];
        const enlaces = estado.enlaces.filter(e => e.cabana_id === c.id && urlSegura(e.url));
        const disponible = /disponible/i.test(c.etiqueta || '');
        return `
        <article data-cid="${esc(c.id)}" class="bg-white rounded-3xl overflow-hidden border border-stone-200/90 shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col justify-between group">
            <div>
                <div class="relative h-64 overflow-hidden bg-stone-200">
                    <img src="${esc(actual.url)}" alt="${esc(actual.caption || c.nombre)}" loading="lazy"
                         onerror="this.onerror=null;this.src='${FOTO_VACIA}'"
                         data-accion="lightbox" data-cabana="${esc(c.id)}" data-idx="${idx}"
                         class="w-full h-full object-cover cursor-zoom-in group-hover:scale-105 transition duration-500">
                    ${c.etiqueta ? `<div class="absolute top-3.5 left-3.5 px-3 py-1 rounded-full text-xs font-bold backdrop-blur-md ${disponible ? 'bg-bosque-900/80 text-emerald-300' : 'bg-amber-900/85 text-amber-200'}">• <span data-cf="etiqueta">${esc(c.etiqueta)}</span></div>` : ''}
                    <button type="button" data-accion="lightbox" data-cabana="${esc(c.id)}" data-idx="${idx}" class="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-black/45 hover:bg-black/70 text-white text-xs flex items-center justify-center transition" title="Ampliar galería">
                        <i class="fa-solid fa-expand pointer-events-none"></i>
                    </button>
                    ${fotos.length > 1 ? `
                    <div class="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
                        <div class="flex gap-1.5 bg-black/45 backdrop-blur-md p-1.5 rounded-xl overflow-x-auto max-w-[75%]">
                            ${fotos.map((f, i) => `
                                <button type="button" data-accion="thumb" data-cabana="${esc(c.id)}" data-idx="${i}"
                                    class="w-10 h-7 shrink-0 rounded-lg overflow-hidden border-2 transition ${i === idx ? 'border-madera-400 scale-105' : 'border-transparent opacity-75 hover:opacity-100'}">
                                    <img src="${esc(f.url)}" alt="" loading="lazy" class="w-full h-full object-cover pointer-events-none">
                                </button>`).join('')}
                        </div>
                        <span class="text-[11px] font-semibold text-white bg-black/50 backdrop-blur-md px-2.5 py-1 rounded-lg shrink-0">${idx + 1}/${fotos.length} fotos</span>
                    </div>` : ''}
                </div>
                <div class="p-6">
                    <div class="flex flex-wrap items-center gap-3 text-xs font-semibold text-stone-500 mb-2">
                        <span><i class="fa-solid fa-users text-bosque-700 mr-1"></i>Hasta ${c.capacidad} huéspedes</span>
                        <span>•</span>
                        <span><i class="fa-solid fa-bed text-bosque-700 mr-1"></i>${c.dormitorios} dorm.</span>
                        <span>•</span>
                        <span><i class="fa-solid fa-bath text-bosque-700 mr-1"></i>${c.banos} baño${c.banos > 1 ? 's' : ''}</span>
                    </div>
                    <h3 data-cf="nombre" class="font-serif text-2xl font-bold text-bosque-950">${esc(c.nombre)}</h3>
                    ${c.lema || MODO_EDITOR ? `<p data-cf="lema" data-vacio="Frase corta (opcional)" class="text-xs text-stone-500 mt-1">${esc(c.lema)}</p>` : ''}
                    ${c.descripcion || MODO_EDITOR ? `<p data-cf="descripcion" data-vacio="Descripción (opcional)" class="text-sm text-stone-600 mt-3 leading-relaxed whitespace-pre-line">${esc(c.descripcion)}</p>` : ''}
                    ${c.amenidades.length ? `
                    <div class="grid grid-cols-2 gap-2 mt-5 pt-4 border-t border-stone-100">
                        ${c.amenidades.map((a, i) => (!MODO_EDITOR && !hayTinaja() && /tinaja/i.test(a.label)) ? '' : `
                            <div data-am="${i}" data-bl="Equipamiento: ${esc(a.label)}" class="flex items-center gap-2 text-xs text-stone-700 font-medium ${!hayTinaja() && /tinaja/i.test(a.label) ? 'cab-off-ed' : ''}">
                                <i class="fa-solid ${esc(/^fa-[a-z0-9-]+$/.test(a.icon) ? a.icon : 'fa-check')} text-madera-600 w-4 text-center"></i>
                                <span data-cf="amenidad">${esc(a.label)}</span>
                            </div>`).join('')}
                    </div>` : ''}
                    ${enlaces.length ? `
                    <div class="mt-5 pt-4 border-t border-stone-100">
                        <p class="text-[11px] font-bold uppercase tracking-wider text-stone-400 mb-2">También publicada en</p>
                        <div class="flex flex-wrap gap-2">
                            ${enlaces.map(e => `
                                <a href="${esc(urlSegura(e.url))}" target="_blank" rel="noopener noreferrer"
                                   class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold transition">
                                    <i class="${iconoEnlace(e.icono)}"></i>${esc(e.titulo)}
                                </a>`).join('')}
                        </div>
                    </div>` : ''}
                </div>
            </div>
            <div class="px-6 pb-6 pt-2 flex items-center justify-between gap-3">
                <div>
                    <span class="text-[11px] text-stone-400 block">Tarifa por noche</span>
                    <span class="text-lg font-serif font-bold text-bosque-900">$<span data-cf="precio_noche">${Number(c.precio_noche || 0).toLocaleString('es-CL')}</span> CLP</span>
                </div>
                <button type="button" data-accion="reservar" data-cabana="${esc(c.id)}" class="px-4 py-2.5 rounded-xl bg-bosque-800 hover:bg-bosque-900 text-white text-xs font-semibold transition flex items-center gap-1.5">
                    <span class="pointer-events-none">Reservar ésta</span><i class="fa-solid fa-calendar-plus pointer-events-none"></i>
                </button>
            </div>
        </article>`;
    }).join('');
}

document.getElementById('cabins-grid').addEventListener('click', ev => {
    const el = ev.target.closest('[data-accion]');
    if (!el) return;
    const id = el.dataset.cabana;
    const idx = parseInt(el.dataset.idx || '0', 10);
    if (el.dataset.accion === 'thumb') { estado.fotoActiva[id] = idx; renderCabanas(); }
    else if (el.dataset.accion === 'lightbox') abrirLightbox(id, idx);
    else if (el.dataset.accion === 'reservar') {
        document.getElementById('cabin-select').value = id;
        actualizarGuests();
        actualizarResumen();
        pedirRetencion();
        document.getElementById('agendar').scrollIntoView({ behavior: 'smooth' });
    }
});

// ==================== LIGHTBOX ====================
function abrirLightbox(cabanaId, idx) {
    estado.lightbox = { cabanaId, idx };
    pintarLightbox();
    abrirModal('lightbox-modal');
}
function changeLightboxSlide(paso) {
    const c = estado.cabanas.find(x => x.id === estado.lightbox.cabanaId);
    if (!c) return;
    const n = fotosDe(c).length;
    estado.lightbox.idx = (estado.lightbox.idx + paso + n) % n;
    pintarLightbox();
}
function pintarLightbox() {
    const c = estado.cabanas.find(x => x.id === estado.lightbox.cabanaId);
    if (!c) return;
    const fotos = fotosDe(c);
    const f = fotos[estado.lightbox.idx];
    document.getElementById('lightbox-img').src = f.url;
    document.getElementById('lightbox-title').textContent = `${c.nombre} (${estado.lightbox.idx + 1}/${fotos.length})`;
    document.getElementById('lightbox-caption').textContent = f.caption || '';
}

// ==================== MODALES ====================
function abrirModal(id) { const m = document.getElementById(id); m.classList.remove('hidden'); m.classList.add('flex'); }
function cerrarModal(id) { const m = document.getElementById(id); m.classList.add('hidden'); m.classList.remove('flex'); }
document.addEventListener('keydown', e => {
    if (e.key === 'Escape') ['lightbox-modal', 'legal-modal', 'confirmation-modal', 'cancel-modal', 'revisar-modal', 'pago-modal'].forEach(cerrarModal);
    if (!document.getElementById('lightbox-modal').classList.contains('hidden')) {
        if (e.key === 'ArrowLeft') changeLightboxSlide(-1);
        if (e.key === 'ArrowRight') changeLightboxSlide(1);
    }
});

function abrirLegal(cual) {
    estado.legalActual = cual;
    const aj = estado.ajustes;
    const texto = cual === 'contrato' ? aj.contrato_reserva : aj.politica_uso;
    document.getElementById('legal-body').innerHTML = texto
        ? textoLegalHTML(texto, aj)
        : '<p class="text-sm text-stone-500">Este texto aún no ha sido publicado por el anfitrión.</p>';
    document.querySelectorAll('.legal-tab').forEach(b => {
        const on = b.dataset.legal === cual;
        b.className = 'legal-tab px-3 py-1.5 rounded-lg text-xs font-bold ' + (on ? 'bg-bosque-800 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200');
    });
    document.getElementById('legal-version').textContent = aj.textos_actualizados
        ? 'Última actualización: ' + new Date(aj.textos_actualizados).toLocaleDateString('es-CL') : '';
    document.getElementById('legal-body').scrollTop = 0;
    abrirModal('legal-modal');
}
function aceptarLegal() {
    document.getElementById('accept-terms').checked = true;
    cerrarModal('legal-modal');
}

// ==================== FORMULARIO ====================
function cabanaSel() {
    const id = document.getElementById('cabin-select').value;
    return estado.cabanas.find(c => c.id === id) || estado.cabanas[0];
}

function actualizarGuests() {
    const c = cabanaSel();
    const cap = c ? c.capacidad : 6;
    const ad = document.getElementById('adults-count');
    const ni = document.getElementById('children-count');
    const adPrev = parseInt(ad.value || '2', 10), niPrev = parseInt(ni.value || '0', 10);
    ad.innerHTML = Array.from({ length: cap }, (_, i) => `<option value="${i + 1}">${i + 1} Adulto${i ? 's' : ''}</option>`).join('');
    ad.value = String(Math.min(Math.max(adPrev, 1), cap));
    const maxNi = Math.max(cap - 1, 0);
    ni.innerHTML = Array.from({ length: maxNi + 1 }, (_, i) => `<option value="${i}">${i === 0 ? 'Sin niños' : i + ' Niño' + (i > 1 ? 's' : '')}</option>`).join('');
    ni.value = String(Math.min(niPrev, maxNi));
}

function initFechas() {
    const hoy = isoLocal(new Date());
    const ci = document.getElementById('checkin-date');
    const co = document.getElementById('checkout-date');
    ci.min = hoy;
    ci.value = sumarDias(hoy, 1);
    co.min = sumarDias(ci.value, 1);
    co.value = sumarDias(ci.value, 2);
    ci.addEventListener('change', () => {
        if (!ci.value) return;
        const sig = sumarDias(ci.value, 1);
        co.min = sig;
        if (!co.value || co.value <= ci.value) co.value = sig;
    });
}

function ocupadasDe(cabanaId) {
    return estado.ocupacion.filter(o => o.cabana_id === cabanaId);
}
function chocaFechas(cabanaId, ini, fin) {
    // Devuelve la ocupación que choca (reservada o en proceso por otra persona), o null
    const l = ocupadasDe(cabanaId).filter(o => ini < o.checkout && fin > o.checkin);
    return l.find(o => o.tipo !== 'en_proceso') || l[0] || null;
}

// ==================== APARTAR FECHAS MIENTRAS SE LLENA EL FORMULARIO ====================
// Cuando el visitante elige cabaña y fechas, se las apartamos 10 minutos para que
// nadie más las tome mientras escribe sus datos. Si otra persona ya las apartó o
// reservó, se avisa al instante (también si pasa mientras está escribiendo).
let interactuo = false, _timerRet = null, _retencion = null;   // { clave, expira }
function claveSeleccion() {
    const c = cabanaSel();
    const ci = document.getElementById('checkin-date').value, co = document.getElementById('checkout-date').value;
    return c && ci && co && co > ci ? `${c.id}|${ci}|${co}` : '';
}
function minutosHasta(f) { return Math.max(1, Math.ceil((new Date(f) - Date.now()) / 60000)); }

function pintarEstadoSeleccion() {
    const el = document.getElementById('retencion-estado');
    const btn = document.getElementById('booking-submit');
    const c = cabanaSel();
    const ci = document.getElementById('checkin-date').value, co = document.getElementById('checkout-date').value;
    const choque = c && ci && co && co > ci ? chocaFechas(c.id, ci, co) : null;
    let html = '', cls = '';
    if (choque && choque.tipo === 'en_proceso') {
        cls = 'bg-amber-100 border border-amber-300 text-amber-900';
        html = `<i class="fa-solid fa-user-clock mt-0.5"></i><span>Otra persona está reservando estas fechas en este momento. Se liberan en unos ${minutosHasta(choque.expira)} min si no completa su reserva. Puedes elegir otras fechas u otra cabaña.</span>`;
    } else if (choque) {
        cls = 'bg-red-50 border border-red-200 text-red-800';
        html = `<i class="fa-solid fa-calendar-xmark mt-0.5"></i><span>Estas fechas ya están reservadas en ${esc(c.nombre)}. Elige otras fechas u otra cabaña.</span>`;
    } else if (_retencion && _retencion.clave === claveSeleccion() && new Date(_retencion.expira) > Date.now()) {
        cls = 'bg-emerald-50 border border-emerald-200 text-emerald-800';
        html = `<i class="fa-solid fa-lock mt-0.5"></i><span>Te guardamos estas fechas por ${minutosHasta(_retencion.expira)} min mientras completas tus datos.</span>`;
    }
    el.className = html ? `mt-2 p-3 rounded-xl text-xs font-semibold flex items-start gap-2 ${cls}` : 'hidden';
    el.innerHTML = html;
    btn.classList.toggle('opacity-60', !!choque);
}

async function retenerSeleccion() {
    if (!interactuo || MODO_EDITOR) return;
    const clave = claveSeleccion();
    if (!clave) return;
    const [cab, ci, co] = clave.split('|');
    if (chocaFechas(cab, ci, co)) { _retencion = null; pintarEstadoSeleccion(); return; }
    try {
        const { data, error } = await cabDb.rpc('cab_retener', { p_sesion: SESION, p_cabana: cab, p_checkin: ci, p_checkout: co });
        if (error) throw error;
        const r = data && data[0];
        if (r && r.ok) {
            const nueva = !_retencion || _retencion.clave !== clave;
            _retencion = { clave, expira: r.expira };
            if (nueva) avisarCambio('retencion');     // los demás lo ven al instante
        } else if (r && r.motivo === 'limite') {
            _retencion = null;                        // demasiados apartados desde esta conexión: igual puede enviar
        } else {
            _retencion = null;
            await recargarOcupacion();               // trae quién la tiene
            actualizarResumen();
        }
    } catch (e) { /* si falla, igual protege el envío final */ }
    pintarEstadoSeleccion();
}
function pedirRetencion() { interactuo = true; clearTimeout(_timerRet); _timerRet = setTimeout(retenerSeleccion, 400); }
// renovar mientras la persona sigue en la página
setInterval(() => { if (_retencion && !document.hidden) retenerSeleccion(); else pintarEstadoSeleccion(); }, 60000);
// al salir, soltar las fechas para los demás
window.addEventListener('pagehide', () => {
    if (!_retencion) return;
    try {
        fetch(`${CAB_SB_URL}/rest/v1/rpc/cab_retener`, { method: 'POST', keepalive: true,
            headers: { apikey: CAB_SB_KEY, Authorization: `Bearer ${CAB_SB_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ p_sesion: SESION, p_cabana: null, p_checkin: null, p_checkout: null }) });
    } catch (e) {}
});

function actualizarResumen() {
    const c = cabanaSel();
    if (!c) return;
    const ci = document.getElementById('checkin-date').value;
    const co = document.getElementById('checkout-date').value;
    const adultos = parseInt(document.getElementById('adults-count').value || '1', 10);
    const ninos = parseInt(document.getElementById('children-count').value || '0', 10);

    const img = document.getElementById('summary-cabin-img');
    img.src = fotosDe(c)[0].url;
    img.onerror = () => { img.onerror = null; img.src = FOTO_VACIA; };
    document.getElementById('summary-cabin-name').textContent = c.nombre;
    document.getElementById('summary-cabin-cap').textContent = `Hasta ${c.capacidad} huéspedes • ${c.dormitorios} dormitorio${c.dormitorios === 1 ? '' : 's'}`;
    document.getElementById('summary-cabin-rate').textContent = `${formatCLP(c.precio_noche)} / noche`;

    const ocup = ocupadasDe(c.id);
    const aviso = document.getElementById('blocked-dates-text');
    if (ocup.length) {
        const res = ocup.filter(o => o.tipo !== 'en_proceso'), proc = ocup.filter(o => o.tipo === 'en_proceso');
        aviso.innerHTML = (res.length ? `<strong>Fechas ya tomadas en ${esc(c.nombre)}:</strong> ` +
            res.map(o => `${fechaCL(o.checkin)} al ${fechaCL(o.checkout)}`).join(', ') + '. ' : '') +
            (proc.length ? `<br><strong>Alguien está reservando ahora:</strong> ` +
            proc.map(o => `${fechaCL(o.checkin)} al ${fechaCL(o.checkout)}`).join(', ') + '. ' : '') +
            '(La salida de un huésped puede coincidir con tu llegada.)';
    } else {
        aviso.textContent = `Todas las fechas próximas están disponibles para ${c.nombre}.`;
    }

    document.getElementById('summary-checkin').textContent = fechaCL(ci);
    document.getElementById('summary-checkout').textContent = fechaCL(co);
    document.getElementById('summary-time').textContent = document.getElementById('arrival-time').value.split(' (')[0];
    document.getElementById('summary-guests').textContent =
        `${adultos} Adulto${adultos > 1 ? 's' : ''}${ninos > 0 ? `, ${ninos} Niño${ninos > 1 ? 's' : ''}` : ''}`;

    const noches = Math.max(nochesEntre(ci, co), 1);
    const subtotal = c.precio_noche * noches;
    document.getElementById('summary-nights-label').textContent = `${formatCLP(c.precio_noche)} x ${noches} noche${noches > 1 ? 's' : ''}`;
    document.getElementById('summary-subtotal').textContent = formatCLP(subtotal);
    document.getElementById('summary-cleaning').textContent = formatCLP(c.aseo);
    document.getElementById('summary-total').textContent = formatCLP(subtotal + c.aseo);
    // Abono (% del total) para reservar; el resto (saldo) se paga al llegar, avisando al anfitrión
    const pct = abonoPct(), total = subtotal + c.aseo, abono = Math.round(total * pct / 100);
    document.getElementById('abono-box').classList.toggle('hidden', !pct);
    document.getElementById('summary-abono-pct').textContent = pct;
    document.getElementById('summary-abono').textContent = formatCLP(abono);
    document.getElementById('summary-saldo').textContent = formatCLP(total - abono);
    pintarEstadoSeleccion();
}

function mostrarError(msg) {
    document.getElementById('form-error-text').textContent = msg;
    document.getElementById('form-error').classList.remove('hidden');
}

document.getElementById('booking-form').addEventListener('submit', async e => {
    e.preventDefault();
    document.getElementById('form-error').classList.add('hidden');
    const c = cabanaSel();
    if (!c) return mostrarError('No hay cabañas disponibles en este momento.');

    const datos = {
        cabana_id: c.id,
        checkin: document.getElementById('checkin-date').value,
        checkout: document.getElementById('checkout-date').value,
        hora_llegada: document.getElementById('arrival-time').value,
        adultos: parseInt(document.getElementById('adults-count').value, 10),
        ninos: parseInt(document.getElementById('children-count').value, 10),
        tinaja: hayTinaja() && document.getElementById('hottub-ready').checked,
        nombre: document.getElementById('guest-name').value.trim(),
        telefono: document.getElementById('guest-phone').value.trim(),
        email: document.getElementById('guest-email').value.trim(),
        notas: document.getElementById('guest-notes').value.trim(),
        acepto_textos: document.getElementById('accept-terms').checked,
        sesion: SESION
    };

    // Validaciones rápidas (el servidor vuelve a validar todo)
    if (!datos.checkin || !datos.checkout) return mostrarError('Indica las fechas de llegada y salida.');
    if (datos.checkout <= datos.checkin) return mostrarError('La fecha de salida debe ser al menos un día posterior a la llegada.');
    if (datos.adultos + datos.ninos > c.capacidad) return mostrarError(`${c.nombre} tiene capacidad máxima para ${c.capacidad} personas.`);
    const choque = chocaFechas(c.id, datos.checkin, datos.checkout);
    if (choque) return mostrarError(choque.tipo === 'en_proceso'
        ? `Otra persona está reservando esas fechas en ${c.nombre} en este momento. Elige otras o espera unos minutos.`
        : `Las fechas se cruzan con otra reserva en ${c.nombre}. Elige otro rango.`);
    if (datos.nombre.length < 3) return mostrarError('Ingresa tu nombre y apellido.');
    if (soloDigitos(datos.telefono).length < 8) return mostrarError('Ingresa un teléfono válido, idealmente con código de país (+56 9 ...).');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(datos.email)) return mostrarError('Ingresa un correo electrónico válido.');
    if (!datos.acepto_textos) return mostrarError('Debes aceptar la Política de uso y el Contrato de reserva.');

    // Paso intermedio: el huésped revisa y confirma sus datos ANTES de enviar.
    // Los datos bancarios recién se muestran después de esto.
    abrirRevision(datos, c);
});

let _pendienteEnvio = null;
function abrirRevision(datos, c) {
    _pendienteEnvio = { datos, c };
    const noches = nochesEntre(datos.checkin, datos.checkout);
    const total = c.precio_noche * noches + c.aseo;
    const pct = abonoPct(), abono = Math.round(total * pct / 100);
    const fila = (k, v) => `<div class="flex justify-between gap-3"><span class="text-stone-500">${k}</span><strong class="text-right text-stone-900 break-all">${esc(v)}</strong></div>`;
    document.getElementById('revisar-cuerpo').innerHTML =
        fila('Nombre', datos.nombre) + fila('Teléfono / WhatsApp', datos.telefono) + fila('Correo', datos.email) +
        '<hr class="border-stone-200 my-2">' +
        fila('Cabaña', c.nombre) +
        fila('Fechas', `${fechaCL(datos.checkin)} al ${fechaCL(datos.checkout)} (${noches} noche${noches > 1 ? 's' : ''})`) +
        fila('Huéspedes', `${datos.adultos} adulto${datos.adultos > 1 ? 's' : ''}${datos.ninos ? `, ${datos.ninos} niño${datos.ninos > 1 ? 's' : ''}` : ''}`) +
        fila('Llegada', datos.hora_llegada) + fila('Total estimado', formatCLP(total));
    const ab = document.getElementById('revisar-abono');
    ab.classList.toggle('hidden', !pct);
    ab.innerHTML = pct ? `<i class="fa-solid fa-money-bill-transfer mr-1"></i>Al confirmar te mostraremos los datos para transferir el <strong>abono de ${formatCLP(abono)}</strong> (${pct}%).` : '';
    abrirModal('revisar-modal');
    setTimeout(() => document.getElementById('revisar-enviar').focus(), 100);
}

document.getElementById('revisar-enviar').addEventListener('click', async () => {
    if (!_pendienteEnvio) return;
    const { datos, c } = _pendienteEnvio;
    const e = { target: document.getElementById('booking-form') };
    const btn = document.getElementById('revisar-enviar');
    btn.disabled = true;
    const txt = btn.querySelector('span').textContent;
    btn.querySelector('span').textContent = 'Enviando...';
    try {
        const { data, error } = await cabDb.rpc('cab_crear_reserva', { p: datos });
        if (error) throw error;
        const r = Array.isArray(data) ? data[0] : data;
        cerrarModal('revisar-modal');
        _pendienteEnvio = null;
        mostrarConfirmacion({ ...datos, codigo: r.codigo, total: r.total, noches: r.noches, cabana_nombre: c.nombre,
                              abono_monto: r.abono_monto || 0, abono_pct: r.abono_pct || 0, datos_pago: r.datos_pago || '' });
        e.target.reset();
        document.getElementById('hottub-ready').checked = true;
        initFechasValores();
        await recargarOcupacion();
        actualizarGuests();
        actualizarResumen();
        _retencion = null; interactuo = false;
        avisarCambio('reservas');
    } catch (err) {
        cerrarModal('revisar-modal');
        mostrarError(msgError(err));
        document.getElementById('form-error').scrollIntoView({ behavior: 'smooth', block: 'center' });
        await recargarOcupacion();
        actualizarResumen();
    } finally {
        btn.disabled = false;
        btn.querySelector('span').textContent = txt;
    }
});

function initFechasValores() {
    const hoy = isoLocal(new Date());
    const ci = document.getElementById('checkin-date');
    const co = document.getElementById('checkout-date');
    ci.value = sumarDias(hoy, 1);
    co.min = sumarDias(ci.value, 1);
    co.value = sumarDias(ci.value, 2);
    const c = cabanaSel();
    if (c) document.getElementById('cabin-select').value = c.id;
}

function mostrarConfirmacion(b) {
    const aj = estado.ajustes;
    const nombreSitio = aj.nombre_sitio || 'Refugio del Llanquihue';
    document.getElementById('modal-booking-code').textContent = b.codigo;
    const fila = (k, v, cls = '') => `<div class="flex justify-between gap-3 py-1 border-b border-stone-200 last:border-0"><span class="text-stone-500">${k}</span><strong class="text-right ${cls}">${esc(v)}</strong></div>`;
    document.getElementById('modal-summary-box').innerHTML =
        fila('Huésped:', b.nombre, 'text-stone-900') +
        fila('Cabaña:', b.cabana_nombre, 'text-bosque-900') +
        fila('Estadía:', `${fechaCL(b.checkin)} al ${fechaCL(b.checkout)} (${b.noches} noche${b.noches > 1 ? 's' : ''})`) +
        fila('Hora de llegada:', b.hora_llegada, 'text-madera-700') +
        (hayTinaja() ? fila('Tinaja caliente lista:', b.tinaja ? 'Sí, solicitada' : 'No requerida') : '') +
        fila('Total estimado:', formatCLP(b.total), 'text-bosque-900 text-base') +
        (b.abono_monto ? fila(`Abono para reservar (${b.abono_pct}%):`, formatCLP(b.abono_monto), 'text-madera-700') +
                         fila('Saldo, se paga al llegar:', formatCLP(b.total - b.abono_monto)) : '');
    const pagoBox = document.getElementById('modal-pago-box');
    const datosPago = (b.datos_pago || '').trim();   // solo llegan al enviar la solicitud
    pagoBox.classList.toggle('hidden', !b.abono_monto);
    ultimaReserva = { codigo: b.codigo, telefono: b.telefono };
    document.getElementById('modal-abono-estado').textContent = '';
    const plazo = Number(aj.plazo_abono_horas) || 0;
    document.getElementById('modal-plazo').textContent = plazo
        ? `⏱ Tienes ${plazo} horas para subir el comprobante. Si no llega, la solicitud se anula sola y las fechas se liberan.` : '';
    document.getElementById('modal-pago-datos').innerHTML = datosPago ? htmlDatosPago(datosPago) : 'Te enviaremos los datos para transferir por WhatsApp.';

    ultimoResumen = `Hola! Envié una solicitud de reserva en ${nombreSitio}:
- Código: ${b.codigo}
- Nombre: ${b.nombre}
- Cabaña: ${b.cabana_nombre}
- Check-in: ${fechaCL(b.checkin)} | Check-out: ${fechaCL(b.checkout)} (${b.noches} noches)
- Hora estimada de llegada: ${b.hora_llegada}
- Huéspedes: ${b.adultos} adultos, ${b.ninos} niños
${hayTinaja() ? `- Tinaja caliente lista: ${b.tinaja ? 'Sí' : 'No'}\n` : ''}- Total estimado: ${formatCLP(b.total)}${b.abono_monto ? `\n- Abono para reservar (${b.abono_pct}%): ${formatCLP(b.abono_monto)}\n- Saldo a pagar al llegar (avisaré antes mi hora de llegada): ${formatCLP(b.total - b.abono_monto)}` : ''}${b.notas ? '\n- Notas: ' + b.notas : ''}
Acepto la política de uso y el contrato de reserva (cancelando con menos de 24 horas el abono no se devuelve). Quedo atento/a a la confirmación.`;

    const waBtn = document.getElementById('modal-whatsapp-btn');
    const wa = linkWhatsApp(aj.whatsapp, ultimoResumen);
    if (wa) { waBtn.href = wa; waBtn.classList.remove('hidden'); waBtn.classList.add('flex'); }
    else { waBtn.classList.add('hidden'); waBtn.classList.remove('flex'); }

    const mailBtn = document.getElementById('modal-email-btn');
    if (aj.email) {
        mailBtn.href = `mailto:${aj.email}?subject=${encodeURIComponent('Solicitud de reserva ' + b.codigo)}&body=${encodeURIComponent(ultimoResumen)}`;
        mailBtn.classList.remove('hidden'); mailBtn.classList.add('flex');
    }
    abrirModal('confirmation-modal');
}

// ==================== COMPROBANTE DEL ABONO ====================
let ultimaReserva = null;
const TIPOS_ABONO = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];

// Achica fotos grandes (las de celular pesan mucho). PDF y HEIC se suben tal cual.
function achicarFoto(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return Promise.resolve(file);
    return new Promise(res => {
        const u = URL.createObjectURL(file), img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(u);
            const k = Math.min(1, 1800 / Math.max(img.width, img.height));
            const cv = document.createElement('canvas');
            cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
            cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
            cv.toBlob(b => res(b || file), 'image/jpeg', 0.85);
        };
        img.onerror = () => { URL.revokeObjectURL(u); res(file); };
        img.src = u;
    });
}

async function subirComprobanteAbono(codigo, telefono, file) {
    if (!file) throw new Error('Elige la foto o el PDF del comprobante.');
    if (!TIPOS_ABONO.includes(file.type)) throw new Error('El comprobante debe ser una foto (JPG, PNG) o un PDF.');
    const blob = await achicarFoto(file);
    if (blob.size > 6 * 1024 * 1024) throw new Error('El archivo es muy grande (máximo 6 MB).');
    const esPdf = file.type === 'application/pdf';
    const tipo = esPdf ? 'application/pdf' : (blob.type || file.type);
    const ext = esPdf ? 'pdf' : tipo === 'image/heic' ? 'heic' : 'jpg';
    const cod = String(codigo).trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const path = `${cod}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const up = await cabDb.storage.from('abonos').upload(path, blob, { contentType: tipo, upsert: false });
    if (up.error) throw up.error;
    const { data: ok, error } = await cabDb.rpc('cab_adjuntar_abono', { p_codigo: cod, p_telefono: telefono, p_path: path });
    if (error) throw error;
    if (ok === false) throw new Error('No encontramos una reserva pendiente con ese código y teléfono.');
}

document.getElementById('modal-abono-file').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    const est = document.getElementById('modal-abono-estado');
    if (!file || !ultimaReserva) return;
    est.className = 'text-xs font-semibold text-amber-800';
    est.textContent = 'Subiendo…';
    try {
        await subirComprobanteAbono(ultimaReserva.codigo, ultimaReserva.telefono, file);
        est.className = 'text-xs font-semibold text-emerald-700';
        est.textContent = '✓ Comprobante recibido. Te avisaremos al confirmarlo.';
        avisarCambio('reservas');
    } catch (err) {
        est.className = 'text-xs font-semibold text-red-700';
        est.textContent = msgError(err);
    }
});

document.getElementById('abono-form').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = document.getElementById('abono-enviar');
    btn.disabled = true;
    try {
        const codigo = document.getElementById('abono-codigo').value;
        if (!/^RL-?[A-Z0-9]{6}$/i.test(codigo.trim())) throw new Error('Revisa el código de reserva (ej: RL-1A2B3C).');
        await subirComprobanteAbono(codigo, document.getElementById('abono-telefono').value, document.getElementById('abono-archivo').files[0]);
        document.getElementById('abono-archivo').value = '';
        avisarCambio('reservas');
        showToast('¡Comprobante recibido! Te avisaremos por correo cuando confirmemos tu reserva.');
    } catch (err) {
        showToast(msgError(err), 'error');
    } finally {
        btn.disabled = false;
    }
});

// ==================== MI RESERVA: AVISOS Y CANCELACIÓN ====================
function datosMiReserva() {
    const codigo = document.getElementById('abono-codigo').value.trim().toUpperCase();
    const telefono = document.getElementById('abono-telefono').value.trim();
    if (!/^RL-?[A-Z0-9]{6}$/.test(codigo)) throw new Error('Revisa el código de reserva (ej: RL-1A2B3C).');
    if (soloDigitos(telefono).length < 8) throw new Error('Escribe el teléfono con el que reservaste.');
    return { codigo, telefono };
}

async function activarAvisosReserva(codigo, telefono, btn) {
    if (btn) btn.disabled = true;
    try {
        const { data: clave, error: e1 } = await cabDb.rpc('cab_push_clave_publica');
        if (e1) throw e1;
        const sub = await PWA.suscribir(clave);
        const { data: ok, error } = await cabDb.rpc('cab_push_cliente', { p_codigo: codigo, p_telefono: telefono, p_sub: sub });
        if (error) throw error;
        if (ok === false) throw new Error('No encontramos una reserva con ese código y teléfono.');
        showToast('¡Listo! Te avisaremos en este dispositivo cuando confirmemos tu reserva.');
        return true;
    } catch (err) {
        showToast(msgError(err), 'warning');
        return false;
    } finally { if (btn) btn.disabled = false; }
}

document.getElementById('modal-avisos-btn').addEventListener('click', async e => {
    if (!ultimaReserva) return;
    const b = e.currentTarget;
    if (await activarAvisosReserva(ultimaReserva.codigo, ultimaReserva.telefono, b)) {
        b.innerHTML = '<i class="fa-solid fa-check"></i> Avisos activados en este dispositivo';
    }
});
document.getElementById('mi-avisos').addEventListener('click', async e => {
    try { const d = datosMiReserva(); await activarAvisosReserva(d.codigo, d.telefono, e.currentTarget); }
    catch (err) { showToast(msgError(err), 'warning'); }
});

document.getElementById('mi-pago').addEventListener('click', async e => {
    const b = e.currentTarget;
    try {
        const d = datosMiReserva();
        b.disabled = true;
        const { data, error } = await cabDb.rpc('cab_datos_pago', { p_codigo: d.codigo, p_telefono: d.telefono });
        if (error) throw error;
        if (data == null) throw new Error('No encontramos una reserva pendiente de abono con ese código y teléfono.');
        document.getElementById('pago-cuerpo').innerHTML = data.trim() ? htmlDatosPago(data) : 'Te enviaremos los datos por WhatsApp.';
        abrirModal('pago-modal');
    } catch (err) { showToast(msgError(err), 'warning'); }
    finally { b.disabled = false; }
});

let _cancelDatos = null;
document.getElementById('mi-cancelar').addEventListener('click', async e => {
    const b = e.currentTarget;
    try {
        const d = datosMiReserva();
        b.disabled = true;
        const { data, error } = await cabDb.rpc('cab_consultar_cancelacion', { p_codigo: d.codigo, p_telefono: d.telefono });
        if (error) throw error;
        const r = data && data[0];
        if (!r) throw new Error('No encontramos una reserva con ese código y teléfono.');
        if (r.estado === 'cancelada') throw new Error('Esta reserva ya está cancelada.');
        if (r.estado === 'completada') throw new Error('Esta estadía ya terminó.');
        _cancelDatos = d;
        const abono = r.abono_pagado || 0;
        const limite = new Date(r.limite).toLocaleString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
        let regla;
        if (!abono) regla = `<p class="text-stone-600">No registramos un abono pagado para esta reserva.</p>`;
        else if (r.reembolsa) regla = `<p class="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900"><i class="fa-solid fa-circle-check mr-1"></i>
            Estás cancelando con <strong>24 horas o más</strong> de anticipación: <strong>te devolveremos tu abono de ${formatCLP(abono)}</strong>.</p>`;
        else regla = `<p class="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900"><i class="fa-solid fa-triangle-exclamation mr-1"></i>
            Estás cancelando con <strong>menos de 24 horas</strong> de anticipación (el plazo era hasta el ${esc(limite)}).
            Según el contrato de reserva, <strong>el abono de ${formatCLP(abono)} no se devuelve</strong>.</p>`;
        document.getElementById('cancel-info').innerHTML = `
            <p><strong>${esc(r.codigo)}</strong> · ${esc(r.cabana_nombre)}<br>${fechaCL(r.checkin)} al ${fechaCL(r.checkout)}</p>
            ${regla}
            <p class="text-xs text-stone-500">Las fechas quedarán libres para otras personas. Esta acción no se puede deshacer.</p>`;
        document.getElementById('cancel-motivo').value = '';
        abrirModal('cancel-modal');
    } catch (err) { showToast(msgError(err), 'warning'); }
    finally { b.disabled = false; }
});

document.getElementById('cancel-confirmar').addEventListener('click', async e => {
    if (!_cancelDatos) return;
    const b = e.currentTarget;
    b.disabled = true;
    try {
        const { data, error } = await cabDb.rpc('cab_cancelar_cliente', {
            p_codigo: _cancelDatos.codigo, p_telefono: _cancelDatos.telefono,
            p_motivo: document.getElementById('cancel-motivo').value.trim() });
        if (error) throw error;
        const r = data && data[0];
        if (!r) throw new Error('No encontramos una reserva con ese código y teléfono.');
        cerrarModal('cancel-modal');
        document.getElementById('abono-form').reset();
        showToast(r.abono ? (r.reembolsa ? `Reserva cancelada. Te devolveremos tu abono de ${formatCLP(r.abono)}; te contactaremos por WhatsApp.`
                                         : 'Reserva cancelada. Por cancelar con menos de 24 horas, el abono no se devuelve.')
                          : 'Reserva cancelada. Gracias por avisarnos.');
        await recargarOcupacion(); actualizarResumen();
        avisarCambio('reservas');
    } catch (err) { showToast(msgError(err), 'error'); }
    finally { b.disabled = false; }
});

// ==================== RESEÑAS ====================
function estrellas(n, cls = 'text-amber-400', vacia = 'text-stone-200') {
    return Array.from({ length: 5 }, (_, i) => `<i class="fa-solid fa-star ${i < n ? cls : vacia}"></i>`).join('');
}

function renderResenas() {
    const lista = estado.resenas;
    const cont = document.getElementById('reviews-list');
    const box = document.getElementById('rating-box');
    if (!lista.length) {
        cont.innerHTML = `<div class="md:col-span-2 bg-white rounded-3xl p-8 border border-stone-200/80 text-center text-sm text-stone-500">
            Aún no hay comentarios publicados. ¡Sé el primero en contar tu experiencia!</div>`;
        box.classList.add('hidden'); box.classList.remove('flex');
        document.getElementById('hero-rating').textContent = '★★★★★';
        document.getElementById('hero-rating-label').textContent = 'Comparte tu experiencia';
        return;
    }
    const prom = lista.reduce((a, r) => a + r.calificacion, 0) / lista.length;
    document.getElementById('avg-rating-display').textContent = prom.toFixed(1);
    document.getElementById('avg-rating-stars').innerHTML = estrellas(Math.round(prom));
    document.getElementById('reviews-count-display').textContent = lista.length;
    box.classList.remove('hidden'); box.classList.add('flex');
    document.getElementById('hero-rating').textContent = prom.toFixed(1) + ' ★';

    cont.innerHTML = lista.map(r => {
        const f = new Date(r.creado);
        return `
        <div data-rid="${r.id}" data-bl="Comentario de ${esc(r.nombre)}" class="bg-white rounded-3xl p-6 border border-stone-200/80 flex flex-col justify-between fade-in">
            <div>
                <div class="flex items-center justify-between mb-3">
                    <div class="flex items-center gap-2.5">
                        <div class="w-9 h-9 rounded-full bg-bosque-100 text-bosque-800 font-bold text-sm flex items-center justify-center">${esc(r.nombre.charAt(0).toUpperCase())}</div>
                        <div>
                            <h4 class="text-sm font-bold text-stone-900 leading-none">${esc(r.nombre)}</h4>
                            <span class="text-[11px] text-stone-400">${MESES[f.getMonth()]} ${f.getFullYear()}</span>
                        </div>
                    </div>
                    <div class="text-xs flex gap-0.5">${estrellas(r.calificacion)}</div>
                </div>
                <p class="text-sm text-stone-600 leading-relaxed whitespace-pre-line">"${esc(r.comentario)}"</p>
            </div>
            ${r.cabana_nombre ? `<div class="mt-4 pt-3 border-t border-stone-100 text-[11px] text-bosque-700 font-semibold"><i class="fa-solid fa-house-chimney mr-1"></i>${esc(r.cabana_nombre)}</div>` : ''}
        </div>`;
    }).join('');
}

document.querySelectorAll('.star-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        const val = parseInt(btn.dataset.star, 10);
        document.getElementById('review-rating').value = val;
        document.querySelectorAll('.star-btn').forEach(b => {
            b.innerHTML = `<i class="fa-solid fa-star ${parseInt(b.dataset.star, 10) <= val ? 'text-amber-400' : 'text-stone-300'}"></i>`;
        });
    });
});

document.getElementById('review-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    const nombre = document.getElementById('review-name').value.trim();
    const comentario = document.getElementById('review-comment').value.trim();
    if (nombre.length < 2 || comentario.length < 5) return showToast('Completa tu nombre y un comentario.', 'warning');
    const btn = this.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
        const { error } = await cabDb.rpc('cab_enviar_resena', {
            p_nombre: nombre, p_comentario: comentario,
            p_cabana: document.getElementById('review-cabin').value,
            p_calificacion: parseInt(document.getElementById('review-rating').value, 10)
        });
        if (error) throw error;
        this.reset();
        document.getElementById('review-rating').value = '5';
        document.querySelectorAll('.star-btn').forEach(b => { b.innerHTML = '<i class="fa-solid fa-star text-amber-400"></i>'; });
        showToast('¡Gracias! Tu comentario se publicará cuando el anfitrión lo revise.');
    } catch (err) {
        showToast(msgError(err), 'error');
    } finally {
        btn.disabled = false;
    }
});

// ==================== ACTUALIZACIÓN EN VIVO ====================
// Cuando el administrador guarda, esta página se actualiza sola (sin recargar
// y sin borrar lo que el visitante está escribiendo).
let _firmaContenido = '';
let _refrescando = null;
function firma() {
    return JSON.stringify([estado.ajustes, estado.cabanas, estado.enlaces, estado.resenas, estado.ocupacion]);
}
async function refrescarContenido() {
    if (MODO_EDITOR) return;                       // en el editor no se pisa lo que se está editando
    if (_refrescando) return _refrescando;
    _refrescando = (async () => {
        try {
            await cargarTodo();
            const f = firma();
            if (f === _firmaContenido) return;
            _firmaContenido = f;
            aplicarAjustes();
            renderCabanas();
            actualizarGuests();
            renderResenas();
            aplicarTextos();
            actualizarResumen();
        } catch (e) { /* sin conexión: se intenta en el próximo aviso */ }
        finally { _refrescando = null; }
    })();
    return _refrescando;
}
let _timerRefresco = null;
function pedirRefresco() { clearTimeout(_timerRefresco); _timerRefresco = setTimeout(refrescarContenido, 600); }

function escucharCambios() {
    if (MODO_EDITOR) return;
    try {
        const c = canalCambios()
            .on('broadcast', { event: 'cambio' }, pedirRefresco);
        // Si las tablas están publicadas en Realtime, también llegan los cambios nativos
        ['cab_ajustes', 'cab_cabanas', 'cab_enlaces', 'cab_resenas'].forEach(tabla =>
            c.on('postgres_changes', { event: '*', schema: 'public', table: tabla }, pedirRefresco));
        canalSuscrito();
    } catch (e) { /* seguimos con el respaldo */ }
    // Respaldo: al volver a la pestaña y cada minuto
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pedirRefresco(); });
    setInterval(() => { if (!document.hidden) refrescarContenido(); }, 60000);
}

// ==================== CONTADOR DE VISITAS (anónimo) ====================
// Un número al azar por navegador (no se guarda nombre, correo ni IP).
// No cuenta: el modo edición, los dispositivos del administrador ni robots.
function registrarVisita() {
    if (MODO_EDITOR || localStorage.getItem('cab-soy-admin') || navigator.webdriver) return;
    let id = localStorage.getItem('cab-visitante'), nuevo = false;
    if (!id) {
        id = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).replace(/-/g, '');
        localStorage.setItem('cab-visitante', id); nuevo = true;
    }
    const ua = navigator.userAgent;
    const dispositivo = PWA_INSTALADA() ? 'app' : /ipad|tablet/i.test(ua) ? 'tablet' : /mobi|android|iphone/i.test(ua) ? 'movil' : 'computador';
    const q = new URLSearchParams(location.search);
    let origen = q.get('utm_source') || '';
    if (!origen && document.referrer) {
        try { const h = new URL(document.referrer).hostname.replace(/^www\./, ''); if (h !== location.hostname) origen = h; } catch (e) {}
    }
    if (!origen && PWA_INSTALADA()) origen = 'app instalada';
    const enviar = ping => cabDb.rpc('cab_registrar_visita', { p_visitante: id, p_dispositivo: dispositivo, p_origen: origen || 'directo', p_nuevo: nuevo && !ping, p_ping: ping })
        .then(() => {}, () => {});
    enviar(false);
    // "en línea ahora": un pulso por minuto mientras la página está a la vista
    setInterval(() => { if (!document.hidden) enviar(true); }, 60000);
}
function PWA_INSTALADA() { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }

// ==================== INICIO ====================
window.addEventListener('DOMContentLoaded', async () => {
    // Guardar los textos originales antes de que nada los cambie
    document.querySelectorAll('[data-t]').forEach(el => { el.dataset.def = el.textContent.replace(/\s+/g, ' ').trim(); });
    document.querySelectorAll('[data-tp]').forEach(el => { el.dataset.def = el.placeholder; });
    initFechas();
    try {
        await cargarTodo();
    } catch (err) {
        console.error(err);
        showToast('No se pudo cargar la información: ' + msgError(err), 'error');
        document.getElementById('cabins-grid').innerHTML =
            `<div class="lg:col-span-3 text-center py-16 text-stone-500 text-sm">No se pudo cargar la información. Recarga la página en unos momentos.</div>`;
        document.getElementById('blocked-dates-text').textContent = 'No se pudo consultar la disponibilidad.';
        return;
    }
    aplicarAjustes();
    renderCabanas();
    actualizarGuests();
    actualizarResumen();
    renderResenas();
    aplicarTextos();
    actualizarResumen();
    _firmaContenido = firma();
    escucharCambios();
    registrarVisita();
    // empezar a escribir los datos también cuenta como "estoy reservando"
    ['guest-name', 'guest-phone', 'guest-email'].forEach(id => document.getElementById(id)
        .addEventListener('input', () => { if (!_retencion) pedirRetencion(); }, { once: true }));
    document.dispatchEvent(new Event('cab:lista'));

    ['cabin-select', 'checkin-date', 'checkout-date', 'arrival-time', 'adults-count', 'children-count'].forEach(id => {
        document.getElementById(id).addEventListener('change', () => {
            if (id === 'cabin-select') actualizarGuests();
            actualizarResumen();
            if (['cabin-select', 'checkin-date', 'checkout-date'].includes(id)) pedirRetencion();
        });
    });
});
