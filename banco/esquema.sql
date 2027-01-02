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

-- lembretes no celular
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- aparelhos que recebem lembrete: cada pessoa só enxerga os próprios
create table public.aparelhos (
  endpoint text primary key check (length(endpoint) < 1000 and endpoint ~ '^https://'),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  p256dh text not null check (length(p256dh) < 200),
  auth text not null check (length(auth) < 100),
  nome text not null default '' check (length(nome) < 60),
  em timestamptz not null default now()
);
create index on public.aparelhos(user_id);
alter table public.aparelhos enable row level security;
revoke all on public.aparelhos from anon, authenticated;
grant select, delete on public.aparelhos to authenticated;
create policy "so o dono" on public.aparelhos for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "com codigo quando ativado" on public.aparelhos as restrictive for all to authenticated using ((select privado.nivel_ok())) with check ((select privado.nivel_ok()));

-- liga o aparelho pra quem está usando agora (se era de outra conta, passa pra esta)
create or replace function public.aparelho_liga(p_endpoint text, p_p256dh text, p_auth text, p_nome text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not privado.nivel_ok() then raise exception 'sem acesso' using errcode = '42501'; end if;
  if (select count(*) from public.aparelhos where user_id = auth.uid() and endpoint <> p_endpoint) >= 8 then
    delete from public.aparelhos where endpoint = (select endpoint from public.aparelhos where user_id = auth.uid() order by em limit 1);
  end if;
  insert into public.aparelhos(endpoint, user_id, p256dh, auth, nome, em) values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(coalesce(p_nome,''),50), now())
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, nome = excluded.nome, em = now();
end $$;
revoke all on function public.aparelho_liga(text,text,text,text) from public, anon;
grant execute on function public.aparelho_liga(text,text,text,text) to authenticated;

-- chaves e controle: ninguém de fora lê
create table privado.avisos_chave (id int primary key default 1 check (id = 1), pub text, priv jsonb, segredo text not null default encode(extensions.gen_random_bytes(32),'hex'));
insert into privado.avisos_chave(id) values (1);
create table privado.avisos_ja (user_id uuid not null references auth.users(id) on delete cascade, chave text not null, em timestamptz not null default now(), primary key (user_id, chave));
alter table privado.avisos_chave enable row level security;
alter table privado.avisos_ja enable row level security;

-- só o servidor chama as de baixo
create or replace function public.avisos_chave() returns jsonb language sql security definer set search_path = '' as
$$ select jsonb_build_object('pub',pub,'priv',priv,'segredo',segredo) from privado.avisos_chave where id = 1 $$;
create or replace function public.avisos_chave_guarda(p_pub text, p_priv jsonb) returns jsonb language plpgsql security definer set search_path = '' as
$$ begin update privado.avisos_chave set pub = p_pub, priv = p_priv where id = 1 and pub is null; return public.avisos_chave(); end $$;
-- só rotina: nada de finanças sai daqui
create or replace function public.avisos_pega(p_dia date, p_user uuid default null) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('user', u.user_id,
    'aparelhos', (select jsonb_agg(jsonb_build_object('endpoint',a.endpoint,'p256dh',a.p256dh,'auth',a.auth)) from public.aparelhos a where a.user_id = u.user_id),
    'itens', (select coalesce(jsonb_agg(jsonb_build_object('l',i.lista,'id',i.id,'d',i.dados)),'[]'::jsonb) from public.itens i where i.user_id = u.user_id and (
        i.lista in ('tarefas','habitos','lembretes','fichas')
        or (i.lista = 'feitos' and i.dados->>'m' = to_char(p_dia,'YYYY-MM'))
        or (i.lista = 'sessoes' and i.dados->>'data' = to_char(p_dia,'YYYY-MM-DD'))
        or (i.lista = 'config' and i.id in ('avisos','login')))))), '[]'::jsonb)
  from (select distinct user_id from public.aparelhos where p_user is null or user_id = p_user) u $$;
create or replace function public.avisos_marca(p_user uuid, p_chaves text[]) returns setof text language sql security definer set search_path = '' as
$$ insert into privado.avisos_ja(user_id,chave) select p_user, unnest(p_chaves) on conflict do nothing returning chave $$;
create or replace function public.avisos_tira(p_endpoint text) returns void language sql security definer set search_path = '' as
$$ delete from public.aparelhos where endpoint = p_endpoint $$;
revoke all on function public.avisos_chave(), public.avisos_chave_guarda(text,jsonb), public.avisos_pega(date,uuid), public.avisos_marca(uuid,text[]), public.avisos_tira(text) from public, anon, authenticated;
grant execute on function public.avisos_chave(), public.avisos_chave_guarda(text,jsonb), public.avisos_pega(date,uuid), public.avisos_marca(uuid,text[]), public.avisos_tira(text) to service_role;

-- relógio: a cada minuto, se tiver aparelho ligado
create or replace function privado.avisos_tique() returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.aparelhos) then
    perform net.http_post(url := 'https://ncqwyitzhtjuywwobmoh.supabase.co/functions/v1/avisos', body := '{}'::jsonb,
      headers := jsonb_build_object('Content-Type','application/json','x-segredo',(select segredo from privado.avisos_chave where id = 1)), timeout_milliseconds := 20000);
  end if;
end $$;
revoke all on function privado.avisos_tique() from public, anon, authenticated;
select cron.schedule('avisos', '* * * * *', 'select privado.avisos_tique()');
select cron.schedule('avisos-limpa', '17 6 * * *', $c$delete from privado.avisos_ja where em < now() - interval '10 days'; delete from cron.job_run_details where end_time < now() - interval '2 days'$c$);
