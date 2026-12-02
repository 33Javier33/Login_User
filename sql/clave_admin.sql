-- ═══════════════════════════════════════════════════════════════════
-- CLAVE DEL ADMINISTRADOR (6 números)
-- Supabase → SQL Editor → pegar todo → cambiar 123456 por tu clave → Run.
-- Sirve también si olvidas la clave: lo vuelves a correr con una nueva.
-- ═══════════════════════════════════════════════════════════════════
do $$
declare
    v_clave text := '123456';                           -- ← TU CLAVE DE 6 NÚMEROS
    v_email text := 'carlospn.interactive@gmail.com';   -- correo del administrador
    v_id    uuid;
begin
    if v_clave !~ '^\d{6}$' then raise exception 'La clave debe tener exactamente 6 números'; end if;

    insert into public.cab_admins (email) values (v_email) on conflict (email) do nothing;

    select id into v_id from auth.users where lower(email) = lower(v_email);

    if v_id is null then
        v_id := gen_random_uuid();
        insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                                raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                                confirmation_token, email_change, email_change_token_new, recovery_token)
        values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
                extensions.crypt(v_clave, extensions.gen_salt('bf')), now(),
                '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
        insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
        values (gen_random_uuid(), v_id, v_id::text,
                jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
                'email', now(), now(), now());
    else
        update auth.users
           set encrypted_password = extensions.crypt(v_clave, extensions.gen_salt('bf')),
               email_confirmed_at = coalesce(email_confirmed_at, now()),
               updated_at = now()
         where id = v_id;
    end if;
end $$;

select 'Listo: entra a /admin.html con tu correo y la clave' as resultado;
