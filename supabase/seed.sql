-- W09 · Datos semilla de desarrollo. Idempotente (se puede correr varias veces).
-- Sin datos de clientes reales: el cliente y la dirección son ficticios.
-- Sin secretos: ninguna clave, ninguna contraseña. El usuario de Auth se crea por invitación.

insert into public.org (id, name)
values ('00000000-0000-4000-8000-000000000001', 'Organización de ejemplo')
on conflict (id) do nothing;

insert into public.project (id, org_id, name, client_name, address, phase, settings)
values (
  '00000000-0000-4000-8000-000000000101',
  '00000000-0000-4000-8000-000000000001',
  'Proyecto de ejemplo',
  'Cliente ficticio',
  'Dirección ficticia, Santiago',
  'plano',
  '{"escala": "1:50", "tolerancia_mm": 1}'
)
on conflict (id) do nothing;

-- Membresía solo si existe el usuario en auth.users. Flujo: invitar al usuario desde Auth
-- (API admin con service_role, solo en servidor) y volver a correr este seed.
-- El correo ficticio de abajo es un marcador; no corresponde a una persona real.
insert into public.membership (org_id, user_id, role, display_name)
select '00000000-0000-4000-8000-000000000001', u.id, 'admin', 'Administración (ejemplo)'
from auth.users u
where u.email = 'admin-ejemplo@ejemplo.invalid'
on conflict (org_id, user_id) do nothing;
