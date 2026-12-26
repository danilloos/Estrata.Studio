-- 0227 — Laboratório nas telas de ficha de ensaio (DECISÃO-371, fatia 1).
--
-- O que o papel passa a fazer, sobre a base da 0226:
--   LER    o nome das obras da concessão dele (só id e nome), a identificação dos equipamentos do cliente
--          (id, código, descrição, ativo) e a identificação dos lotes da obra dele (id, obra, ticket, data).
--   LIGAR  equipamento ativo à ficha e soltar; ligar a ficha a um lote da própria obra.
--   DESCARTAR o PRÓPRIO rascunho (só rascunho, só se foi ele quem criou). Validar, reprovar, repetir e devolver
--          continuam fora do alcance dele.
--
-- Como o acesso mínimo é obtido:
--   * Visões `security_barrier` filtradas por `laboratorio_obra_ids()`/`laboratorio_projeto_ids()`, no molde de
--     `vw_laboratorio_peca` (0226). As tabelas `obra`, `equipamento` e `lote_usinagem` continuam fechadas para ele.
--   * `ficha_equipamento`: a trava de leitura passa a deixar o laboratório ler só o vínculo de ficha que ele enxerga;
--     as travas restritivas de inserir e apagar ganham a cláusula do laboratório (ficha da obra dele em preenchimento;
--     equipamento só o ativo da visão).
--   * Descarte: política própria (`ficha_laboratorio_descartar`) + o gatilho `fn_ficha_laboratorio_sem_decisao`
--     reescrito. As políticas permissivas se somam por OU, e USING de uma pode casar com CHECK de outra; por isso a
--     regra "só rascunho próprio" e "autor não muda" mora no gatilho, que fecha esse furo.
--   * Lote da ficha: gatilho `fn_ficha_laboratorio_lote` (o laboratório só liga lote que a visão mostra, da mesma obra).
--   Nenhuma tabela nova (a guarda C1339 não muda).
--
-- Quem já existia não muda: dono do banco, funções do dono e quem escreve na obra passam direto nos gatilhos.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- Visões mínimas
-- ---------------------------------------------------------------------------

create or replace view public.vw_laboratorio_obra with (security_barrier = true) as
select o.id,
       o.nome
  from public.obra o
 where o.excluido_em is null
   and o.id in (select public.laboratorio_obra_ids());

-- Só quem tem vínculo de laboratório ativo vê linha; cliente do JWT.
create or replace view public.vw_laboratorio_equipamento with (security_barrier = true) as
select e.id,
       e.codigo,
       e.descricao,
       e.ativo
  from public.equipamento e
 where e.tenant_id = (select public.current_tenant_id())
   and e.excluido_em is null
   and exists (select 1 from public.laboratorio_projeto_ids());

-- Uma linha por (lote, obra do laboratório): lote com a obra gravada, ou lote novo (sem obra) de usina que atende a obra.
create or replace view public.vw_laboratorio_lote with (security_barrier = true) as
select l.id,
       o.id as obra_id,
       l.ticket,
       l.data_usinagem
  from public.lote_usinagem l
  join public.obra o on o.tenant_id = l.tenant_id and o.id in (select public.laboratorio_obra_ids())
 where o.excluido_em is null
   and (l.obra_id = o.id
        or (l.obra_id is null
            and exists (select 1 from public.usina_obra uo
                         where uo.usina_id = l.usina_id and uo.obra_id = o.id and uo.tenant_id = l.tenant_id)));

comment on view public.vw_laboratorio_obra is 'Id e nome das obras da concessão do laboratório. Filtra por laboratorio_obra_ids(); sem security_invoker de propósito. 0227.';
comment on view public.vw_laboratorio_equipamento is 'Identificação (id, código, descrição, ativo) dos equipamentos do cliente, só para quem tem vínculo de laboratório. 0227.';
comment on view public.vw_laboratorio_lote is 'Identificação (id, obra, ticket, data) dos lotes das obras da concessão do laboratório. 0227.';

-- Leitura mínima do que o cálculo da ficha usa. O laboratório preenche a ficha com as MESMAS regras do escritório: limite de aceitação do cliente e
-- da obra, valores travados do traço (temperatura e curva) e ensaios habilitados da obra. As tabelas continuam fechadas para ele; estas visões
-- devolvem só as colunas que o cálculo lê, só do cliente do JWT e só das concessões (e obras) dele.
create or replace view public.vw_laboratorio_limite_aceite with (security_barrier = true) as
select l.obra_id,
       l.tipo,
       l.valores
  from public.limite_aceite l
 where l.tenant_id = (select public.current_tenant_id())
   and exists (select 1 from public.laboratorio_projeto_ids())
   and (l.obra_id is null or l.obra_id in (select public.laboratorio_obra_ids()));

create or replace view public.vw_laboratorio_fe_habilitada with (security_barrier = true) as
select h.obra_id,
       h.fe_code,
       h.habilitada
  from public.fe_habilitada h
 where h.tenant_id = (select public.current_tenant_id())
   and exists (select 1 from public.laboratorio_projeto_ids())
   and (h.obra_id is null or h.obra_id in (select public.laboratorio_obra_ids()));

create or replace view public.vw_laboratorio_projeto_dosagem with (security_barrier = true) as
select d.id,
       d.temperatura_alvo
  from public.projeto_dosagem d
 where d.tenant_id = (select public.current_tenant_id())
   and d.project_id in (select public.laboratorio_projeto_ids());

create or replace view public.vw_laboratorio_projeto_dosagem_curva with (security_barrier = true) as
select c.dosagem_id,
       c.peneira,
       c.passante_pct
  from public.projeto_dosagem_curva c
  join public.projeto_dosagem d on d.id = c.dosagem_id
 where c.tenant_id = (select public.current_tenant_id())
   and d.tenant_id = c.tenant_id
   and d.project_id in (select public.laboratorio_projeto_ids());

comment on view public.vw_laboratorio_limite_aceite is 'Limites de aceitação (tipo, obra, valores) do cliente e das obras da concessão do laboratório. Só leitura do cálculo da ficha. 0227.';
comment on view public.vw_laboratorio_fe_habilitada is 'Ensaios habilitados (obra, código, habilitada) do cliente e das obras da concessão do laboratório. 0227.';
comment on view public.vw_laboratorio_projeto_dosagem is 'Temperatura de projeto dos traços das concessões do laboratório (valor travado da ficha). 0227.';
comment on view public.vw_laboratorio_projeto_dosagem_curva is 'Curva granulométrica de projeto dos traços das concessões do laboratório (valor travado da ficha FE20). 0227.';

-- Só leitura: nenhum privilégio de escrita para ninguém; select para quem entrou e para o serviço.
revoke all on public.vw_laboratorio_obra, public.vw_laboratorio_equipamento, public.vw_laboratorio_lote,
              public.vw_laboratorio_limite_aceite, public.vw_laboratorio_fe_habilitada,
              public.vw_laboratorio_projeto_dosagem, public.vw_laboratorio_projeto_dosagem_curva from public, anon, authenticated;
grant select on public.vw_laboratorio_obra, public.vw_laboratorio_equipamento, public.vw_laboratorio_lote,
                public.vw_laboratorio_limite_aceite, public.vw_laboratorio_fe_habilitada,
                public.vw_laboratorio_projeto_dosagem, public.vw_laboratorio_projeto_dosagem_curva to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Equipamento da ficha
-- ---------------------------------------------------------------------------

-- Ler: o laboratório lê só o vínculo das fichas que ele enxerga (a política da ficha já limita à obra dele).
drop policy if exists laboratorio_sem_leitura on public.ficha_equipamento;
create policy laboratorio_sem_leitura on public.ficha_equipamento as restrictive for select to authenticated
    using (not (select public.eh_so_laboratorio()) or ficha_id in (select f.id from public.ficha_en_saio f));

-- Ligar: ficha da obra dele ainda em preenchimento e equipamento ativo da visão.
drop policy if exists leitor_sem_escrita_ins on public.ficha_equipamento;
create policy leitor_sem_escrita_ins on public.ficha_equipamento as restrictive for insert to authenticated
    with check ((select public.pode_escrever_tenant())
                or (ficha_id in (select f.id from public.ficha_en_saio f
                                  where f.obra_id in (select public.laboratorio_obra_ids())
                                    and f.excluido_em is null
                                    and f.criado_por = (select auth.uid())
                                    and f.status in ('rascunho', 'em_coleta', 'em_ensaio'))
                    and equipamento_id in (select v.id from public.vw_laboratorio_equipamento v where v.ativo)));

-- Soltar: só de ficha da obra dele em preenchimento.
drop policy if exists leitor_sem_escrita_del on public.ficha_equipamento;
create policy leitor_sem_escrita_del on public.ficha_equipamento as restrictive for delete to authenticated
    using ((select public.pode_escrever_tenant())
           or ficha_id in (select f.id from public.ficha_en_saio f
                            where f.obra_id in (select public.laboratorio_obra_ids())
                              and f.excluido_em is null
                              and f.criado_por = (select auth.uid())
                              and f.status in ('rascunho', 'em_coleta', 'em_ensaio')));

-- ---------------------------------------------------------------------------
-- Descarte do próprio rascunho
-- ---------------------------------------------------------------------------

drop policy if exists ficha_laboratorio_descartar on public.ficha_en_saio;
create policy ficha_laboratorio_descartar on public.ficha_en_saio for update to authenticated
    using (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.laboratorio_obra_ids())
           and excluido_em is null and status = 'rascunho' and criado_por = (select auth.uid()))
    with check (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.laboratorio_obra_ids())
                and excluido_em is null and status = 'descartado' and criado_por = (select auth.uid()));

-- Criar: o laboratório cria ficha em nome dele (autor = quem chama). Sem isso o descarte "só do próprio rascunho" dependeria de um autor forjável.
drop policy if exists ficha_laboratorio_insert on public.ficha_en_saio;
create policy ficha_laboratorio_insert on public.ficha_en_saio for insert to authenticated
    with check (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.laboratorio_obra_ids())
                and excluido_em is null and status in ('rascunho', 'em_coleta', 'em_ensaio')
                and criado_por = (select auth.uid()));

-- Gatilho (reescreve o da 0226): além de quem validou, quando e o motivo da reprovação, fecha o descarte.
--   * o autor (`criado_por`) não muda;
--   * `descartado` só vem de rascunho cujo autor é quem chama;
--   * o motivo só muda junto com o descarte (a justificativa do descarte segue o mesmo caminho da tela do escritório).
create or replace function public.fn_ficha_laboratorio_sem_decisao() returns trigger
    language plpgsql
    set search_path to 'public'
    as $$
declare
  v_descarte boolean;
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return new;
  end if;
  if new.obra_id in (select public.pode_escrever_obra_ids()) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.validado_por is not null or new.validado_em is not null or new.motivo_reprovacao is not null then
      raise exception 'O laboratório preenche a ficha, mas não grava quem validou, quando validou nem o motivo da reprovação.'
        using errcode = '42501';
    end if;
    return new;
  end if;
  if new.validado_por is distinct from old.validado_por or new.validado_em is distinct from old.validado_em then
    raise exception 'O laboratório preenche a ficha, mas não grava quem validou nem quando validou.'
      using errcode = '42501';
  end if;
  if new.criado_por is distinct from old.criado_por then
    raise exception 'O autor da ficha não muda.'
      using errcode = '42501';
  end if;
  if new.obra_id is distinct from old.obra_id then
    raise exception 'O laboratório não troca a obra da ficha.'
      using errcode = '42501';
  end if;
  v_descarte := new.status = 'descartado' and old.status is distinct from 'descartado';
  if v_descarte and not (old.status = 'rascunho' and coalesce(old.criado_por = (select auth.uid()), false)) then
    raise exception 'O laboratório descarta só o próprio rascunho.'
      using errcode = '42501';
  end if;
  if v_descarte and new.parecer is distinct from old.parecer then
    raise exception 'O laboratório não muda o parecer ao descartar a ficha.'
      using errcode = '42501';
  end if;
  if new.motivo_reprovacao is distinct from old.motivo_reprovacao and not v_descarte then
    raise exception 'O laboratório grava motivo só ao descartar o próprio rascunho.'
      using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.fn_ficha_laboratorio_sem_decisao() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Lote da ficha
-- ---------------------------------------------------------------------------

create or replace function public.fn_ficha_laboratorio_lote() returns trigger
    language plpgsql
    set search_path to 'public'
    as $$
begin
  if tg_op = 'INSERT' and new.lote_usinagem_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.lote_usinagem_id is not distinct from old.lote_usinagem_id then
    return new;
  end if;
  if public.fn_chamador_privilegiado(tg_relid) then
    return new;
  end if;
  if new.obra_id in (select public.pode_escrever_obra_ids()) then
    return new;
  end if;
  -- DECISÃO-373: o laboratório escolhe ou solta o lote só na ficha que ele mesmo abriu.
  if new.criado_por is distinct from (select auth.uid()) then
    raise exception 'O laboratório escolhe o lote só na ficha que ele abriu.'
      using errcode = '42501';
  end if;
  if new.lote_usinagem_id is null then
    return new;
  end if;
  if not exists (select 1 from public.vw_laboratorio_lote v where v.id = new.lote_usinagem_id and v.obra_id = new.obra_id) then
    raise exception 'O laboratório liga a ficha só a lote da própria obra.'
      using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.fn_ficha_laboratorio_lote() from public, anon, authenticated;

drop trigger if exists trg_ficha_laboratorio_lote on public.ficha_en_saio;
create trigger trg_ficha_laboratorio_lote before insert or update of lote_usinagem_id on public.ficha_en_saio
    for each row execute function public.fn_ficha_laboratorio_lote();
