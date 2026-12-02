// ============================================================
// CABAÑAS — conexión a Supabase (misma base que socios-comicion, proyecto SOC)
// La llave "anon" es pública por diseño: lo que protege los datos son las
// políticas RLS de cabanas/sql/cabanas_setup.sql.
// ============================================================
const CAB_SB_URL = 'https://teemahksasdougehrcly.supabase.co';
const CAB_SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRlZW1haGtzYXNkb3VnZWhyY2x5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyOTkwNjIsImV4cCI6MjA5Njg3NTA2Mn0.EIQ7gRcwf3zYgvGESKw3s5lnZMABN_EuNWsrJK3L1zk';
const CAB_BUCKET = 'cabanas';

// storageKey propio: la sesión del admin de cabañas no se mezcla con nada más.
const cabDb = supabase.createClient(CAB_SB_URL, CAB_SB_KEY, {
    auth: { storageKey: 'cab-admin-auth', persistSession: true }
});
