// ============================================================
// APP INSTALABLE + NOTIFICACIONES (página pública y administrador)
// ============================================================
const PWA = (() => {
    const esIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const instalada = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    let aviso = null;           // evento beforeinstallprompt (Android / Chrome / Edge)
    let registro = null;

    // ---- Service worker
    const listo = ('serviceWorker' in navigator)
        ? navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(r => (registro = r)).catch(() => null)
        : Promise.resolve(null);

    // ---- Botones "Instalar app" (cualquier elemento con data-instalar)
    function pintarBotones() {
        const mostrar = !instalada() && (aviso || esIOS);
        document.querySelectorAll('[data-instalar]').forEach(b => {
            b.classList.toggle('hidden', !mostrar);
            if (mostrar && b.dataset.flex != null) b.classList.add('inline-flex');
        });
    }
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); aviso = e; pintarBotones(); });
    window.addEventListener('appinstalled', () => { aviso = null; pintarBotones(); if (typeof showToast === 'function') showToast('¡App instalada! Ábrela desde la pantalla de inicio.'); });
    document.addEventListener('DOMContentLoaded', pintarBotones);
    document.addEventListener('click', async e => {
        const b = e.target.closest('[data-instalar]');
        if (!b) return;
        e.preventDefault();
        await instalar();
    });

    function instrucciones(html) {
        let m = document.getElementById('pwa-modal');
        if (!m) {
            m = document.createElement('div');
            m.id = 'pwa-modal';
            m.className = 'fixed inset-0 z-[99] flex items-end sm:items-center justify-center bg-black/60 p-3';
            document.body.appendChild(m);
            m.addEventListener('click', ev => { if (ev.target === m || ev.target.closest('[data-cerrar]')) m.remove(); });
        }
        m.innerHTML = `<div class="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl text-stone-800 text-sm space-y-3" style="font-family:'Plus Jakarta Sans',sans-serif">${html}
            <button type="button" data-cerrar class="w-full py-3 rounded-xl bg-stone-100 hover:bg-stone-200 font-semibold">Entendido</button></div>`;
    }

    async function instalar() {
        if (instalada()) return true;
        if (aviso) {
            aviso.prompt();
            const r = await aviso.userChoice.catch(() => ({}));
            aviso = null; pintarBotones();
            return r && r.outcome === 'accepted';
        }
        if (esIOS) {
            instrucciones(`<p class="font-bold text-lg">Instalar en iPhone / iPad</p>
                <ol class="list-decimal pl-5 space-y-1.5">
                    <li>Abre esta página en <strong>Safari</strong>.</li>
                    <li>Toca el botón <strong>Compartir</strong> <span style="font-size:18px">⎋</span> (cuadrado con flecha hacia arriba).</li>
                    <li>Elige <strong>"Agregar a pantalla de inicio"</strong> y toca <strong>Agregar</strong>.</li>
                    <li>Abre la app desde el ícono nuevo.</li>
                </ol>
                <p class="text-xs text-stone-500">En iPhone las notificaciones solo funcionan con la app instalada (iOS 16.4 o más nuevo).</p>`);
            return false;
        }
        instrucciones(`<p class="font-bold text-lg">Instalar la app</p>
            <p>Abre el menú del navegador (<strong>⋮</strong> arriba a la derecha) y elige <strong>"Instalar app"</strong> o <strong>"Agregar a la pantalla principal"</strong>.</p>`);
        return false;
    }

    // ---- Notificaciones push
    const b64aUint8 = s => {
        const p = '='.repeat((4 - s.length % 4) % 4);
        const b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/'));
        return Uint8Array.from([...b].map(c => c.charCodeAt(0)));
    };
    function soportaPush() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }

    function estado() {
        if (!soportaPush()) return esIOS && !instalada() ? 'instalar-ios' : 'no-soportado';
        if (Notification.permission === 'denied') return 'bloqueado';
        return Notification.permission === 'granted' ? 'permitido' : 'preguntar';
    }

    // Pide permiso y devuelve la suscripción (objeto JSON) para guardarla.
    async function suscribir(clavePublica) {
        if (!soportaPush()) {
            if (esIOS && !instalada()) { await instalar(); throw new Error('En iPhone, primero instala la app y actívalas desde ella.'); }
            throw new Error('Este navegador no permite notificaciones.');
        }
        if (!clavePublica) throw new Error('Las notificaciones aún no están activadas por el administrador.');
        const permiso = await Notification.requestPermission();
        if (permiso !== 'granted') throw new Error('No se dio permiso. Actívalo en los ajustes del navegador para este sitio.');
        const reg = (await listo) || (await navigator.serviceWorker.ready);
        let sub = await reg.pushManager.getSubscription();
        const clave = b64aUint8(clavePublica);
        if (sub) {
            // si la suscripción es de otra llave, rehacerla
            const actual = sub.options && sub.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
            if (actual && actual.join() !== clave.join()) { await sub.unsubscribe(); sub = null; }
        }
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: clave });
        const j = sub.toJSON();
        j.dispositivo = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
        if (/android/i.test(navigator.userAgent)) j.dispositivo = 'Android';
        else if (esIOS) j.dispositivo = 'iPhone/iPad';
        return j;
    }

    return { esIOS, instalada, instalar, estado, suscribir, listo, pintarBotones };
})();
