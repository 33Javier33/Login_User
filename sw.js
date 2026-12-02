// ============================================================
// Service worker: app instalable + notificaciones push
// ============================================================
const CACHE = 'cabanas-v1';
const BASICOS = ['/', '/index.html', '/admin.html', '/css/cabanas.css', '/js/config.js', '/js/comun.js',
                 '/js/publico.js', '/js/admin.js', '/js/editor.js', '/js/pwa.js', '/js/tw-config.js',
                 '/icons/icon-192.png', '/icons/admin-192.png', '/icons/badge-96.png'];

self.addEventListener('install', e => {
    e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASICOS)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
    e.waitUntil(caches.keys()
        .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
        .then(() => self.clients.claim()));
});

// Siempre primero la red (para ver lo último); si no hay internet, lo guardado.
self.addEventListener('fetch', e => {
    const req = e.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
    e.respondWith(
        fetch(req).then(resp => {
            if (resp && resp.ok && resp.type === 'basic') {
                const copia = resp.clone();
                caches.open(CACHE).then(c => c.put(req, copia));
            }
            return resp;
        }).catch(() => caches.match(req, { ignoreSearch: true })
            .then(r => r || (req.mode === 'navigate' ? caches.match(url.pathname.startsWith('/admin') ? '/admin.html' : '/index.html') : undefined)))
    );
});

// ---------- Notificaciones ----------
self.addEventListener('push', e => {
    let d = {};
    try { d = e.data ? e.data.json() : {}; } catch { d = { titulo: 'Aviso de reservas', cuerpo: e.data ? e.data.text() : '' }; }
    const esAdmin = (d.url || '').startsWith('/admin');
    e.waitUntil(self.registration.showNotification(d.titulo || 'Aviso de reservas', {
        body: d.cuerpo || '',
        icon: esAdmin ? '/icons/admin-192.png' : '/icons/icon-192.png',
        badge: '/icons/badge-96.png',
        tag: d.tag || undefined,
        renotify: !!d.tag,
        requireInteraction: esAdmin,          // en computador, queda visible hasta que la mires
        vibrate: [200, 100, 200],
        data: { url: d.url || '/' }
    }));
});

self.addEventListener('notificationclick', e => {
    e.notification.close();
    const destino = new URL(e.notification.data && e.notification.data.url || '/', location.origin).href;
    e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(lista => {
        const misma = lista.find(c => c.url.split('#')[0] === destino.split('#')[0]);
        if (misma) { misma.focus(); return misma.navigate ? misma.navigate(destino).catch(() => {}) : undefined; }
        return self.clients.openWindow(destino);
    }));
});

// Si el navegador renueva la suscripción, se avisa a la página para guardarla de nuevo
self.addEventListener('pushsubscriptionchange', e => {
    e.waitUntil(self.clients.matchAll({ type: 'window' }).then(l => l.forEach(c => c.postMessage({ tipo: 'resuscribir' }))));
});
