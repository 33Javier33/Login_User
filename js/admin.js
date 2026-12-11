// ============================================================
// CABAÑAS — panel del administrador
// Acceso con Supabase Auth (correo + contraseña). Además de iniciar sesión,
// el correo tiene que estar en la tabla cab_admins (ver cabanas_setup.sql).
// ============================================================

const A = {
    cabanas: [],
    reservas: [],
    enlaces: [],
    ajustes: null,
    resenas: [],
    tab: 'reservas'
};

const ESTADOS = {
    pendiente:  { txt: 'Pendiente',  ico: 'fa-hourglass-half' },
    confirmada: { txt: 'Confirmada', ico: 'fa-circle-check' },
    completada: { txt: 'Completada', ico: 'fa-flag-checkered' },
    cancelada:  { txt: 'Cancelada',  ico: 'fa-ban' }
};
const ORIGENES = { web: 'Página web', whatsapp: 'WhatsApp', airbnb: 'Airbnb', booking: 'Booking', telefono: 'Teléfono', otro: 'Otro' };

const $ = id => document.getElementById(id);
const hoyISO = () => isoLocal(new Date());

// ==================== SESIÓN ====================
function mostrarVista(cual) {
    $('vista-login').classList.toggle('hidden', cual !== 'login');
    $('vista-login').classList.toggle('flex', cual === 'login');
    $('vista-panel').classList.toggle('hidden', cual !== 'panel');
}

async function iniciarPanel(session) {
    if (panelIniciado) return;
    panelIniciado = true;
    const { data: esAdmin, error } = await cabDb.rpc('cab_es_admin');
    if (error || !esAdmin) {
        panelIniciado = false;
        await cabDb.auth.signOut();
        mostrarVista('login');
        errorLogin(error ? msgError(error) : 'Este usuario no está autorizado como administrador de las cabañas.');
        return;
    }
    $('admin-usuario').textContent = session.user.email;
    localStorage.setItem('cab-soy-admin', '1');    // las visitas de este dispositivo no se cuentan
    mostrarVista('panel');
    await cargarTodo();
    escucharReservas();
    revisarSuscripcion();
    cargarVisitas();
    cambiarTab(location.hash.replace('#', '') || 'reservas');
}

// ---- Ingreso con correo + clave de 6 números ----
let panelIniciado = false;

function errorLogin(msg) {
    const e = $('login-error');
    e.textContent = msg || '';
    e.classList.toggle('hidden', !msg);
}
$('login-clave').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); });

$('form-login').addEventListener('submit', async e => {
    e.preventDefault();
    errorLogin('');
    const email = $('login-email').value.trim().toLowerCase();
    const clave = $('login-clave').value;
    if (!/^\d{6}$/.test(clave)) return errorLogin('La clave tiene 6 números.');
    const btn = $('btn-ingresar');
    btn.disabled = true;
    const { data, error } = await cabDb.auth.signInWithPassword({ email, password: clave });
    btn.disabled = false;
    $('login-clave').value = '';
    if (error) return errorLogin(/invalid|credentials/i.test(error.message) ? 'Correo o clave incorrectos.' : msgError(error));
    iniciarPanel(data.session);
});

$('btn-salir').addEventListener('click', async () => {
    panelIniciado = false;
    await cabDb.auth.signOut();
    mostrarVista('login');
});

// ==================== RESERVAS NUEVAS EN VIVO ====================
// La página pública avisa al recibir una reserva; también llegan los cambios
// nativos de la tabla si está publicada en Realtime. Respaldo: cada minuto.
let _timerRes = null, _escuchando = false;
async function recargarReservas() {
    try { await cabDb.rpc('cab_limpiar_vencidas'); } catch (e) {}
    const antes = new Set(A.reservas.map(r => r.id));
    const { data, error } = await cabDb.from('cab_reservas').select('*').order('checkin');
    if (error || !data) return;
    const nuevas = data.filter(r => !antes.has(r.id));
    const cambio = JSON.stringify(data) !== JSON.stringify(A.reservas);
    A.reservas = data;
    if (cambio) renderTodo(true);
    if (nuevas.length) showToast(nuevas.length === 1 ? `Nueva solicitud de reserva: ${nuevas[0].nombre} (${nuevas[0].cabana_nombre})` : `${nuevas.length} solicitudes de reserva nuevas`);
}
function pedirReservas() { clearTimeout(_timerRes); _timerRes = setTimeout(recargarReservas, 800); }
function escucharReservas() {
    if (_escuchando) return;
    _escuchando = true;
    try {
        canalCambios()
            .on('broadcast', { event: 'cambio' }, m => { if (m.payload && m.payload.tipo === 'reservas') pedirReservas(); })
            .on('postgres_changes', { event: '*', schema: 'public', table: 'cab_reservas' }, pedirReservas)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'cab_bloqueos' }, () => { clearTimeout(_timerRes); _timerRes = setTimeout(async () => { await cargarBloqueos(); renderCalendario(); }, 800); });
        canalSuscrito();
    } catch (e) { /* respaldo abajo */ }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pedirReservas(); });
    setInterval(() => { if (!document.hidden && $('modal').classList.contains('hidden')) recargarReservas(); }, 60000);
}

// ==================== CARGA ====================
async function cargarTodo() {
    try { await cabDb.rpc('cab_limpiar_vencidas'); } catch (e) { /* base sin actualizar: se sigue igual */ }
    const [cab, res, enl, aj, rese] = await Promise.all([
        cabDb.from('cab_cabanas').select('*').order('orden').order('nombre'),
        cabDb.from('cab_reservas').select('*').order('checkin'),
        cabDb.from('cab_enlaces').select('*').order('orden').order('creado'),
        cabDb.from('cab_ajustes').select('*').eq('id', 1).maybeSingle(),
        cabDb.from('cab_resenas').select('*').order('creado', { ascending: false })
    ]);
    const err = cab.error || res.error || enl.error || aj.error || rese.error;
    if (err) { showToast(msgError(err), 'error'); return; }
    A.cabanas = (cab.data || []).map(c => ({ ...c, fotos: Array.isArray(c.fotos) ? c.fotos : [], amenidades: Array.isArray(c.amenidades) ? c.amenidades : [] }));
    A.reservas = res.data || [];
    A.enlaces = enl.data || [];
    A.ajustes = aj.data || { id: 1 };
    A.resenas = rese.data || [];
    const priv = await cabDb.from('cab_privado').select('*').eq('id', 1).maybeSingle();
    A.privado = (!priv.error && priv.data) || { id: 1, correo_url: '', correo_clave: '' };
    await cargarBloqueos();
    // La base necesita saber la dirección del sitio para sincronizar calendarios
    if (A.privado.id && 'sitio_url' in A.privado && A.privado.sitio_url !== location.origin && /^https:/.test(location.origin)) {
        const r = await cabDb.from('cab_privado').update({ sitio_url: location.origin }).eq('id', 1).select().single();
        if (!r.error) A.privado = r.data;
    }
    llenarSelectCabanas();
    renderTodo(true);
    renderTextos();
}

// Avisar a las páginas abiertas que algo cambió (se actualizan solas)
let _timerAviso = null;
function avisarPaginas() { clearTimeout(_timerAviso); _timerAviso = setTimeout(() => avisarCambio('contenido'), 300); }

function renderTodo(silencio) {
    if (!silencio) avisarPaginas();
    renderReservas();
    renderCabanas();
    renderEnlaces();
    renderAjustes();
    renderResenas();
    renderCalendario();
    const pend = A.reservas.filter(r => r.estado === 'pendiente').length;
    $('badge-pend').textContent = pend;
    $('badge-pend').classList.toggle('hidden', !pend);
    const resPend = A.resenas.filter(r => !r.aprobada).length;
    $('badge-res').textContent = resPend;
    $('badge-res').classList.toggle('hidden', !resPend);
}

function llenarSelectCabanas() {
    const prev = $('f-cabana').value;
    $('f-cabana').innerHTML = '<option value="">Todas</option>' + A.cabanas.map(c => `<option value="${esc(c.id)}">${esc(c.nombre)}</option>`).join('');
    $('f-cabana').value = prev;
    const prevE = $('enl-cabana').value;
    $('enl-cabana').innerHTML = '<option value="">General (todo el refugio)</option>' + A.cabanas.map(c => `<option value="${esc(c.id)}">${esc(c.nombre)}</option>`).join('');
    $('enl-cabana').value = prevE;
    $('enl-icono').innerHTML = Object.entries(ICONOS_ENLACE).map(([k, v]) => `<option value="${k}">${v.nombre}</option>`).join('');
}

// ==================== PESTAÑAS ====================
function cambiarTab(t) {
    if (!$('tab-' + t)) t = 'reservas';
    A.tab = t;
    document.querySelectorAll('.tab').forEach(s => s.classList.toggle('hidden', s.id !== 'tab-' + t));
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('activo', b.dataset.tab === t));
    history.replaceState(null, '', '#' + t);
    if (t === 'ajustes') setTimeout(iniciarMapaAdmin, 0);
    if (t === 'visitas') setTimeout(() => (A.vis ? renderVisitas() : cargarVisitas()), 0);
}
document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => cambiarTab(b.dataset.tab)));

// ==================== MODAL ====================
let alCerrarModal = null;
function abrirModal(titulo, html, onClose) {
    $('modal-titulo').textContent = titulo;
    $('modal-cuerpo').innerHTML = html;
    alCerrarModal = onClose || null;
    $('modal').classList.remove('hidden');
    $('modal').classList.add('flex');
}
function cerrarModal() {
    $('modal').classList.add('hidden');
    $('modal').classList.remove('flex');
    if (alCerrarModal) { const f = alCerrarModal; alCerrarModal = null; f(); }
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('modal').classList.contains('hidden')) cerrarModal(); });

// ============================================================
// RESERVAS
// ============================================================
function reservasFiltradas() {
    const periodo = $('f-periodo').value, est = $('f-estado').value, cab = $('f-cabana').value;
    const q = $('f-texto').value.trim().toLowerCase();
    const hoy = hoyISO();
    let l = A.reservas.filter(r => {
        if (periodo === 'proximas' && r.checkout < hoy) return false;
        if (periodo === 'pasadas' && r.checkout >= hoy) return false;
        if (est === '' && r.estado === 'cancelada') return false;
        if (est && est !== '*' && r.estado !== est) return false;
        if (cab && r.cabana_id !== cab) return false;
        if (q && ![r.nombre, r.codigo, r.telefono, r.email, r.cabana_nombre, r.notas, r.nota_admin].join(' ').toLowerCase().includes(q)) return false;
        return true;
    });
    const orden = $('f-orden').value;
    const cmp = {
        'checkin-asc': (a, b) => a.checkin.localeCompare(b.checkin) || a.cabana_nombre.localeCompare(b.cabana_nombre),
        'checkin-desc': (a, b) => b.checkin.localeCompare(a.checkin),
        'creado-desc': (a, b) => b.creado.localeCompare(a.creado),
        'nombre-asc': (a, b) => a.nombre.localeCompare(b.nombre, 'es')
    }[orden];
    return l.sort(cmp);
}

function renderReservas() {
    const hoy = hoyISO();
    const activas = A.reservas.filter(r => ['pendiente', 'confirmada'].includes(r.estado));
    const llegadasHoy = activas.filter(r => r.checkin === hoy).length;
    const enCurso = activas.filter(r => r.checkin <= hoy && r.checkout > hoy).length;
    const mesIni = hoy.slice(0, 7);
    const ingresoMes = A.reservas.filter(r => ['confirmada', 'completada'].includes(r.estado) && r.checkin.slice(0, 7) === mesIni).reduce((a, r) => a + r.total, 0);
    const tarjeta = (ico, val, lbl, cls) => `<div class="bg-white rounded-2xl border border-stone-200 p-4"><div class="flex items-center gap-2 text-xs text-stone-500"><i class="fa-solid ${ico} ${cls}"></i>${lbl}</div><p class="text-2xl font-serif font-bold text-bosque-950 mt-1">${val}</p></div>`;
    $('res-resumen').innerHTML =
        tarjeta('fa-hourglass-half', A.reservas.filter(r => r.estado === 'pendiente').length, 'Pendientes de confirmar', 'text-amber-600') +
        tarjeta('fa-plane-arrival', llegadasHoy, 'Llegadas hoy', 'text-bosque-700') +
        tarjeta('fa-bed', enCurso, 'Cabañas ocupadas ahora', 'text-bosque-700') +
        tarjeta('fa-sack-dollar', formatCLP(ingresoMes).replace(' CLP', ''), `Confirmado ${MESES[new Date().getMonth()].toLowerCase()}`, 'text-madera-600');

    const lista = reservasFiltradas();
    if (!lista.length) {
        $('res-lista').innerHTML = `<div class="bg-white rounded-2xl border border-stone-200 p-10 text-center text-sm text-stone-500">No hay reservas con estos filtros.</div>`;
        return;
    }
    // Agrupar por mes de llegada cuando se ordena por llegada
    const agrupar = $('f-orden').value.startsWith('checkin');
    const grupos = [];
    lista.forEach(r => {
        const clave = agrupar ? r.checkin.slice(0, 7) : '';
        let g = grupos[grupos.length - 1];
        if (!g || g.clave !== clave) { g = { clave, items: [] }; grupos.push(g); }
        g.items.push(r);
    });
    $('res-lista').innerHTML = grupos.map(g => {
        const [y, m] = g.clave.split('-');
        const titulo = g.clave ? `${MESES[parseInt(m, 10) - 1]} ${y}` : '';
        const noches = g.items.filter(r => r.estado !== 'cancelada').reduce((a, r) => a + r.noches, 0);
        return `
        <div>
            ${titulo ? `<h3 class="text-xs font-bold uppercase tracking-wider text-stone-500 mb-2 flex items-center gap-2"><i class="fa-regular fa-calendar"></i>${titulo}<span class="font-medium normal-case tracking-normal">— ${g.items.length} reserva${g.items.length > 1 ? 's' : ''}, ${noches} noches</span></h3>` : ''}
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">${g.items.map(tarjetaReserva).join('')}</div>
        </div>`;
    }).join('');
}

function tarjetaReserva(r) {
    const hoy = hoyISO();
    const e = ESTADOS[r.estado] || ESTADOS.pendiente;
    let marca = '';
    if (['pendiente', 'confirmada'].includes(r.estado)) {
        if (r.checkin === hoy) marca = '<span class="chip bg-bosque-800 text-white">Llega hoy</span>';
        else if (r.checkin < hoy && r.checkout > hoy) marca = '<span class="chip bg-bosque-100 text-bosque-900">En curso</span>';
        else if (r.checkout === hoy) marca = '<span class="chip bg-madera-100 text-madera-800">Sale hoy</span>';
    }
    return `
    <div class="bg-white rounded-2xl border border-stone-200 p-4 space-y-3 ${r.estado === 'cancelada' ? 'opacity-60' : ''}">
        <div class="flex flex-wrap items-center gap-2 justify-between">
            <div class="flex items-center gap-2">
                <span class="px-2 py-0.5 rounded-md bg-bosque-100 text-bosque-900 font-mono text-xs font-bold">${esc(r.codigo)}</span>
                <span class="chip est-${r.estado}"><i class="fa-solid ${e.ico} mr-1"></i>${e.txt}</span>
                ${marca}
            </div>
            <span class="text-[11px] text-stone-400">${esc(ORIGENES[r.origen] || r.origen)} · ${new Date(r.creado).toLocaleDateString('es-CL')}</span>
        </div>
        <div class="flex flex-wrap justify-between gap-2">
            <div>
                <h4 class="font-bold text-stone-900">${esc(r.nombre)}</h4>
                <p class="text-xs font-semibold text-madera-700">${esc(r.cabana_nombre)}</p>
            </div>
            <div class="text-right">
                <p class="text-sm font-bold text-bosque-900">${fechaCL(r.checkin)} → ${fechaCL(r.checkout)}</p>
                <p class="text-[11px] text-stone-500">${r.noches} noche${r.noches > 1 ? 's' : ''} · ${formatCLP(r.total)}</p>
            </div>
        </div>
        <div class="text-xs text-stone-600 grid grid-cols-1 sm:grid-cols-2 gap-1">
            <p><i class="fa-regular fa-clock w-4 text-stone-400"></i> ${esc(r.hora_llegada || '—')}</p>
            <p><i class="fa-solid fa-users w-4 text-stone-400"></i> ${r.adultos} adulto${r.adultos > 1 ? 's' : ''}${r.ninos ? `, ${r.ninos} niño${r.ninos > 1 ? 's' : ''}` : ''}${r.tinaja ? ' · <i class="fa-solid fa-hot-tub-person text-madera-600"></i> tinaja' : ''}</p>
            <p><i class="fa-solid fa-phone w-4 text-stone-400"></i> ${esc(r.telefono || '—')}</p>
            <p class="truncate"><i class="fa-regular fa-envelope w-4 text-stone-400"></i> ${esc(r.email || '—')}</p>
        </div>
        ${lineaPagos(r)}
        ${lineaCancelacion(r)}
        ${r.abono_comprobante ? `<button class="w-full text-left text-xs rounded-lg p-2 ${r.estado === 'pendiente' ? 'bg-sky-50 border border-sky-200 text-sky-900' : 'bg-stone-50 text-stone-600'}" data-res="ver-abono" data-id="${r.id}">
            <i class="fa-solid fa-receipt mr-1"></i>${r.estado === 'pendiente' ? '<strong>Comprobante de abono recibido — revísalo</strong>' : 'Comprobante del abono'} <span class="text-stone-400">(${new Date(r.abono_comprobante_at || r.creado).toLocaleDateString('es-CL')})</span> <span class="underline">Ver</span></button>` : ''}
        ${r.notas ? `<p class="text-xs bg-stone-50 rounded-lg p-2 text-stone-700"><strong>Huésped:</strong> ${esc(r.notas)}</p>` : ''}
        ${r.nota_admin ? `<p class="text-xs bg-amber-50 rounded-lg p-2 text-amber-900"><strong>Nota interna:</strong> ${esc(r.nota_admin)}</p>` : ''}
        <div class="flex flex-wrap gap-1.5 pt-2 border-t border-stone-100">
            ${r.estado === 'pendiente' ? `<button class="btn btn-p" data-res="confirmar" data-id="${r.id}"><i class="fa-solid fa-check"></i>Confirmar</button>` : ''}
            ${r.estado === 'confirmada' && r.checkout <= hoy ? `<button class="btn btn-s" data-res="completar" data-id="${r.id}"><i class="fa-solid fa-flag-checkered"></i>Completar</button>` : ''}
            ${soloDigitos(r.telefono) ? `<button class="btn btn-w" data-res="whatsapp" data-id="${r.id}"><i class="fa-brands fa-whatsapp"></i>WhatsApp</button>` : ''}
            ${r.email ? `<a class="btn btn-s" href="mailto:${esc(r.email)}?subject=${encodeURIComponent('Reserva ' + r.codigo)}"><i class="fa-regular fa-envelope"></i></a>` : ''}
            <button class="btn btn-s" data-res="editar" data-id="${r.id}"><i class="fa-solid fa-pen"></i>Editar</button>
            <button class="btn btn-s" data-res="comprobante" data-id="${r.id}" title="Ver / imprimir comprobante"><i class="fa-solid fa-receipt"></i></button>
            ${['confirmada', 'completada'].includes(r.estado) && r.email ? `<button class="btn btn-s" data-res="enviar-comprobante" data-id="${r.id}" title="Enviar comprobante por correo"><i class="fa-regular fa-paper-plane"></i>${r.comprobante_enviado_at ? '' : 'Enviar comprobante'}</button>` : ''}
            ${r.contrato_snapshot ? `<button class="btn btn-s" data-res="contrato" data-id="${r.id}" title="Textos aceptados por el huésped"><i class="fa-solid fa-file-signature"></i></button>` : ''}
            ${['pendiente', 'confirmada'].includes(r.estado) ? `<button class="btn btn-d" data-res="cancelar" data-id="${r.id}"><i class="fa-solid fa-ban"></i>Cancelar</button>` : ''}
            ${r.estado === 'cancelada' ? `<button class="btn btn-d" data-res="borrar" data-id="${r.id}"><i class="fa-solid fa-trash"></i>Eliminar</button>` : ''}
        </div>
    </div>`;
}

['f-periodo', 'f-estado', 'f-cabana', 'f-orden'].forEach(id => $(id).addEventListener('change', renderReservas));
$('f-texto').addEventListener('input', renderReservas);
$('btn-recargar').addEventListener('click', async () => { await cargarTodo(); showToast('Datos actualizados'); });
$('btn-nueva-reserva').addEventListener('click', () => editarReserva(null));
$('btn-csv').addEventListener('click', exportarCSV);

async function accionReserva(ev) {
    const b = ev.target.closest('[data-res]');
    if (!b) return;
    const r = A.reservas.find(x => x.id === b.dataset.id);
    if (!r) return;
    const enModal = !!b.closest('#modal-cuerpo');
    switch (b.dataset.res) {
        case 'confirmar': dialogoConfirmar(r); break;
        case 'completar': {
            const saldo = saldoDe(r);
            const pagado = saldo <= 0 || confirm(`¿Recibiste el saldo de ${formatCLP(saldo)}?\n\nAceptar = sí, saldo pagado.\nCancelar = todavía no.`);
            const { data, error } = await cabDb.from('cab_reservas').update({ estado: 'completada', saldo_pagado: pagado }).eq('id', r.id).select().single();
            if (error) { showToast(msgError(error), 'error'); break; }
            Object.assign(r, data); renderTodo();
            showToast(`Reserva ${r.codigo} completada${pagado ? '' : ' (saldo pendiente)'}`);
            if (enModal) verReserva(r.id);
            break;
        }
        case 'comprobante': verComprobante(r); break;
        case 'devuelto': {
            if (!confirm(`¿Confirmas que ya le devolviste el abono de ${formatCLP(r.abono_pagado)} a ${r.nombre}?`)) break;
            const { data, error } = await cabDb.from('cab_reservas').update({ abono_devuelto: true }).eq('id', r.id).select().single();
            if (error) { showToast(msgError(error), 'error'); break; }
            Object.assign(r, data); renderTodo(true); showToast('Abono marcado como devuelto');
            if (enModal) verReserva(r.id);
            break;
        }
        case 'enviar-comprobante': await enviarComprobante(r); break;
        case 'cancelar': dialogoCancelar(r); break;
        case 'ver-abono': verArchivoAbono(r); break;
        case 'borrar':
            if (confirm(`¿Eliminar definitivamente la reserva ${r.codigo}? No se puede deshacer.`)) {
                const { error } = await cabDb.from('cab_reservas').delete().eq('id', r.id);
                if (error) return showToast(msgError(error), 'error');
                A.reservas = A.reservas.filter(x => x.id !== r.id);
                if (enModal) cerrarModal();
                renderTodo(); showToast('Reserva eliminada');
            }
            break;
        case 'whatsapp': abrirWhatsAppHuesped(r); break;
        case 'editar': editarReserva(r); break;
        case 'contrato':
            abrirModal(`Textos aceptados — ${r.codigo}`,
                `<p class="text-xs text-stone-500 mb-3">Aceptado el ${r.acepto_at ? new Date(r.acepto_at).toLocaleString('es-CL') : '—'}</p>
                 <div class="max-h-[60vh] overflow-y-auto space-y-1 border border-stone-200 rounded-xl p-4">${textoLegalHTML(r.contrato_snapshot, A.ajustes)}</div>`);
            break;
    }
}
$('res-lista').addEventListener('click', accionReserva);
$('modal-cuerpo').addEventListener('click', accionReserva);

// Ficha de una reserva (se abre al pinchar en el calendario)
function verReserva(id) {
    const r = A.reservas.find(x => x.id === id);
    if (!r) return;
    abrirModal(`Reserva ${r.codigo}`, tarjetaReserva(r).replace('bg-white rounded-2xl border border-stone-200 p-4', 'p-0'));
}

async function cambiarEstado(r, nuevo) {
    const { data, error } = await cabDb.from('cab_reservas').update({ estado: nuevo }).eq('id', r.id).select().single();
    if (error) { showToast(msgError(error), 'error'); return false; }
    Object.assign(r, data);
    renderTodo();
    showToast(`Reserva ${r.codigo}: ${ESTADOS[nuevo].txt.toLowerCase()}`);
    return true;
}

// Teléfono chileno escrito sin código de país (9 dígitos que empiezan en 9) → +56
function telefonoWa(t) {
    let d = soloDigitos(t);
    if (d.length === 9 && d.startsWith('9')) d = '56' + d;
    return d;
}

function mensajeHuesped(r) {
    const sitio = (A.ajustes && A.ajustes.nombre_sitio) || 'Refugio del Llanquihue';
    const base = `${r.cabana_nombre}, del ${fechaCL(r.checkin)} al ${fechaCL(r.checkout)} (${r.noches} noche${r.noches > 1 ? 's' : ''})`;
    switch (r.estado) {
        case 'confirmada':
            return `Hola ${r.nombre}! Te escribimos de ${sitio}. Tu reserva ${r.codigo} está CONFIRMADA: ${base}. Total: ${formatCLP(r.total)}.` +
                (r.abono_pagado ? ` Recibimos tu abono de ${formatCLP(r.abono_pagado)}; el saldo de ${formatCLP(saldoDe(r))} se paga al llegar; por favor avísanos por aquí tu hora de llegada.` : '') +
                ` Hora de llegada informada: ${r.hora_llegada}.${r.email ? ' Te enviamos el comprobante a tu correo.' : ''}` +
                ` Recuerda: si necesitas cancelar, avísanos con 24 horas o más de anticipación para que te devolvamos el abono. ¡Te esperamos!`;
        case 'cancelada':
            return `Hola ${r.nombre}, te escribimos de ${sitio}. ${r.cancelada_por === 'cliente' ? 'Recibimos tu cancelación de la reserva' : 'Lamentamos informarte que tu reserva'} ${r.codigo} (${base}) ${r.cancelada_por === 'cliente' ? '' : 'fue CANCELADA'}.` +
                (r.motivo_cancelacion ? ` Motivo: ${r.motivo_cancelacion}.` : '') +
                (r.abono_pagado ? (r.reembolso_corresponde === false
                    ? ` Como la cancelación fue con menos de 24 horas de anticipación, según el contrato el abono de ${formatCLP(r.abono_pagado)} no se devuelve.`
                    : ` Te devolveremos tu abono de ${formatCLP(r.abono_pagado)}; por favor envíanos tus datos de transferencia.`) : '') +
                ` Si tienes dudas, responde este mensaje.`;
        case 'completada':
            return `Hola ${r.nombre}! Gracias por alojarte en ${sitio}. Nos encantaría que dejaras tu comentario en nuestra página. ¡Vuelve pronto!`;
        default:
            return `Hola ${r.nombre}! Te escribimos de ${sitio}. Recibimos tu solicitud ${r.codigo}: ${base}. Total estimado: ${formatCLP(r.total)}. `;
    }
}
function linkWaHuesped(r) {
    const n = telefonoWa(r.telefono);
    return n ? `https://wa.me/${n}?text=${encodeURIComponent(mensajeHuesped(r))}` : '';
}
function abrirWhatsAppHuesped(r) {
    const l = linkWaHuesped(r);
    if (!l) return showToast('La reserva no tiene teléfono', 'warning');
    window.open(l, '_blank', 'noopener');
}
// Los navegadores bloquean ventanas que se abren después de esperar a la base de
// datos. Por eso la pestaña de WhatsApp se abre EN EL MISMO CLIC (vacía) y luego
// se le pone la dirección. Si aun así se bloquea, se muestra un botón.
function reservarVentana() { try { return window.open('about:blank', '_blank'); } catch { return null; } }
function abrirEnVentana(w, url, titulo) {
    if (w && !w.closed) { w.location.href = url; return; }
    abrirModal(titulo || 'Enviar WhatsApp', `
        <p class="text-sm text-stone-600 mb-4">Tu navegador no dejó abrir WhatsApp automáticamente. Pulsa el botón:</p>
        <a href="${esc(url)}" target="_blank" rel="noopener" onclick="cerrarModal()" class="btn btn-w !py-3 !px-5 !text-sm"><i class="fa-brands fa-whatsapp"></i>Abrir WhatsApp con el mensaje</a>`);
}

function editarReserva(r, preset) {
    const nuevo = !r;
    const hoy = hoyISO();
    r = r || { cabana_id: (preset && preset.cabana_id) || (A.cabanas[0] || {}).id,
               checkin: (preset && preset.checkin) || sumarDias(hoy, 1),
               checkout: preset && preset.checkin ? sumarDias(preset.checkin, 1) : sumarDias(hoy, 2), hora_llegada: '', adultos: 2, ninos: 0, tinaja: true, nombre: '', telefono: '', email: '', notas: '', total: 0, estado: 'confirmada', origen: 'whatsapp', nota_admin: '' };
    const opt = (obj, sel) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(typeof v === 'string' ? v : v.txt)}</option>`).join('');
    abrirModal(nuevo ? 'Nueva reserva' : `Editar reserva ${r.codigo}`, `
    <form id="form-res" class="grid grid-cols-1 sm:grid-cols-6 gap-3">
        <div class="sm:col-span-3"><label class="etiqueta">Cabaña</label>
            <select name="cabana_id" class="campo">${A.cabanas.map(c => `<option value="${esc(c.id)}" ${c.id === r.cabana_id ? 'selected' : ''}>${esc(c.nombre)}${c.activa ? '' : ' (inactiva)'}</option>`).join('')}</select></div>
        <div class="sm:col-span-3"><label class="etiqueta">Hora de llegada</label><input name="hora_llegada" class="campo" value="${esc(r.hora_llegada)}" maxlength="120"></div>
        <div class="sm:col-span-2"><label class="etiqueta">Check-in</label><input type="date" name="checkin" class="campo" value="${esc(r.checkin)}" required></div>
        <div class="sm:col-span-2"><label class="etiqueta">Check-out</label><input type="date" name="checkout" class="campo" value="${esc(r.checkout)}" required></div>
        <div class="sm:col-span-2"><label class="etiqueta">Total (CLP)</label>
            <div class="flex gap-1"><input type="number" name="total" min="0" step="1" class="campo" value="${r.total}"><button type="button" id="btn-calc" class="btn btn-s" title="Calcular con tarifa"><i class="fa-solid fa-calculator"></i></button></div></div>
        <div class="sm:col-span-2"><label class="etiqueta">Adultos</label><input type="number" name="adultos" min="1" max="30" class="campo" value="${r.adultos}"></div>
        <div class="sm:col-span-2"><label class="etiqueta">Niños</label><input type="number" name="ninos" min="0" max="30" class="campo" value="${r.ninos}"></div>
        <div class="sm:col-span-2 flex items-end"><label class="flex items-center gap-2 text-sm p-3"><input type="checkbox" name="tinaja" ${r.tinaja ? 'checked' : ''} class="w-4 h-4 accent-bosque-700">Tinaja lista</label></div>
        <div class="sm:col-span-3"><label class="etiqueta">Nombre huésped</label><input name="nombre" class="campo" value="${esc(r.nombre)}" required maxlength="100"></div>
        <div class="sm:col-span-3"><label class="etiqueta">Teléfono</label><input name="telefono" class="campo" value="${esc(r.telefono)}" maxlength="25"></div>
        <div class="sm:col-span-3"><label class="etiqueta">Correo</label><input type="email" name="email" class="campo" value="${esc(r.email)}" maxlength="150"></div>
        <div class="sm:col-span-3 grid grid-cols-2 gap-3">
            <div><label class="etiqueta">Estado</label><select name="estado" class="campo">${opt(ESTADOS, r.estado)}</select></div>
            <div><label class="etiqueta">Origen</label><select name="origen" class="campo">${opt(ORIGENES, r.origen)}</select></div>
        </div>
        <div class="sm:col-span-6 grid grid-cols-2 sm:grid-cols-5 gap-3 bg-amber-50/60 border border-amber-200 rounded-xl p-3">
            <div><label class="etiqueta">Abono a pagar</label><input type="number" name="abono_monto" min="0" class="campo !py-2" value="${r.abono_monto || 0}"></div>
            <div><label class="etiqueta">Abono recibido</label><input type="number" name="abono_pagado" min="0" class="campo !py-2" value="${r.abono_pagado || 0}"></div>
            <div><label class="etiqueta">Fecha abono</label><input type="date" name="abono_fecha" class="campo !py-2" value="${esc(r.abono_fecha || '')}"></div>
            <div><label class="etiqueta">Medio</label><input name="abono_medio" list="medios-pago" class="campo !py-2" value="${esc(r.abono_medio || '')}"></div>
            <div class="flex items-end"><label class="flex items-center gap-2 text-xs font-semibold p-2"><input type="checkbox" name="saldo_pagado" ${r.saldo_pagado ? 'checked' : ''} class="w-4 h-4 accent-bosque-700">Saldo pagado</label></div>
            <datalist id="medios-pago"><option value="Transferencia"><option value="Efectivo"><option value="Tarjeta"><option value="Otro"></datalist>
        </div>
        <div class="sm:col-span-6"><label class="etiqueta">Notas del huésped</label><textarea name="notas" rows="2" class="campo" maxlength="1000">${esc(r.notas)}</textarea></div>
        <div class="sm:col-span-6"><label class="etiqueta">Nota interna (solo admin)</label><textarea name="nota_admin" rows="2" class="campo" maxlength="2000">${esc(r.nota_admin)}</textarea></div>
        <p id="res-aviso" class="sm:col-span-6 hidden text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3"></p>
        <div class="sm:col-span-6 flex justify-end gap-2 pt-2">
            <button type="button" class="btn btn-s" onclick="cerrarModal()">Cancelar</button>
            <button type="submit" class="btn btn-p"><i class="fa-solid fa-floppy-disk"></i>Guardar</button>
        </div>
    </form>`);

    const f = $('form-res');
    const calcular = () => {
        const c = A.cabanas.find(x => x.id === f.cabana_id.value);
        const n = nochesEntre(f.checkin.value, f.checkout.value);
        if (c && n > 0) f.total.value = c.precio_noche * n + c.aseo;
        f.abono_monto.value = Math.round((parseInt(f.total.value, 10) || 0) * pctAbono() / 100);
    };
    $('btn-calc').addEventListener('click', calcular);
    if (nuevo) { calcular(); ['cabana_id', 'checkin', 'checkout'].forEach(n => f[n].addEventListener('change', calcular)); }

    f.addEventListener('submit', e => {
        e.preventDefault();
        guardando(f.querySelector('button[type=submit]'), async () => {
        const c = A.cabanas.find(x => x.id === f.cabana_id.value);
        const d = {
            cabana_id: f.cabana_id.value, cabana_nombre: c ? c.nombre : '',
            checkin: f.checkin.value, checkout: f.checkout.value,
            noches: nochesEntre(f.checkin.value, f.checkout.value),
            hora_llegada: f.hora_llegada.value.trim(),
            adultos: parseInt(f.adultos.value, 10) || 1, ninos: parseInt(f.ninos.value, 10) || 0,
            tinaja: f.tinaja.checked, nombre: f.nombre.value.trim(), telefono: f.telefono.value.trim(),
            email: f.email.value.trim(), notas: f.notas.value.trim(), nota_admin: f.nota_admin.value.trim(),
            total: parseInt(f.total.value, 10) || 0, estado: f.estado.value, origen: f.origen.value,
            abono_monto: parseInt(f.abono_monto.value, 10) || 0, abono_pagado: parseInt(f.abono_pagado.value, 10) || 0,
            abono_fecha: f.abono_fecha.value || null, abono_medio: f.abono_medio.value.trim(), saldo_pagado: f.saldo_pagado.checked
        };
        if (d.total) d.abono_pct = Math.round(d.abono_monto * 100 / d.total);
        if (d.noches < 1) return avisoRes('La salida debe ser posterior a la llegada.');
        if (!d.nombre) return avisoRes('Falta el nombre del huésped.');
        if (c && d.adultos + d.ninos > c.capacidad && !confirm(`Son ${d.adultos + d.ninos} personas y la capacidad es ${c.capacidad}. ¿Guardar igual?`)) return;
        if (['pendiente', 'confirmada'].includes(d.estado)) {
            const choque = A.reservas.find(x => x.id !== r.id && x.cabana_id === d.cabana_id && ['pendiente', 'confirmada'].includes(x.estado) && d.checkin < x.checkout && d.checkout > x.checkin);
            if (choque && !confirm(`Atención: se cruza con ${choque.codigo} (${choque.nombre}, ${fechaCL(choque.checkin)}–${fechaCL(choque.checkout)}). ¿Guardar igual?`)) return;
            const bq = (A.bloqueos || []).find(x => x.cabana_id === d.cabana_id && d.checkin < x.hasta && d.checkout > x.desde);
            if (bq && !confirm(`Atención: esas fechas están BLOQUEADAS (${bq.motivo || 'bloqueo'}, ${fechaCL(bq.desde)}–${fechaCL(bq.hasta)}). ¿Guardar igual?`)) return;
        }
        const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
        let resp;
        if (nuevo) {
            d.codigo = 'RL-' + Math.random().toString(16).slice(2, 8).toUpperCase();
            resp = await cabDb.from('cab_reservas').insert(d).select().single();
        } else {
            resp = await cabDb.from('cab_reservas').update(d).eq('id', r.id).select().single();
        }
        btn.disabled = false;
        if (resp.error) return avisoRes(msgError(resp.error));
        if (nuevo) A.reservas.push(resp.data); else Object.assign(A.reservas.find(x => x.id === r.id), resp.data);
        cerrarModal(); renderTodo();
        showToast(nuevo ? `Reserva ${resp.data.codigo} creada` : 'Reserva actualizada');
        return true;
        });
    });
}
function avisoRes(m) { const p = $('res-aviso'); p.textContent = m; p.classList.remove('hidden'); }

function exportarCSV() {
    const cols = ['codigo', 'estado', 'origen', 'cabana_nombre', 'checkin', 'checkout', 'noches', 'hora_llegada', 'adultos', 'ninos', 'tinaja', 'nombre', 'telefono', 'email', 'total', 'abono_monto', 'abono_pagado', 'abono_fecha', 'abono_medio', 'saldo_pagado', 'notas', 'nota_admin', 'creado'];
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const filas = [cols.join(';')].concat(reservasFiltradas().map(r => cols.map(c => q(r[c])).join(';')));
    const blob = new Blob(['﻿' + filas.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `reservas-cabanas-${hoyISO()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ============================================================
// CABAÑAS Y FOTOS
// ============================================================
function renderCabanas() {
    if (!A.cabanas.length) {
        $('cab-lista').innerHTML = `<div class="md:col-span-3 bg-white rounded-2xl border border-stone-200 p-10 text-center text-sm text-stone-500">Aún no hay cabañas. Crea la primera.</div>`;
        return;
    }
    $('cab-lista').innerHTML = A.cabanas.map(c => {
        const foto = c.fotos[0];
        const nEnl = A.enlaces.filter(e => e.cabana_id === c.id).length;
        return `
        <div class="bg-white rounded-2xl border border-stone-200 overflow-hidden ${c.activa ? '' : 'opacity-60'}">
            <div class="h-40 bg-stone-200 relative">
                ${foto ? `<img src="${esc(foto.url)}" class="w-full h-full object-cover" alt="">` : '<div class="w-full h-full flex items-center justify-center text-stone-400"><i class="fa-regular fa-image text-3xl"></i></div>'}
                <span class="absolute top-2 left-2 chip ${c.activa ? 'bg-bosque-900/80 text-emerald-200' : 'bg-stone-800/80 text-stone-200'}">${c.activa ? 'Visible' : 'Oculta'}</span>
                <span class="absolute top-2 right-2 chip bg-black/60 text-white">${c.fotos.length} foto${c.fotos.length === 1 ? '' : 's'}</span>
            </div>
            <div class="p-4 space-y-2">
                <h4 class="font-bold text-bosque-950">${esc(c.nombre)}</h4>
                <p class="text-xs text-stone-500">${formatCLP(c.precio_noche)} / noche · aseo ${formatCLP(c.aseo)} · máx. ${c.capacidad} pers. · ${nEnl} enlace${nEnl === 1 ? '' : 's'}</p>
                <div class="flex flex-wrap gap-1.5 pt-2">
                    <button class="btn btn-p" data-cab="editar" data-id="${esc(c.id)}"><i class="fa-solid fa-pen"></i>Editar y fotos</button>
                    <button class="btn btn-s" data-cab="visible" data-id="${esc(c.id)}"><i class="fa-solid ${c.activa ? 'fa-eye-slash' : 'fa-eye'}"></i>${c.activa ? 'Ocultar' : 'Mostrar'}</button>
                    <button class="btn btn-d" data-cab="borrar" data-id="${esc(c.id)}"><i class="fa-solid fa-trash"></i></button>
                </div>
            </div>
        </div>`;
    }).join('');
}

$('btn-nueva-cabana').addEventListener('click', () => editarCabana(null));
$('cab-lista').addEventListener('click', async ev => {
    const b = ev.target.closest('[data-cab]');
    if (!b) return;
    const c = A.cabanas.find(x => x.id === b.dataset.id);
    if (!c) return;
    if (b.dataset.cab === 'editar') return editarCabana(c);
    if (b.dataset.cab === 'visible') {
        const { error } = await cabDb.from('cab_cabanas').update({ activa: !c.activa }).eq('id', c.id);
        if (error) return showToast(msgError(error), 'error');
        c.activa = !c.activa; renderCabanas(); avisarPaginas(); showToast(c.activa ? 'Cabaña visible en la página' : 'Cabaña oculta');
    }
    if (b.dataset.cab === 'borrar') {
        if (A.reservas.some(r => r.cabana_id === c.id)) return showToast('Tiene reservas registradas: mejor ocúltala en vez de eliminarla.', 'warning');
        if (!confirm(`¿Eliminar "${c.nombre}" y sus fotos? No se puede deshacer.`)) return;
        const { error } = await cabDb.from('cab_cabanas').delete().eq('id', c.id);
        if (error) return showToast(msgError(error), 'error');
        const paths = c.fotos.map(f => f.path).filter(Boolean);
        if (paths.length) await cabDb.storage.from(CAB_BUCKET).remove(paths);
        A.cabanas = A.cabanas.filter(x => x.id !== c.id);
        A.enlaces = A.enlaces.filter(e => e.cabana_id !== c.id);
        llenarSelectCabanas(); renderTodo(); showToast('Cabaña eliminada');
    }
});

function slug(t) {
    return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

// Achica la foto antes de subirla (máx. 1600 px, JPEG) para que cargue rápido.
function comprimirImagen(file, max = 1600, calidad = 0.85) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            const k = Math.min(1, max / Math.max(img.width, img.height));
            const cv = document.createElement('canvas');
            cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
            cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
            cv.toBlob(b => b ? resolve(b) : reject(new Error('No se pudo procesar la imagen')), 'image/jpeg', calidad);
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`"${file.name}" no es una imagen válida`)); };
        img.src = url;
    });
}

function editarCabana(c) {
    const nuevo = !c;
    const ed = {
        fotos: c ? c.fotos.map(f => ({ ...f })) : [],
        amenidades: c ? c.amenidades.map(a => ({ ...a })) : [{ icon: 'fa-hot-tub-person', label: 'Tinaja privada' }],
        subidas: [],        // paths subidos en esta edición (se borran si se cancela)
        quitadas: [],       // paths a borrar del almacenamiento al guardar
        guardado: false
    };
    c = c || { id: '', nombre: '', lema: '', descripcion: '', capacidad: 4, dormitorios: 2, banos: 1, precio_noche: 0, aseo: 0, etiqueta: 'Disponible', activa: true, orden: A.cabanas.length + 1 };

    abrirModal(nuevo ? 'Nueva cabaña' : `Editar: ${c.nombre}`, `
    <form id="form-cab" class="space-y-5">
        <div class="grid grid-cols-1 sm:grid-cols-6 gap-3">
            <div class="sm:col-span-4"><label class="etiqueta">Nombre</label><input name="nombre" class="campo" required maxlength="80" value="${esc(c.nombre)}"></div>
            <div class="sm:col-span-2"><label class="etiqueta">Identificador</label><input name="id" class="campo font-mono !text-xs" required pattern="[a-z0-9-]{2,40}" value="${esc(c.id)}" ${nuevo ? '' : 'readonly'} title="Solo minúsculas, números y guiones"></div>
            <div class="sm:col-span-6"><label class="etiqueta">Frase corta</label><input name="lema" class="campo" maxlength="140" value="${esc(c.lema)}"></div>
            <div class="sm:col-span-6"><label class="etiqueta">Descripción (opcional)</label><textarea name="descripcion" rows="3" class="campo" maxlength="2000">${esc(c.descripcion)}</textarea></div>
            <div class="sm:col-span-2"><label class="etiqueta">Precio por noche</label><input name="precio_noche" type="number" min="0" class="campo" value="${c.precio_noche}"></div>
            <div class="sm:col-span-2"><label class="etiqueta">Aseo / cargo fijo</label><input name="aseo" type="number" min="0" class="campo" value="${c.aseo}"></div>
            <div class="sm:col-span-2"><label class="etiqueta">Etiqueta</label><input name="etiqueta" class="campo" maxlength="30" value="${esc(c.etiqueta)}" placeholder="Disponible / Últimas fechas"></div>
            <div class="sm:col-span-1"><label class="etiqueta">Capacidad</label><input name="capacidad" type="number" min="1" max="30" class="campo" value="${c.capacidad}"></div>
            <div class="sm:col-span-1"><label class="etiqueta">Dorm.</label><input name="dormitorios" type="number" min="0" max="20" class="campo" value="${c.dormitorios}"></div>
            <div class="sm:col-span-1"><label class="etiqueta">Baños</label><input name="banos" type="number" min="0" max="20" class="campo" value="${c.banos}"></div>
            <div class="sm:col-span-1"><label class="etiqueta">Orden</label><input name="orden" type="number" class="campo" value="${c.orden}"></div>
            <div class="sm:col-span-2 flex items-end"><label class="flex items-center gap-2 text-sm p-3"><input type="checkbox" name="activa" ${c.activa ? 'checked' : ''} class="w-4 h-4 accent-bosque-700">Visible en la página</label></div>
        </div>

        <div>
            <div class="flex items-center justify-between mb-2">
                <h4 class="font-bold text-sm text-bosque-950"><i class="fa-regular fa-images mr-1"></i>Fotos <span class="text-xs font-normal text-stone-500">(la primera es la portada)</span></h4>
                <label class="btn btn-p cursor-pointer"><i class="fa-solid fa-upload"></i>Subir fotos<input id="cab-fotos-input" type="file" accept="image/*" multiple class="hidden"></label>
            </div>
            <p id="cab-subiendo" class="hidden text-xs text-bosque-700 mb-2"><i class="fa-solid fa-spinner fa-spin mr-1"></i><span></span></p>
            <div id="cab-fotos" class="grid grid-cols-2 sm:grid-cols-3 gap-3"></div>
        </div>

        <div>
            <div class="flex items-center justify-between mb-2">
                <h4 class="font-bold text-sm text-bosque-950"><i class="fa-solid fa-list-check mr-1"></i>Equipamiento</h4>
                <button type="button" id="cab-add-amen" class="btn btn-s"><i class="fa-solid fa-plus"></i>Agregar</button>
            </div>
            <p class="text-[11px] text-stone-500 mb-2">Ícono: nombre de <a class="underline" href="https://fontawesome.com/search?o=r&m=free&s=solid" target="_blank" rel="noopener">Font Awesome</a> (ej. fa-wifi, fa-fire, fa-car, fa-paw).</p>
            <div id="cab-amen" class="space-y-2"></div>
        </div>

        <p id="cab-aviso" class="hidden text-xs bg-red-50 border border-red-200 text-red-800 rounded-xl p-3"></p>
        <div class="flex justify-end gap-2 pt-2 border-t border-stone-100">
            <button type="button" class="btn btn-s" onclick="cerrarModal()">Cancelar</button>
            <button type="submit" class="btn btn-p"><i class="fa-solid fa-floppy-disk"></i>Guardar cabaña</button>
        </div>
    </form>`, async () => {
        // Al cerrar sin guardar: borrar las fotos que se alcanzaron a subir
        if (!ed.guardado && ed.subidas.length) await cabDb.storage.from(CAB_BUCKET).remove(ed.subidas);
    });

    const f = $('form-cab');
    if (nuevo) f.nombre.addEventListener('input', () => { if (!f.id.dataset.tocado) f.id.value = slug(f.nombre.value); });
    f.id.addEventListener('input', () => { f.id.dataset.tocado = '1'; });

    const pintarFotos = () => {
        $('cab-fotos').innerHTML = ed.fotos.length ? ed.fotos.map((ft, i) => `
            <div class="border border-stone-200 rounded-xl overflow-hidden bg-stone-50">
                <div class="relative h-28 bg-stone-200">
                    <img src="${esc(ft.url)}" class="w-full h-full object-cover" alt="">
                    ${i === 0 ? '<span class="absolute top-1 left-1 chip bg-madera-600 text-white">Portada</span>' : ''}
                </div>
                <div class="p-2 space-y-1.5">
                    <input data-cap="${i}" class="campo !py-1 !px-2 !text-xs" placeholder="Descripción de la foto" maxlength="160" value="${esc(ft.caption || '')}">
                    <div class="flex justify-between">
                        <div class="flex gap-1">
                            <button type="button" class="btn btn-s !px-2 !py-1" data-mov="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} title="Mover antes"><i class="fa-solid fa-arrow-left"></i></button>
                            <button type="button" class="btn btn-s !px-2 !py-1" data-mov="${i}" data-dir="1" ${i === ed.fotos.length - 1 ? 'disabled' : ''} title="Mover después"><i class="fa-solid fa-arrow-right"></i></button>
                        </div>
                        <button type="button" class="btn btn-d !px-2 !py-1" data-quitar="${i}" title="Quitar"><i class="fa-solid fa-trash"></i></button>
                    </div>
                </div>
            </div>`).join('') : '<p class="col-span-full text-xs text-stone-500 bg-stone-50 rounded-xl p-4 text-center">Sin fotos todavía.</p>';
    };
    const pintarAmen = () => {
        $('cab-amen').innerHTML = ed.amenidades.map((a, i) => `
            <div class="flex gap-2 items-center">
                <i class="fa-solid ${esc(/^fa-[a-z0-9-]+$/.test(a.icon) ? a.icon : 'fa-check')} w-6 text-center text-madera-600"></i>
                <input data-amen-icon="${i}" class="campo !py-1.5 !text-xs font-mono w-40" value="${esc(a.icon)}" placeholder="fa-wifi">
                <input data-amen-label="${i}" class="campo !py-1.5 !text-xs flex-1" value="${esc(a.label)}" maxlength="40" placeholder="Starlink 200Mb">
                <button type="button" class="btn btn-d !px-2 !py-1.5" data-amen-del="${i}"><i class="fa-solid fa-xmark"></i></button>
            </div>`).join('');
    };
    pintarFotos(); pintarAmen();

    $('cab-fotos').addEventListener('input', e => { if (e.target.dataset.cap != null) ed.fotos[+e.target.dataset.cap].caption = e.target.value; });
    $('cab-fotos').addEventListener('click', e => {
        const mv = e.target.closest('[data-mov]'), q = e.target.closest('[data-quitar]');
        if (mv) {
            const i = +mv.dataset.mov, j = i + (+mv.dataset.dir);
            [ed.fotos[i], ed.fotos[j]] = [ed.fotos[j], ed.fotos[i]];
            pintarFotos();
        } else if (q) {
            const [ft] = ed.fotos.splice(+q.dataset.quitar, 1);
            if (ft.path) ed.quitadas.push(ft.path);
            pintarFotos();
        }
    });
    $('cab-amen').addEventListener('input', e => {
        const t = e.target;
        if (t.dataset.amenIcon != null) { ed.amenidades[+t.dataset.amenIcon].icon = t.value.trim(); }
        if (t.dataset.amenLabel != null) ed.amenidades[+t.dataset.amenLabel].label = t.value;
    });
    $('cab-amen').addEventListener('change', e => { if (e.target.dataset.amenIcon != null) pintarAmen(); });
    $('cab-amen').addEventListener('click', e => {
        const d = e.target.closest('[data-amen-del]');
        if (d) { ed.amenidades.splice(+d.dataset.amenDel, 1); pintarAmen(); }
    });
    $('cab-add-amen').addEventListener('click', () => { ed.amenidades.push({ icon: 'fa-check', label: '' }); pintarAmen(); });

    $('cab-fotos-input').addEventListener('change', async e => {
        const files = [...e.target.files];
        e.target.value = '';
        const id = f.id.value.trim();
        if (!/^[a-z0-9-]{2,40}$/.test(id)) return showToast('Primero escribe el nombre/identificador de la cabaña.', 'warning');
        const aviso = $('cab-subiendo');
        aviso.classList.remove('hidden');
        let ok = 0;
        for (const [i, file] of files.entries()) {
            aviso.querySelector('span').textContent = `Subiendo ${i + 1} de ${files.length}…`;
            try {
                const blob = await comprimirImagen(file);
                const path = `${id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
                const up = await cabDb.storage.from(CAB_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
                if (up.error) throw up.error;
                const url = cabDb.storage.from(CAB_BUCKET).getPublicUrl(path).data.publicUrl;
                ed.subidas.push(path);
                ed.fotos.push({ url, path, caption: '' });
                ok++;
                pintarFotos();
            } catch (err) {
                showToast(`${file.name}: ${msgError(err)}`, 'error');
            }
        }
        aviso.classList.add('hidden');
        if (ok) showToast(`${ok} foto${ok > 1 ? 's' : ''} subida${ok > 1 ? 's' : ''}. Recuerda guardar la cabaña.`);
    });

    f.addEventListener('submit', e => {
        e.preventDefault();
        guardando(f.querySelector('button[type=submit]'), async () => {
        const aviso = $('cab-aviso'); aviso.classList.add('hidden');
        const d = {
            id: f.id.value.trim(), nombre: f.nombre.value.trim(), lema: f.lema.value.trim(), descripcion: f.descripcion.value.trim(),
            precio_noche: parseInt(f.precio_noche.value, 10) || 0, aseo: parseInt(f.aseo.value, 10) || 0,
            etiqueta: f.etiqueta.value.trim(), capacidad: parseInt(f.capacidad.value, 10) || 1,
            dormitorios: parseInt(f.dormitorios.value, 10) || 0, banos: parseInt(f.banos.value, 10) || 0,
            orden: parseInt(f.orden.value, 10) || 0, activa: f.activa.checked,
            fotos: ed.fotos.map(x => ({ url: x.url, path: x.path || null, caption: (x.caption || '').trim() })),
            amenidades: ed.amenidades.filter(a => a.label.trim()).map(a => ({ icon: /^fa-[a-z0-9-]+$/.test(a.icon) ? a.icon : 'fa-check', label: a.label.trim() }))
        };
        if (!/^[a-z0-9-]{2,40}$/.test(d.id)) { aviso.textContent = 'El identificador solo puede tener minúsculas, números y guiones.'; return aviso.classList.remove('hidden'); }
        if (nuevo && A.cabanas.some(x => x.id === d.id)) { aviso.textContent = 'Ya existe una cabaña con ese identificador.'; return aviso.classList.remove('hidden'); }
        const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
        const resp = nuevo
            ? await cabDb.from('cab_cabanas').insert(d).select().single()
            : await cabDb.from('cab_cabanas').update(d).eq('id', d.id).select().single();
        btn.disabled = false;
        if (resp.error) { aviso.textContent = msgError(resp.error); return aviso.classList.remove('hidden'); }
        ed.guardado = true;
        if (ed.quitadas.length) await cabDb.storage.from(CAB_BUCKET).remove(ed.quitadas);
        const fila = { ...resp.data, fotos: resp.data.fotos || [], amenidades: resp.data.amenidades || [] };
        if (nuevo) A.cabanas.push(fila); else Object.assign(A.cabanas.find(x => x.id === d.id), fila);
        A.cabanas.sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre));
        cerrarModal(); llenarSelectCabanas(); renderTodo();
        showToast('Cabaña guardada');
        return true;
        });
    });
}

// ============================================================
// ENLACES
// ============================================================
function renderEnlaces() {
    if (!A.enlaces.length) {
        $('enl-lista').innerHTML = '<p class="p-6 text-center text-sm text-stone-500">Aún no hay enlaces.</p>';
        return;
    }
    const nombreCab = id => id ? ((A.cabanas.find(c => c.id === id) || {}).nombre || id) : 'General';
    const orden = [...A.enlaces].sort((a, b) => nombreCab(a.cabana_id).localeCompare(nombreCab(b.cabana_id)) || a.orden - b.orden);
    $('enl-lista').innerHTML = orden.map(e => `
        <div class="flex flex-wrap items-center gap-3 p-3 ${e.activo ? '' : 'opacity-50'}">
            <div class="w-9 h-9 rounded-xl bg-stone-100 flex items-center justify-center text-stone-700"><i class="${iconoEnlace(e.icono)}"></i></div>
            <div class="flex-1 min-w-[180px]">
                <p class="text-sm font-semibold text-stone-900">${esc(e.titulo)} <span class="chip bg-bosque-50 text-bosque-800 ml-1">${esc(nombreCab(e.cabana_id))}</span></p>
                <a href="${esc(urlSegura(e.url))}" target="_blank" rel="noopener noreferrer" class="text-xs text-bosque-700 hover:underline break-all">${esc(e.url)}</a>
            </div>
            <div class="flex gap-1.5">
                <button class="btn btn-s" data-enl="subir" data-id="${e.id}" title="Subir"><i class="fa-solid fa-arrow-up"></i></button>
                <button class="btn btn-s" data-enl="activo" data-id="${e.id}" title="${e.activo ? 'Ocultar' : 'Mostrar'}"><i class="fa-solid ${e.activo ? 'fa-eye-slash' : 'fa-eye'}"></i></button>
                <button class="btn btn-s" data-enl="editar" data-id="${e.id}"><i class="fa-solid fa-pen"></i></button>
                <button class="btn btn-d" data-enl="borrar" data-id="${e.id}"><i class="fa-solid fa-trash"></i></button>
            </div>
        </div>`).join('');
}

function limpiarFormEnlace() {
    $('form-enlace').reset(); $('enl-id').value = '';
    $('enl-cancelar').classList.add('hidden');
}
$('enl-cancelar').addEventListener('click', limpiarFormEnlace);
$('enl-icono').addEventListener('change', () => {
    const t = $('enl-titulo');
    if (!t.value.trim()) t.value = (ICONOS_ENLACE[$('enl-icono').value] || {}).nombre || '';
});

$('form-enlace').addEventListener('submit', e => {
    e.preventDefault();
    guardando($('enl-guardar'), async () => {
    const url = $('enl-url').value.trim();
    if (!urlSegura(url)) return showToast('La URL debe empezar con https://', 'warning');
    const id = $('enl-id').value;
    const d = {
        cabana_id: $('enl-cabana').value || null, icono: $('enl-icono').value,
        titulo: $('enl-titulo').value.trim(), url
    };
    let resp;
    if (id) resp = await cabDb.from('cab_enlaces').update(d).eq('id', id).select().single();
    else {
        d.orden = A.enlaces.filter(x => (x.cabana_id || null) === d.cabana_id).length + 1;
        resp = await cabDb.from('cab_enlaces').insert(d).select().single();
    }
    if (resp.error) return showToast(msgError(resp.error), 'error');
    if (id) Object.assign(A.enlaces.find(x => x.id === id), resp.data); else A.enlaces.push(resp.data);
    limpiarFormEnlace(); renderTodo(); showToast('Enlace guardado');
        return true;
    });
});

$('enl-lista').addEventListener('click', async ev => {
    const b = ev.target.closest('[data-enl]');
    if (!b) return;
    const e = A.enlaces.find(x => x.id === b.dataset.id);
    if (!e) return;
    const acc = b.dataset.enl;
    if (acc === 'editar') {
        $('enl-id').value = e.id; $('enl-cabana').value = e.cabana_id || ''; $('enl-icono').value = e.icono;
        $('enl-titulo').value = e.titulo; $('enl-url').value = e.url;
        $('enl-cancelar').classList.remove('hidden');
        $('form-enlace').scrollIntoView({ behavior: 'smooth' });
    } else if (acc === 'activo') {
        const { error } = await cabDb.from('cab_enlaces').update({ activo: !e.activo }).eq('id', e.id);
        if (error) return showToast(msgError(error), 'error');
        e.activo = !e.activo; renderEnlaces(); avisarPaginas();
    } else if (acc === 'borrar') {
        if (!confirm(`¿Eliminar el enlace "${e.titulo}"?`)) return;
        const { error } = await cabDb.from('cab_enlaces').delete().eq('id', e.id);
        if (error) return showToast(msgError(error), 'error');
        A.enlaces = A.enlaces.filter(x => x.id !== e.id); renderTodo();
    } else if (acc === 'subir') {
        const grupo = A.enlaces.filter(x => (x.cabana_id || null) === (e.cabana_id || null)).sort((a, b) => a.orden - b.orden);
        const i = grupo.indexOf(e);
        if (i <= 0) return;
        grupo.splice(i, 1); grupo.splice(i - 1, 0, e);
        const updates = grupo.map((x, k) => ({ x, orden: k + 1 })).filter(o => o.x.orden !== o.orden);
        for (const o of updates) {
            const { error } = await cabDb.from('cab_enlaces').update({ orden: o.orden }).eq('id', o.x.id);
            if (error) return showToast(msgError(error), 'error');
            o.x.orden = o.orden;
        }
        renderEnlaces(); avisarPaginas();
    }
});

// ============================================================
// CONTACTO Y TEXTOS
// ============================================================
function renderAjustes() {
    // Si estás escribiendo algo sin guardar, no se te borra al llegar datos nuevos
    if (typeof ajSucio !== 'undefined' && ajSucio) { renderChecklist(true); return; }
    const a = A.ajustes || {};
    $('aj-whatsapp').value = a.whatsapp ? '+' + soloDigitos(a.whatsapp) : '';
    $('aj-email').value = a.email || '';
    $('aj-nombre').value = a.nombre_sitio || '';
    $('aj-direccion').value = a.direccion || '';
    $('aj-lat').value = a.gps_lat ?? '';
    $('aj-lng').value = a.gps_lng ?? '';
    moverMarcador(true);
    $('aj-politica').value = a.politica_uso || '';
    $('aj-contrato').value = a.contrato_reserva || '';
    $('aj-abono').value = a.abono_pct ?? 30;
    $('aj-plazo').value = a.plazo_abono_horas ?? 24;
    // Los datos bancarios viven en cab_privado (no son públicos)
    const dp = (A.privado && A.privado.datos_pago) || a.datos_pago || '';
    $('aj-datos-pago').value = dp;
    cargarBanco(dp);
    pintarRapidos();
    ejemploAbono();
    renderCorreo();
    $('aj-version').textContent = a.textos_actualizados ? '(Vigentes desde el ' + new Date(a.textos_actualizados).toLocaleDateString('es-CL') + '.)' : '';
    actualizarWaTest();
    validarContacto();
    renderChecklist();
}

// ============================================================
// CONTACTO Y TEXTOS: más fácil de completar
// ============================================================
const $v = id => ($(id).value || '').trim();

// ---- Cuenta bancaria con campos separados
function initBanco() {
    $('bco-banco').innerHTML = '<option value="">Elige tu banco…</option>' + BANCOS_CL.map(b => `<option>${esc(b)}</option>`).join('') + '<option value="__otro">Otro banco…</option>';
    $('bco-tipo').innerHTML = TIPOS_CUENTA.map(t => `<button type="button" class="tipo-op" data-tipo="${esc(t)}">${esc(t)}</button>`).join('');
    $('bco-tipo').addEventListener('click', e => {
        const b = e.target.closest('[data-tipo]'); if (!b) return;
        $('bco-tipo').dataset.valor = b.dataset.tipo;
        pintarTipo(); sincronizarBanco(); marcarSucio();
    });
    $('bco-banco').addEventListener('change', () => {
        $('bco-banco-otro').classList.toggle('hidden', $('bco-banco').value !== '__otro');
        if ($('bco-banco').value === '__otro') $('bco-banco-otro').focus();
        // Cuenta RUT solo existe en BancoEstado: sugerirla
        if ($('bco-banco').value === 'BancoEstado' && !$('bco-tipo').dataset.valor) { $('bco-tipo').dataset.valor = 'Cuenta RUT'; pintarTipo(); }
        sincronizarBanco();
    });
    $('bco-numero').addEventListener('input', e => { e.target.value = e.target.value.replace(/[^0-9-]/g, ''); });
    $('bco-rut').addEventListener('input', e => {
        const ini = e.target.value;
        const f = formatearRut(ini);
        if (f !== ini) e.target.value = f;
        validarRut();
    });
    $('bco-rut').addEventListener('blur', validarRut);
    $('bco-correo-copiar').addEventListener('click', () => { $('bco-correo').value = $v('aj-email'); sincronizarBanco(); marcarSucio(); });
    ['bco-banco-otro', 'bco-numero', 'bco-rut', 'bco-titular', 'bco-correo', 'bco-nota'].forEach(id => $(id).addEventListener('input', sincronizarBanco));
}
function pintarTipo() {
    const v = $('bco-tipo').dataset.valor || '';
    $('bco-tipo').querySelectorAll('[data-tipo]').forEach(b => b.classList.toggle('on', b.dataset.tipo === v));
}
function bancoElegido() { return $('bco-banco').value === '__otro' ? $v('bco-banco-otro') : $('bco-banco').value; }
function datosBanco() {
    return { banco: bancoElegido(), tipo: $('bco-tipo').dataset.valor || '', numero: $v('bco-numero'), titular: $v('bco-titular'),
             rut: $v('bco-rut'), correo: $v('bco-correo'), nota: $v('bco-nota') };
}
function camposBancoFaltantes() {
    const d = datosBanco(), f = [];
    if (!d.banco) f.push('banco'); if (!d.tipo) f.push('tipo de cuenta'); if (!d.numero) f.push('número de cuenta');
    if (!d.titular) f.push('titular'); if (!d.rut) f.push('RUT');
    return f;
}
function cargarBanco(texto) {
    const d = leerDatosPago(texto);
    const conocido = BANCOS_CL.find(b => b.toLowerCase().replace(/\s/g, '') === d.banco.toLowerCase().replace(/\s/g, ''));
    $('bco-banco').value = conocido || (d.banco ? '__otro' : '');
    $('bco-banco-otro').value = conocido ? '' : d.banco;
    $('bco-banco-otro').classList.toggle('hidden', $('bco-banco').value !== '__otro');
    const tipo = TIPOS_CUENTA.find(t => t.toLowerCase() === d.tipo.toLowerCase()) || d.tipo;
    $('bco-tipo').dataset.valor = tipo;
    pintarTipo();
    $('bco-numero').value = d.numero; $('bco-titular').value = d.titular;
    $('bco-rut').value = d.rut ? formatearRut(d.rut) : ''; $('bco-correo').value = d.correo; $('bco-nota').value = d.nota;
    validarRut();
    sincronizarBanco(true);
}
function validarRut() {
    const r = $v('bco-rut'), ay = $('bco-rut-ayuda');
    if (!r) { ay.textContent = ''; return; }
    const ok = rutValido(r);
    ay.className = 'text-[11px] mt-1 font-semibold ' + (ok ? 'text-emerald-700' : 'text-red-700');
    ay.innerHTML = ok ? '<i class="fa-solid fa-check"></i> RUT válido' : (limpiarRut(r).length < 8 ? 'Sigue escribiendo…' : '<i class="fa-solid fa-xmark"></i> Revisa el RUT (el dígito verificador no calza)');
}
function sincronizarBanco(sinMarcar) {
    const d = datosBanco();
    const texto = armarDatosPago(d);
    $('aj-datos-pago').value = texto;
    $('bco-vista').innerHTML = `<p class="font-bold mb-1"><i class="fa-solid fa-money-bill-transfer mr-1"></i>Para confirmar tu reserva, transfiere el abono a:</p>` + htmlDatosPago(texto, false);
    const falta = camposBancoFaltantes();
    const conAbono = (parseInt($('aj-abono').value, 10) || 0) > 0;
    const est = $('banco-estado');
    est.className = 'chip ' + (!falta.length ? 'est-confirmada' : conAbono ? 'est-pendiente' : 'bg-stone-100 text-stone-500');
    est.textContent = !falta.length ? '✓ Completa' : conAbono ? `Falta: ${falta.join(', ')}` : 'No se usa (sin abono)';
    $('banco-box').className = 'rounded-2xl border-2 p-4 space-y-4 ' + (!falta.length ? 'border-emerald-200 bg-emerald-50/30' : conAbono ? 'border-amber-300 border-dashed' : 'border-stone-200 border-dashed opacity-70');
    if (!sinMarcar) renderChecklist(true);
}

// ---- Botones rápidos (30%, 24 h…)
function pintarRapidos() {
    document.querySelectorAll('[data-rapido]').forEach(g => {
        const v = $(g.dataset.rapido).value;
        g.querySelectorAll('[data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === String(parseInt(v, 10))));
    });
}
document.querySelectorAll('[data-rapido]').forEach(g => g.addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    const inp = $(g.dataset.rapido);
    inp.value = b.dataset.v;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
}));
['aj-abono', 'aj-plazo'].forEach(id => $(id).addEventListener('input', () => { pintarRapidos(); sincronizarBanco(); }));

// ---- Avisos al escribir
function validarContacto() {
    const wa = soloDigitos($('aj-whatsapp').value), ay = $('aj-wa-ayuda');
    const okWa = wa.length >= 10 && wa.length <= 15;
    ay.className = 'text-[11px] mt-1 ' + (!wa ? 'text-stone-500' : okWa ? 'text-emerald-700' : 'text-red-700');
    if (!wa) ay.innerHTML = 'Con código de país, ej: +56 9 1234 5678.';
    else if (!okWa) ay.innerHTML = '<i class="fa-solid fa-xmark"></i> Falta el código de país o hay dígitos de más (ej: +56 9 1234 5678).';
    else ay.innerHTML = `<i class="fa-solid fa-check"></i> Correcto: +${wa}. <a href="${esc(linkWhatsApp(wa, 'Prueba desde el panel de cabañas'))}" target="_blank" rel="noopener" class="underline font-semibold">Probar que abre bien</a>`;
    const em = $v('aj-email'), ae = $('aj-email-ayuda');
    const okEm = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em);
    ae.className = 'text-[11px] mt-1 ' + (!em ? 'text-stone-500' : okEm ? 'text-emerald-700' : 'text-red-700');
    ae.innerHTML = !em ? 'Se muestra en el pie de la página.' : okEm ? '<i class="fa-solid fa-check"></i> Correcto.' : '<i class="fa-solid fa-xmark"></i> Revisa el correo (falta @ o el dominio).';
}
['aj-whatsapp', 'aj-email'].forEach(id => $(id).addEventListener('input', validarContacto));

// ---- Cambios sin guardar
let ajSucio = false;
function marcarSucio() {
    if (ajSucio) return;
    ajSucio = true;
    $('aj-sucio').className = 'text-xs font-semibold text-amber-700';
    $('aj-sucio').innerHTML = '<i class="fa-solid fa-circle-exclamation mr-1"></i>Tienes cambios sin guardar';
}
function marcarGuardado() {
    ajSucio = false;
    $('aj-sucio').className = 'text-xs text-stone-500';
    $('aj-sucio').innerHTML = '<i class="fa-regular fa-circle-check text-emerald-600 mr-1"></i>Todo guardado';
}
$('form-ajustes').addEventListener('input', marcarSucio);
$('form-ajustes').addEventListener('change', marcarSucio);
window.addEventListener('beforeunload', e => { if (ajSucio) { e.preventDefault(); e.returnValue = ''; } });

// ---- Ir a un paso (y al campo que falta)
function irAPaso(paso, campo) {
    if (A.tab !== 'ajustes') cambiarTab('ajustes');
    setTimeout(() => {
        const el = $(paso);
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        el.classList.add('ring-2', 'ring-madera-400');
        setTimeout(() => el.classList.remove('ring-2', 'ring-madera-400'), 1800);
        const f = campo ? $(campo) : [...el.querySelectorAll('input:not([type=hidden]):not(.hidden), select')].find(x => !x.value);
        if (f) setTimeout(() => f.focus({ preventScroll: true }), 500);
    }, 50);
}

// ---- Lista de lo que falta
function renderChecklist(desdeFormulario) {
    if (!$('aj-checklist')) return;
    // con lo escrito en pantalla (aunque no esté guardado) o lo guardado
    const usaForm = desdeFormulario || ajSucio;
    const a = A.ajustes || {};
    const wa = usaForm ? soloDigitos($('aj-whatsapp').value) : soloDigitos(a.whatsapp);
    const email = usaForm ? $v('aj-email') : (a.email || '');
    const dir = usaForm ? $v('aj-direccion') : (a.direccion || '');
    const lat = usaForm ? $v('aj-lat') : a.gps_lat;
    const abono = usaForm ? (parseInt($('aj-abono').value, 10) || 0) : (a.abono_pct || 0);
    const bancoOk = !camposBancoFaltantes().length;
    const fotosEjemplo = A.cabanas.filter(c => c.activa && c.fotos.some(f => /unsplash\.com/.test(f.url || '')));
    const notif = PWA.estado() === 'permitido' && localStorage.getItem('cab-notif-endpoint');
    const items = [
        { ok: wa.length >= 10, txt: 'Número de WhatsApp', ir: () => irAPaso('paso-contacto', 'aj-whatsapp') },
        { ok: /@/.test(email), txt: 'Correo de contacto', ir: () => irAPaso('paso-contacto', 'aj-email') },
        { ok: !!dir, txt: 'Dirección', ir: () => irAPaso('paso-ubicacion', 'aj-direccion') },
        { ok: lat !== '' && lat != null, txt: 'Punto exacto en el mapa', ir: () => irAPaso('paso-ubicacion') },
        { ok: !abono || bancoOk, txt: abono ? 'Datos de tu cuenta bancaria (para el abono)' : 'Datos bancarios (no hacen falta sin abono)', ir: () => irAPaso('paso-pagos') },
        { ok: !fotosEjemplo.length, txt: fotosEjemplo.length ? `Fotos reales en ${fotosEjemplo.length} cabaña(s) (todavía tienen fotos de ejemplo)` : 'Fotos reales de las cabañas', ir: () => cambiarTab('cabanas') },
        { ok: !!notif, txt: 'Notificaciones activas en este dispositivo', ir: () => dialogoNotificaciones(), opcional: true },
        { ok: correoListo(), txt: 'Correo automático al cliente', ir: () => irAPaso('paso-correo'), opcional: true }
    ];
    const req = items.filter(i => !i.opcional), hechos = req.filter(i => i.ok).length;
    const pct = Math.round(hechos * 100 / req.length);
    const listo = hechos === req.length;
    $('aj-checklist').innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h3 class="font-bold text-bosque-950">${listo ? '<i class="fa-solid fa-circle-check text-emerald-600 mr-1"></i>¡Tu página está lista!' : '<i class="fa-solid fa-list-check text-madera-600 mr-1"></i>Lo que falta para dejar tu página lista'}</h3>
            <span class="text-sm font-semibold text-stone-700">${hechos} de ${req.length}</span>
        </div>
        <div class="h-2.5 rounded-full bg-stone-100 overflow-hidden mb-3"><div class="h-full rounded-full transition-all" style="width:${pct}%;background:${listo ? '#059669' : '#b2713c'}"></div></div>
        <ul class="grid grid-cols-1 md:grid-cols-2 gap-1.5">
            ${items.map((it, i) => `<li class="flex items-center justify-between gap-2 rounded-xl px-3 py-2 ${it.ok ? 'bg-emerald-50/60' : it.opcional ? 'bg-stone-50' : 'bg-amber-50'}">
                <span class="text-sm ${it.ok ? 'text-emerald-800' : 'text-stone-800'}"><i class="fa-solid ${it.ok ? 'fa-circle-check text-emerald-600' : it.opcional ? 'fa-circle text-stone-300' : 'fa-circle-exclamation text-amber-600'} mr-1.5"></i>${esc(it.txt)}${it.opcional && !it.ok ? ' <span class="text-[11px] text-stone-400">(recomendado)</span>' : ''}</span>
                ${it.ok ? '' : `<button type="button" class="btn ${it.opcional ? 'btn-s' : 'btn-p'} !py-1 !px-2.5 shrink-0" data-chk="${i}">Completar</button>`}
            </li>`).join('')}
        </ul>`;
    $('aj-checklist').querySelectorAll('[data-chk]').forEach(b => b.addEventListener('click', () => items[+b.dataset.chk].ir()));
    // marcar los pasos completos
    $('paso-contacto').classList.toggle('completo', wa.length >= 10 && /@/.test(email));
    $('paso-ubicacion').classList.toggle('completo', !!dir && lat !== '' && lat != null);
    $('paso-pagos').classList.toggle('completo', !abono || bancoOk);
    $('paso-correo').classList.toggle('completo', correoListo());
}
['aj-whatsapp', 'aj-email', 'aj-direccion', 'aj-lat', 'aj-lng'].forEach(id => $(id).addEventListener('input', () => renderChecklist(true)));
initBanco();
function actualizarWaTest() {
    if (!$('aj-wa-test')) return;     // el aviso de validación ya trae su propio enlace
    const l = linkWhatsApp($('aj-whatsapp').value, 'Prueba desde el panel de cabañas');
    $('aj-wa-test').href = l || '#';
    $('aj-wa-test').classList.toggle('hidden', !l);
}
$('aj-whatsapp').addEventListener('input', actualizarWaTest);

document.querySelectorAll('[data-preview]').forEach(b => b.addEventListener('click', () => {
    const aj = { ...A.ajustes, whatsapp: soloDigitos($('aj-whatsapp').value), email: $('aj-email').value.trim(), nombre_sitio: $('aj-nombre').value.trim() };
    abrirModal('Vista previa', `<div class="max-h-[65vh] overflow-y-auto space-y-1">${textoLegalHTML($(b.dataset.preview).value, aj)}</div>`);
}));

$('form-ajustes').addEventListener('submit', e => {
    e.preventDefault();
    guardando(document.querySelector('#aj-barra button[type=submit]'), async () => {
    sincronizarBanco();
    const wa = soloDigitos($('aj-whatsapp').value);
    if (wa && (wa.length < 10 || wa.length > 15)) return showToast('El WhatsApp debe incluir código de país, ej: +56 9 1234 5678', 'warning');
    if (!wa && !confirm('No hay número de WhatsApp: los huéspedes no podrán enviarte su solicitud por ese medio. ¿Guardar igual?')) return;
    const num = v => v === '' ? null : Number(v);
    const d = {
        id: 1, whatsapp: wa, email: $('aj-email').value.trim(), nombre_sitio: $('aj-nombre').value.trim() || 'Refugio del Llanquihue',
        direccion: $('aj-direccion').value.trim(), gps_lat: num($('aj-lat').value), gps_lng: num($('aj-lng').value),
        politica_uso: $('aj-politica').value.replace(/\r/g, ''), contrato_reserva: $('aj-contrato').value.replace(/\r/g, ''),
        abono_pct: Math.min(Math.max(parseInt($('aj-abono').value, 10) || 0, 0), 100),
        datos_pago: '',      // ya no se guarda aquí (era público): va a cab_privado
        plazo_abono_horas: Math.min(Math.max(parseInt($('aj-plazo').value, 10) || 0, 0), 168)
    };
    if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) { irAPaso('paso-contacto', 'aj-email'); return showToast('Revisa el correo de contacto.', 'warning'); }
    sincronizarBanco(true);
    const falta = d.abono_pct ? camposBancoFaltantes() : [];
    if (falta.length && !confirm(`Pediste un abono del ${d.abono_pct}% pero faltan datos de tu cuenta: ${falta.join(', ')}.\n\nSin ellos el huésped no sabrá dónde transferir. ¿Guardar igual?`)) { irAPaso('paso-pagos'); return; }
    const rut = $('bco-rut').value.trim();
    if (rut && !rutValido(rut) && !confirm('El RUT del titular no parece válido (dígito verificador). ¿Guardar igual?')) { irAPaso('paso-pagos', 'bco-rut'); return; }
    const textosCambian = A.ajustes && (d.politica_uso !== (A.ajustes.politica_uso || '') || d.contrato_reserva !== (A.ajustes.contrato_reserva || ''));
    if (textosCambian && !confirm('Cambiaste la política o el contrato. Las reservas nuevas se harán con el texto nuevo (las anteriores conservan el que aceptaron). ¿Continuar?')) return;
    const datosPago = $('aj-datos-pago').value.replace(/\r/g, '').trim();
    const rp = await cabDb.from('cab_privado').update({ datos_pago: datosPago }).eq('id', 1).select().single();
    if (rp.error) return showToast(/datos_pago/.test(rp.error.message) ? 'Falta actualizar la base: vuelve a correr cabanas_setup.sql en Supabase.' : msgError(rp.error), 'error');
    A.privado = rp.data;
    const { data, error } = await cabDb.from('cab_ajustes').upsert(d).select().single();
    if (error) return showToast(/abono_pct|datos_pago/.test(error.message) ? 'Falta actualizar la base: vuelve a correr cabanas_setup.sql en Supabase.' : msgError(error), 'error');
    A.ajustes = data; marcarGuardado(); renderAjustes(); avisarPaginas(); showToast('Ajustes guardados. La página ya muestra los cambios.');
        return true;
    });
});

$('btn-cambiar-clave').addEventListener('click', () => {
    guardando($('btn-cambiar-clave'), async () => {
    const clave = $('nueva-clave').value.trim();
    if (!/^\d{6}$/.test(clave)) return showToast('La clave debe tener 6 números.', 'warning');
    const { error } = await cabDb.auth.updateUser({ password: clave });
    if (error) return showToast(msgError(error), 'error');
    $('nueva-clave').value = '';
    showToast('Clave cambiada. Úsala la próxima vez que entres.');
        return true;
    });
});

// ============================================================
// CALENDARIO MENSUAL (como un calendario normal: semanas × días)
// Se eligen las cabañas a mostrar; cada cabaña tiene su color.
// ============================================================
A.calMes = hoyISO().slice(0, 7);
A.calCabs = null;   // Set de ids seleccionados (null = todas)
const PALETA = [
    { fondo: '#2a5040', claro: '#e0ece5' }, { fondo: '#b2713c', claro: '#f5efe3' }, { fondo: '#2563eb', claro: '#dbeafe' },
    { fondo: '#9333ea', claro: '#f3e8ff' }, { fondo: '#db2777', claro: '#fce7f3' }, { fondo: '#0891b2', claro: '#cffafe' },
    { fondo: '#ca8a04', claro: '#fef9c3' }, { fondo: '#dc2626', claro: '#fee2e2' }
];
const colorCab = id => PALETA[Math.max(A.cabanas.findIndex(c => c.id === id), 0) % PALETA.length];
const DIAS_SEM = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function cabsVisibles() {
    if (!A.calCabs) return A.cabanas.map(c => c.id);
    return A.cabanas.map(c => c.id).filter(id => A.calCabs.has(id));
}

function renderSelectorCabanas() {
    const vis = new Set(cabsVisibles());
    const todas = vis.size === A.cabanas.length;
    $('cal-cabanas').innerHTML =
        `<button type="button" data-cal-todas class="px-3 py-1.5 rounded-full text-xs font-bold border ${todas ? 'bg-bosque-800 text-white border-bosque-800' : 'bg-white text-stone-600 border-stone-300'}">Todas</button>` +
        A.cabanas.map(c => {
            const col = colorCab(c.id), on = vis.has(c.id);
            return `<button type="button" data-cal-cab="${esc(c.id)}" class="px-3 py-1.5 rounded-full text-xs font-bold border-2 flex items-center gap-1.5"
                style="${on ? `background:${col.fondo};color:#fff;border-color:${col.fondo}` : `background:#fff;color:#57534e;border-color:#d6d3d1`}">
                <i class="fa-solid ${on ? 'fa-square-check' : 'fa-square'}"></i>${esc(c.nombre)}</button>`;
        }).join('');
}

function renderCalendario() {
    renderSelectorCabanas();
    const [y, m] = A.calMes.split('-').map(Number);
    const nDias = new Date(y, m, 0).getDate();
    const hoy = hoyISO();
    const verCanc = $('cal-canceladas').checked;
    const vis = new Set(cabsVisibles());
    $('cal-titulo').textContent = `${MESES[m - 1]} ${y}`;
    const dia = d => `${A.calMes}-${String(d).padStart(2, '0')}`;
    const desfase = (new Date(y, m - 1, 1).getDay() + 6) % 7;   // lunes primero
    const res = A.reservas.filter(r => vis.has(r.cabana_id) && (verCanc || r.estado !== 'cancelada'))
                          .sort((a, b) => a.checkin.localeCompare(b.checkin));

    let html = `<div class="grid grid-cols-7 bg-stone-100 border-b border-stone-200">
        ${DIAS_SEM.map((d, i) => `<div class="py-2 text-center text-[11px] font-bold uppercase tracking-wider ${i >= 5 ? 'text-madera-700' : 'text-stone-500'}">${d}</div>`).join('')}
    </div><div class="grid grid-cols-7">`;
    const totalCeldas = Math.ceil((desfase + nDias) / 7) * 7;
    for (let i = 0; i < totalCeldas; i++) {
        const d = i - desfase + 1;
        if (d < 1 || d > nDias) { html += `<div class="min-h-[96px] bg-stone-50 border-r border-b border-stone-100"></div>`; continue; }
        const f = dia(d), esHoy = f === hoy;
        const noche = res.filter(r => r.checkin <= f && r.checkout > f);
        const bloq = (A.bloqueos || []).filter(b => vis.has(b.cabana_id) && b.desde <= f && b.hasta > f);
        const salen = res.filter(r => r.checkout === f);
        html += `<div data-cal-dia="${f}" class="min-h-[96px] p-1 border-r border-b border-stone-100 hover:bg-bosque-50/50 cursor-pointer ${i % 7 >= 5 ? 'bg-stone-50/60' : ''}">
            <div class="flex justify-between items-center mb-0.5">
                <span class="text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full ${esHoy ? 'bg-bosque-800 text-white' : 'text-stone-700'}">${d}</span>
                ${salen.length ? `<span class="text-[9px] text-stone-400" title="Salidas: ${esc(salen.map(r => r.nombre).join(', '))}"><i class="fa-solid fa-arrow-right-from-bracket"></i>${salen.length}</span>` : ''}
            </div>
            <div class="space-y-0.5">
            ${noche.map(r => {
                const col = colorCab(r.cabana_id);
                const inicio = r.checkin === f;
                const estilo = r.estado === 'pendiente' ? `background:${col.claro};color:${col.fondo};border:2px dashed ${col.fondo}`
                             : r.estado === 'confirmada' ? `background:${col.fondo};color:#fff;border:2px solid ${col.fondo}`
                             : r.estado === 'completada' ? `background:#e7e5e4;color:#57534e;border:2px solid #d6d3d1`
                             : `background:#fee2e2;color:#991b1b;border:2px solid #fecaca;text-decoration:line-through`;
                return `<button type="button" data-cal-res="${r.id}" style="${estilo}"
                    title="${esc(r.cabana_nombre)} · ${esc(r.nombre)} · ${fechaCL(r.checkin)} → ${fechaCL(r.checkout)} · ${ESTADOS[r.estado].txt}"
                    class="w-full text-left text-[10px] sm:text-[11px] leading-tight font-semibold rounded px-1 py-0.5 truncate">
                    ${inicio ? '<i class="fa-solid fa-right-to-bracket mr-0.5"></i>' : ''}${esc(r.nombre)}${r.estado === 'pendiente' && r.abono_comprobante ? ' <i class="fa-solid fa-receipt"></i>' : ''}</button>`;
            }).join('')}
            ${bloq.map(b => {
                const col = colorCab(b.cabana_id);
                return `<button type="button" data-cal-bloq="${b.id}" title="Bloqueado · ${esc(nombreCabana(b.cabana_id))} · ${esc(b.motivo || '')}"
                    style="background:repeating-linear-gradient(45deg,#e7e5e4 0 4px,#f5f5f4 4px 8px);color:#44403c;border:2px solid #d6d3d1;border-left:4px solid ${col.fondo}"
                    class="w-full text-left text-[10px] sm:text-[11px] leading-tight font-semibold rounded px-1 py-0.5 truncate">
                    <i class="fa-solid ${b.origen === 'ical' ? 'fa-arrows-rotate' : 'fa-lock'} mr-0.5"></i>${esc(b.motivo || 'Bloqueado')}</button>`;
            }).join('')}
            </div>
        </div>`;
    }
    html += `</div>`;
    $('cal-grilla').innerHTML = html;
    renderSync();
}

$('cal-cabanas').addEventListener('click', e => {
    const b = e.target.closest('[data-cal-cab], [data-cal-todas]');
    if (!b) return;
    if (b.hasAttribute('data-cal-todas')) A.calCabs = null;
    else {
        const actual = new Set(cabsVisibles());
        const id = b.dataset.calCab;
        // Si estaban todas, pinchar una = ver solo esa
        if (!A.calCabs) A.calCabs = new Set([id]);
        else { actual.has(id) ? actual.delete(id) : actual.add(id); A.calCabs = actual; }
        if (!A.calCabs.size || A.calCabs.size === A.cabanas.length) A.calCabs = null;
    }
    renderCalendario();
});

function moverMes(delta) {
    const [y, m] = A.calMes.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    A.calMes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    renderCalendario();
}
$('cal-prev').addEventListener('click', () => moverMes(-1));
$('cal-next').addEventListener('click', () => moverMes(1));
$('cal-hoy').addEventListener('click', () => { A.calMes = hoyISO().slice(0, 7); renderCalendario(); });
$('cal-canceladas').addEventListener('change', renderCalendario);
$('cal-grilla').addEventListener('click', ev => {
    const r = ev.target.closest('[data-cal-res]');
    if (r) return verReserva(r.dataset.calRes);
    const b = ev.target.closest('[data-cal-bloq]');
    if (b) return verBloqueo(b.dataset.calBloq);
    const d = ev.target.closest('[data-cal-dia]');
    if (d) elegirAccionDia(d.dataset.calDia);
});

// ============================================================
// DÍAS BLOQUEADOS Y SINCRONIZACIÓN CON AIRBNB / BOOKING
// ============================================================
A.bloqueos = []; A.fuentes = [];
const MOTIVOS = ['Airbnb', 'Booking', 'Mantención', 'Uso personal', 'Otro'];
const FUENTES = ['Airbnb', 'Booking', 'Vrbo', 'Google Calendar', 'Otra'];
function nombreCabana(id) { return (A.cabanas.find(c => c.id === id) || {}).nombre || id; }

async function cargarBloqueos() {
    const [b, f] = await Promise.all([
        cabDb.from('cab_bloqueos').select('*').gte('hasta', sumarDias(hoyISO(), -60)).order('desde'),
        cabDb.from('cab_ical_fuentes').select('*').order('creado')
    ]);
    A.bloqueos = b.error ? [] : (b.data || []);
    A.fuentes = f.error ? [] : (f.data || []);
    A.sinTablasBloqueo = !!(b.error || f.error);
}

function elegirAccionDia(fecha) {
    const [y, m, d] = fecha.split('-').map(Number);
    const nombre = new Date(y, m - 1, d).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' });
    abrirModal(`¿Qué quieres hacer el ${nombre}?`, `
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button type="button" id="dia-reserva" class="btn btn-p !py-4 !text-sm justify-center"><i class="fa-solid fa-calendar-plus"></i>Nueva reserva</button>
            <button type="button" id="dia-bloquear" class="btn btn-s !py-4 !text-sm justify-center"><i class="fa-solid fa-lock"></i>Bloquear días</button>
        </div>`);
    $('dia-reserva').onclick = () => editarReserva(null, { cabana_id: cabsVisibles()[0], checkin: fecha });
    $('dia-bloquear').onclick = () => dialogoBloquear({ cabana_id: cabsVisibles().length === 1 ? cabsVisibles()[0] : '', desde: fecha });
}

function dialogoBloquear(pre = {}) {
    if (A.sinTablasBloqueo) return showToast('Falta actualizar la base: vuelve a correr cabanas_setup.sql en Supabase.', 'warning');
    const desde = pre.desde || hoyISO();
    abrirModal('Bloquear días', `
    <form id="form-bloq" class="space-y-4">
        <div>
            <label class="etiqueta">Cabaña</label>
            <select name="cabana" class="campo">
                <option value="__todas">Todas las cabañas</option>
                ${A.cabanas.map(c => `<option value="${esc(c.id)}" ${c.id === pre.cabana_id ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}
            </select>
        </div>
        <div class="grid grid-cols-2 gap-3">
            <div><label class="etiqueta">Primer día bloqueado</label><input type="date" name="desde" class="campo" value="${desde}" required></div>
            <div><label class="etiqueta">Último día bloqueado</label><input type="date" name="ultimo" class="campo" value="${desde}" required></div>
        </div>
        <p id="bloq-resumen" class="text-xs text-stone-600"></p>
        <div>
            <label class="etiqueta">Motivo</label>
            <div class="flex flex-wrap gap-1.5" id="bloq-motivos">${MOTIVOS.map((m, i) => `<button type="button" class="tipo-op ${i === 0 ? 'on' : ''}" data-motivo="${m}">${m}</button>`).join('')}</div>
            <input name="detalle" class="campo mt-2" maxlength="80" placeholder="Detalle (opcional): ej. nombre del huésped de Airbnb">
        </div>
        <p id="bloq-aviso" class="hidden text-xs p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900"></p>
        <div class="flex justify-end gap-2 pt-2 border-t border-stone-100">
            <button type="button" class="btn btn-s" onclick="cerrarModal()">Volver</button>
            <button type="submit" class="btn btn-p !py-2.5"><i class="fa-solid fa-lock"></i>Bloquear</button>
        </div>
    </form>`);
    const f = $('form-bloq');
    let motivo = MOTIVOS[0];
    $('bloq-motivos').addEventListener('click', e => {
        const b = e.target.closest('[data-motivo]'); if (!b) return;
        motivo = b.dataset.motivo;
        $('bloq-motivos').querySelectorAll('[data-motivo]').forEach(x => x.classList.toggle('on', x === b));
    });
    const revisar = () => {
        if (f.ultimo.value < f.desde.value) f.ultimo.value = f.desde.value;
        const n = nochesEntre(f.desde.value, sumarDias(f.ultimo.value, 1));
        const cabs = f.cabana.value === '__todas' ? A.cabanas.map(c => c.id) : [f.cabana.value];
        $('bloq-resumen').innerHTML = `Se bloquean <strong>${n} día${n === 1 ? '' : 's'}</strong>: del ${fechaCL(f.desde.value)} al ${fechaCL(f.ultimo.value)} (nadie podrá reservar esas noches en ${cabs.length > 1 ? 'ninguna cabaña' : esc(nombreCabana(cabs[0]))}).`;
        const hasta = sumarDias(f.ultimo.value, 1);
        const cruces = A.reservas.filter(r => cabs.includes(r.cabana_id) && ['pendiente', 'confirmada'].includes(r.estado) && r.checkin < hasta && r.checkout > f.desde.value);
        $('bloq-aviso').classList.toggle('hidden', !cruces.length);
        $('bloq-aviso').innerHTML = cruces.length ? `<i class="fa-solid fa-triangle-exclamation mr-1"></i>Ojo: ya hay ${cruces.length} reserva(s) en esas fechas: ${cruces.map(r => `${esc(r.nombre)} (${fechaCL(r.checkin)}–${fechaCL(r.checkout)})`).join(', ')}. El bloqueo no las cancela.` : '';
    };
    ['change', 'input'].forEach(ev => f.addEventListener(ev, revisar));
    revisar();
    f.addEventListener('submit', e => {
        e.preventDefault();
        guardando(f.querySelector('button[type=submit]'), async () => {
            const hasta = sumarDias(f.ultimo.value, 1);
            const cabs = f.cabana.value === '__todas' ? A.cabanas.map(c => c.id) : [f.cabana.value];
            const texto = [motivo === 'Otro' ? '' : motivo, f.detalle.value.trim()].filter(Boolean).join(' · ') || 'Bloqueado';
            const filas = cabs.map(id => ({ cabana_id: id, desde: f.desde.value, hasta, motivo: texto, origen: 'manual' }));
            const { data, error } = await cabDb.from('cab_bloqueos').insert(filas).select();
            if (error) throw error;
            A.bloqueos.push(...data);
            cerrarModal(); renderCalendario(); avisarPaginas();
            showToast(`Listo: ${nochesEntre(f.desde.value, hasta)} día(s) bloqueado(s).`);
            return true;
        }, 'Bloqueado');
    });
}

function verBloqueo(id) {
    const b = A.bloqueos.find(x => x.id === id);
    if (!b) return;
    const ultimo = sumarDias(b.hasta, -1);
    const fuente = A.fuentes.find(x => x.id === b.fuente);
    abrirModal('Días bloqueados', `
        <div class="space-y-3 text-sm">
            <div class="bg-stone-50 rounded-xl p-3 border border-stone-200 space-y-1">
                <p><strong>${esc(nombreCabana(b.cabana_id))}</strong></p>
                <p>Del ${fechaCL(b.desde)} al ${fechaCL(ultimo)} (${nochesEntre(b.desde, b.hasta)} día${nochesEntre(b.desde, b.hasta) === 1 ? '' : 's'})</p>
                <p class="text-stone-600">Motivo: ${esc(b.motivo || '—')}</p>
            </div>
            ${b.origen === 'ical'
                ? `<p class="text-xs p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-900"><i class="fa-solid fa-arrows-rotate mr-1"></i>Viene del calendario de <strong>${esc(fuente ? fuente.nombre : 'otra página')}</strong> y se actualiza solo. Para liberarlo, hazlo en ${esc(fuente ? fuente.nombre : 'esa página')}.</p>`
                : `<div class="flex justify-end"><button type="button" id="bloq-borrar" class="btn btn-d !py-2.5"><i class="fa-solid fa-lock-open"></i>Desbloquear estos días</button></div>`}
        </div>`);
    if ($('bloq-borrar')) $('bloq-borrar').onclick = async () => {
        const { error } = await cabDb.from('cab_bloqueos').delete().eq('id', b.id);
        if (error) return showToast(msgError(error), 'error');
        A.bloqueos = A.bloqueos.filter(x => x.id !== b.id);
        cerrarModal(); renderCalendario(); avisarPaginas();
        showToast('Días desbloqueados: ya se pueden reservar.');
    };
}
$('cal-bloquear').addEventListener('click', () => dialogoBloquear({ cabana_id: cabsVisibles().length === 1 ? cabsVisibles()[0] : '' }));

// ---- Sincronización
function hace(f) {
    if (!f) return 'nunca';
    const min = Math.round((Date.now() - new Date(f)) / 60000);
    return min < 1 ? 'recién' : min < 60 ? `hace ${min} min` : min < 1440 ? `hace ${Math.round(min / 60)} h` : `hace ${Math.round(min / 1440)} días`;
}
function renderSync() {
    if (!$('sync-cabanas')) return;
    if (A.sinTablasBloqueo) { $('sync-cabanas').innerHTML = '<p class="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">Falta actualizar la base: vuelve a correr cabanas_setup.sql en Supabase.</p>'; return; }
    const clave = (A.privado || {}).ical_clave || '';
    $('sync-cabanas').innerHTML = A.cabanas.map(c => {
        const fs = A.fuentes.filter(f => f.cabana_id === c.id);
        const exp = clave ? `${location.origin}/api/ical?cabana=${encodeURIComponent(c.id)}&k=${clave}` : '';
        const col = colorCab(c.id);
        return `<div class="rounded-xl border border-stone-200 p-3 space-y-3" style="border-left:4px solid ${col.fondo}">
            <p class="font-bold text-sm text-stone-900">${esc(c.nombre)}</p>
            <div>
                <p class="text-[11px] font-bold uppercase tracking-wider text-stone-500 mb-1"><i class="fa-solid fa-download mr-1"></i>Importar (traer reservas de otras páginas)</p>
                ${fs.map(f => `<div class="flex flex-wrap items-center justify-between gap-2 py-1.5 border-b border-stone-100 text-xs">
                    <span><strong>${esc(f.nombre)}</strong> <span class="text-stone-400 break-all">${esc(f.url.slice(0, 48))}…</span></span>
                    <span class="flex items-center gap-2">${f.ultimo_error
                        ? `<span class="text-red-700"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(f.ultimo_error)}</span>`
                        : `<span class="text-emerald-700"><i class="fa-solid fa-check"></i> ${f.ultima_sync ? `${f.eventos} bloqueo(s) · ${hace(f.ultima_sync)}` : 'esperando la primera sincronización'}</span>`}
                        <button class="btn btn-d !py-1 !px-2" data-quitar-fuente="${f.id}" title="Quitar"><i class="fa-solid fa-xmark"></i></button></span>
                </div>`).join('')}
                <div class="flex flex-wrap gap-2 mt-2">
                    <select class="campo !py-2 !w-auto" data-fuente-nombre="${esc(c.id)}">${FUENTES.map(n => `<option>${n}</option>`).join('')}</select>
                    <input class="campo !py-2 flex-1 min-w-[200px]" data-fuente-url="${esc(c.id)}" placeholder="Pega aquí el enlace .ics de Airbnb/Booking">
                    <button type="button" class="btn btn-p" data-fuente-agregar="${esc(c.id)}"><i class="fa-solid fa-plus"></i>Agregar</button>
                </div>
            </div>
            <div>
                <p class="text-[11px] font-bold uppercase tracking-wider text-stone-500 mb-1"><i class="fa-solid fa-upload mr-1"></i>Exportar (para pegar en Airbnb/Booking)</p>
                ${exp ? `<div class="flex gap-2"><input class="campo !py-2 font-mono !text-[11px] flex-1" readonly value="${esc(exp)}">
                    <button type="button" class="btn btn-s" data-copiar="${esc(exp)}"><i class="fa-regular fa-copy pointer-events-none"></i>Copiar</button></div>`
                    : '<p class="text-xs text-amber-800">Falta actualizar la base (cabanas_setup.sql).</p>'}
            </div>
        </div>`;
    }).join('');
}
$('sync-cabanas').addEventListener('click', async e => {
    const ag = e.target.closest('[data-fuente-agregar]');
    const qu = e.target.closest('[data-quitar-fuente]');
    if (ag) {
        const id = ag.dataset.fuenteAgregar;
        const url = document.querySelector(`[data-fuente-url="${CSS.escape(id)}"]`).value.trim().replace(/^webcal:\/\//i, 'https://');
        const nombre = document.querySelector(`[data-fuente-nombre="${CSS.escape(id)}"]`).value;
        if (!/^https:\/\/\S+$/i.test(url)) return showToast('Pega el enlace completo del calendario (empieza con https://).', 'warning');
        if (/\/api\/ical\?/.test(url) && url.startsWith(location.origin)) return showToast('Ese es el enlace de ESTA página: va en Airbnb/Booking, no aquí.', 'warning');
        await guardando(ag, async () => {
            const { data, error } = await cabDb.from('cab_ical_fuentes').insert({ cabana_id: id, nombre, url }).select().single();
            if (error) throw error;
            A.fuentes.push(data); renderSync();
            await sincronizarAhora(true);
            return true;
        }, 'Agregado');
    }
    if (qu) {
        if (!confirm('¿Quitar este calendario? Se borrarán los días que había traído.')) return;
        const id = qu.dataset.quitarFuente;
        await cabDb.from('cab_bloqueos').delete().eq('origen', 'ical').eq('fuente', id);
        const { error } = await cabDb.from('cab_ical_fuentes').delete().eq('id', id);
        if (error) return showToast(msgError(error), 'error');
        A.fuentes = A.fuentes.filter(f => f.id !== id);
        A.bloqueos = A.bloqueos.filter(b => b.fuente !== id);
        renderSync(); renderCalendario(); avisarPaginas();
    }
});
async function sincronizarAhora(silencioso) {
    const { data, error } = await cabDb.rpc('cab_ical_pedir_sync', { p_forzar: true });
    if (error) { if (!silencioso) showToast(msgError(error), 'error'); return false; }
    if (!data) { if (!silencioso) showToast(A.fuentes.length ? 'No se pudo pedir la sincronización (¿está activada la extensión pg_net en Supabase?).' : 'Primero agrega el enlace de un calendario.', 'warning'); return false; }
    showToast('Sincronizando con los calendarios externos…');
    // la base llama a /api/ical por detrás: esperar unos segundos y recargar
    for (const ms of [4000, 6000, 8000]) {
        await new Promise(r => setTimeout(r, ms));
        await cargarBloqueos(); renderCalendario(); renderSync();
    }
    avisarPaginas();
    return true;
}
$('sync-ahora').addEventListener('click', e => guardando(e.currentTarget, () => sincronizarAhora(false), 'Listo'));

// ============================================================
// TEXTOS DE LA PÁGINA
// Los campos se arman leyendo index.html: cada elemento con data-t es un
// texto editable; su texto actual en la página es el "original".
// ============================================================
A.plantilla = null;
A.txImg = null;

async function cargarPlantilla() {
    if (A.plantilla) return A.plantilla;
    const html = await (await fetch('index.html', { cache: 'no-store' })).text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const grupos = [];
    doc.querySelectorAll('[data-t]').forEach(el => {
        const g = (el.closest('[data-tg]') || {}).dataset?.tg || 'Otros';
        let grupo = grupos.find(x => x.nombre === g);
        if (!grupo) { grupo = { nombre: g, items: [] }; grupos.push(grupo); }
        const def = el.textContent.replace(/\s+/g, ' ').trim();
        grupo.items.push({ key: el.dataset.t, label: el.dataset.tl || (def.length > 45 ? def.slice(0, 45) + '…' : def), def });
    });
    const horarios = [...doc.querySelectorAll('#arrival-time option')].map(o => o.value);
    const portada = (doc.getElementById('hero-img') || {}).getAttribute?.('src') || '';
    A.plantilla = { grupos, horarios, portada };
    return A.plantilla;
}

async function renderTextos() {
    let pl;
    try { pl = await cargarPlantilla(); }
    catch (e) { $('tx-campos').innerHTML = '<p class="text-sm text-red-700">No se pudo leer la página para armar los textos.</p>'; return; }
    const t = (A.ajustes && A.ajustes.textos) || {};
    A.txImg = t.img_portada || null;
    $('tx-portada-img').src = A.txImg || pl.portada;
    const campo = it => {
        const v = esc(t[it.key] || '');
        const largo = it.def.length > 70;
        return `<div>
            <label class="etiqueta">${esc(it.label)}</label>
            ${largo
                ? `<textarea data-tx="${it.key}" rows="3" class="campo" placeholder="${esc(it.def)}">${v}</textarea>`
                : `<input data-tx="${it.key}" class="campo" placeholder="${esc(it.def)}" value="${v}">`}
        </div>`;
    };
    const compartir = `
        <div class="bg-white rounded-2xl border border-stone-200 p-5">
            <h3 class="font-bold text-bosque-950 mb-1"><i class="fa-brands fa-whatsapp text-emerald-600 mr-1"></i>Al compartir el link (WhatsApp, Facebook, Google)</h3>
            <p class="text-xs text-stone-500 mb-3">La foto que se muestra es la de portada.</p>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div><label class="etiqueta">Título</label><input data-tx="titulo_pestana" class="campo" maxlength="90" placeholder="Refugio del Llanquihue | Cabañas & Check-in en Puerto Varas" value="${esc(t.titulo_pestana || '')}"></div>
                <div><label class="etiqueta">Descripción</label><input data-tx="descripcion_meta" class="campo" maxlength="200" placeholder="Cabañas en Puerto Varas. Revisa disponibilidad y coordina tu reserva por WhatsApp." value="${esc(t.descripcion_meta || '')}"></div>
            </div>
        </div>`;
    $('tx-campos').innerHTML = compartir + pl.grupos.map(g => `
        <div class="bg-white rounded-2xl border border-stone-200 p-5">
            <h3 class="font-bold text-bosque-950 mb-3">${esc(g.nombre)}</h3>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">${g.items.map(campo).join('')}</div>
            ${g.nombre === 'Sección Reserva' ? `
            <div class="mt-3">
                <label class="etiqueta">Horarios de llegada (uno por línea)</label>
                <textarea data-tx="horarios_llegada" rows="5" class="campo" placeholder="${esc(pl.horarios.join('\n'))}">${esc(t.horarios_llegada || '')}</textarea>
            </div>` : ''}
        </div>`).join('');
}

$('tx-portada-input').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
        const blob = await comprimirImagen(file, 1920, 0.85);
        const path = `portada/${Date.now()}.jpg`;
        const up = await cabDb.storage.from(CAB_BUCKET).upload(path, blob, { contentType: 'image/jpeg' });
        if (up.error) throw up.error;
        A.txImg = cabDb.storage.from(CAB_BUCKET).getPublicUrl(path).data.publicUrl;
        $('tx-portada-img').src = A.txImg;
        showToast('Foto subida. Pulsa "Guardar textos".');
    } catch (err) { showToast(msgError(err), 'error'); }
});
$('tx-portada-quitar').addEventListener('click', () => {
    A.txImg = null;
    $('tx-portada-img').src = (A.plantilla && A.plantilla.portada) || '';
    showToast('Se usará la foto original. Pulsa "Guardar textos".');
});

$('btn-guardar-textos').addEventListener('click', () => {
    guardando($('btn-guardar-textos'), async () => {
    // Se parte de lo guardado para no perder lo oculto, la tinaja, etc. (editor visual)
    const textos = { ...((A.ajustes && A.ajustes.textos) || {}) };
    document.querySelectorAll('[data-tx]').forEach(el => {
        const v = el.value.replace(/\r/g, '').trim();
        if (v) textos[el.dataset.tx] = v; else delete textos[el.dataset.tx];
    });
    if (A.txImg) textos.img_portada = A.txImg; else delete textos.img_portada;
    const btn = $('btn-guardar-textos'); btn.disabled = true;
    const { data, error } = await cabDb.from('cab_ajustes').update({ textos }).eq('id', 1).select().single();
    btn.disabled = false;
    if (error) return showToast(/textos/.test(error.message) ? 'Falta un paso en Supabase: corre la línea SQL de textos (ver README).' : msgError(error), 'error');
    A.ajustes = data;
    avisarPaginas();
    showToast('Textos guardados. Ya se ven en la página.');
        return true;
    });
});

// ---- Mapa para marcar la ubicación exacta (Leaflet + OpenStreetMap) ----
const MAPA_DEF = [-41.3178, -72.9854];   // Puerto Varas, si aún no hay ubicación
let mapaAdmin = null, marcadorAdmin = null;

function coordsForm() {
    const lat = parseFloat($('aj-lat').value), lng = parseFloat($('aj-lng').value);
    return isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null;
}
function fijarCoords(lat, lng) {
    $('aj-lat').value = lat.toFixed(6);
    $('aj-lng').value = lng.toFixed(6);
    marcarSucio(); renderChecklist(true);
    moverMarcador(false);
}
function moverMarcador(centrar) {
    if (!mapaAdmin) return;
    const c = coordsForm();
    if (!c) return;
    if (!marcadorAdmin) {
        marcadorAdmin = L.marker(c, { draggable: true }).addTo(mapaAdmin);
        marcadorAdmin.on('dragend', () => { const p = marcadorAdmin.getLatLng(); fijarCoords(p.lat, p.lng); });
    } else marcadorAdmin.setLatLng(c);
    if (centrar) mapaAdmin.setView(c, Math.max(mapaAdmin.getZoom(), 16));
}
function iniciarMapaAdmin() {
    if (typeof L === 'undefined') return;
    if (mapaAdmin) { mapaAdmin.invalidateSize(); return; }
    const c = coordsForm();
    mapaAdmin = L.map('mapa-admin').setView(c || MAPA_DEF, c ? 16 : 12);
    const calles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapaAdmin);
    const satelite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: '© Esri' });
    L.control.layers({ 'Mapa': calles, 'Satélite': satelite }).addTo(mapaAdmin);
    mapaAdmin.on('click', e => fijarCoords(e.latlng.lat, e.latlng.lng));
    moverMarcador(true);
}
['aj-lat', 'aj-lng'].forEach(id => $(id).addEventListener('change', () => moverMarcador(true)));

async function buscarLugar() {
    const q = $('mapa-buscar').value.trim();
    if (!q) return;
    try {
        const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=cl&q=' + encodeURIComponent(q));
        const d = await r.json();
        if (!d.length) return showToast('No se encontró ese lugar. Prueba con otro nombre o muévete en el mapa.', 'warning');
        mapaAdmin.setView([+d[0].lat, +d[0].lon], 16);
        showToast('Ahora pincha el punto exacto en el mapa.');
    } catch { showToast('No se pudo buscar. Muévete en el mapa a mano.', 'warning'); }
}
$('mapa-btn-buscar').addEventListener('click', buscarLugar);
$('mapa-buscar').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); buscarLugar(); } });
$('mapa-btn-yo').addEventListener('click', () => {
    if (!navigator.geolocation) return showToast('Este dispositivo no permite usar el GPS.', 'warning');
    navigator.geolocation.getCurrentPosition(
        p => { fijarCoords(p.coords.latitude, p.coords.longitude); moverMarcador(true); showToast('Ubicación tomada. Revisa el marcador y guarda.'); },
        () => showToast('No se pudo obtener la ubicación (revisa el permiso del GPS).', 'warning'),
        { enableHighAccuracy: true, timeout: 15000 });
});

// ============================================================
// ABONO, COMPROBANTE Y CORREO AUTOMÁTICO
// ============================================================
const MEDIOS = ['Transferencia', 'Efectivo', 'Tarjeta', 'Otro'];
function pctAbono() { const p = Number((A.ajustes || {}).abono_pct); return isFinite(p) ? Math.min(Math.max(p, 0), 100) : 0; }
function abonoDe(r) { return r.abono_pagado || r.abono_monto || 0; }
function saldoDe(r) { return Math.max((r.total || 0) - abonoDe(r), 0); }

function lineaCancelacion(r) {
    if (r.estado !== 'cancelada' || !r.cancelada_por) return '';
    const quien = r.cancelada_por === 'cliente' ? 'Cancelada <strong>por el cliente</strong>'
                : r.cancelada_por === 'sistema' ? '<strong>Anulada automáticamente</strong> (no llegó el comprobante del abono a tiempo)'
                : 'Cancelada por ti';
    const cuando = r.cancelada_at ? ' el ' + new Date(r.cancelada_at).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    let abono = '';
    if (r.abono_pagado) {
        if (r.reembolso_corresponde === false) abono = `<p class="mt-1 font-semibold text-red-800">Avisó con menos de 24 h: el abono de ${formatCLP(r.abono_pagado)} <u>NO se devuelve</u>.</p>`;
        else if (r.abono_devuelto) abono = `<p class="mt-1 font-semibold text-emerald-700"><i class="fa-solid fa-check"></i> Abono de ${formatCLP(r.abono_pagado)} devuelto.</p>`;
        else abono = `<p class="mt-1 font-semibold text-amber-800">Corresponde DEVOLVER el abono de ${formatCLP(r.abono_pagado)}.
            <button class="btn btn-s !py-1 !px-2 ml-1" data-res="devuelto" data-id="${r.id}"><i class="fa-solid fa-check"></i>Ya lo devolví</button></p>`;
    }
    return `<div class="text-xs rounded-lg p-2 bg-red-50 border border-red-100 text-red-900">
        <p><i class="fa-solid fa-ban mr-1"></i>${quien}${cuando}.${r.motivo_cancelacion ? ' Motivo: “' + esc(r.motivo_cancelacion) + '”' : ''}</p>${abono}</div>`;
}

function lineaPagos(r) {
    if (!r.abono_monto && !r.abono_pagado) return '';
    const ab = r.abono_pagado
        ? `<span class="text-emerald-700 font-semibold"><i class="fa-solid fa-check"></i> ${formatCLP(r.abono_pagado)} recibido${r.abono_fecha ? ' el ' + fechaCL(r.abono_fecha) : ''}${r.abono_medio ? ' (' + esc(r.abono_medio) + ')' : ''}</span>`
        : `<span class="text-amber-700 font-semibold">${formatCLP(r.abono_monto)} pendiente</span>`;
    const sal = r.saldo_pagado
        ? `<span class="text-emerald-700 font-semibold"><i class="fa-solid fa-check"></i> pagado</span>`
        : `<span class="text-stone-700 font-semibold">${formatCLP(saldoDe(r))}</span> <span class="text-stone-400">se paga al llegar</span>`;
    return `<div class="text-xs bg-amber-50/70 border border-amber-100 rounded-lg p-2 grid grid-cols-1 sm:grid-cols-2 gap-1">
        <p><i class="fa-solid fa-money-bill-transfer w-4 text-stone-400"></i> Abono: ${ab}</p>
        <p><i class="fa-solid fa-scale-balanced w-4 text-stone-400"></i> Saldo: ${sal}</p>
    </div>`;
}

function ejemploAbono() {
    const p = Math.min(Math.max(parseInt($('aj-abono').value, 10) || 0, 0), 100);
    $('aj-abono-ej').textContent = p ? `Ejemplo: en una reserva de ${formatCLP(200000)} el abono es ${formatCLP(200000 * p / 100)} y el saldo ${formatCLP(200000 - 200000 * p / 100)}.` : 'Sin abono: no se pide pago para reservar.';
}
$('aj-abono').addEventListener('input', ejemploAbono);

// Archivo del comprobante de abono (bucket privado → enlace temporal)
async function urlArchivoAbono(path) {
    const { data, error } = await cabDb.storage.from('abonos').createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
}
async function verArchivoAbono(r) {
    const w = reservarVentana();
    try { const u = await urlArchivoAbono(r.abono_comprobante); if (w) w.location.href = u; else window.open(u, '_blank'); }
    catch (err) { if (w) w.close(); showToast(msgError(err), 'error'); }
}

// Confirmar = revisar el comprobante del abono + registrar el pago + avisar
function dialogoConfirmar(r) {
    const sugerido = r.abono_monto || Math.round(r.total * pctAbono() / 100);
    const puedeCorreo = !!(r.email && correoListo());
    abrirModal(`Confirmar reserva ${r.codigo}`, `
    <form id="form-conf" class="space-y-4">
        <div class="text-sm bg-stone-50 rounded-xl p-3 border border-stone-200">
            <p><strong>${esc(r.nombre)}</strong> · ${esc(r.cabana_nombre)}</p>
            <p class="text-stone-600">${fechaCL(r.checkin)} → ${fechaCL(r.checkout)} · Total <strong>${formatCLP(r.total)}</strong> · Abono pedido <strong>${formatCLP(sugerido)}</strong></p>
        </div>

        <div class="rounded-xl border-2 p-3" id="conf-comp-box">
            <p class="text-xs font-bold uppercase tracking-wider text-stone-500 mb-2"><i class="fa-solid fa-receipt mr-1"></i>1. Comprobante del abono</p>
            <div id="conf-comp"></div>
            <label class="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-bosque-700 underline cursor-pointer">
                <i class="fa-solid fa-upload"></i><span id="conf-comp-lbl">${r.abono_comprobante ? 'Reemplazar comprobante' : 'Subir el comprobante que te mandó el cliente'}</span>
                <input type="file" id="conf-comp-file" accept="image/*,application/pdf" class="hidden">
            </label>
        </div>

        <div>
            <p class="text-xs font-bold uppercase tracking-wider text-stone-500 mb-2">2. Pago recibido</p>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div><label class="etiqueta">Abono recibido</label><input name="monto" type="number" min="0" class="campo" value="${sugerido}"></div>
                <div><label class="etiqueta">Fecha</label><input name="fecha" type="date" class="campo" value="${hoyISO()}"></div>
                <div><label class="etiqueta">Medio</label><select name="medio" class="campo">${MEDIOS.map(m => `<option>${m}</option>`).join('')}</select></div>
            </div>
            <p id="conf-saldo" class="text-sm text-bosque-900 mt-2"></p>
        </div>

        <label class="flex items-start gap-2 text-sm font-semibold bg-emerald-50 border border-emerald-200 rounded-xl p-3 cursor-pointer">
            <input type="checkbox" name="verificado" class="w-5 h-5 mt-0.5 accent-bosque-700">
            <span>Revisé el comprobante y el abono <u>llegó a mi cuenta</u>.</span>
        </label>

        <div class="space-y-1.5">
            <label class="flex items-start gap-2 text-sm ${puedeCorreo ? '' : 'opacity-60'}">
                <input type="checkbox" name="correo" class="w-4 h-4 mt-0.5 accent-bosque-700" ${puedeCorreo ? 'checked' : 'disabled'}>
                <span>Enviar comprobante de reserva por correo a <strong>${esc(r.email || 'sin correo')}</strong>
                ${!r.email ? '' : correoListo() ? '' : '<br><span class="text-xs text-amber-700">Falta conectar el correo automático (Contacto y textos).</span>'}</span>
            </label>
            <label class="flex items-center gap-2 text-sm ${soloDigitos(r.telefono) ? '' : 'opacity-60'}">
                <input type="checkbox" name="wa" class="w-4 h-4 accent-bosque-700" ${soloDigitos(r.telefono) ? 'checked' : 'disabled'}>
                Avisar por WhatsApp (se abre con el mensaje listo; solo pulsas enviar)
            </label>
        </div>
        <p id="conf-falta" class="text-xs text-red-700"></p>
        <div class="flex justify-end gap-2 pt-2 border-t border-stone-100">
            <button type="button" class="btn btn-s" onclick="cerrarModal()">Volver</button>
            <button type="submit" class="btn btn-p !py-2.5"><i class="fa-solid fa-check"></i>Confirmar reserva</button>
        </div>
    </form>`);

    const f = $('form-conf');
    const pintarComp = async () => {
        const box = $('conf-comp-box'), cont = $('conf-comp');
        if (!r.abono_comprobante) {
            box.className = 'rounded-xl border-2 p-3 border-amber-300 bg-amber-50';
            cont.innerHTML = `<p class="text-sm text-amber-900"><i class="fa-solid fa-triangle-exclamation mr-1"></i>El cliente todavía <strong>no sube</strong> el comprobante. Pídeselo por WhatsApp, o súbelo tú si ya te lo mandó.</p>`;
        } else {
            box.className = 'rounded-xl border-2 p-3 border-sky-200 bg-sky-50';
            cont.innerHTML = '<p class="text-xs text-stone-500">Cargando comprobante…</p>';
            try {
                const u = await urlArchivoAbono(r.abono_comprobante);
                cont.innerHTML = /\.pdf$/i.test(r.abono_comprobante)
                    ? `<a href="${esc(u)}" target="_blank" rel="noopener" class="btn btn-s"><i class="fa-regular fa-file-pdf text-red-600"></i>Abrir comprobante (PDF)</a>`
                    : `<a href="${esc(u)}" target="_blank" rel="noopener" title="Abrir en grande"><img src="${esc(u)}" alt="Comprobante" class="max-h-72 rounded-lg border border-stone-200 bg-white"></a>`;
            } catch (err) { cont.innerHTML = `<p class="text-xs text-red-700">${esc(msgError(err))}</p>`; }
        }
    };
    pintarComp();
    $('conf-comp-file').addEventListener('change', async e => {
        const file = e.target.files[0]; e.target.value = '';
        if (!file) return;
        $('conf-comp-lbl').textContent = 'Subiendo…';
        try {
            const esPdf = file.type === 'application/pdf';
            const blob = esPdf ? file : await comprimirImagen(file, 1800, 0.85);
            const path = `${r.codigo}/${Date.now()}-admin.${esPdf ? 'pdf' : 'jpg'}`;
            const up = await cabDb.storage.from('abonos').upload(path, blob, { contentType: esPdf ? 'application/pdf' : 'image/jpeg' });
            if (up.error) throw up.error;
            const { data, error } = await cabDb.from('cab_reservas').update({ abono_comprobante: path, abono_comprobante_at: new Date().toISOString() }).eq('id', r.id).select().single();
            if (error) throw error;
            Object.assign(r, data);
            $('conf-comp-lbl').textContent = 'Reemplazar comprobante';
            pintarComp(); validar();
        } catch (err) { $('conf-comp-lbl').textContent = 'Subir el comprobante'; showToast(msgError(err), 'error'); }
    });

    const btn = f.querySelector('button[type=submit]');
    const validar = () => {
        const monto = parseInt(f.monto.value, 10) || 0;
        const sinArchivoOk = f.medio.value === 'Efectivo' || monto === 0;
        let falta = '';
        if (!r.abono_comprobante && !sinArchivoOk) falta = 'Para confirmar, falta el comprobante del abono (o elige "Efectivo" si te pagaron en mano).';
        else if (!f.verificado.checked) falta = 'Marca que revisaste el comprobante y que el abono llegó.';
        $('conf-falta').textContent = falta;
        btn.disabled = !!falta;
        $('conf-saldo').innerHTML = `Saldo a pagar al llegar: <strong>${formatCLP(Math.max(r.total - monto, 0))}</strong>`;
    };
    ['input', 'change'].forEach(ev => f.addEventListener(ev, validar));
    validar();

    f.addEventListener('submit', async e => {
        e.preventDefault();
        if (btn.disabled) return;
        const conCorreo = f.correo.checked, conWa = f.wa.checked;
        const w = conWa ? reservarVentana() : null;     // en el mismo clic
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Confirmando…';
        const monto = parseInt(f.monto.value, 10) || 0;
        const { data, error } = await cabDb.from('cab_reservas').update({
            estado: 'confirmada', abono_pagado: monto, abono_fecha: f.fecha.value || null, abono_medio: f.medio.value,
            abono_monto: r.abono_monto || monto, abono_pct: r.total ? Math.round((r.abono_monto || monto) * 100 / r.total) : 0
        }).eq('id', r.id).select().single();
        if (error) { if (w) w.close(); btn.disabled = false; return showToast(msgError(error), 'error'); }
        Object.assign(r, data);
        cerrarModal(); renderTodo();
        showToast(`Reserva ${r.codigo} confirmada`);
        if (conWa) abrirEnVentana(w, linkWaHuesped(r), 'Avisar confirmación por WhatsApp');
        if (conCorreo) await enviarComprobante(r);
    });
}

// Cancelar = motivo + aviso por WhatsApp y correo
function dialogoCancelar(r) {
    const puedeCorreo = !!(r.email && correoListo());
    abrirModal(`Cancelar reserva ${r.codigo}`, `
    <form id="form-canc" class="space-y-4">
        <div class="text-sm bg-red-50 rounded-xl p-3 border border-red-200 text-red-900">
            <p><strong>${esc(r.nombre)}</strong> · ${esc(r.cabana_nombre)} · ${fechaCL(r.checkin)} → ${fechaCL(r.checkout)}</p>
            <p class="text-xs mt-1">Las fechas quedarán libres para otras reservas.${r.abono_pagado ? ` Este cliente pagó un abono de <strong>${formatCLP(r.abono_pagado)}</strong>.` : ''}</p>
        </div>
        <div><label class="etiqueta">Motivo (se le informa al cliente, opcional)</label>
            <textarea name="motivo" rows="2" maxlength="300" class="campo" placeholder="Ej: no recibimos el abono a tiempo"></textarea></div>
        <div class="space-y-1.5">
            <label class="flex items-center gap-2 text-sm ${soloDigitos(r.telefono) ? '' : 'opacity-60'}">
                <input type="checkbox" name="wa" class="w-4 h-4 accent-bosque-700" ${soloDigitos(r.telefono) ? 'checked' : 'disabled'}>
                Avisar por WhatsApp a ${esc(r.telefono || 'sin teléfono')} (se abre con el mensaje listo; solo pulsas enviar)
            </label>
            <label class="flex items-center gap-2 text-sm ${puedeCorreo ? '' : 'opacity-60'}">
                <input type="checkbox" name="correo" class="w-4 h-4 accent-bosque-700" ${puedeCorreo ? 'checked' : 'disabled'}>
                Avisar por correo a ${esc(r.email || 'sin correo')}${r.email && !correoListo() ? ' <span class="text-xs text-amber-700">(conecta el correo automático)</span>' : ''}
            </label>
        </div>
        <div class="flex justify-end gap-2 pt-2 border-t border-stone-100">
            <button type="button" class="btn btn-s" onclick="cerrarModal()">Volver</button>
            <button type="submit" class="btn btn-d !py-2.5"><i class="fa-solid fa-ban"></i>Cancelar reserva</button>
        </div>
    </form>`);
    const f = $('form-canc');
    f.addEventListener('submit', async e => {
        e.preventDefault();
        const conWa = f.wa.checked, conCorreo = f.correo.checked;
        const w = conWa ? reservarVentana() : null;     // en el mismo clic
        const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Cancelando…';
        const { data, error } = await cabDb.from('cab_reservas').update({ estado: 'cancelada', motivo_cancelacion: f.motivo.value.trim(), cancelada_por: 'admin',
                     cancelada_at: new Date().toISOString(), reembolso_corresponde: r.abono_pagado ? true : null }).eq('id', r.id).select().single();
        if (error) { if (w) w.close(); btn.disabled = false; return showToast(/motivo_cancelacion/.test(error.message) ? 'Falta actualizar la base: vuelve a correr cabanas_setup.sql.' : msgError(error), 'error'); }
        Object.assign(r, data);
        cerrarModal(); renderTodo();
        showToast(`Reserva ${r.codigo} cancelada`);
        if (conWa) abrirEnVentana(w, linkWaHuesped(r), 'Avisar cancelación por WhatsApp');
        if (conCorreo) await enviarComprobante(r);
    });
}

// Comprobante en HTML con estilos en línea (sirve para correo e impresión)
function comprobanteHTML(r) {
    const aj = A.ajustes || {};
    const sitio = esc(aj.nombre_sitio || 'Refugio del Llanquihue');
    const fila = (k, v, fuerte) => `<tr><td style="padding:7px 0;color:#78716c;font-size:14px;border-bottom:1px solid #eee">${k}</td><td style="padding:7px 0;text-align:right;font-size:14px;border-bottom:1px solid #eee;${fuerte ? 'font-weight:700;color:#1d352c' : 'color:#292524'}">${v}</td></tr>`;
    const gps = aj.gps_lat != null && aj.gps_lng != null ? `https://www.google.com/maps/dir/?api=1&destination=${aj.gps_lat},${aj.gps_lng}` : '';
    const wa = soloDigitos(aj.whatsapp);
    const estadoTxt = r.estado === 'confirmada' || r.estado === 'completada' ? 'RESERVA CONFIRMADA' : 'SOLICITUD DE RESERVA (pendiente)';
    return `
<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;background:#fff;border:1px solid #e7e5e4;border-radius:16px;overflow:hidden">
  <div style="background:#1d352c;color:#fff;padding:22px 24px">
    <div style="font-size:20px;font-weight:700">${sitio}</div>
    <div style="font-size:12px;opacity:.8;margin-top:2px">Comprobante de reserva</div>
  </div>
  <div style="padding:22px 24px">
    <div style="display:inline-block;background:${r.estado === 'cancelada' ? '#fee2e2;color:#991b1b' : '#d1fae5;color:#065f46'};font-weight:700;font-size:12px;padding:5px 10px;border-radius:999px">${r.estado === 'cancelada' ? 'RESERVA CANCELADA' : estadoTxt}</div>
    <p style="font-size:15px;color:#292524;margin:16px 0 4px">Hola <strong>${esc(r.nombre)}</strong>, ${r.estado === 'cancelada' ? 'te informamos que tu reserva fue cancelada.' : 'este es el comprobante de tu reserva.'}</p>
    ${r.estado === 'cancelada' && r.motivo_cancelacion ? `<p style="font-size:13px;color:#991b1b;margin:0 0 10px"><strong>Motivo:</strong> ${esc(r.motivo_cancelacion)}</p>` : ''}
    <p style="font-size:13px;color:#78716c;margin:0 0 14px">Código: <strong style="font-family:monospace;font-size:15px;color:#1d352c">${esc(r.codigo)}</strong></p>
    <table style="width:100%;border-collapse:collapse">
      ${fila('Cabaña', esc(r.cabana_nombre))}
      ${fila('Llegada (check-in)', fechaCL(r.checkin))}
      ${fila('Salida (check-out)', fechaCL(r.checkout))}
      ${fila('Noches', r.noches)}
      ${fila('Huéspedes', `${r.adultos} adulto${r.adultos > 1 ? 's' : ''}${r.ninos ? `, ${r.ninos} niño${r.ninos > 1 ? 's' : ''}` : ''}`)}
      ${r.hora_llegada ? fila('Hora de llegada', esc(r.hora_llegada)) : ''}
      ${fila('Total de la estadía', formatCLP(r.total), true)}
      ${abonoDe(r) ? fila(r.abono_pagado ? `Abono recibido${r.abono_fecha ? ' (' + fechaCL(r.abono_fecha) + (r.abono_medio ? ', ' + esc(r.abono_medio) : '') + ')' : ''}` : 'Abono a pagar para reservar', '− ' + formatCLP(abonoDe(r))) : ''}
      ${abonoDe(r) ? fila(r.saldo_pagado ? 'Saldo (pagado)' : 'Saldo a pagar al llegar (avisando antes tu hora de llegada)', formatCLP(r.saldo_pagado ? 0 : saldoDe(r)), true) : ''}
    </table>
    ${aj.direccion ? `<p style="font-size:13px;color:#44403c;margin:18px 0 4px"><strong>Dirección:</strong> ${esc(aj.direccion)}</p>` : ''}
    ${gps ? `<p style="margin:4px 0 0"><a href="${gps}" style="color:#34644e;font-size:13px;font-weight:700">Cómo llegar (Google Maps)</a></p>` : ''}
    ${r.estado === 'cancelada' && r.abono_pagado ? `<p style="font-size:13px;margin:14px 0 0;padding:10px;border-radius:10px;${r.reembolso_corresponde === false ? 'background:#fee2e2;color:#991b1b">Cancelación con menos de 24 horas de anticipación: según el contrato, el abono de ' + formatCLP(r.abono_pagado) + ' no se devuelve.' : 'background:#d1fae5;color:#065f46">Te devolveremos el abono de ' + formatCLP(r.abono_pagado) + '.'}</p>` : ''}
    ${r.estado !== 'cancelada' ? `<p style="font-size:12px;color:#92400e;background:#fef3c7;padding:10px;border-radius:10px;margin:16px 0 0"><strong>Cancelaciones:</strong> avisando con 24 horas o más antes de la llegada (check-in 15:00) se devuelve el abono. Con menos de 24 horas, o el mismo día, el abono no se devuelve.</p>` : ''}
    <p style="font-size:12px;color:#78716c;margin:18px 0 0">Al reservar aceptaste la política de uso y el contrato de reserva.
      ${wa ? `Cualquier consulta, escríbenos por WhatsApp: <a href="https://wa.me/${wa}" style="color:#34644e">+${wa}</a>.` : ''}
      ${aj.email ? `Correo: ${esc(aj.email)}.` : ''}</p>
  </div>
  <div style="background:#f5f5f4;color:#a8a29e;font-size:11px;padding:12px 24px;text-align:center">Emitido el ${new Date().toLocaleDateString('es-CL')} · ${sitio}</div>
</div>`;
}

function verComprobante(r) {
    const w = window.open('', '_blank');
    if (!w) return showToast('El navegador bloqueó la ventana. Permite ventanas emergentes.', 'warning');
    w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        <title>Comprobante ${esc(r.codigo)}</title><style>body{background:#f5f5f4;margin:0;padding:24px}@media print{.no-print{display:none}body{background:#fff;padding:0}}</style></head>
        <body><div class="no-print" style="max-width:560px;margin:0 auto 12px;text-align:right">
        <button onclick="print()" style="font:600 14px Arial;padding:10px 16px;border:0;border-radius:10px;background:#1d352c;color:#fff;cursor:pointer">Imprimir / Guardar PDF</button></div>
        ${comprobanteHTML(r)}</body></html>`);
    w.document.close();
}

// ---- Correo automático (Google Apps Script desde la cuenta Gmail del admin)
function correoListo() { return !!(A.privado && /^https:\/\/script\.google(usercontent)?\.com\//.test(A.privado.correo_url || '') && A.privado.correo_clave); }

function codigoScript(clave) {
    return `// Correo de reservas de las cabañas — pegar en script.google.com
const CLAVE = '${clave}';

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.clave !== CLAVE) return salida({ ok: false, error: 'clave incorrecta' });
    if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(d.para || '')) return salida({ ok: false, error: 'correo no válido' });
    const opciones = { to: d.para, subject: String(d.asunto || 'Reserva').slice(0, 200), htmlBody: String(d.html || ''), name: d.nombre || 'Reservas' };
    if (d.responder) opciones.replyTo = d.responder;
    MailApp.sendEmail(opciones);
    return salida({ ok: true, quedan: MailApp.getRemainingDailyQuota() });
  } catch (err) {
    return salida({ ok: false, error: String(err) });
  }
}

function doGet() { return salida({ ok: true, servicio: 'correo-cabanas' }); }

function salida(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
`;
}

async function asegurarClaveCorreo() {
    if (A.privado.correo_clave) return true;
    const arr = new Uint8Array(18); crypto.getRandomValues(arr);
    const clave = [...arr].map(b => b.toString(16).padStart(2, '0')).join('');
    const { data, error } = await cabDb.from('cab_privado').upsert({ id: 1, correo_url: A.privado.correo_url || '', correo_clave: clave }).select().single();
    if (error) { showToast(/cab_privado/.test(error.message) ? 'Falta actualizar la base: vuelve a correr cabanas_setup.sql en Supabase.' : msgError(error), 'error'); return false; }
    A.privado = data; return true;
}

function renderCorreo() {
    const p = A.privado || {};
    $('correo-url').value = p.correo_url || '';
    $('correo-codigo').textContent = p.correo_clave ? codigoScript(p.correo_clave) : '(Pulsa "Copiar código" para generarlo)';
    const e = $('correo-estado');
    e.textContent = correoListo() ? 'Conectado' : 'Sin conectar';
    e.className = 'chip ' + (correoListo() ? 'est-confirmada' : 'est-pendiente');
}

$('correo-copiar').addEventListener('click', async () => {
    if (!await asegurarClaveCorreo()) return;
    renderCorreo();
    await copiarTexto(codigoScript(A.privado.correo_clave), 'Código copiado. Pégalo en script.google.com');
});
$('correo-guardar').addEventListener('click', () => {
    guardando($('correo-guardar'), async () => {
    const url = $('correo-url').value.trim();
    if (url && !/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) return showToast('La URL debe empezar con https://script.google.com/', 'warning');
    if (!await asegurarClaveCorreo()) return;
    const { data, error } = await cabDb.from('cab_privado').update({ correo_url: url }).eq('id', 1).select().single();
    if (error) return showToast(msgError(error), 'error');
    A.privado = data; renderCorreo();
    showToast(url ? 'Correo conectado. Prueba con "Enviarme una prueba".' : 'Correo desconectado.');
        return true;
    });
});
$('correo-probar').addEventListener('click', async () => {
    const { data } = await cabDb.auth.getSession();
    const para = data.session && data.session.user.email;
    const r = await enviarCorreo(para, 'Prueba del correo de reservas',
        `<div style="font-family:Arial;padding:20px"><h2 style="color:#1d352c">¡Funciona!</h2><p>Así les llegarán los comprobantes a tus clientes.</p></div>`);
    if (r.ok) showToast(`Correo de prueba enviado a ${para}. Revisa tu bandeja (y spam).`);
});

async function enviarCorreo(para, asunto, html) {
    if (!correoListo()) { showToast('Primero conecta el correo automático en Contacto y textos.', 'warning'); return { ok: false }; }
    try {
        const resp = await fetch(A.privado.correo_url, {
            method: 'POST',
            body: JSON.stringify({ clave: A.privado.correo_clave, para, asunto, html,
                                   nombre: (A.ajustes && A.ajustes.nombre_sitio) || 'Reservas', responder: (A.ajustes && A.ajustes.email) || '' })
        });
        const j = await resp.json();
        if (!j.ok) {
            showToast('No se pudo enviar el correo: ' + (j.error === 'clave incorrecta' ? 'el código pegado en Google no coincide; cópialo de nuevo.' : j.error), 'error');
            return { ok: false };
        }
        return { ok: true };
    } catch (err) {
        showToast('No se pudo contactar el servicio de correo. Revisa la URL y que la implementación sea para "Cualquier persona".', 'error');
        return { ok: false };
    }
}

async function enviarComprobante(r) {
    if (!r.email) return showToast('La reserva no tiene correo del cliente.', 'warning');
    const sitio = (A.ajustes && A.ajustes.nombre_sitio) || 'Refugio del Llanquihue';
    const asunto = `${r.estado === 'cancelada' ? 'Reserva cancelada' : 'Reserva confirmada'} ${r.codigo} — ${sitio}`;
    const res = await enviarCorreo(r.email, asunto, comprobanteHTML(r));
    if (!res.ok) return;
    const { data } = await cabDb.from('cab_reservas').update({ comprobante_enviado_at: new Date().toISOString() }).eq('id', r.id).select().single();
    if (data) Object.assign(r, data);
    renderTodo();
    showToast(`Comprobante enviado a ${r.email}`);
}

// ============================================================
// NOTIFICACIONES (push) EN ESTE DISPOSITIVO
// ============================================================
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function asegurarLlavesPush() {
    const url = location.origin + '/api/notificar';
    let cambios = {};
    if (!A.privado.vapid_publica || !A.privado.vapid_privada) {
        // Par de llaves VAPID generado aquí mismo; la privada queda solo en la base (cab_privado)
        const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
        cambios.vapid_publica = b64u(await crypto.subtle.exportKey('raw', k.publicKey));
        cambios.vapid_privada = (await crypto.subtle.exportKey('jwk', k.privateKey)).d;
    }
    if (A.privado.push_url !== url) cambios.push_url = url;
    if (Object.keys(cambios).length) {
        const { data, error } = await cabDb.from('cab_privado').update(cambios).eq('id', 1).select().single();
        if (error) throw new Error(/vapid|push_/.test(error.message) ? 'Falta actualizar la base: vuelve a correr cabanas_setup.sql en Supabase.' : msgError(error));
        A.privado = data;
    }
}

async function guardarSuscripcionAdmin() {
    await asegurarLlavesPush();
    const sub = await PWA.suscribir(A.privado.vapid_publica);
    const { error } = await cabDb.from('cab_push_subs').upsert({
        endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, rol: 'admin', reserva_id: null, dispositivo: sub.dispositivo || ''
    });
    if (error) throw error;
    localStorage.setItem('cab-notif-endpoint', sub.endpoint);
    return sub;
}

async function probarNotificacion() {
    const r = await fetch('/api/notificar', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: A.privado.push_token, rol: 'admin', titulo: '🔔 Notificación de prueba',
                               cuerpo: '¡Funciona! Así te avisaremos de cada reserva, comprobante y cancelación.', url: '/admin.html#reservas', tag: 'prueba' })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error === 'no autorizado' ? 'Falta actualizar la base (cabanas_setup.sql).' : 'No se pudo enviar la prueba' + (j.error ? ': ' + j.error : '.'));
    return j;
}

function pintarBotonNotif() {
    const est = PWA.estado();
    const activo = est === 'permitido' && localStorage.getItem('cab-notif-endpoint');
    $('notif-punto').className = 'w-2 h-2 rounded-full ' + (activo ? 'bg-emerald-400' : est === 'bloqueado' ? 'bg-red-500' : 'bg-amber-400');
    $('notif-txt').textContent = activo ? 'Notificaciones activas' : 'Activar notificaciones';
    if (A.ajustes) renderChecklist();
}

async function dialogoNotificaciones() {
    const est = PWA.estado();
    const { data: subs } = await cabDb.from('cab_push_subs').select('endpoint,dispositivo,creado').eq('rol', 'admin').order('creado');
    const mio = localStorage.getItem('cab-notif-endpoint');
    const lista = (subs || []).map(x => `<li class="flex items-center justify-between gap-2 py-1.5 border-b border-stone-100">
        <span><i class="fa-solid ${/android|iphone/i.test(x.dispositivo) ? 'fa-mobile-screen' : 'fa-display'} mr-1 text-stone-400"></i>${esc(x.dispositivo || 'Dispositivo')}
        ${x.endpoint === mio ? '<span class="chip est-confirmada ml-1">este</span>' : ''} <span class="text-[11px] text-stone-400">desde ${new Date(x.creado).toLocaleDateString('es-CL')}</span></span>
        <button class="btn btn-d !py-1 !px-2" data-quitar-sub="${esc(x.endpoint)}" title="Dejar de avisar a este dispositivo"><i class="fa-solid fa-xmark"></i></button></li>`).join('');
    const avisoEstado = {
        'instalar-ios': '<p class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">En iPhone/iPad primero <strong>instala la app del admin</strong> (botón "Instalar app") y ábrela desde el ícono; desde ahí activa las notificaciones.</p>',
        'no-soportado': '<p class="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900">Este navegador no permite notificaciones. Usa Chrome, Edge, Firefox o Safari actualizado.</p>',
        'bloqueado': '<p class="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900">Las notificaciones están <strong>bloqueadas</strong> para este sitio. Actívalas en los ajustes del navegador (ícono del candado junto a la dirección → Notificaciones → Permitir) y vuelve a intentar.</p>'
    }[est] || '';
    abrirModal('Notificaciones', `
        <div class="space-y-4 text-sm">
            <p>Te avisamos al instante en este dispositivo cuando un cliente:</p>
            <ul class="text-sm space-y-1 pl-1">
                <li><i class="fa-regular fa-calendar-plus text-bosque-700 w-5"></i>envía una <strong>solicitud de reserva</strong></li>
                <li><i class="fa-solid fa-receipt text-bosque-700 w-5"></i>sube el <strong>comprobante del abono</strong></li>
                <li><i class="fa-solid fa-ban text-red-600 w-5"></i><strong>cancela</strong> su reserva (y si corresponde devolver el abono)</li>
            </ul>
            ${avisoEstado}
            <div class="flex flex-wrap gap-2">
                <button type="button" id="notif-activar" class="btn btn-p !py-2.5" ${['no-soportado', 'bloqueado'].includes(est) ? 'disabled' : ''}><i class="fa-regular fa-bell"></i>Activar en este dispositivo</button>
                <button type="button" id="notif-probar" class="btn btn-s !py-2.5" ${(subs || []).length ? '' : 'disabled'}><i class="fa-regular fa-paper-plane"></i>Enviar notificación de prueba</button>
                <button type="button" data-instalar class="hidden btn btn-s !py-2.5"><i class="fa-solid fa-mobile-screen-button"></i>Instalar app</button>
            </div>
            <div><p class="text-xs font-bold uppercase tracking-wider text-stone-500 mb-1">Dispositivos que reciben avisos</p>
                <ul class="text-sm">${lista || '<li class="text-stone-500 text-xs">Ninguno todavía.</li>'}</ul></div>
            <p class="text-xs text-stone-500">Actívalo en cada teléfono o computador donde quieras recibir avisos. En el teléfono, mejor instala la app del admin primero.
               Si además conectaste el correo automático, también te llega un correo con cada aviso (respaldo).</p>
        </div>`);
    PWA.pintarBotones();
    $('notif-activar').addEventListener('click', e => guardando(e.currentTarget, async () => {
        await guardarSuscripcionAdmin();
        pintarBotonNotif();
        try { const j = await probarNotificacion(); showToast(`Activado. Te enviamos una notificación de prueba (${j.enviados} dispositivo${j.enviados === 1 ? '' : 's'}).`); }
        catch (err) { showToast('Activado, pero la prueba falló: ' + msgError(err), 'warning'); }
        setTimeout(dialogoNotificaciones, 1700);
        return true;
    }, 'Activado'));
    $('notif-probar').addEventListener('click', e => guardando(e.currentTarget, async () => {
        const j = await probarNotificacion();
        showToast(`Prueba enviada a ${j.enviados} de ${j.total} dispositivo(s).`);
        return true;
    }, 'Enviada'));
    $('modal-cuerpo').querySelectorAll('[data-quitar-sub]').forEach(b => b.addEventListener('click', async () => {
        const { error } = await cabDb.from('cab_push_subs').delete().eq('endpoint', b.dataset.quitarSub);
        if (error) return showToast(msgError(error), 'error');
        if (b.dataset.quitarSub === localStorage.getItem('cab-notif-endpoint')) localStorage.removeItem('cab-notif-endpoint');
        pintarBotonNotif(); dialogoNotificaciones();
    }));
}
$('btn-notif').addEventListener('click', dialogoNotificaciones);

// Mantener viva la suscripción de este dispositivo (si ya se había activado)
async function revisarSuscripcion() {
    pintarBotonNotif();
    if (PWA.estado() !== 'permitido' || !localStorage.getItem('cab-notif-endpoint')) return;
    try { await guardarSuscripcionAdmin(); } catch (e) { /* se reintenta en la próxima visita */ }
    pintarBotonNotif();
}
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.tipo === 'resuscribir') revisarSuscripcion(); });

// ============================================================
// VISITAS (contador anónimo)
// ============================================================
const VIS_COLOR = '#2f855a';        // verde de marca validado (croma y contraste OK sobre blanco)
const VIS_GRILLA = '#e7e5e4', VIS_TEXTO = '#57534e';
A.vis = null;
const nf = n => Number(n || 0).toLocaleString('es-CL');
const fechaCorta = iso => { const [y, m, d] = iso.split('-'); return `${d}/${m}`; };

async function cargarVisitas() {
    const dias = parseInt($('vis-dias').value, 10) || 30;
    const { data, error } = await cabDb.rpc('cab_estadisticas_visitas', { p_dias: dias });
    if (error) {
        if (A.tab === 'visitas') $('vis-kpis').innerHTML = `<div class="col-span-full text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
            ${/cab_estadisticas_visitas|function/.test(error.message) ? 'Falta actualizar la base: vuelve a correr cabanas_setup.sql en Supabase.' : esc(msgError(error))}</div>`;
        return;
    }
    if (!data || typeof data !== 'object') return;
    A.vis = data;
    $('badge-vis').textContent = nf(data.hoy) + ' hoy';
    $('badge-vis').classList.remove('hidden');
    renderVisitas();
}

function delta(actual, previo, etiqueta) {
    if (!previo && !actual) return `<p class="text-[11px] text-stone-400 mt-1">sin datos ${etiqueta}</p>`;
    if (!previo) return `<p class="text-[11px] text-stone-500 mt-1">${etiqueta}: 0</p>`;
    const d = Math.round((actual - previo) * 100 / previo);
    const sube = d >= 0;
    return `<p class="text-[11px] mt-1 font-semibold ${sube ? 'text-emerald-700' : 'text-red-700'}">
        <i class="fa-solid ${sube ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down'}"></i> ${sube ? '+' : ''}${d}% <span class="font-normal text-stone-500">${etiqueta}</span></p>`;
}

function renderVisitas() {
    const v = A.vis;
    if (!v) return;
    const dias = (v.serie || []).length;
    const conv = v.periodo ? Math.round(v.solicitudes * 1000 / v.periodo) / 10 : 0;
    const tile = (lbl, val, extra = '', ico = '') => `<div class="bg-white rounded-2xl border border-stone-200 p-4">
        <p class="text-xs text-stone-500 flex items-center gap-1.5">${ico}${lbl}</p>
        <p class="text-2xl font-semibold text-stone-900 mt-1">${val}</p>${extra}</div>`;
    $('vis-kpis').innerHTML =
        tile('En línea ahora', nf(v.ahora), '<p class="text-[11px] text-stone-500 mt-1">con la página abierta</p>',
             `<span class="relative flex w-2 h-2"><span class="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 ${v.ahora ? 'animate-ping' : ''}"></span><span class="relative inline-flex rounded-full w-2 h-2 ${v.ahora ? 'bg-emerald-500' : 'bg-stone-300'}"></span></span>`) +
        tile('Visitantes hoy', nf(v.hoy), delta(v.hoy, v.ayer, 'vs. ayer completo') + `<p class="text-[11px] text-stone-500">${nf(v.vistas_hoy)} páginas vistas</p>`) +
        tile('Últimos 7 días', nf(v.d7), delta(v.d7, v.d7_previo, 'vs. 7 días previos')) +
        tile(`Últimos ${dias} días`, nf(v.periodo), `<p class="text-[11px] text-stone-500 mt-1">${nf(v.nuevos)} nuevos · ${nf(v.total)} en total</p>`) +
        tile(`Solicitudes de reserva (${dias} d)`, nf(v.solicitudes), `<p class="text-[11px] text-stone-500 mt-1">${conv}% de los visitantes reservó</p>`);
    $('vis-titulo').textContent = `Visitantes por día — últimos ${dias} días`;
    pintarGraficoVisitas();
    pintarTablaVisitas();
    pintarListasVisitas();
}

// Columnas: una serie (sin leyenda), barras finas con punta redondeada, grilla tenue,
// valor solo en la barra de hoy y tooltip al pasar el mouse / tocar.
function pintarGraficoVisitas() {
    const serie = (A.vis && A.vis.serie) || [];
    const cont = $('vis-grafico');
    const W = Math.max(cont.clientWidth || 600, 320), H = 220;
    const m = { t: 18, r: 8, b: 26, l: 36 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const max = Math.max(1, ...serie.map(d => d.visitantes));
    // ticks limpios
    const paso = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find(p => max / p <= 4) || Math.ceil(max / 4);
    const tope = Math.ceil(max / paso) * paso;
    const y = val => m.t + ih - (val / tope) * ih;
    const slot = iw / Math.max(serie.length, 1);
    const bw = Math.min(24, Math.max(3, slot - 2));       // ≤24px y 2px de aire entre barras
    const r = Math.min(4, bw / 2);
    const cada = serie.length > 45 ? 14 : serie.length > 14 ? 5 : 1;
    let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Visitantes por día" style="display:block;overflow:visible">`;
    for (let t = 0; t <= tope; t += paso) {
        svg += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}" stroke="${VIS_GRILLA}" stroke-width="1"/>
                <text x="${m.l - 6}" y="${y(t) + 3.5}" text-anchor="end" font-size="10" fill="${VIS_TEXTO}">${nf(t)}</text>`;
    }
    serie.forEach((d, i) => {
        const x = m.l + i * slot + (slot - bw) / 2, h = ih * d.visitantes / tope, top = m.t + ih - h;
        if (d.visitantes > 0) {
            const rr = Math.min(r, h);
            svg += `<path d="M${x},${m.t + ih} V${top + rr} Q${x},${top} ${x + rr},${top} H${x + bw - rr} Q${x + bw},${top} ${x + bw},${top + rr} V${m.t + ih} Z" fill="${VIS_COLOR}"/>`;
        }
        const esUlt = i === serie.length - 1;
        if (esUlt && d.visitantes > 0) svg += `<text x="${x + bw / 2}" y="${top - 5}" text-anchor="middle" font-size="11" font-weight="600" fill="#292524">${nf(d.visitantes)}</text>`;
        if (i % cada === 0 || esUlt) svg += `<text x="${m.l + i * slot + slot / 2}" y="${H - 8}" text-anchor="middle" font-size="10" fill="${VIS_TEXTO}">${esUlt ? 'Hoy' : fechaCorta(d.dia)}</text>`;
        // zona sensible: toda la columna (más grande que la barra)
        svg += `<rect data-vis-i="${i}" x="${m.l + i * slot}" y="${m.t}" width="${slot}" height="${ih}" fill="transparent" style="cursor:pointer"/>`;
    });
    svg += `<line x1="${m.l}" x2="${W - m.r}" y1="${m.t + ih}" y2="${m.t + ih}" stroke="#d6d3d1" stroke-width="1"/></svg>
            <div id="vis-tip" class="hidden absolute pointer-events-none bg-stone-900 text-white text-xs rounded-lg px-2.5 py-1.5 shadow-lg whitespace-nowrap"></div>`;
    cont.innerHTML = svg;
    const tip = $('vis-tip');
    const mostrar = e => {
        const el = e.target.closest('[data-vis-i]');
        cont.querySelectorAll('[data-vis-i]').forEach(rc => rc.setAttribute('fill', 'transparent'));
        if (!el) { tip.classList.add('hidden'); return; }
        el.setAttribute('fill', 'rgba(47,133,90,0.08)');
        const d = serie[+el.dataset.visI];
        const [yy, mm, dd] = d.dia.split('-').map(Number);
        const nombre = new Date(yy, mm - 1, dd).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' });
        tip.innerHTML = `<p class="font-semibold capitalize">${nombre}</p><p><span class="inline-block w-2 h-2 rounded-sm mr-1" style="background:${VIS_COLOR}"></span>${nf(d.visitantes)} visitantes · ${nf(d.vistas)} páginas vistas</p>`;
        tip.classList.remove('hidden');
        const bx = el.getBoundingClientRect(), cb = cont.getBoundingClientRect();
        let left = bx.left - cb.left + bx.width / 2 - tip.offsetWidth / 2;
        left = Math.max(0, Math.min(left, cb.width - tip.offsetWidth));
        tip.style.left = left + 'px'; tip.style.top = '-4px';
    };
    cont.onmousemove = mostrar;
    cont.onclick = mostrar;
    cont.onmouseleave = () => { tip.classList.add('hidden'); cont.querySelectorAll('[data-vis-i]').forEach(rc => rc.setAttribute('fill', 'transparent')); };
}

function pintarTablaVisitas() {
    const serie = ((A.vis && A.vis.serie) || []).slice().reverse();
    $('vis-tabla').innerHTML = `<table class="w-full text-sm"><thead class="sticky top-0 bg-white"><tr class="text-left text-xs text-stone-500 border-b border-stone-200">
        <th class="py-2">Día</th><th class="py-2 text-right">Visitantes</th><th class="py-2 text-right">Páginas vistas</th></tr></thead><tbody>
        ${serie.map(d => `<tr class="border-b border-stone-100"><td class="py-1.5">${fechaCL(d.dia)}</td><td class="py-1.5 text-right font-semibold">${nf(d.visitantes)}</td><td class="py-1.5 text-right">${nf(d.vistas)}</td></tr>`).join('')}
        </tbody></table>`;
}

function pintarListasVisitas() {
    const v = A.vis;
    const NOMBRES = { movil: 'Teléfono', computador: 'Computador', tablet: 'Tablet', app: 'App instalada', otro: 'Otro' };
    const ICONOS = { movil: 'fa-mobile-screen', computador: 'fa-display', tablet: 'fa-tablet-screen-button', app: 'fa-mobile-screen-button', otro: 'fa-circle-question' };
    const fila = (ico, nombre, n, total) => {
        const pct = total ? Math.round(n * 100 / total) : 0;
        return `<div><div class="flex justify-between text-xs mb-1"><span class="text-stone-700"><i class="fa-solid ${ico} w-4 text-stone-400"></i> ${esc(nombre)}</span>
            <span class="font-semibold text-stone-900">${nf(n)} <span class="font-normal text-stone-500">(${pct}%)</span></span></div>
            <div class="h-2 rounded-full bg-emerald-50 overflow-hidden"><div class="h-full rounded-full" style="width:${pct}%;background:${VIS_COLOR}"></div></div></div>`;
    };
    const disp = Object.entries(v.dispositivos || {}).sort((a, b) => b[1] - a[1]);
    const tD = disp.reduce((a, [, n]) => a + n, 0);
    $('vis-disp').innerHTML = disp.length ? disp.map(([k, n]) => fila(ICONOS[k] || 'fa-circle', NOMBRES[k] || k, n, tD)).join('') : '<p class="text-xs text-stone-500">Aún no hay visitas.</p>';
    const orig = v.origenes || [];
    const tO = orig.reduce((a, o) => a + o.visitantes, 0);
    const icoOrig = o => /google/.test(o) ? 'fa-magnifying-glass' : /instagram/.test(o) ? 'fa-hashtag' : /facebook/.test(o) ? 'fa-users' : /whatsapp|wa\.me/.test(o) ? 'fa-comment' : /airbnb|booking/.test(o) ? 'fa-bed' : o === 'directo' ? 'fa-link' : 'fa-globe';
    $('vis-orig').innerHTML = orig.length ? orig.map(o => fila(icoOrig(o.origen), o.origen === 'directo' ? 'Directo (link o escrito)' : o.origen, o.visitantes, tO)).join('') : '<p class="text-xs text-stone-500">Aún no hay visitas.</p>';
}

$('vis-dias').addEventListener('change', cargarVisitas);
$('vis-recargar').addEventListener('click', cargarVisitas);
$('vis-tabla-btn').addEventListener('click', () => {
    const verTabla = $('vis-tabla').classList.toggle('hidden') === false;
    $('vis-grafico').classList.toggle('hidden', verTabla);
    $('vis-tabla-btn').querySelector('span').textContent = verTabla ? 'Ver gráfico' : 'Ver tabla';
});
window.addEventListener('resize', () => { if (A.tab === 'visitas' && A.vis) pintarGraficoVisitas(); });
// se actualiza solo cada 30 s mientras miras la pestaña (y cada 2 min el número del menú)
setInterval(() => {
    if ($('vista-panel').classList.contains('hidden') || document.hidden) return;
    if (A.tab === 'visitas' || Date.now() % 120000 < 30000) cargarVisitas();
}, 30000);

// ============================================================
// RESEÑAS
// ============================================================
function renderResenas() {
    if (!A.resenas.length) {
        $('resenas-lista').innerHTML = '<div class="md:col-span-2 bg-white rounded-2xl border border-stone-200 p-10 text-center text-sm text-stone-500">Sin comentarios todavía.</div>';
        return;
    }
    const lista = [...A.resenas].sort((a, b) => (a.aprobada - b.aprobada) || b.creado.localeCompare(a.creado));
    $('resenas-lista').innerHTML = lista.map(r => `
        <div class="bg-white rounded-2xl border ${r.aprobada ? 'border-stone-200' : 'border-amber-300'} p-4 space-y-2">
            <div class="flex justify-between items-center">
                <div><p class="font-bold text-sm">${esc(r.nombre)}</p><p class="text-[11px] text-stone-500">${esc(r.cabana_nombre || '—')} · ${new Date(r.creado).toLocaleDateString('es-CL')}</p></div>
                <div class="text-xs text-amber-400">${'★'.repeat(r.calificacion)}<span class="text-stone-200">${'★'.repeat(5 - r.calificacion)}</span></div>
            </div>
            <p class="text-sm text-stone-700 whitespace-pre-line">${esc(r.comentario)}</p>
            <div class="flex gap-1.5 pt-2 border-t border-stone-100">
                ${r.aprobada
                    ? `<span class="chip est-confirmada">Publicada</span><button class="btn btn-s ml-auto" data-rese="ocultar" data-id="${r.id}"><i class="fa-solid fa-eye-slash"></i>Ocultar</button>`
                    : `<span class="chip est-pendiente">Por revisar</span><button class="btn btn-p ml-auto" data-rese="aprobar" data-id="${r.id}"><i class="fa-solid fa-check"></i>Publicar</button>`}
                <button class="btn btn-d" data-rese="borrar" data-id="${r.id}"><i class="fa-solid fa-trash"></i></button>
            </div>
        </div>`).join('');
}

$('resenas-lista').addEventListener('click', async ev => {
    const b = ev.target.closest('[data-rese]');
    if (!b) return;
    const r = A.resenas.find(x => x.id === b.dataset.id);
    if (!r) return;
    if (b.dataset.rese === 'borrar') {
        if (!confirm('¿Eliminar este comentario?')) return;
        const { error } = await cabDb.from('cab_resenas').delete().eq('id', r.id);
        if (error) return showToast(msgError(error), 'error');
        A.resenas = A.resenas.filter(x => x.id !== r.id);
    } else {
        const aprobada = b.dataset.rese === 'aprobar';
        const { error } = await cabDb.from('cab_resenas').update({ aprobada }).eq('id', r.id);
        if (error) return showToast(msgError(error), 'error');
        r.aprobada = aprobada;
    }
    renderTodo();
});

// ==================== INICIO ====================
(async () => {
    const { data } = await cabDb.auth.getSession();
    if (data.session) iniciarPanel(data.session);
    else mostrarVista('login');
    cabDb.auth.onAuthStateChange((evento, session) => {
        if (evento === 'SIGNED_OUT') { panelIniciado = false; mostrarVista('login'); }
    });
})();
