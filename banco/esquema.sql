-- Meu painel: guarda os dados de cada pessoa separados.
-- Cole tudo isto no SQL Editor do Supabase e aperte Run. Pode rodar de novo sem perder nada.

-- 1) Quem pode ter conta. Troque pelos e-mails de vocês dois antes de rodar.
create table if not exists public.convidados (email text primary key);
alter table public.convidados enable row level security; -- sem nenhuma regra: ninguém lê pelo app
insert into public.convidados (email) values
  ('seu-email@exemplo.com'),
  ('email-da-sua-esposa@exemplo.com')
on conflict do nothing;

create or replace function public.so_convidados() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.convidados c where lower(c.email) = lower(new.email)) then
    raise exception 'email_nao_convidado';
  end if;
  return new;
end $$;
revoke all on function public.so_convidados() from public;
drop trigger if exists so_convidados on auth.users;
create trigger so_convidados before insert on auth.users for each row execute function public.so_convidados();

-- 2) Os dados. Cada linha tem dono, e o banco só mostra e só aceita as linhas do próprio dono.
create table if not exists public.itens (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  lista text not null check (char_length(lista) between 1 and 40),
  id text not null check (char_length(id) between 1 and 120),
  dados jsonb not null,
  em timestamptz not null default now(),
  primary key (user_id, lista, id)
);
alter table public.itens enable row level security;
alter table public.itens force row level security;
revoke all on public.itens from anon;
grant select, insert, update, delete on public.itens to authenticated;
drop policy if exists "so o dono" on public.itens;
create policy "so o dono" on public.itens for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- 3) Atualiza o PC quando muda no celular, e o contrário.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'itens') then
    alter publication supabase_realtime add table public.itens;
  end if;
end $$;

-- 4) Imagens das notas: pasta particular de cada um.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('imagens', 'imagens', false, 6291456, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
drop policy if exists "imagens do dono" on storage.objects;
create policy "imagens do dono" on storage.objects for all to authenticated
  using (bucket_id = 'imagens' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'imagens' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 5) Código no login: quem ativou só lê e grava depois de confirmar o código.
create schema if not exists privado;
revoke all on schema privado from public, anon;
grant usage on schema privado to authenticated;
create or replace function privado.nivel_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal','aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
$$;
revoke all on function privado.nivel_ok() from public, anon;
grant execute on function privado.nivel_ok() to authenticated;
drop policy if exists "com codigo quando ativado" on public.itens;
create policy "com codigo quando ativado" on public.itens as restrictive for all to authenticated
  using ((select privado.nivel_ok())) with check ((select privado.nivel_ok()));
drop policy if exists "com codigo quando ativado" on storage.objects;
create policy "com codigo quando ativado" on storage.objects as restrictive for all to authenticated
  using ((select privado.nivel_ok())) with check ((select privado.nivel_ok()));

-- 6) Quem pode ligar bancos. Cada pessoa só enxerga a própria linha.
alter table public.convidados add column if not exists bancos boolean not null default false;
revoke all on public.convidados from anon, authenticated;
grant select on public.convidados to authenticated;
drop policy if exists "ve so a propria linha" on public.convidados;
create policy "ve so a propria linha" on public.convidados for select to authenticated
  using (lower(email) = lower((select auth.jwt()->>'email')));
