-- 0246 — laudo do testemunho: decisão do gestor sobre a peça danificada, camada que não será ensaiada e histórico da correção de profundidade.
--
-- Decisão do dono: peça que chega danificada pede decisão do gestor (ensaiar assim mesmo ou pedir nova extração), com motivo; o laudo só sai com a
-- peça recebida e toda camada com ensaio ou marcada para não ensaiar, com motivo; corrigir a profundidade mantém a letra da camada e guarda o histórico.
--
-- O que muda:
--   1. `testemunho_evento`: um registro por acontecimento, que só acrescenta. Vale sempre o de maior `numero`.
--        ensaiar, nova_extracao       decisão sobre UM registro de recebimento (`recebimento_id`). O laboratório corrigiu a situação da peça? O registro
--                                     que vale passa a ser outro, e a peça volta a esperar decisão.
--        dispensar, voltar_a_ensaiar  a camada não será ensaiada / volta a ser.
--        profundidade                 de e até antes e depois. Quem grava é o aplicativo, na mesma transação da correção, só para camada já enviada.
--      `camada_id` não tem chave estrangeira de propósito: o histórico continua se a camada for apagada (a letra fica em `sufixo`).
--   2. `testemunho_decidir(...)`: só gestor ou administrador. Decidir já vale como ciência do aviso (0245).
--   3. `testemunho_camada_ensaiar(...)`: quem escreve na concessão. Camada com ensaio concluído não se dispensa; ensaio em curso ou a repetir não impede
--      (sem isso, a camada cujo material acabou no meio do ensaio prenderia o laudo para sempre). Ensaio concluído depois vence a marca.
--
--   4. `vw_laboratorio_peca` ganha `camada_id`: a marca é da camada, e a letra de uma camada apagada pode voltar em outra.
--
-- SQLSTATE das recusas, como na 0245: P0002 não encontrado · 42501 sem papel · 23505 repetido · 23514 o resto.
-- Desfazer: apagar as duas funções e a tabela; voltar `laboratorio_leitura_excecoes()` e `vw_laboratorio_peca` ao texto da 0245.
-- Teste: C1538 em diante de db/tests/rls_isolation_test.sql.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Histórico
-- ---------------------------------------------------------------------------

create table public.testemunho_evento (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  sondagem_id uuid not null,
  tipo text not null,
  recebimento_id uuid references public.testemunho_recebimento(id) on delete cascade,
  camada_id uuid,
  sufixo text,
  motivo text,
  de_antes numeric,
  ate_antes numeric,
  de_depois numeric,
  ate_depois numeric,
  por uuid references public.app_user(id) on delete set null,
  em timestamptz not null default now(),
  constraint testemunho_evento_sondagem_fk foreign key (sondagem_id, projeto_id) references public.sondagem(id, projeto_id) on delete cascade,
  constraint testemunho_evento_tipo_check check (tipo in ('ensaiar', 'nova_extracao', 'dispensar', 'voltar_a_ensaiar', 'profundidade')),
  constraint testemunho_evento_recebimento_check check ((tipo in ('ensaiar', 'nova_extracao')) = (recebimento_id is not null)),
  constraint testemunho_evento_camada_check check (
    case when tipo in ('ensaiar', 'nova_extracao') then num_nonnulls(camada_id, sufixo) = 0 else num_nonnulls(camada_id, sufixo) = 2 end),
  constraint testemunho_evento_motivo_check check (
    btrim(motivo) <> '' and char_length(motivo) <= 500 and (motivo is not null or tipo in ('voltar_a_ensaiar', 'profundidade'))),
  constraint testemunho_evento_profundidade_check check (
    case when tipo = 'profundidade'
      then num_nonnulls(de_antes, ate_antes, de_depois, ate_depois) = 4 and (de_antes, ate_antes) is distinct from (de_depois, ate_depois)
      else num_nonnulls(de_antes, ate_antes, de_depois, ate_depois) = 0 end)
);
create index ix_testemunho_evento_sondagem on public.testemunho_evento (sondagem_id, numero desc);
create index ix_testemunho_evento_recebimento on public.testemunho_evento (recebimento_id) where recebimento_id is not null;
create index ix_testemunho_evento_projeto on public.testemunho_evento (projeto_id);
comment on table public.testemunho_evento is
  'Decisão sobre a peça danificada, camada que não será ensaiada e correção de profundidade do testemunho. Só acrescenta; vale o maior numero. 0246.';

create function public.fn_testemunho_evento_guarda() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if pg_trigger_depth() >= 2 then
    return coalesce(new, old);
  end if;
  raise exception 'O histórico do testemunho não se altera nem se apaga.' using errcode = '23514';
end $$;
revoke all on function public.fn_testemunho_evento_guarda() from public, anon, authenticated;

create trigger trg_testemunho_evento_guarda before update or delete on public.testemunho_evento
    for each row execute function public.fn_testemunho_evento_guarda();
create trigger trg_audit_testemunho_evento after insert or delete or update on public.testemunho_evento
    for each row execute function public.fn_auditoria();

alter table public.testemunho_evento enable row level security;
revoke all on table public.testemunho_evento from public, anon, authenticated;
grant select on table public.testemunho_evento to authenticated;
grant all on table public.testemunho_evento to service_role;

create policy testemunho_evento_select on public.testemunho_evento for select to authenticated
  using ((tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()))
         or sondagem_id in (select i.sondagem_id from public.testemunho_remessa_item i where i.remessa_id in (select public.laboratorio_remessa_ids())));
create policy leitor_sem_escrita_ins on public.testemunho_evento as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_upd on public.testemunho_evento as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids())) with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_del on public.testemunho_evento as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

create or replace function public.laboratorio_leitura_excecoes() returns text[]
    language sql immutable
    as $$
  select array[
    'testemunho_remessa', 'testemunho_remessa_item', 'testemunho_recebimento', 'testemunho_evento', 'ficha_en_saio',
    'tenant', 'aceite_termos', 'tenant_politica_privacidade',
    'ligante', 'limite_campo_regra', 'material_petreo_padrao', 'spatial_ref_sys'
  ]::text[]
$$;

create or replace view public.vw_laboratorio_peca with (security_barrier = true) as
select i.id as item_id,
       i.remessa_id,
       r.codigo as remessa_codigo,
       i.projeto_id,
       i.caixa,
       s.codigo || '-' || i.sufixo as codigo_peca,
       s.codigo as codigo_testemunho,
       i.sufixo,
       s.km,
       s.pav_sentido as sentido,
       s.pav_faixa as faixa,
       c.prof_de_m,
       c.prof_ate_m,
       c.funcao_pavimento,
       c.material_pavimento,
       c.material_pavimento_cod,
       i.sondagem_id,
       c.id as camada_id
  from public.testemunho_remessa_item i
  join public.testemunho_remessa r on r.id = i.remessa_id and r.projeto_id = i.projeto_id
  join public.sondagem s on s.id = i.sondagem_id and s.excluido_em is null
  join public.sondagem_camada c on c.sondagem_id = i.sondagem_id and c.sufixo = i.sufixo
 where i.remessa_id in (select public.remessa_recebivel_ids());

-- ---------------------------------------------------------------------------
-- 2. Decisão do gestor sobre a peça danificada
-- ---------------------------------------------------------------------------

create function public.testemunho_decidir(p_recebimento uuid, p_decisao text, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  t public.testemunho_recebimento;
  v_motivo text := nullif(btrim(p_motivo), '');
begin
  select * into t from public.testemunho_recebimento where id = p_recebimento;
  if not found or t.tenant_id is distinct from (select public.current_tenant_id()) or t.projeto_id not in (select public.user_project_ids()) then
    raise exception 'Registro não encontrado.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_cancelar_remessa(t.projeto_id), false) then
    raise exception 'Só o gestor ou o administrador decide sobre a peça danificada.' using errcode = '42501';
  end if;
  if p_decisao is null or p_decisao not in ('ensaiar', 'nova_extracao') then
    raise exception 'Escolha ensaiar assim mesmo ou pedir nova extração.' using errcode = '23514';
  end if;
  if v_motivo is null or char_length(v_motivo) > 500 then
    raise exception 'Escreva o motivo da decisão, com até 500 caracteres.' using errcode = '23514';
  end if;
  -- Receber e corrigir travam a mesma linha: a decisão nunca cai em um registro que acabou de ser corrigido.
  perform 1 from public.testemunho_remessa where id = t.remessa_id for update;
  if not exists (select 1 from public.vw_testemunho_recebimento_atual a where a.id = t.id) then
    raise exception 'O laboratório mudou o registro desta peça. Abra o envio de novo antes de decidir.' using errcode = '23514';
  end if;
  if t.situacao not in ('trincada', 'quebrada', 'desagregada') then
    raise exception 'Só a peça que chegou danificada pede decisão.' using errcode = '23514';
  end if;
  if p_decisao = (select e.tipo from public.testemunho_evento e where e.recebimento_id = t.id order by e.numero desc limit 1) then
    raise exception 'Esta decisão já está registrada.' using errcode = '23505';
  end if;
  insert into public.testemunho_evento (tenant_id, projeto_id, sondagem_id, tipo, recebimento_id, motivo, por)
  values (t.tenant_id, t.projeto_id, t.sondagem_id, p_decisao, t.id, v_motivo, auth.uid());
  update public.testemunho_recebimento set visto_em = now(), visto_por = auth.uid() where id = t.id and visto_em is null;
end $$;
revoke all on function public.testemunho_decidir(uuid, text, text) from public, anon;
grant execute on function public.testemunho_decidir(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Camada que não será ensaiada
-- ---------------------------------------------------------------------------

create function public.testemunho_camada_ensaiar(p_camada uuid, p_ensaiar boolean, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  c public.sondagem_camada;
  v_tipo text;
  v_motivo text := nullif(btrim(p_motivo), '');
  v_dispensada boolean;
begin
  select * into c from public.sondagem_camada where id = p_camada;
  select s.tipo::text into v_tipo from public.sondagem s where s.id = c.sondagem_id and s.excluido_em is null;
  if v_tipo is null or c.tenant_id is distinct from (select public.current_tenant_id()) or c.projeto_id not in (select public.user_project_ids()) then
    raise exception 'Camada não encontrada.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_escrever_projeto(c.projeto_id), false) then
    raise exception 'Seu papel nesta concessão só consulta.' using errcode = '42501';
  end if;
  if v_tipo <> 'testemunho' then
    raise exception 'Só a camada de testemunho pode ser marcada para não ensaiar.' using errcode = '23514';
  end if;
  if p_ensaiar is null then
    raise exception 'Diga se a camada será ensaiada.' using errcode = '23514';
  end if;
  if (not p_ensaiar and v_motivo is null) or char_length(v_motivo) > 500 then
    raise exception 'Escreva o motivo de não ensaiar, com até 500 caracteres.' using errcode = '23514';
  end if;
  -- Duas pessoas marcando ao mesmo tempo: a segunda espera e enxerga a marca da primeira.
  perform 1 from public.sondagem_camada where id = c.id for update;
  if not found then
    raise exception 'Camada não encontrada.' using errcode = 'P0002';
  end if;
  v_dispensada := coalesce((select e.tipo = 'dispensar' from public.testemunho_evento e
                             where e.camada_id = c.id and e.tipo in ('dispensar', 'voltar_a_ensaiar') order by e.numero desc limit 1), false);
  if p_ensaiar and not v_dispensada then
    raise exception 'Esta camada não está marcada para não ensaiar.' using errcode = '23514';
  end if;
  if not p_ensaiar and v_dispensada then
    raise exception 'Esta camada já está marcada para não ensaiar.' using errcode = '23505';
  end if;
  if not p_ensaiar and exists (
    select 1 from public.ensaio e
     where e.ref_tipo::text = 'sondagem_camada' and e.ref_id = c.id
       and (e.parecer::text in ('aprovado', 'reprovado') or (e.parecer is null and coalesce(e.resultado ->> 'valor', '') <> ''))) then
    raise exception 'Esta camada já tem ensaio concluído.' using errcode = '23514';
  end if;
  insert into public.testemunho_evento (tenant_id, projeto_id, sondagem_id, tipo, camada_id, sufixo, motivo, por)
  values (c.tenant_id, c.projeto_id, c.sondagem_id, case when p_ensaiar then 'voltar_a_ensaiar' else 'dispensar' end, c.id, c.sufixo, v_motivo, auth.uid());
end $$;
revoke all on function public.testemunho_camada_ensaiar(uuid, boolean, text) from public, anon;
grant execute on function public.testemunho_camada_ensaiar(uuid, boolean, text) to authenticated;
