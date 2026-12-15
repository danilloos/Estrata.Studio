-- 0182_ficha_decisao: histórico das decisões sobre a ficha de ensaio (aprovar, reprovar, mandar repetir e as demais
-- mudanças de status), com autor, instante e justificativa, legível a quem vê relatórios (laboratório, gestor, admin).
--
-- Por quê: hoje a ficha guarda só o ESTADO ATUAL (`status`, `parecer`, `motivo_reprovacao`, `validado_*`); a justificativa
-- é uma coluna sobrescrita a cada decisão e quem reprovou ou mandou repetir não fica registrado em lugar legível. O único
-- registro completo é a trilha `auditoria`, que desde a 0179 só o administrador do cliente lê (e guarda a linha inteira,
-- com o resultado do ensaio; abri-la a laboratório e gestor desfaria as 0176/0178/0179).
--
-- Só daqui para a frente: o passado NÃO é carregado (decisão do dono). A tabela nasce vazia e a tela diz desde quando o
-- registro começou: `ficha_decisao_desde()` devolve o instante em que ESTA migration foi aplicada em cada banco.
--
-- Como grava: um gatilho AFTER UPDATE OF status na ficha insere o evento, de modo que nenhuma transição escapa (tela,
-- ação em lote, qualquer outro caminho). Autor = `auth.uid()` (nunca recebido do chamador). Quando `auth.uid()` é nulo
-- (conexão do dono do banco: migration, script de manutenção, `createAdminClient`), o evento sai com autor NULO e
-- origem 'sistema'; nenhum autor é inventado. A justificativa é a que o mesmo UPDATE gravou em `motivo_reprovacao`:
-- só conta quando o UPDATE a MUDOU (senão a decisão anterior seria copiada para uma transição sem justificativa).
-- Limite conhecido: justificativa digitada IDÊNTICA à anterior (mesmo texto, duas decisões seguidas) não muda a coluna
-- e o evento sai sem justificativa.
--
-- Cliente e obra do evento vêm da FICHA (gatilho BEFORE INSERT), nunca do chamador. Só acréscimo: `authenticated` só
-- tem SELECT (sem INSERT, UPDATE nem DELETE); `anon` nada.
--
-- A trilha NÃO se apaga com a ficha: não há chave estrangeira para `ficha_en_saio` (como já é com o autor). Quem pode
-- apagar a ficha não muda (gestor e administrador apagam ficha decidida; só o operador é barrado em status final, por
-- fn_ficha_trava_final) e a exclusão não é bloqueada: os eventos ficam, órfãos. Para a linha continuar inteligível sem a
-- ficha, o gatilho BEFORE INSERT copia dela o código exibível (`ficha_codigo`: código de exibição, ou o identificador
-- único se faltar) e o tipo de ensaio (`ficha_fe_code`). A cascata por cliente e por obra continua: apagar o cliente
-- (ou a obra) limpa a trilha junto.
--
-- Leitura: política de sempre (cliente efetivo e ficha visível) mais a RESTRITIVA `so_quem_ve_relatorios`, pela mesma
-- função da 0176 (`pode_ver_relatorios_obra_ids()`; nenhuma lista de papéis nova). Fiscal da usina e apontador leem 0.
-- Evento ÓRFÃO (ficha apagada): a política que herda a visibilidade da ficha não a acha mais; por isso o administrador do
-- cliente (`is_tenant_admin()`, que já resolve o cliente assumido do administrador da plataforma) lê todo evento do seu
-- cliente (`tenant_id`). Gestor, laboratório, leitor, fiscal, apontador e outro cliente leem 0 do órfão.
--
-- `feito_por` não tem chave estrangeira: segue `ficha_en_saio_versao.alterado_por` (conta removida não pode travar a
-- ficha, nem apagar a trilha). A tela resolve o nome por `app_user`.
-- Sem gatilho de auditoria na tabela: ela já é a trilha. Não altera `fn_auditoria`.
-- Paridade com o texto: app/lib/ficha/__tests__/decisao_paridade_sql.test.ts.

create table public.ficha_decisao (
    id uuid primary key default gen_random_uuid(),
    ficha_id uuid not null,
    ficha_codigo text not null,
    ficha_fe_code text not null,
    tenant_id uuid not null references public.tenant(id) on delete cascade,
    obra_id uuid not null references public.obra(id) on delete cascade,
    de_status text not null,
    para_status text not null,
    justificativa text,
    feito_por uuid,
    origem text not null,
    feito_em timestamp with time zone not null default clock_timestamp(),
    constraint ficha_decisao_de_status_check
      check (de_status = any (array['rascunho'::text, 'em_coleta'::text, 'em_ensaio'::text, 'validado'::text, 'repetido'::text, 'descartado'::text, 'reprovado'::text])),
    constraint ficha_decisao_para_status_check
      check (para_status = any (array['rascunho'::text, 'em_coleta'::text, 'em_ensaio'::text, 'validado'::text, 'repetido'::text, 'descartado'::text, 'reprovado'::text])),
    constraint ficha_decisao_origem_check
      check (origem = any (array['usuario'::text, 'sistema'::text]))
);
create index ix_ficha_decisao_ficha on public.ficha_decisao (ficha_id, feito_em);
create index ix_ficha_decisao_obra on public.ficha_decisao (obra_id);
create index ix_ficha_decisao_tenant on public.ficha_decisao (tenant_id);

comment on table public.ficha_decisao is
  'Histórico das mudanças de status da ficha de ensaio, só acréscimo, gravado por gatilho (autor = auth.uid(); nulo = origem sistema). Só a partir da 0182. Leitura de quem vê relatórios.';

-- Cliente, obra, código exibível e tipo de ensaio do evento vêm SEMPRE da ficha (nunca do que o chamador manda).
create function public.fn_ficha_decisao_herda_ficha() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
begin
  select f.tenant_id, f.obra_id, coalesce(f.codigo_exibicao, f.unique_id, f.id::text), f.fe_code
    into new.tenant_id, new.obra_id, new.ficha_codigo, new.ficha_fe_code
    from public.ficha_en_saio f where f.id = new.ficha_id;
  if not found then
    raise exception 'Ficha % não existe.', new.ficha_id using errcode = '23503';
  end if;
  return new;
end $$;
revoke all on function public.fn_ficha_decisao_herda_ficha() from public, anon, authenticated;

create trigger trg_ficha_decisao_herda_ficha before insert on public.ficha_decisao
  for each row execute function public.fn_ficha_decisao_herda_ficha();

-- Grava um evento a cada mudança de status da ficha.
create function public.fn_ficha_decisao_grava() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_autor uuid := auth.uid();
begin
  insert into public.ficha_decisao (ficha_id, ficha_codigo, ficha_fe_code, tenant_id, obra_id, de_status, para_status, justificativa, feito_por, origem)
  values (new.id, '', '', new.tenant_id, new.obra_id, old.status, new.status,
          case when new.motivo_reprovacao is distinct from old.motivo_reprovacao then nullif(btrim(new.motivo_reprovacao), '') end,
          v_autor,
          case when v_autor is null then 'sistema' else 'usuario' end);
  return null;
end $$;
revoke all on function public.fn_ficha_decisao_grava() from public, anon, authenticated;

create trigger trg_ficha_decisao_grava after update of status on public.ficha_en_saio
  for each row when (old.status is distinct from new.status)
  execute function public.fn_ficha_decisao_grava();

alter table public.ficha_decisao enable row level security;

create policy ficha_decisao_select on public.ficha_decisao for select
  using (
    tenant_id = (select public.current_tenant_id())
    and (
      (select public.is_tenant_admin())
      or ficha_id in (select id from public.ficha_en_saio)
    )
  );

create policy so_quem_ve_relatorios on public.ficha_decisao as restrictive for select to authenticated
  using (obra_id in (select public.pode_ver_relatorios_obra_ids()));

-- Trava de papel que só lê (0112): as três políticas restritivas de escrita, como em toda tabela com RLS (guarda C260).
-- Sem GRANT de escrita elas nunca são exercidas; ficam para que um GRANT futuro não abra escrita ao leitor.
create policy leitor_sem_escrita_ins on public.ficha_decisao as restrictive for insert to authenticated
  with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_upd on public.ficha_decisao as restrictive for update to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids()))
  with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_del on public.ficha_decisao as restrictive for delete to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids()));

revoke all on table public.ficha_decisao from public, anon, authenticated;
grant select on table public.ficha_decisao to authenticated;
grant all on table public.ficha_decisao to service_role;

-- Instante em que o registro começou neste banco: fixado na hora de aplicar a migration (função gerada, constante).
-- A tela usa para dizer "Nenhuma decisão registrada desde <data>" sem fingir que não houve decisão antes.
do $do$
begin
  execute format('create function public.ficha_decisao_desde() returns timestamptz language sql immutable as %L',
                 'select ' || quote_literal(clock_timestamp()::text) || '::timestamptz');
end $do$;
revoke all on function public.ficha_decisao_desde() from public, anon;
grant execute on function public.ficha_decisao_desde() to authenticated;
