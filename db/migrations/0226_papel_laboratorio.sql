-- 0226 — papel de usuário "Laboratório": recebe remessa de testemunho e preenche ficha de ensaio; nada mais.
--
-- O que o papel vê e grava (decisão do dono):
--   VÊ     remessas de testemunho, peças (itens da remessa) e fichas de ensaio da CONCESSÃO em que tem o vínculo
--          (as fichas, das obras dessa concessão). Da peça vê só: código, km, sentido, faixa, camadas e fotos.
--   GRAVA  o recebimento da remessa e da peça (as colunas do recebimento entram em tarefa futura; hoje nenhuma coluna
--          é livre) e a ficha em rascunho, em coleta ou em ensaio.
--   NÃO    valida, reprova, manda repetir nem descarta ficha; não reabre ficha decidida; não apaga; não despacha
--          remessa (cria, muda caixa ou observação, apaga: é do escritório). Obra, cadastro, mapa, administração,
--          sondagem, não conformidade, ensaio e auditoria ficam fechados.
--
-- Como o acesso mínimo é obtido (e por que assim):
--  1. O papel só existe por vínculo de concessão (`projeto_membership`), como os outros. Quem tem vínculo de laboratório
--     NÃO conta como membro da concessão para o resto do sistema: `user_project_ids()` e `user_has_project()` passam a
--     ignorar o vínculo `laboratorio`. As 170+ políticas que usam essas duas funções (obra, sondagem, cadastros por
--     concessão, tarefa...) deixam de dar linha ao laboratório sem ser editadas uma a uma. Menos rede de segurança que
--     enumerar permissões: a regra nova é "o laboratório não é membro", e as exceções são listadas abaixo.
--  2. Tabela que só confere o cliente (`tenant_id = current_tenant_id()`) não olha concessão e daria o cadastro inteiro
--     ao laboratório. Para essas, e para toda tabela com RLS lida por `authenticated`, entra a política restritiva
--     `laboratorio_sem_leitura` (nega leitura a quem tem só vínculo de laboratório). Exceções em
--     `laboratorio_leitura_excecoes()`: as tabelas do papel (remessa, peça, ficha, que têm política própria), o cliente
--     (nome e cor para a tela abrir), o aceite de termos e a política de privacidade (login) e as tabelas de referência
--     sem dado de cliente. `app_user` e `projeto_membership` deixam ler só a própria linha. O caso C1339 da suíte falha
--     se uma tabela nova com RLS e leitura para `authenticated` ficar sem a política: migration futura que cria tabela
--     inclui a política, como inclui a trava de leitor (`leitor_sem_escrita_*`).
--  3. Escrita: o laboratório não entra em `pode_escrever_*`, então as travas `leitor_sem_escrita_*` já o barram em toda
--     tabela. Nas três tabelas do papel a trava de gravação ganha a exceção dele, e um gatilho BEFORE UPDATE recusa
--     (42501) mudar coluna que o escritório despacha.
--  4. Peça e foto chegam por duas visões com as colunas permitidas (sem `security_invoker` de propósito: o laboratório não
--     lê `sondagem`, e a visão já filtra pela concessão dele). O arquivo da foto, em `storage.objects`, lê só o que a
--     visão de fotos lista; o laboratório não envia, troca nem apaga arquivo.
--
-- Teste: casos C1330 em diante de db/tests/rls_isolation_test.sql; paridade das listas com o TypeScript em
-- app/lib/__tests__/auth_laboratorio.test.ts e papeis_paridade_sql.test.ts.

-- Falha rápido e reverte (a migration roda numa transação só) em vez de ficar na fila de bloqueio: quem espera o bloqueio
-- de uma tabela segura as leituras que chegam depois dele.
set local lock_timeout = '5s';

-- O valor novo só vale numa transação seguinte: aqui o papel é sempre comparado como texto (`role::text`).
alter type public.user_role add value if not exists 'laboratorio';

-- ---------------------------------------------------------------------------
-- Quem é laboratório
-- ---------------------------------------------------------------------------

-- Concessões do cliente atual em que o usuário tem vínculo de laboratório.
create or replace function public.laboratorio_projeto_ids() returns setof uuid
    language sql stable security definer
    set search_path to 'public'
    as $$
  select p.id
    from public.projeto p
   where p.tenant_id = (select public.current_tenant_id())
     and exists (
       select 1 from public.projeto_membership m
        where m.projeto_id = p.id
          and m.user_id = (select auth.uid())
          and m.role::text = 'laboratorio'
     )
$$;

-- Obras dessas concessões.
create or replace function public.laboratorio_obra_ids() returns setof uuid
    language sql stable security definer
    set search_path to 'public'
    as $$
  select o.id
    from public.obra o
   where o.tenant_id = (select public.current_tenant_id())
     and o.projeto_id in (select public.laboratorio_projeto_ids())
$$;

-- Só laboratório: tem vínculo de laboratório, nenhum outro vínculo, e não é administrador do cliente nem da plataforma.
-- Quem acumula papel (laboratório em uma concessão, operador em outra) NÃO é "só laboratório": o acesso dele nas outras
-- concessões segue pelo papel que tem lá, e o vínculo de laboratório não lhe dá leitura extra (ver `user_project_ids`).
create or replace function public.eh_so_laboratorio() returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select exists (
           select 1 from public.projeto_membership m
            where m.user_id = (select auth.uid()) and m.role::text = 'laboratorio')
     and not exists (
           select 1 from public.projeto_membership m
            where m.user_id = (select auth.uid()) and m.role::text <> 'laboratorio')
     and not (select public.is_tenant_admin())
$$;

-- Tabelas com RLS que o laboratório continua lendo pelas políticas próprias ou por serem referência. Fora desta lista,
-- toda tabela com RLS e leitura para `authenticated` leva a política `laboratorio_sem_leitura` (guarda C1339).
create or replace function public.laboratorio_leitura_excecoes() returns text[]
    language sql immutable
    as $$
  select array[
    'testemunho_remessa', 'testemunho_remessa_item', 'ficha_en_saio',
    'tenant', 'aceite_termos', 'tenant_politica_privacidade',
    'ligante', 'limite_campo_regra', 'material_petreo_padrao', 'spatial_ref_sys'
  ]::text[]
$$;

-- ---------------------------------------------------------------------------
-- Funções de permissão compartilhadas com o aplicativo (lib/auth.ts)
-- ---------------------------------------------------------------------------

-- Receber remessa: laboratório da concessão, ou quem escreve na concessão (escritório).
create or replace function public.pode_receber_remessa(p_projeto uuid) returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select p_projeto in (select public.laboratorio_projeto_ids())
      or p_projeto in (select public.pode_escrever_projeto_ids())
$$;

-- Preencher ficha: quem escreve na obra, ou laboratório da concessão da obra. Validar NÃO passa por aqui.
create or replace function public.pode_preencher_ficha(p_obra uuid) returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select public.pode_escrever_obra(p_obra)
      or p_obra in (select public.laboratorio_obra_ids())
$$;

-- Ver ficha: quem vê relatórios na obra, ou laboratório da concessão da obra.
create or replace function public.pode_ver_fichas(p_obra uuid) returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select public.pode_ver_relatorios(p_obra)
      or p_obra in (select public.laboratorio_obra_ids())
$$;

revoke all on function public.laboratorio_projeto_ids() from public, anon;
revoke all on function public.laboratorio_obra_ids() from public, anon;
revoke all on function public.eh_so_laboratorio() from public, anon;
revoke all on function public.laboratorio_leitura_excecoes() from public, anon;
revoke all on function public.pode_receber_remessa(uuid) from public, anon;
revoke all on function public.pode_preencher_ficha(uuid) from public, anon;
revoke all on function public.pode_ver_fichas(uuid) from public, anon;
grant execute on function public.laboratorio_projeto_ids() to authenticated;
grant execute on function public.laboratorio_obra_ids() to authenticated;
grant execute on function public.eh_so_laboratorio() to authenticated;
grant execute on function public.laboratorio_leitura_excecoes() to authenticated;
grant execute on function public.pode_receber_remessa(uuid) to authenticated;
grant execute on function public.pode_preencher_ficha(uuid) to authenticated;
grant execute on function public.pode_ver_fichas(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- O vínculo de laboratório não faz o usuário "membro" da concessão
-- ---------------------------------------------------------------------------

create or replace function public.user_project_ids() returns setof uuid
    language sql stable security definer
    set search_path to 'public'
    as $$
  select m.projeto_id
    from public.projeto_membership m
   where m.user_id = auth.uid()
     and m.role::text <> 'laboratorio'
  union
  select p.id
    from public.projeto p
    join public.app_user u on u.tenant_id = p.tenant_id
   where u.id = auth.uid() and u.is_tenant_admin
  union
  select p.id
    from public.projeto p
   where p.tenant_id = public.current_tenant_id()
     and public.is_platform_admin()
$$;

create or replace function public.user_has_project(p_projeto uuid) returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select exists (
      select 1 from public.projeto_membership m
      where m.projeto_id = p_projeto and m.user_id = auth.uid()
        and m.role::text <> 'laboratorio'
    )
    or exists (
      select 1
      from public.app_user u
      join public.projeto p on p.id = p_projeto
      where u.id = auth.uid() and u.is_tenant_admin and u.tenant_id = p.tenant_id
    )
    or exists (
      select 1
      from public.projeto p
      where p.id = p_projeto
        and p.tenant_id = public.current_tenant_id()
        and public.is_platform_admin()
    )
$$;

-- ---------------------------------------------------------------------------
-- Trava de leitura: toda tabela com RLS fora das exceções nega leitura a quem tem só vínculo de laboratório
-- ---------------------------------------------------------------------------

-- Solta a política só se ela existe: `drop policy if exists` pede o bloqueio forte da tabela mesmo sem nada a soltar.
create function pg_temp.solta_politica(p_tabela text, p_politica text) returns void language plpgsql as $f$
begin
  if exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = p_tabela and p.policyname = p_politica) then
    execute format('drop policy %I on public.%I', p_politica, p_tabela);
  end if;
end $f$;

do $$
declare
  t text;
begin
  for t in
    select c.relname::text
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity
       and (has_table_privilege('authenticated', c.oid, 'select') or has_any_column_privilege('authenticated', c.oid, 'select'))
       and c.relname::text <> all (public.laboratorio_leitura_excecoes())
       and c.relname::text not in ('app_user', 'projeto_membership')
  loop
    perform pg_temp.solta_politica(t, 'laboratorio_sem_leitura');
    execute format('create policy laboratorio_sem_leitura on public.%I as restrictive for select to authenticated using (not (select public.eh_so_laboratorio()))', t);
  end loop;
end $$;

-- Cadastro de usuário e vínculo: o laboratório lê só a própria linha.
drop policy if exists laboratorio_sem_leitura on public.app_user;
create policy laboratorio_sem_leitura on public.app_user as restrictive for select to authenticated
    using (not (select public.eh_so_laboratorio()) or id = (select auth.uid()));
drop policy if exists laboratorio_sem_leitura on public.projeto_membership;
create policy laboratorio_sem_leitura on public.projeto_membership as restrictive for select to authenticated
    using (not (select public.eh_so_laboratorio()) or user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Remessa e peça: o laboratório lê e atualiza a da concessão dele; não cria nem apaga
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['testemunho_remessa', 'testemunho_remessa_item'] loop
    perform pg_temp.solta_politica(t, t || '_laboratorio_select');
    execute format('create policy %1$s_laboratorio_select on public.%1$s for select to authenticated using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.laboratorio_projeto_ids()))', t);
    perform pg_temp.solta_politica(t, t || '_laboratorio_update');
    execute format('create policy %1$s_laboratorio_update on public.%1$s for update to authenticated using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.laboratorio_projeto_ids())) with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.laboratorio_projeto_ids()))', t);
    perform pg_temp.solta_politica(t, 'leitor_sem_escrita_upd');
    execute format('create policy leitor_sem_escrita_upd on public.%I as restrictive for update to authenticated using (projeto_id in (select public.pode_escrever_projeto_ids()) or projeto_id in (select public.laboratorio_projeto_ids())) with check (projeto_id in (select public.pode_escrever_projeto_ids()) or projeto_id in (select public.laboratorio_projeto_ids()))', t);
  end loop;
end $$;

-- Quem não escreve na concessão (o laboratório) só toca nas colunas do recebimento. Hoje nenhuma coluna do recebimento
-- existe: só `atualizado_em` (carimbo) é livre, então a gravação de laboratório é um no-op até a tarefa do recebimento
-- somar as colunas à lista `v_livres`. Dono do banco e funções do dono passam (`fn_chamador_privilegiado`).
-- Função "invoker" de propósito, para `fn_chamador_privilegiado` ver quem chamou.
create or replace function public.fn_testemunho_so_recebimento() returns trigger
    language plpgsql
    set search_path to 'public'
    as $$
declare
  v_livres text[] := array['atualizado_em'];
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return new;
  end if;
  if new.projeto_id in (select public.pode_escrever_projeto_ids()) then
    return new;
  end if;
  if (to_jsonb(new) - v_livres) is distinct from (to_jsonb(old) - v_livres) then
    raise exception 'O laboratório só registra o recebimento: o que o escritório despachou (remessa, caixa, observação) não muda aqui.'
      using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.fn_testemunho_so_recebimento() from public, anon, authenticated;

drop trigger if exists trg_testemunho_remessa_so_recebimento on public.testemunho_remessa;
create trigger trg_testemunho_remessa_so_recebimento before update on public.testemunho_remessa
    for each row execute function public.fn_testemunho_so_recebimento();
drop trigger if exists trg_testemunho_remessa_item_so_recebimento on public.testemunho_remessa_item;
create trigger trg_testemunho_remessa_item_so_recebimento before update on public.testemunho_remessa_item
    for each row execute function public.fn_testemunho_so_recebimento();

-- ---------------------------------------------------------------------------
-- Ficha de ensaio: o laboratório preenche (rascunho, em coleta, em ensaio) na obra da concessão dele
-- ---------------------------------------------------------------------------

-- Ler: todas as fichas da obra, em qualquer status (para ver o que o escritório decidiu).
drop policy if exists ficha_laboratorio_select on public.ficha_en_saio;
create policy ficha_laboratorio_select on public.ficha_en_saio for select to authenticated
    using (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.laboratorio_obra_ids()) and excluido_em is null);

-- Criar e editar: só nos três status de preenchimento, antes e depois da gravação. Validado, reprovado, repetido e
-- descartado ficam de quem valida (política `ficha_write` + gatilho `fn_ficha_trava_final`); o laboratório não os produz
-- nem os reabre. Apagar também não: não há política de apagar para ele.
drop policy if exists ficha_laboratorio_insert on public.ficha_en_saio;
create policy ficha_laboratorio_insert on public.ficha_en_saio for insert to authenticated
    with check (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.laboratorio_obra_ids())
                and excluido_em is null and status in ('rascunho', 'em_coleta', 'em_ensaio'));
drop policy if exists ficha_laboratorio_update on public.ficha_en_saio;
create policy ficha_laboratorio_update on public.ficha_en_saio for update to authenticated
    using (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.laboratorio_obra_ids())
           and excluido_em is null and status in ('rascunho', 'em_coleta', 'em_ensaio'))
    with check (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.laboratorio_obra_ids())
                and excluido_em is null and status in ('rascunho', 'em_coleta', 'em_ensaio'));

-- As travas restritivas existentes ganham a exceção do laboratório (a de apagar fica como está: laboratório não apaga).
drop policy if exists so_quem_ve_relatorios on public.ficha_en_saio;
create policy so_quem_ve_relatorios on public.ficha_en_saio as restrictive for select to authenticated
    using (obra_id in (select public.pode_ver_relatorios_obra_ids()) or obra_id in (select public.laboratorio_obra_ids()));
drop policy if exists leitor_sem_escrita_ins on public.ficha_en_saio;
create policy leitor_sem_escrita_ins on public.ficha_en_saio as restrictive for insert to authenticated
    with check (((obra_id is null) and (select public.pode_escrever_tenant()))
                or (obra_id in (select public.pode_escrever_obra_ids()))
                or (obra_id in (select public.laboratorio_obra_ids())));
drop policy if exists leitor_sem_escrita_upd on public.ficha_en_saio;
create policy leitor_sem_escrita_upd on public.ficha_en_saio as restrictive for update to authenticated
    using (((obra_id is null) and (select public.pode_escrever_tenant()))
           or (obra_id in (select public.pode_escrever_obra_ids()))
           or (obra_id in (select public.laboratorio_obra_ids())))
    with check (((obra_id is null) and (select public.pode_escrever_tenant()))
                or (obra_id in (select public.pode_escrever_obra_ids()))
                or (obra_id in (select public.laboratorio_obra_ids())));

-- Colunas de decisão (quem validou, quando, motivo da reprovação): o laboratório não grava, nem ao criar nem ao editar.
-- A política de status não basta (a ficha em ensaio aceitaria `validado_por` preenchido), e `WITH CHECK` com colunas nulas
-- travaria a edição de ficha reaberta que já traz valor. Gatilho no molde de `fn_testemunho_so_recebimento`: quem escreve
-- na obra (escritório), o dono do banco e as funções do dono passam. Função "invoker" para `fn_chamador_privilegiado` ver quem chamou.
create or replace function public.fn_ficha_laboratorio_sem_decisao() returns trigger
    language plpgsql
    set search_path to 'public'
    as $$
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return new;
  end if;
  if new.obra_id in (select public.pode_escrever_obra_ids()) then
    return new;
  end if;
  if (tg_op = 'INSERT' and (new.validado_por is not null or new.validado_em is not null or new.motivo_reprovacao is not null))
     or (tg_op = 'UPDATE' and (new.validado_por is distinct from old.validado_por
                               or new.validado_em is distinct from old.validado_em
                               or new.motivo_reprovacao is distinct from old.motivo_reprovacao)) then
    raise exception 'O laboratório preenche a ficha, mas não grava quem validou, quando validou nem o motivo da reprovação.'
      using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.fn_ficha_laboratorio_sem_decisao() from public, anon, authenticated;

drop trigger if exists trg_ficha_laboratorio_sem_decisao on public.ficha_en_saio;
create trigger trg_ficha_laboratorio_sem_decisao before insert or update on public.ficha_en_saio
    for each row execute function public.fn_ficha_laboratorio_sem_decisao();

-- ---------------------------------------------------------------------------
-- A peça no recebimento: só código, km, sentido, faixa, camadas e fotos
-- ---------------------------------------------------------------------------

-- As duas visões são `security_barrier`: o filtro da concessão roda antes de qualquer função que o chamador ponha na consulta.
-- Uma linha por peça de remessa da concessão do laboratório. Sem rodovia, descrição, estados nem coordenadas.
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
       c.material_pavimento_cod
  from public.testemunho_remessa_item i
  join public.testemunho_remessa r on r.id = i.remessa_id and r.projeto_id = i.projeto_id
  join public.sondagem s on s.id = i.sondagem_id and s.excluido_em is null
  join public.sondagem_camada c on c.sondagem_id = i.sondagem_id and c.sufixo = i.sufixo
 where i.projeto_id in (select public.laboratorio_projeto_ids());

-- As fotos (pista e foto simples) dos testemunhos que estão em remessa da concessão do laboratório. Boletim, planilha,
-- croqui e foto de tapamento não entram.
create or replace view public.vw_laboratorio_peca_foto with (security_barrier = true) as
select a.id,
       a.sondagem_id,
       a.projeto_id,
       s.codigo as codigo_testemunho,
       a.tipo,
       a.storage_key,
       a.nome_arquivo,
       a.mime
  from public.sondagem_anexo a
  join public.sondagem s on s.id = a.sondagem_id and s.excluido_em is null
 where a.tipo in ('foto_pista_testemunho', 'foto')
   and a.projeto_id in (select public.laboratorio_projeto_ids())
   and exists (
     select 1 from public.testemunho_remessa_item i
      where i.sondagem_id = a.sondagem_id and i.projeto_id = a.projeto_id);

comment on view public.vw_laboratorio_peca is 'Peças das remessas da concessão do laboratório, só com o que o recebimento precisa. Filtra por laboratorio_projeto_ids(); sem security_invoker de propósito. 0226.';
comment on view public.vw_laboratorio_peca_foto is 'Fotos dos testemunhos em remessa da concessão do laboratório; lista o que o laboratório pode abrir em storage.objects. 0226.';

revoke all on public.vw_laboratorio_peca, public.vw_laboratorio_peca_foto from public, anon;
grant select on public.vw_laboratorio_peca, public.vw_laboratorio_peca_foto to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Arquivos: o laboratório abre só a foto da peça e o logotipo; não envia, troca nem apaga
-- ---------------------------------------------------------------------------

drop policy if exists laboratorio_sem_leitura_arquivo on storage.objects;
create policy laboratorio_sem_leitura_arquivo on storage.objects as restrictive for select to authenticated
    using (not (select public.eh_so_laboratorio())
           or bucket_id = 'tenant-logos'
           or (bucket_id = 'sondagem-anexos' and name in (select f.storage_key from public.vw_laboratorio_peca_foto f)));
drop policy if exists laboratorio_sem_envio_arquivo on storage.objects;
create policy laboratorio_sem_envio_arquivo on storage.objects as restrictive for insert to authenticated
    with check (not (select public.eh_so_laboratorio()));
drop policy if exists laboratorio_sem_troca_arquivo on storage.objects;
create policy laboratorio_sem_troca_arquivo on storage.objects as restrictive for update to authenticated
    using (not (select public.eh_so_laboratorio())) with check (not (select public.eh_so_laboratorio()));
drop policy if exists laboratorio_sem_apagar_arquivo on storage.objects;
create policy laboratorio_sem_apagar_arquivo on storage.objects as restrictive for delete to authenticated
    using (not (select public.eh_so_laboratorio()));
