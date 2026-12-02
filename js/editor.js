// ============================================================
// EDITOR VISUAL DE LA PÁGINA  (index.html?editar)
// Solo funciona con la sesión del administrador. Se pincha cualquier texto
// para cambiarlo, y con los checks del panel de abajo se muestra u oculta
// cada parte. Nada cambia en la página pública hasta pulsar "Guardar".
// ============================================================
(() => {
    if (!MODO_EDITOR) return;

    const ed = {
        ocultos: new Set(),
        funciones: {},
        extra: {},              // titulo_pestana, horarios_llegada, img_portada
        amenQuitadas: {},       // cabanaId -> Set(índices)
        cabOcultas: new Set(),
        resOcultas: new Set(),
        sel: null,
        sucio: false
    };
    const $ = id => document.getElementById(id);

    // ---------- estilos del editor ----------
    const css = document.createElement('style');
    css.textContent = `
        body.modo-editor { padding-top: 64px; padding-bottom: 240px; }
        body.modo-editor header.sticky { top: 64px; }
        .modo-editor [data-t], .modo-editor [data-cf] { cursor: text; border-radius: 4px; }
        .modo-editor [data-t]:hover, .modo-editor [data-cf]:hover { outline: 2px dashed #c0864a; outline-offset: 2px; }
        .modo-editor [data-t]:focus, .modo-editor [data-cf]:focus { outline: 2px solid #c0864a; outline-offset: 2px; background: rgba(255,255,255,.12); }
        .modo-editor [data-cf]:empty::before { content: attr(data-vacio); opacity: .5; font-style: italic; }
        .modo-editor .ed-sel { outline: 3px solid #34644e !important; outline-offset: 3px; }
        .ed-tinaja-txt { background: #fef08a !important; color: #713f12 !important; }
        .cab-off-ed { opacity: .3 !important; outline: 2px dashed #dc2626 !important; outline-offset: 2px; }
        #ed-barra, #ed-panel { font-family: "Plus Jakarta Sans", sans-serif; }
        /* Los avisos van arriba: abajo los tapaba el panel */
        body.modo-editor #toast-container { top: 76px; bottom: auto; z-index: 95; }
    `;
    document.head.appendChild(css);

    // ---------- barra superior ----------
    const barra = document.createElement('div');
    barra.id = 'ed-barra';
    barra.className = 'fixed top-0 inset-x-0 z-[80] bg-madera-600 text-white shadow-lg';
    barra.innerHTML = `
        <div class="max-w-7xl mx-auto px-3 h-16 flex items-center gap-2 justify-between">
            <div class="flex items-center gap-2 min-w-0">
                <i class="fa-solid fa-pen-to-square text-lg"></i>
                <div class="min-w-0">
                    <p class="font-bold text-sm leading-tight">Editando la página</p>
                    <p class="text-[11px] opacity-90 truncate">Pincha cualquier texto para cambiarlo. Abajo aparecen los checks para mostrar u ocultar.</p>
                </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
                <label class="hidden sm:flex items-center gap-1.5 text-xs font-semibold bg-white/15 rounded-lg px-2.5 py-2 cursor-pointer">
                    <input type="checkbox" id="ed-tinaja" class="w-4 h-4"> Ofrecemos tinaja
                </label>
                <button type="button" id="ed-pestana" class="text-xs font-semibold bg-white/15 hover:bg-white/25 rounded-lg px-2.5 py-2" title="Título y descripción que se ven al compartir el link por WhatsApp y en Google"><i class="fa-brands fa-whatsapp mr-1"></i><span class="hidden md:inline">Al compartir</span></button>
                <a href="admin.html" id="ed-salir" class="text-xs font-semibold bg-white/15 hover:bg-white/25 rounded-lg px-2.5 py-2">Salir</a>
                <button type="button" id="ed-guardar" class="text-xs font-bold bg-bosque-900 hover:bg-bosque-950 rounded-lg px-3 py-2"><i class="fa-solid fa-floppy-disk mr-1"></i>Guardar</button>
            </div>
        </div>`;

    // ---------- panel inferior (lo seleccionado) ----------
    const panel = document.createElement('div');
    panel.id = 'ed-panel';
    panel.className = 'fixed bottom-0 inset-x-0 z-[80] bg-white border-t-4 border-madera-500 shadow-2xl max-h-[45vh] overflow-y-auto';
    panel.innerHTML = `<div id="ed-panel-in" class="max-w-4xl mx-auto p-4 text-sm text-stone-700"></div>`;

    function pintarPanelVacio() {
        $('ed-panel-in').innerHTML = `
            <p class="font-bold text-bosque-950 mb-1"><i class="fa-solid fa-hand-pointer mr-1 text-madera-600"></i>Pincha cualquier parte de la página</p>
            <p class="text-xs text-stone-500">Los textos se escriben directamente encima. Al pinchar algo, aquí aparecen los checks para <strong>mostrarlo u ocultarlo</strong> (a él y a la sección donde está).
            Lo oculto se ve en gris con borde rojo mientras editas, y desaparece para los visitantes al guardar.</p>
            <label class="sm:hidden mt-3 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" id="ed-tinaja-m" class="w-4 h-4 accent-bosque-700" ${hayTinajaEd() ? 'checked' : ''}> Ofrecemos tinaja</label>`;
        const m = $('ed-tinaja-m');
        if (m) m.addEventListener('change', () => cambiarTinaja(m.checked));
    }

    // ---------- helpers ----------
    const textoDe = el => el.textContent.replace(/\s+/g, ' ').trim();
    const corto = (t, n = 50) => t.length > n ? t.slice(0, n) + '…' : t;
    function hayTinajaEd() { return ed.funciones.tinaja !== false; }
    function marcarSucio() { ed.sucio = true; $('ed-guardar').classList.add('animate-pulse'); }

    function claveOcultable(el) {
        if (el.dataset.b) return { tipo: 'b', key: el.dataset.b, label: el.dataset.bl };
        if (el.dataset.t) return { tipo: 't', key: el.dataset.t, label: `Texto “${corto(textoDe(el))}”` };
        if (el.dataset.am != null) return { tipo: 'am', key: el.closest('[data-cid]').dataset.cid + ':' + el.dataset.am, label: el.dataset.bl };
        if (el.dataset.cid) return { tipo: 'cab', key: el.dataset.cid, label: `Cabaña “${corto(textoDe(el.querySelector('[data-cf=nombre]')))}” completa` };
        if (el.dataset.rid) return { tipo: 'rid', key: el.dataset.rid, label: el.dataset.bl };
        return null;
    }
    function estaVisible(o) {
        if (o.tipo === 'b' || o.tipo === 't') return !ed.ocultos.has(o.key);
        if (o.tipo === 'am') { const [c, i] = o.key.split(':'); return !(ed.amenQuitadas[c] && ed.amenQuitadas[c].has(+i)); }
        if (o.tipo === 'cab') return !ed.cabOcultas.has(o.key);
        if (o.tipo === 'rid') return !ed.resOcultas.has(o.key);
    }
    function fijarVisible(o, el, visible) {
        if (o.tipo === 'b' || o.tipo === 't') visible ? ed.ocultos.delete(o.key) : ed.ocultos.add(o.key);
        if (o.tipo === 'am') {
            const [c, i] = o.key.split(':');
            ed.amenQuitadas[c] = ed.amenQuitadas[c] || new Set();
            visible ? ed.amenQuitadas[c].delete(+i) : ed.amenQuitadas[c].add(+i);
        }
        if (o.tipo === 'cab') visible ? ed.cabOcultas.delete(o.key) : ed.cabOcultas.add(o.key);
        if (o.tipo === 'rid') visible ? ed.resOcultas.delete(o.key) : ed.resOcultas.add(o.key);
        repintarOcultos();
        marcarSucio();
    }
    function repintarOcultos() {
        document.querySelectorAll('[data-t],[data-b]').forEach(el => {
            const off = ed.ocultos.has(el.dataset.b) || ed.ocultos.has(el.dataset.t) || (!hayTinajaEd() && el.dataset.f === 'tinaja');
            el.classList.toggle('cab-off-ed', off);
        });
        document.querySelectorAll('[data-cid]').forEach(a => {
            a.classList.toggle('cab-off-ed', ed.cabOcultas.has(a.dataset.cid));
            a.querySelectorAll('[data-am]').forEach(x => {
                const q = ed.amenQuitadas[a.dataset.cid];
                x.classList.toggle('cab-off-ed', (q && q.has(+x.dataset.am)) || (!hayTinajaEd() && /tinaja/i.test(textoDe(x))));
            });
        });
        document.querySelectorAll('[data-rid]').forEach(r => r.classList.toggle('cab-off-ed', ed.resOcultas.has(r.dataset.rid)));
    }
    function cambiarTinaja(on) {
        ed.funciones.tinaja = on;
        $('ed-tinaja').checked = on;
        repintarOcultos();
        marcarSucio();
        showToast(on ? 'La tinaja vuelve a aparecer en la página.' : 'Todo lo de la tinaja se ocultará de la página.');
        setTimeout(avisarTextosTinaja, 1200);
    }

    // ---------- vista al compartir el link (WhatsApp / Google) ----------
    function editarCompartir() {
        if (ed.sel) ed.sel.classList.remove('ed-sel');
        const meta = document.querySelector('meta[name="description"]');
        const desc = ed.extra.descripcion_meta || (meta ? meta.content : '');
        $('ed-panel-in').innerHTML = `
            <p class="font-bold text-bosque-950 mb-2"><i class="fa-brands fa-whatsapp text-emerald-600 mr-1"></i>Cómo se ve el link al compartirlo (WhatsApp, Facebook, Google)</p>
            <label class="block"><span class="etiqueta">Título</span><input id="ed-m-tit" class="campo !py-2" maxlength="90" value="${esc(ed.extra.titulo_pestana || document.title)}"></label>
            <label class="block mt-2"><span class="etiqueta">Descripción</span><textarea id="ed-m-desc" rows="2" maxlength="200" class="campo !py-2">${esc(desc)}</textarea></label>
            <p class="text-[11px] text-stone-500 mt-1">La foto que sale es la de portada. Ojo: WhatsApp guarda la vista previa un tiempo; los cambios se ven en links compartidos de nuevo, a veces después de unas horas.</p>`;
        $('ed-m-tit').addEventListener('input', e => { ed.extra.titulo_pestana = e.target.value.trim(); document.title = ed.extra.titulo_pestana || document.title; marcarSucio(); });
        $('ed-m-desc').addEventListener('input', e => { ed.extra.descripcion_meta = e.target.value.trim(); marcarSucio(); });
    }

    // Al apagar la tinaja: marcar en amarillo los textos que todavía la nombran
    function avisarTextosTinaja() {
        document.querySelectorAll('.ed-tinaja-txt').forEach(x => x.classList.remove('ed-tinaja-txt'));
        if (hayTinajaEd()) return;
        const quedan = [...document.querySelectorAll('[data-t],[data-cf]')]
            .filter(el => /tinaja/i.test(el.textContent) && !el.closest('.cab-off-ed'));
        quedan.forEach(el => el.classList.add('ed-tinaja-txt'));
        const meta = ed.extra.descripcion_meta || (document.querySelector('meta[name="description"]') || {}).content || '';
        const enMeta = /tinaja/i.test(meta) || /tinaja/i.test(ed.extra.titulo_pestana || '');
        if (quedan.length || enMeta)
            showToast(`Aún hay ${quedan.length} texto(s) que nombran la tinaja (marcados en amarillo)${enMeta ? ' y también la vista al compartir' : ''}. Cámbialos o quítalos.`, 'warning');
    }

    // ---------- selección ----------
    function seleccionar(target) {
        if (ed.sel) ed.sel.classList.remove('ed-sel');
        const cadena = [];
        for (let el = target; el && el !== document.body; el = el.parentElement) {
            const o = claveOcultable(el);
            if (o && !cadena.some(c => c.key === o.key)) cadena.push({ ...o, el });
            if (cadena.length >= 5) break;
        }
        const editable = target.closest('[data-t],[data-cf]');
        ed.sel = (cadena[0] && cadena[0].el) || target;
        ed.sel.classList.add('ed-sel');

        let html = '';
        if (editable) {
            html += `<p class="font-bold text-bosque-950"><i class="fa-solid fa-i-cursor mr-1 text-madera-600"></i>Escribe directamente sobre el texto marcado</p>`;
            if (editable.dataset.t && editable.dataset.def && textoDe(editable) !== editable.dataset.def)
                html += `<button type="button" id="ed-restaurar" class="mt-1 text-xs text-bosque-700 underline">Volver al texto original: “${esc(corto(editable.dataset.def, 70))}”</button>`;
        }
        const campo = target.closest('[data-tp]');
        if (campo) html += `<label class="block mt-2"><span class="etiqueta">Texto de ejemplo dentro del campo</span>
            <input id="ed-ph" class="campo !py-2" value="${esc(campo.placeholder)}"></label>`;
        if (target.closest('#arrival-time')) html += `<label class="block mt-2"><span class="etiqueta">Horarios de llegada (uno por línea)</span>
            <textarea id="ed-horarios" rows="4" class="campo !py-2">${esc([...$('arrival-time').options].map(o => o.value).join('\n'))}</textarea></label>`;
        if (target.closest('[data-b="sec_portada"]')) html += `<div class="mt-2 flex items-center gap-2">
            <label class="btn-ed cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold bg-bosque-800 text-white rounded-lg px-3 py-2">
            <i class="fa-regular fa-image"></i>Cambiar foto de portada<input type="file" id="ed-foto" accept="image/*" class="hidden"></label>
            <span id="ed-foto-estado" class="text-xs text-stone-500"></span></div>`;
        if (target.closest('#cabins-grid img, #cabins-grid [data-accion="lightbox"]'))
            html += `<p class="mt-2 text-xs text-stone-500"><i class="fa-regular fa-images mr-1"></i>Las fotos de cada cabaña se cambian en <a class="underline text-bosque-700" href="admin.html#cabanas">Admin → Cabañas y fotos</a>.</p>`;
        if (cadena.some(c => c.el.dataset.f === 'tinaja' || (c.tipo === 'am' && /tinaja/i.test(textoDe(c.el)))))
            html += `<label class="mt-3 flex items-center gap-2 font-semibold text-madera-800"><input type="checkbox" id="ed-tinaja-p" class="w-4 h-4 accent-bosque-700" ${hayTinajaEd() ? 'checked' : ''}>
                     Ofrecemos tinaja <span class="text-xs font-normal text-stone-500">(si lo desmarcas, la tinaja desaparece de TODA la página)</span></label>`;
        if (cadena.length) {
            html += `<p class="mt-3 mb-1 text-xs font-bold uppercase tracking-wider text-stone-500">Mostrar en la página</p><div class="space-y-1">`;
            cadena.forEach((c, i) => {
                html += `<label class="flex items-center gap-2 py-1 cursor-pointer"><input type="checkbox" data-ed-vis="${i}" class="w-4 h-4 accent-bosque-700" ${estaVisible(c) ? 'checked' : ''}>
                    <span>${esc(c.label || 'Elemento')}</span></label>`;
            });
            html += `</div>`;
        }
        if (!html) html = `<p class="text-xs text-stone-500">Esta parte no se edita aquí. Prueba pinchando sobre un texto.</p>`;
        $('ed-panel-in').innerHTML = html;

        $('ed-panel-in').querySelectorAll('[data-ed-vis]').forEach(chk => chk.addEventListener('change', () => {
            const c = cadena[+chk.dataset.edVis];
            fijarVisible(c, c.el, chk.checked);
        }));
        const r = $('ed-restaurar');
        if (r) r.addEventListener('click', () => { editable.textContent = editable.dataset.def; marcarSucio(); seleccionar(editable); });
        const ph = $('ed-ph');
        if (ph) ph.addEventListener('input', () => { campo.placeholder = ph.value; marcarSucio(); });
        const ho = $('ed-horarios');
        if (ho) ho.addEventListener('input', () => {
            ed.extra.horarios_llegada = ho.value;
            const l = ho.value.split('\n').map(x => x.trim()).filter(Boolean);
            $('arrival-time').innerHTML = l.map(h => `<option value="${esc(h)}">${esc(h)}</option>`).join('');
            marcarSucio();
        });
        const tp = $('ed-tinaja-p');
        if (tp) tp.addEventListener('change', () => cambiarTinaja(tp.checked));
        const foto = $('ed-foto');
        if (foto) foto.addEventListener('change', subirPortada);
    }

    async function subirPortada(e) {
        const file = e.target.files[0];
        if (!file) return;
        $('ed-foto-estado').textContent = 'Subiendo…';
        try {
            const blob = await comprimir(file, 1920);
            const path = `portada/${Date.now()}.jpg`;
            const up = await cabDb.storage.from(CAB_BUCKET).upload(path, blob, { contentType: 'image/jpeg' });
            if (up.error) throw up.error;
            ed.extra.img_portada = cabDb.storage.from(CAB_BUCKET).getPublicUrl(path).data.publicUrl;
            $('hero-img').src = ed.extra.img_portada;
            $('ed-foto-estado').textContent = 'Lista. Pulsa Guardar.';
            marcarSucio();
        } catch (err) { $('ed-foto-estado').textContent = msgError(err); }
    }
    function comprimir(file, max) {
        return new Promise((res, rej) => {
            const u = URL.createObjectURL(file), img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(u);
                const k = Math.min(1, max / Math.max(img.width, img.height));
                const cv = document.createElement('canvas');
                cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
                cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
                cv.toBlob(b => b ? res(b) : rej(new Error('No se pudo procesar la imagen')), 'image/jpeg', 0.85);
            };
            img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Archivo de imagen no válido')); };
            img.src = u;
        });
    }

    // ---------- guardar ----------
    async function guardar() {
        const btn = $('ed-guardar');
        try {
            // 1) Textos, ocultos, funciones
            const textos = { ...((estado.ajustes && estado.ajustes.textos) || {}) };
            document.querySelectorAll('[data-t]').forEach(el => {
                const v = textoDe(el);
                if (v && v !== el.dataset.def) textos[el.dataset.t] = v; else delete textos[el.dataset.t];
            });
            document.querySelectorAll('[data-tp]').forEach(el => {
                const v = el.placeholder.trim();
                if (v && v !== el.dataset.def) textos[el.dataset.tp] = v; else delete textos[el.dataset.tp];
            });
            Object.entries(ed.extra).forEach(([k, v]) => { if (v) textos[k] = v; else delete textos[k]; });
            textos.ocultos = [...ed.ocultos];
            textos.funciones = { ...ed.funciones };
            const r1 = await cabDb.from('cab_ajustes').update({ textos }).eq('id', 1).select().single();
            if (r1.error) throw r1.error;
            estado.ajustes = r1.data;

            // 2) Cabañas editadas directamente en la tarjeta
            for (const art of document.querySelectorAll('#cabins-grid [data-cid]')) {
                const c = estado.cabanas.find(x => x.id === art.dataset.cid);
                if (!c) continue;
                const val = f => { const el = art.querySelector(`[data-cf="${f}"]`); return el ? el.innerText.trim() : null; };
                const quitar = ed.amenQuitadas[c.id] || new Set();
                const amenidades = [];
                art.querySelectorAll('[data-am]').forEach(x => {
                    const i = +x.dataset.am;
                    if (quitar.has(i)) return;
                    const label = textoDe(x.querySelector('[data-cf=amenidad]'));
                    if (label) amenidades.push({ icon: (c.amenidades[i] || {}).icon || 'fa-check', label });
                });
                // las que no se dibujaron (tinaja apagada) se conservan
                c.amenidades.forEach((a, i) => { if (!art.querySelector(`[data-am="${i}"]`)) amenidades.splice(i, 0, a); });
                const cambios = {};
                const nombre = val('nombre'); if (nombre && nombre !== c.nombre) cambios.nombre = nombre;
                const lema = val('lema'); if (lema != null && lema !== (c.lema || '')) cambios.lema = lema;
                const desc = val('descripcion'); if (desc != null && desc !== (c.descripcion || '')) cambios.descripcion = desc;
                const etq = val('etiqueta'); if (etq != null && etq !== (c.etiqueta || '')) cambios.etiqueta = etq;
                const precio = parseInt(String(val('precio_noche') || '').replace(/\D/g, ''), 10);
                if (isFinite(precio) && precio !== c.precio_noche) cambios.precio_noche = precio;
                if (JSON.stringify(amenidades) !== JSON.stringify(c.amenidades)) cambios.amenidades = amenidades;
                if (ed.cabOcultas.has(c.id)) cambios.activa = false;
                if (Object.keys(cambios).length) {
                    const r = await cabDb.from('cab_cabanas').update(cambios).eq('id', c.id);
                    if (r.error) throw r.error;
                    Object.assign(c, cambios);
                }
            }
            // 3) Comentarios ocultados
            for (const id of ed.resOcultas) {
                const r = await cabDb.from('cab_resenas').update({ aprobada: false }).eq('id', id);
                if (r.error) throw r.error;
            }
            ed.sucio = false;
            btn.classList.remove('animate-pulse');
            avisarCambio('contenido');          // las páginas abiertas se actualizan solas
            showToast('¡Guardado! La página principal ya muestra los cambios.');
            return true;
        } catch (err) {
            showToast(/textos/.test(err.message || '') ? 'Falta correr en Supabase la línea SQL de "textos".' : msgError(err), 'error');
            return false;
        }
    }

    // ---------- activar ----------
    async function activar() {
        const { data } = await cabDb.auth.getSession();
        const { data: esAdmin } = data.session ? await cabDb.rpc('cab_es_admin') : { data: false };
        if (!esAdmin) {
            alert('Para editar la página primero entra al administrador.');
            location.href = 'admin.html';
            return;
        }
        const t = (estado.ajustes && estado.ajustes.textos) || {};
        ed.ocultos = new Set(Array.isArray(t.ocultos) ? t.ocultos : []);
        ed.funciones = { ...(t.funciones || {}) };
        ed.extra = { titulo_pestana: t.titulo_pestana || '', descripcion_meta: t.descripcion_meta || '', horarios_llegada: t.horarios_llegada || '', img_portada: t.img_portada || '' };

        document.body.classList.add('modo-editor');
        document.body.appendChild(barra);
        document.body.appendChild(panel);
        $('ed-tinaja').checked = hayTinajaEd();
        pintarPanelVacio();

        const editableAttr = (() => { const d = document.createElement('div'); d.contentEditable = 'plaintext-only'; return d.contentEditable === 'plaintext-only' ? 'plaintext-only' : 'true'; })();
        document.querySelectorAll('[data-t],[data-cf]').forEach(el => {
            el.setAttribute('contenteditable', editableAttr);
            el.spellcheck = true;
        });
        repintarOcultos();
        avisarTextosTinaja();

        // Pinchar = seleccionar/editar; nunca navegar ni enviar formularios.
        document.addEventListener('click', e => {
            if (e.target.closest('#ed-barra, #ed-panel, #toast-container')) return;
            if (e.target.closest('#legal-modal, #confirmation-modal, #lightbox-modal')) return;
            e.preventDefault();
            e.stopPropagation();
            seleccionar(e.target);
        }, true);
        document.addEventListener('mousedown', e => {
            if (e.target.closest('select')) { e.preventDefault(); seleccionar(e.target); }
        }, true);
        document.addEventListener('submit', e => { e.preventDefault(); e.stopPropagation(); }, true);
        document.addEventListener('keydown', e => {
            const el = e.target.closest && e.target.closest('[data-t],[data-cf]');
            if (el && e.key === 'Enter' && el.dataset.cf !== 'descripcion') { e.preventDefault(); el.blur(); }
        }, true);
        document.addEventListener('input', e => {
            const el = e.target.closest && e.target.closest('[data-t],[data-cf]');
            if (!el) return;
            marcarSucio();
            if (!/tinaja/i.test(el.textContent)) el.classList.remove('ed-tinaja-txt');
        }, true);

        $('ed-guardar').addEventListener('click', () => guardando($('ed-guardar'), guardar));
        canalSuscrito();   // dejar listo el canal para avisar al guardar
        $('ed-tinaja').addEventListener('change', () => cambiarTinaja($('ed-tinaja').checked));
        $('ed-pestana').addEventListener('click', editarCompartir);
        $('ed-salir').addEventListener('click', e => {
            if (ed.sucio && !confirm('Hay cambios sin guardar. ¿Salir igual?')) e.preventDefault();
        });
        window.addEventListener('beforeunload', e => { if (ed.sucio) { e.preventDefault(); e.returnValue = ''; } });
    }

    document.addEventListener('cab:lista', activar);
})();
