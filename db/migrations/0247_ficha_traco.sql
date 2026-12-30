-- 0247 — Mistura (traço de projeto) na ficha de ensaio (DECISÃO-474).
-- 1) O laboratório vê nome, faixa e teor de projeto das misturas da concessão dele, por obra, para escolher na ficha.
-- 2) A mistura da ficha é sempre da concessão da obra; o laboratório escolhe só na ficha que ele abriu (como no lote, 0227).
-- `ficha_en_saio.projeto_dosagem_id` já existia; nenhuma ficha é alterada.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- Leitura mínima do laboratório
-- ---------------------------------------------------------------------------

create or replace view public.vw_laboratorio_traco_obra with (security_barrier = true) as
select o.id as obra_id,
       d.id,
       d.numero,
       d.faixa,
       d.teor_ligante_alvo,
       d.ativo,
       d.status
  from public.projeto_dosagem d
  join public.obra o on o.projeto_id = d.project_id and o.tenant_id = d.tenant_id
 where d.tenant_id = (select public.current_tenant_id())
   and o.excluido_em is null
   and o.id in (select public.laboratorio_obra_ids());

comment on view public.vw_laboratorio_traco_obra is 'Nome, faixa e teor de projeto das misturas da concessão, por obra do laboratório. Filtra por laboratorio_obra_ids(); sem security_invoker de propósito. 0247.';

revoke all on public.vw_laboratorio_traco_obra from public, anon, authenticated;
grant select on public.vw_laboratorio_traco_obra to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Mistura da ficha
-- ---------------------------------------------------------------------------

create or replace function public.fn_ficha_traco() returns trigger
    language plpgsql
    set search_path to 'public'
    as $$
begin
  if tg_op = 'INSERT' and new.projeto_dosagem_id is null then
    return new;
  end if;
  -- mesma mistura: só confere de novo se a ficha com mistura muda de obra
  if tg_op = 'UPDATE' and new.projeto_dosagem_id is not distinct from old.projeto_dosagem_id
     and (new.projeto_dosagem_id is null or new.obra_id is not distinct from old.obra_id) then
    return new;
  end if;
  if public.fn_chamador_privilegiado(tg_relid) then
    return new;
  end if;
  if new.obra_id in (select public.pode_escrever_obra_ids()) then
    if new.projeto_dosagem_id is not null
       and not exists (select 1
                         from public.projeto_dosagem d
                         join public.obra o on o.projeto_id = d.project_id and o.tenant_id = d.tenant_id
                        where d.id = new.projeto_dosagem_id and o.id = new.obra_id and d.tenant_id = new.tenant_id) then
      raise exception 'A mistura da ficha precisa ser da concessão da obra.'
        using errcode = '42501';
    end if;
    return new;
  end if;
  if new.criado_por is distinct from (select auth.uid()) then
    raise exception 'O laboratório escolhe a mistura só na ficha que ele abriu.'
      using errcode = '42501';
  end if;
  if new.projeto_dosagem_id is not null
     and not exists (select 1 from public.vw_laboratorio_traco_obra v where v.id = new.projeto_dosagem_id and v.obra_id = new.obra_id) then
    raise exception 'A mistura da ficha precisa ser da concessão da obra.'
      using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.fn_ficha_traco() from public, anon, authenticated;

drop trigger if exists trg_ficha_traco on public.ficha_en_saio;
create trigger trg_ficha_traco before insert or update of projeto_dosagem_id, obra_id on public.ficha_en_saio
    for each row execute function public.fn_ficha_traco();
