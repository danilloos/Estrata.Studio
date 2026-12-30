-- 0228_ficha_emissao: registro de cada PDF da ficha de ensaio emitido ANTES da validação (marca "NÃO VALIDADO").
--
-- Por quê: antes da validação o PDF sai com faixa e marca d'água de "não validado" (aplicativo). Cada emissão fica no
-- histórico da ficha, com quem emitiu e quando, para que um PDF solto, fora do sistema, possa ser conferido depois.
-- Ficha validada não passa por aqui: o PDF dela sai como sempre e não deixa registro.
--
-- Quem emite: quem PREENCHE e VÊ a ficha na obra, pelas funções da 0226 (`pode_preencher_ficha` e `pode_ver_fichas`; nenhuma
-- lista de papéis nova). Na prática: dono, administrador, gestor e operador da concessão, o administrador do cliente e o
-- laboratório da concessão da obra. Leitor, fiscal da usina e apontador não emitem.
-- Exceção (ficha REPROVADA): emite todo mundo que vê a ficha (`pode_ver_fichas`), leitor incluído, para a fiscalização ter o
-- resultado ruim em mãos. Fiscal da usina e apontador não veem a ficha e seguem de fora.
--
-- Como grava (molde da 0182 `ficha_decisao`): só acréscimo, e só pela função `registrar_emissao_ficha(p_ficha)`, que roda como
-- dono do banco (`security definer`) e confere, nesta ordem: sessão e cliente efetivo; ficha do cliente e não apagada;
-- permissão de preencher e de ver; situação diferente de `validado`. Quem chama NÃO informa autor, cliente, obra, código nem
-- situação: tudo vem da sessão (`auth.uid()`) e da ficha, no instante do banco. `authenticated` só tem SELECT (nenhum
-- INSERT, UPDATE nem DELETE); `anon` e `public` nada.
--
-- A trilha NÃO se apaga com a ficha: não há chave estrangeira para `ficha_en_saio` (como na 0182). Para a linha continuar
-- inteligível sem a ficha, a função copia dela o código exibível (`ficha_codigo`), o tipo de ensaio (`ficha_fe_code`), a
-- situação (`ficha_status`) e a versão (`ficha_versao`) do momento da emissão. A cascata por cliente e por obra continua:
-- apagar o cliente (ou a obra) limpa a trilha junto. `emitido_por` não tem chave estrangeira (conta removida não trava a trilha).
--
-- Leitura: quem vê a ficha (política da ficha + restritiva `pode_ver_fichas`, que inclui o laboratório das obras dele).
-- Emissão ÓRFÃ (ficha apagada): a política que herda a visibilidade da ficha não a acha mais; o administrador do cliente
-- (`is_tenant_admin()`) lê toda emissão do seu cliente; os demais leem 0.
-- Trava do laboratório (guarda C1339): `laboratorio_sem_leitura` deixa o laboratório ler só a emissão de ficha que ele enxerga.
-- Travas de leitor (guarda C260): as três restritivas `leitor_sem_escrita_*`, como em toda tabela com RLS.
-- Sem gatilho de auditoria na tabela: ela já é a trilha.
-- Paridade com o texto: app/lib/ficha/__tests__/emissao_paridade_sql.test.ts.

set local lock_timeout = '5s';

create table public.ficha_emissao (
    id uuid primary key default gen_random_uuid(),
    ficha_id uuid not null,
    ficha_codigo text not null,
    ficha_fe_code text not null,
    tenant_id uuid not null references public.tenant(id) on delete cascade,
    obra_id uuid not null references public.obra(id) on delete cascade,
    ficha_status text not null,
    ficha_versao integer not null,
    emitido_por uuid not null,
    emitido_em timestamp with time zone not null default clock_timestamp(),
    constraint ficha_emissao_ficha_status_check
      check (ficha_status = any (array['rascunho'::text, 'em_coleta'::text, 'em_ensaio'::text, 'repetido'::text, 'descartado'::text, 'reprovado'::text]))
);
create index ix_ficha_emissao_ficha on public.ficha_emissao (ficha_id, emitido_em);
create index ix_ficha_emissao_obra on public.ficha_emissao (obra_id);
create index ix_ficha_emissao_tenant on public.ficha_emissao (tenant_id);

comment on table public.ficha_emissao is
  'PDF da ficha de ensaio emitido antes da validação (marca NÃO VALIDADO): só acréscimo, gravado por registrar_emissao_ficha (autor = auth.uid()). Leitura de quem vê a ficha. 0228.';

-- Grava a emissão. 42501 = sem sessão, ficha de outro cliente ou inexistente, ou sem permissão (a mesma resposta para os três,
-- para não revelar se a ficha existe); 23514 = ficha validada (não se registra emissão dela).
create function public.registrar_emissao_ficha(p_ficha uuid) returns uuid
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_uid uuid := auth.uid();
  v_tenant uuid := public.current_tenant_id();
  f record;
  v_id uuid;
begin
  if v_uid is null or v_tenant is null then
    raise exception 'Sem sessão.' using errcode = '42501';
  end if;
  select x.obra_id, x.status, x.versao, x.fe_code, coalesce(x.codigo_exibicao, x.unique_id, x.id::text) as codigo
    into f
    from public.ficha_en_saio x
   where x.id = p_ficha and x.tenant_id = v_tenant and x.excluido_em is null;
  if not found or not (public.pode_ver_fichas(f.obra_id) and (f.status = 'reprovado' or public.pode_preencher_ficha(f.obra_id))) then
    raise exception 'Sem permissão para emitir esta ficha.' using errcode = '42501';
  end if;
  if f.status = 'validado' then
    raise exception 'Ficha validada não tem emissão registrada.' using errcode = '23514';
  end if;
  insert into public.ficha_emissao (ficha_id, ficha_codigo, ficha_fe_code, tenant_id, obra_id, ficha_status, ficha_versao, emitido_por)
  values (p_ficha, f.codigo, f.fe_code, v_tenant, f.obra_id, f.status, f.versao, v_uid)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.registrar_emissao_ficha(uuid) from public, anon;
grant execute on function public.registrar_emissao_ficha(uuid) to authenticated;

alter table public.ficha_emissao enable row level security;

create policy ficha_emissao_select on public.ficha_emissao for select
  using (
    tenant_id = (select public.current_tenant_id())
    and (
      (select public.is_tenant_admin())
      or ficha_id in (select id from public.ficha_en_saio)
    )
  );

-- Quem vê a ficha na obra (relatórios ou laboratório da concessão). Fiscal da usina e apontador leem 0.
create policy so_quem_ve_fichas on public.ficha_emissao as restrictive for select to authenticated
  using (public.pode_ver_fichas(obra_id));

-- Trava do laboratório (guarda C1339): só a emissão de ficha que ele enxerga.
create policy laboratorio_sem_leitura on public.ficha_emissao as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()) or ficha_id in (select f.id from public.ficha_en_saio f));

-- Trava de papel que só lê (0112, guarda C260). Sem GRANT de escrita elas nunca são exercidas; ficam para que um GRANT
-- futuro não abra escrita ao leitor.
create policy leitor_sem_escrita_ins on public.ficha_emissao as restrictive for insert to authenticated
  with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_upd on public.ficha_emissao as restrictive for update to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids()))
  with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_del on public.ficha_emissao as restrictive for delete to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids()));

revoke all on table public.ficha_emissao from public, anon, authenticated;
grant select on table public.ficha_emissao to authenticated;
grant all on table public.ficha_emissao to service_role;
