-- 0180_lote_fp_tabela_propria: o fator de pagamento (FP) do lote sai de `lote_usinagem` e vai para
-- `lote_usinagem_fp`, uma linha por lote, com a leitura fechada a quem não vê relatórios.
--
-- Por quê: a política de leitura do lote entrega a linha inteira a qualquer membro da obra; fiscal da usina e
-- apontador liam o fator direto pela API de dados, embora a tela o escondesse. Privilégio por coluna não serve
-- (todos entram pelo mesmo papel de banco); coluna em outra tabela, com política própria, serve.
--
-- ATENÇÃO: esta migration REMOVE quatro colunas de `lote_usinagem` (fp_calculado, fp_status,
-- fp_parametro_limitante, fp_calculado_em) DEPOIS de copiá-las e conferir a cópia. O `migrate.sh` aplica cada
-- arquivo numa transação só (`psql -1`): falhou em qualquer passo, nada fica pela metade.
--
-- Passos: (1) cria a tabela, o gatilho que herda cliente e obra do lote e as políticas; (2) copia os valores;
-- (3) confere a cópia (contagens, soma e resumo dos valores) e aborta se não bater; (4) passa a visão
-- vw_kpi_fp_medio para a tabela nova; (5) remove as colunas antigas.
--
-- Como desfazer (manual, só se algo der errado depois de aplicada; faça antes um backup/snapshot do banco):
--   alter table public.lote_usinagem add column fp_calculado numeric(4,3), add column fp_status text,
--     add column fp_parametro_limitante text, add column fp_calculado_em timestamptz;
--   alter table public.lote_usinagem add constraint lote_usinagem_fp_status_check
--     check (fp_status = any (array['aprovado','aprovado_com_restricao','reprovado']));
--   update public.lote_usinagem l set fp_calculado = f.fp_calculado, fp_status = f.fp_status,
--     fp_parametro_limitante = f.fp_parametro_limitante, fp_calculado_em = f.fp_calculado_em
--     from public.lote_usinagem_fp f where f.lote_id = l.id;
--   create or replace view public.vw_kpi_fp_medio ... (definição da 0001, lendo as colunas de lote_usinagem);
--   drop table public.lote_usinagem_fp;   -- e a função fn_lote_fp_herda_lote()
--
-- Sem gatilho de auditoria na tabela nova (decisão da terceira rodada, depois da 0179_auditoria_leitura, que
-- fechou a leitura da trilha ao administrador do cliente): o `fn_auditoria` grava `entidade_id` a partir da coluna
-- `id`, e a chave desta tabela é `lote_id`; o gatilho gravaria a trilha com `entidade_id` nulo. Ligar exige
-- trocar a chave ou mexer na função comum a ~70 tabelas: fatia própria. O fator é recalculável dos ensaios.
-- O histórico já gravado em `auditoria` (antes e depois do lote, com o fator) NÃO é tocado por esta migration;
-- depois da 0179_auditoria_leitura só o administrador do cliente o lê (caso C724 da suíte de acesso).
--
-- Regra de leitura: política RESTRITIVA `so_quem_ve_relatorios`, pela mesma função da 0176
-- (`pode_ver_relatorios_obra_ids()`, uma lista de papéis só no banco). Lote novo da usina (sem obra) vale pelas
-- obras que a usina atende. Paridade: app/lib/__tests__/ver_relatorios_fp_sql.test.ts.

create table public.lote_usinagem_fp (
    lote_id uuid primary key references public.lote_usinagem(id) on delete cascade,
    tenant_id uuid not null references public.tenant(id) on delete cascade,
    obra_id uuid references public.obra(id) on delete cascade,
    fp_calculado numeric(4,3),
    fp_status text,
    fp_parametro_limitante text,
    fp_calculado_em timestamp with time zone,
    constraint lote_usinagem_fp_status_check
      check (fp_status = any (array['aprovado'::text, 'aprovado_com_restricao'::text, 'reprovado'::text]))
);
create index ix_lote_fp_obra on public.lote_usinagem_fp (obra_id);
create index ix_lote_fp_tenant on public.lote_usinagem_fp (tenant_id);

comment on table public.lote_usinagem_fp is
  'Fator de pagamento do lote (uma linha por lote). Leitura só de quem vê relatórios (so_quem_ve_relatorios); cliente e obra vêm do lote.';

-- Cliente e obra da linha vêm SEMPRE do lote (nunca do que o chamador manda). SECURITY DEFINER só para ler o
-- lote; a política de escrita já exige que o chamador enxergue e escreva no lote.
create function public.fn_lote_fp_herda_lote() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
begin
  select l.tenant_id, l.obra_id into new.tenant_id, new.obra_id
    from public.lote_usinagem l where l.id = new.lote_id;
  if not found then
    raise exception 'Lote % não existe.', new.lote_id using errcode = '23503';
  end if;
  return new;
end $$;
revoke all on function public.fn_lote_fp_herda_lote() from public, anon, authenticated;

create trigger trg_lote_fp_herda_lote before insert or update on public.lote_usinagem_fp
  for each row execute function public.fn_lote_fp_herda_lote();

alter table public.lote_usinagem_fp enable row level security;

-- Leitura e escrita: as mesmas regras que valiam para essas colunas no lote (lote_select, lote_write e
-- lote_usina_update da 0001). A leitura herda a do lote; a escrita repete a regra de quem grava no lote.
create policy lote_fp_select on public.lote_usinagem_fp for select
  using (
    tenant_id = (select public.current_tenant_id())
    and lote_id in (select id from public.lote_usinagem)
  );

create policy lote_fp_write on public.lote_usinagem_fp
  using (
    tenant_id = (select public.current_tenant_id())
    and (
      obra_id in (select public.user_obra_ids())
      or (
        obra_id is null
        and (
          (select public.is_tenant_admin())
          or exists (select 1 from public.lote_usinagem l
                      where l.id = lote_id and l.usina_id in (select public.user_usina_ids()))
        )
      )
    )
  )
  with check (
    tenant_id = (select public.current_tenant_id())
    and (
      obra_id in (select public.user_obra_ids())
      or (
        obra_id is null
        and (
          (select public.is_tenant_admin())
          or exists (select 1 from public.lote_usinagem l
                      where l.id = lote_id and l.usina_id in (select public.user_usina_ids()))
        )
      )
    )
  );

-- Trava de papel que só lê (0112): as três políticas restritivas de escrita, como em toda tabela com RLS.
create policy leitor_sem_escrita_ins on public.lote_usinagem_fp as restrictive for insert to authenticated
  with check (
    ((obra_id is null) and (select public.pode_escrever_tenant()))
    or (obra_id in (select public.pode_escrever_obra_ids()))
  );
create policy leitor_sem_escrita_upd on public.lote_usinagem_fp as restrictive for update to authenticated
  using (
    ((obra_id is null) and (select public.pode_escrever_tenant()))
    or (obra_id in (select public.pode_escrever_obra_ids()))
  )
  with check (
    ((obra_id is null) and (select public.pode_escrever_tenant()))
    or (obra_id in (select public.pode_escrever_obra_ids()))
  );
create policy leitor_sem_escrita_del on public.lote_usinagem_fp as restrictive for delete to authenticated
  using (
    ((obra_id is null) and (select public.pode_escrever_tenant()))
    or (obra_id in (select public.pode_escrever_obra_ids()))
  );

-- "Ver relatórios": fiscal da usina e apontador não leem o fator. Restritiva: soma-se às de cima, nunca abre acesso.
create policy so_quem_ve_relatorios on public.lote_usinagem_fp as restrictive for select to authenticated
  using (
    (select public.is_tenant_admin())
    or obra_id in (select public.pode_ver_relatorios_obra_ids())
    or (
      obra_id is null
      and exists (
        select 1
          from public.lote_usinagem l
          join public.usina_obra uo on uo.usina_id = l.usina_id
         where l.id = lote_id
           and uo.obra_id in (select public.pode_ver_relatorios_obra_ids())
      )
    )
  );

grant select, insert, update, delete on table public.lote_usinagem_fp to authenticated;
grant all on table public.lote_usinagem_fp to service_role;

-- (2) Copia os valores existentes (só lotes com alguma coluna do fator preenchida).
insert into public.lote_usinagem_fp (lote_id, fp_calculado, fp_status, fp_parametro_limitante, fp_calculado_em)
select id, fp_calculado, fp_status, fp_parametro_limitante, fp_calculado_em
  from public.lote_usinagem
 where fp_calculado is not null or fp_status is not null
    or fp_parametro_limitante is not null or fp_calculado_em is not null;

-- (3) Confere a cópia: contagens, soma e um resumo (md5) dos valores, lote a lote. Não bateu: aborta tudo.
do $$
declare v_orig record; v_copia record;
begin
  select count(*) as n, coalesce(sum(fp_calculado), 0) as soma, count(fp_calculado) as n_fp, count(fp_status) as n_status,
         count(fp_parametro_limitante) as n_param, count(fp_calculado_em) as n_em,
         md5(coalesce(string_agg(concat_ws('|', id, fp_calculado, fp_status, fp_parametro_limitante, fp_calculado_em), ';' order by id), '')) as resumo
    into v_orig
    from public.lote_usinagem
   where fp_calculado is not null or fp_status is not null
      or fp_parametro_limitante is not null or fp_calculado_em is not null;
  select count(*) as n, coalesce(sum(fp_calculado), 0) as soma, count(fp_calculado) as n_fp, count(fp_status) as n_status,
         count(fp_parametro_limitante) as n_param, count(fp_calculado_em) as n_em,
         md5(coalesce(string_agg(concat_ws('|', lote_id, fp_calculado, fp_status, fp_parametro_limitante, fp_calculado_em), ';' order by lote_id), '')) as resumo
    into v_copia
    from public.lote_usinagem_fp;
  if v_orig is distinct from v_copia then
    raise exception 'Cópia do fator de pagamento não confere (origem %, cópia %). Nada foi alterado.', v_orig, v_copia;
  end if;
end $$;

-- (4) A visão de agregação passa a ler a tabela nova (mesmas colunas e tipos). Segue security_invoker:
-- quem consulta passa pela RLS do lote E pela política restritiva do fator (fiscal e apontador: 0 linhas).
create or replace view public.vw_kpi_fp_medio with (security_invoker = true) as
 select l.tenant_id,
    l.obra_id,
    'misturas_asfalticas'::text as familia,
    null::text as fe_code,
    (date_trunc('month'::text, (l.data_usinagem)::timestamp with time zone))::date as mes,
    round(avg(f.fp_calculado), 3) as fp_medio,
    (count(*))::integer as lotos_no_periodo
   from public.lote_usinagem l
   join public.lote_usinagem_fp f on f.lote_id = l.id
  where f.fp_calculado is not null
  group by l.tenant_id, l.obra_id, ((date_trunc('month'::text, (l.data_usinagem)::timestamp with time zone))::date);

-- (5) Remove as colunas antigas (leva junto a CHECK lote_usinagem_fp_status_check do lote).
alter table public.lote_usinagem
  drop column fp_calculado,
  drop column fp_status,
  drop column fp_parametro_limitante,
  drop column fp_calculado_em;
