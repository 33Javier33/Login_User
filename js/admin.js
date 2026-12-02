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
        pasoLogin(1);
        errorLogin(error ? msgError(error) : 'Este usuario no está autorizado como administrador de las cabañas.');
        return;
    }
    $('admin-usuario').textContent = session.user.email;
    mostrarVista('panel');
    await cargarTodo();
    cambiarTab(location.hash.replace('#', '') || 'reservas');
}

// ---- Ingreso con código de 6 dígitos enviado al correo (Supabase Auth OTP) ----
// No hace falta crear el usuario a mano: se crea solo la primera vez. Igual
// nadie más puede entrar, porque el panel exige que el correo esté en cab_admins.
// Si el correo trae un enlace en vez de código, pulsarlo también abre el panel.
const opcionesOtp = () => ({ shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname });
let correoLogin = '';
let panelIniciado = false;
let esperaReenvio = null;

function errorLogin(msg) {
    const e = $('login-error');
    e.textContent = msg || '';
    e.classList.toggle('hidden', !msg);
}
function pasoLogin(n) {
    $('login-paso1').classList.toggle('hidden', n !== 1);
    $('login-paso2').classList.toggle('hidden', n !== 2);
    if (n === 2) { $('login-email-mostrado').textContent = correoLogin; $('login-codigo').value = ''; $('login-codigo').focus(); }
}
function iniciarEsperaReenvio(seg = 60) {
    const b = $('btn-reenviar');
    clearInterval(esperaReenvio);
    b.disabled = true;
    const tick = () => {
        if (seg <= 0) { clearInterval(esperaReenvio); b.disabled = false; b.textContent = 'Reenviar código'; return; }
        b.textContent = `Reenviar en ${seg--} s`;
    };
    tick();
    esperaReenvio = setInterval(tick, 1000);
}

async function enviarCodigo() {
    errorLogin('');
    const email = $('login-email').value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return errorLogin('Escribe un correo válido.');
    const btn = $('btn-enviar-codigo');
    btn.disabled = true;
    try {
        // 1) El correo tiene que coincidir con el administrador registrado (tabla cab_admins).
        const { data: autorizado, error: e1 } = await cabDb.rpc('cab_correo_autorizado', { p_email: email });
        if (e1) throw e1;
        if (!autorizado) return errorLogin('Ese correo no corresponde al administrador de las cabañas.');
        // 2) Supabase envía el código. shouldCreateUser:false → no se crean cuentas nuevas.
        const { error: e2 } = await cabDb.auth.signInWithOtp({ email, options: opcionesOtp() });
        if (e2) throw e2;
        correoLogin = email;
        pasoLogin(2);
        iniciarEsperaReenvio();
        showToast('Código enviado. Revisa tu correo.');
    } catch (err) {
        const m = err.message || '';
        if (/rate limit|security purposes|seconds/i.test(m)) errorLogin('Se pidieron demasiados códigos. Espera un momento y vuelve a intentar.');
        else if (/signups not allowed|user not found/i.test(m)) errorLogin('Supabase tiene desactivado el registro por correo: crea el usuario en Authentication → Users.');
        else errorLogin(msgError(err));
    } finally {
        btn.disabled = false;
    }
}

$('btn-enviar-codigo').addEventListener('click', enviarCodigo);
$('login-email').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); enviarCodigo(); } });
$('btn-reenviar').addEventListener('click', async () => {
    $('login-email').value = correoLogin;
    errorLogin('');
    const { error } = await cabDb.auth.signInWithOtp({ email: correoLogin, options: opcionesOtp() });
    if (error) return errorLogin(/rate limit|security purposes|seconds/i.test(error.message) ? 'Espera un momento antes de pedir otro código.' : msgError(error));
    iniciarEsperaReenvio();
    showToast('Nuevo código enviado.');
});
$('btn-cambiar-correo').addEventListener('click', () => { errorLogin(''); pasoLogin(1); });
$('login-codigo').addEventListener('input', e => {
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10);
});

$('form-login').addEventListener('submit', async e => {
    e.preventDefault();
    if ($('login-paso2').classList.contains('hidden')) return enviarCodigo();
    errorLogin('');
    const token = $('login-codigo').value.trim();
    if (!/^\d{6,10}$/.test(token)) return errorLogin('Escribe el código que llegó al correo (6 dígitos).');
    const btn = $('btn-verificar');
    btn.disabled = true;
    const { data, error } = await cabDb.auth.verifyOtp({ email: correoLogin, token, type: 'email' });
    btn.disabled = false;
    if (error) {
        $('login-codigo').value = '';
        return errorLogin(/expired|invalid/i.test(error.message) ? 'El código no coincide o ya venció. Revísalo o pide uno nuevo.' : msgError(error));
    }
    clearInterval(esperaReenvio);
    pasoLogin(1);
    iniciarPanel(data.session);
});

$('btn-salir').addEventListener('click', async () => {
    panelIniciado = false;
    await cabDb.auth.signOut();
    mostrarVista('login');
});

// ==================== CARGA ====================
async function cargarTodo() {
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
    llenarSelectCabanas();
    renderTodo();
}

function renderTodo() {
    renderReservas();
    renderCabanas();
    renderEnlaces();
    renderAjustes();
    renderResenas();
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
        ${r.notas ? `<p class="text-xs bg-stone-50 rounded-lg p-2 text-stone-700"><strong>Huésped:</strong> ${esc(r.notas)}</p>` : ''}
        ${r.nota_admin ? `<p class="text-xs bg-amber-50 rounded-lg p-2 text-amber-900"><strong>Nota interna:</strong> ${esc(r.nota_admin)}</p>` : ''}
        <div class="flex flex-wrap gap-1.5 pt-2 border-t border-stone-100">
            ${r.estado === 'pendiente' ? `<button class="btn btn-p" data-res="confirmar" data-id="${r.id}"><i class="fa-solid fa-check"></i>Confirmar</button>` : ''}
            ${r.estado === 'confirmada' && r.checkout <= hoy ? `<button class="btn btn-s" data-res="completar" data-id="${r.id}"><i class="fa-solid fa-flag-checkered"></i>Completar</button>` : ''}
            ${soloDigitos(r.telefono) ? `<button class="btn btn-w" data-res="whatsapp" data-id="${r.id}"><i class="fa-brands fa-whatsapp"></i>WhatsApp</button>` : ''}
            ${r.email ? `<a class="btn btn-s" href="mailto:${esc(r.email)}?subject=${encodeURIComponent('Reserva ' + r.codigo)}"><i class="fa-regular fa-envelope"></i></a>` : ''}
            <button class="btn btn-s" data-res="editar" data-id="${r.id}"><i class="fa-solid fa-pen"></i>Editar</button>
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

$('res-lista').addEventListener('click', async ev => {
    const b = ev.target.closest('[data-res]');
    if (!b) return;
    const r = A.reservas.find(x => x.id === b.dataset.id);
    if (!r) return;
    switch (b.dataset.res) {
        case 'confirmar':
            if (await cambiarEstado(r, 'confirmada') && soloDigitos(r.telefono) && confirm('Reserva confirmada. ¿Avisar al huésped por WhatsApp ahora?')) abrirWhatsAppHuesped(r);
            break;
        case 'completar': await cambiarEstado(r, 'completada'); break;
        case 'cancelar':
            if (confirm(`¿Cancelar la reserva ${r.codigo} de ${r.nombre}? Las fechas quedarán libres.`)) {
                if (await cambiarEstado(r, 'cancelada') && soloDigitos(r.telefono) && confirm('¿Avisar al huésped por WhatsApp?')) abrirWhatsAppHuesped(r);
            }
            break;
        case 'borrar':
            if (confirm(`¿Eliminar definitivamente la reserva ${r.codigo}? No se puede deshacer.`)) {
                const { error } = await cabDb.from('cab_reservas').delete().eq('id', r.id);
                if (error) return showToast(msgError(error), 'error');
                A.reservas = A.reservas.filter(x => x.id !== r.id);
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
});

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
            return `Hola ${r.nombre}! Te escribimos de ${sitio}. Tu reserva ${r.codigo} está CONFIRMADA: ${base}. Total: ${formatCLP(r.total)}. Hora de llegada informada: ${r.hora_llegada}. ¡Te esperamos!`;
        case 'cancelada':
            return `Hola ${r.nombre}, te escribimos de ${sitio}. Tu reserva ${r.codigo} (${base}) fue cancelada. Si tienes dudas, responde este mensaje.`;
        case 'completada':
            return `Hola ${r.nombre}! Gracias por alojarte en ${sitio}. Nos encantaría que dejaras tu comentario en nuestra página. ¡Vuelve pronto!`;
        default:
            return `Hola ${r.nombre}! Te escribimos de ${sitio}. Recibimos tu solicitud ${r.codigo}: ${base}. Total estimado: ${formatCLP(r.total)}. `;
    }
}
function abrirWhatsAppHuesped(r) {
    const n = telefonoWa(r.telefono);
    if (!n) return showToast('La reserva no tiene teléfono', 'warning');
    window.open(`https://wa.me/${n}?text=${encodeURIComponent(mensajeHuesped(r))}`, '_blank', 'noopener');
}

function editarReserva(r) {
    const nuevo = !r;
    const hoy = hoyISO();
    r = r || { cabana_id: (A.cabanas[0] || {}).id, checkin: sumarDias(hoy, 1), checkout: sumarDias(hoy, 2), hora_llegada: '', adultos: 2, ninos: 0, tinaja: true, nombre: '', telefono: '', email: '', notas: '', total: 0, estado: 'confirmada', origen: 'whatsapp', nota_admin: '' };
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
    };
    $('btn-calc').addEventListener('click', calcular);
    if (nuevo) { calcular(); ['cabana_id', 'checkin', 'checkout'].forEach(n => f[n].addEventListener('change', calcular)); }

    f.addEventListener('submit', async e => {
        e.preventDefault();
        const c = A.cabanas.find(x => x.id === f.cabana_id.value);
        const d = {
            cabana_id: f.cabana_id.value, cabana_nombre: c ? c.nombre : '',
            checkin: f.checkin.value, checkout: f.checkout.value,
            noches: nochesEntre(f.checkin.value, f.checkout.value),
            hora_llegada: f.hora_llegada.value.trim(),
            adultos: parseInt(f.adultos.value, 10) || 1, ninos: parseInt(f.ninos.value, 10) || 0,
            tinaja: f.tinaja.checked, nombre: f.nombre.value.trim(), telefono: f.telefono.value.trim(),
            email: f.email.value.trim(), notas: f.notas.value.trim(), nota_admin: f.nota_admin.value.trim(),
            total: parseInt(f.total.value, 10) || 0, estado: f.estado.value, origen: f.origen.value
        };
        if (d.noches < 1) return avisoRes('La salida debe ser posterior a la llegada.');
        if (!d.nombre) return avisoRes('Falta el nombre del huésped.');
        if (c && d.adultos + d.ninos > c.capacidad && !confirm(`Son ${d.adultos + d.ninos} personas y la capacidad es ${c.capacidad}. ¿Guardar igual?`)) return;
        if (['pendiente', 'confirmada'].includes(d.estado)) {
            const choque = A.reservas.find(x => x.id !== r.id && x.cabana_id === d.cabana_id && ['pendiente', 'confirmada'].includes(x.estado) && d.checkin < x.checkout && d.checkout > x.checkin);
            if (choque && !confirm(`Atención: se cruza con ${choque.codigo} (${choque.nombre}, ${fechaCL(choque.checkin)}–${fechaCL(choque.checkout)}). ¿Guardar igual?`)) return;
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
    });
}
function avisoRes(m) { const p = $('res-aviso'); p.textContent = m; p.classList.remove('hidden'); }

function exportarCSV() {
    const cols = ['codigo', 'estado', 'origen', 'cabana_nombre', 'checkin', 'checkout', 'noches', 'hora_llegada', 'adultos', 'ninos', 'tinaja', 'nombre', 'telefono', 'email', 'total', 'notas', 'nota_admin', 'creado'];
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
        c.activa = !c.activa; renderCabanas(); showToast(c.activa ? 'Cabaña visible en la página' : 'Cabaña oculta');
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

    f.addEventListener('submit', async e => {
        e.preventDefault();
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

$('form-enlace').addEventListener('submit', async e => {
    e.preventDefault();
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
        e.activo = !e.activo; renderEnlaces();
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
        renderEnlaces();
    }
});

// ============================================================
// CONTACTO Y TEXTOS
// ============================================================
function renderAjustes() {
    const a = A.ajustes || {};
    $('aj-whatsapp').value = a.whatsapp ? '+' + soloDigitos(a.whatsapp) : '';
    $('aj-email').value = a.email || '';
    $('aj-nombre').value = a.nombre_sitio || '';
    $('aj-direccion').value = a.direccion || '';
    $('aj-lat').value = a.gps_lat ?? '';
    $('aj-lng').value = a.gps_lng ?? '';
    $('aj-politica').value = a.politica_uso || '';
    $('aj-contrato').value = a.contrato_reserva || '';
    $('aj-version').textContent = a.textos_actualizados ? 'Textos vigentes desde ' + new Date(a.textos_actualizados).toLocaleString('es-CL') : '';
    actualizarWaTest();
}
function actualizarWaTest() {
    const l = linkWhatsApp($('aj-whatsapp').value, 'Prueba desde el panel de cabañas');
    $('aj-wa-test').href = l || '#';
    $('aj-wa-test').classList.toggle('hidden', !l);
}
$('aj-whatsapp').addEventListener('input', actualizarWaTest);

document.querySelectorAll('[data-preview]').forEach(b => b.addEventListener('click', () => {
    const aj = { ...A.ajustes, whatsapp: soloDigitos($('aj-whatsapp').value), email: $('aj-email').value.trim(), nombre_sitio: $('aj-nombre').value.trim() };
    abrirModal('Vista previa', `<div class="max-h-[65vh] overflow-y-auto space-y-1">${textoLegalHTML($(b.dataset.preview).value, aj)}</div>`);
}));

$('form-ajustes').addEventListener('submit', async e => {
    e.preventDefault();
    const wa = soloDigitos($('aj-whatsapp').value);
    if (wa && (wa.length < 10 || wa.length > 15)) return showToast('El WhatsApp debe incluir código de país, ej: +56 9 1234 5678', 'warning');
    if (!wa && !confirm('No hay número de WhatsApp: los huéspedes no podrán enviarte su solicitud por ese medio. ¿Guardar igual?')) return;
    const num = v => v === '' ? null : Number(v);
    const d = {
        id: 1, whatsapp: wa, email: $('aj-email').value.trim(), nombre_sitio: $('aj-nombre').value.trim() || 'Refugio del Llanquihue',
        direccion: $('aj-direccion').value.trim(), gps_lat: num($('aj-lat').value), gps_lng: num($('aj-lng').value),
        politica_uso: $('aj-politica').value.replace(/\r/g, ''), contrato_reserva: $('aj-contrato').value.replace(/\r/g, '')
    };
    const textosCambian = A.ajustes && (d.politica_uso !== (A.ajustes.politica_uso || '') || d.contrato_reserva !== (A.ajustes.contrato_reserva || ''));
    if (textosCambian && !confirm('Cambiaste la política o el contrato. Las reservas nuevas se harán con el texto nuevo (las anteriores conservan el que aceptaron). ¿Continuar?')) return;
    const { data, error } = await cabDb.from('cab_ajustes').upsert(d).select().single();
    if (error) return showToast(msgError(error), 'error');
    A.ajustes = data; renderAjustes(); showToast('Ajustes guardados');
});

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
    // Si se llegó desde el enlace del correo y venía vencido o ya usado, avisar.
    const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
    const errEnlace = hash.get('error_code') || hash.get('error');
    const { data } = await cabDb.auth.getSession();
    if (data.session) iniciarPanel(data.session);
    else {
        mostrarVista('login');
        if (errEnlace) {
            errorLogin(/expired/i.test(errEnlace + (hash.get('error_description') || ''))
                ? 'El enlace del correo ya venció o ya se usó. Pide un código nuevo.'
                : 'No se pudo entrar con el enlace del correo. Pide un código nuevo.');
            history.replaceState(null, '', location.pathname);
        }
    }
    cabDb.auth.onAuthStateChange((evento, session) => {
        if (evento === 'SIGNED_OUT') { panelIniciado = false; mostrarVista('login'); }
        // Entró pulsando el enlace del correo
        if (evento === 'SIGNED_IN' && session) setTimeout(() => iniciarPanel(session), 0);
    });
})();
