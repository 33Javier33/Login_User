// ============================================================
// Vista previa al compartir el link (WhatsApp, Facebook, Google…)
//
// Esas apps NO ejecutan el JavaScript de la página: leen el <title> y las
// etiquetas <meta> tal como vienen del servidor. Este middleware de Vercel
// intercepta la página principal, toma index.html y le pone el título, la
// descripción y la foto que el administrador configuró (cab_ajustes.textos).
// Si algo falla, se entrega la página normal sin cambios.
// ============================================================
export const config = { matcher: ['/', '/index.html'] };

const SB_URL = 'https://teemahksasdougehrcly.supabase.co';
const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRlZW1haGtzYXNkb3VnZWhyY2x5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyOTkwNjIsImV4cCI6MjA5Njg3NTA2Mn0.EIQ7gRcwf3zYgvGESKw3s5lnZMABN_EuNWsrJK3L1zk';

const escAttr = v => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function sb(path) {
    const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` } });
    if (!r.ok) throw new Error('supabase ' + r.status);
    return r.json();
}

export default async function middleware(request) {
    const url = new URL(request.url);
    if (url.searchParams.has('__raw')) return;          // la copia original, sin tocar
    try {
        const base = new URL('/index.html', url);
        base.searchParams.set('__raw', '1');
        const [paginaResp, ajustes, cabanas] = await Promise.all([
            fetch(base, { headers: { 'user-agent': 'cab-middleware' } }),
            sb('cab_ajustes?id=eq.1&select=nombre_sitio,textos'),
            sb('cab_cabanas?activa=eq.true&select=fotos&order=orden.asc&limit=1')
        ]);
        if (!paginaResp.ok) return;
        let html = await paginaResp.text();
        const aj = (ajustes && ajustes[0]) || {};
        const t = aj.textos || {};

        const titulo = (t.titulo_pestana || '').trim();
        const desc = (t.descripcion_meta || '').trim();
        const foto = (t.img_portada || '').trim()
            || (((cabanas && cabanas[0] && cabanas[0].fotos) || [])[0] || {}).url || '';

        if (titulo) {
            html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escAttr(titulo)}</title>`)
                       .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${escAttr(titulo)}$2`);
        }
        if (desc) {
            html = html.replace(/(<meta name="description" content=")[^"]*(")/, `$1${escAttr(desc)}$2`)
                       .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${escAttr(desc)}$2`);
        }
        if (/^https:\/\//.test(foto)) {
            html = html.replace(/(<meta property="og:image" content=")[^"]*(")/, `$1${escAttr(foto)}$2`);
        }
        html = html.replace(/(<meta property="og:url" content=")[^"]*(")/, `$1${escAttr(url.origin + '/')}$2`);

        return new Response(html, {
            status: 200,
            headers: {
                'content-type': 'text/html; charset=utf-8',
                // 1 minuto en la red de Vercel; luego se renueva solo
                'cache-control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300'
            }
        });
    } catch (e) {
        return;  // ante cualquier error, la página normal
    }
}
