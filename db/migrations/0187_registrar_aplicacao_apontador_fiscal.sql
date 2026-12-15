-- 0187_registrar_aplicacao_apontador_fiscal: "Registrar aplicação" passa a valer também para o APONTADOR e para o FISCAL
-- DA USINA (decisão do dono). Até aqui só administrador do cliente, owner, admin, gestor e operador registravam.
--
-- O que a ação grava (levantado no código): DUAS linhas, `trecho` e `aplicacao_cbuq`, ambas com INSERT ... RETURNING.
-- Os gatilhos dessas tabelas (período de medição, quantidade por descarga, auditoria, toque) já passam para esses papéis
-- (C766). A barreira era só a política restritiva de INSERT `leitor_sem_escrita_ins` das duas tabelas, que pedia
-- `pode_escrever_obra_ids()` (owner, admin, gestor, operador). Esta migration troca SÓ essa política, e SÓ o INSERT,
-- por uma lista nova e pequena:
--   pode_registrar_aplicacao(obra) / pode_registrar_aplicacao_obra_ids()
--     = administrador do cliente, ou membro da obra com papel owner, admin, gestor, operador, apontador ou fiscal_usina.
--     Fora: leitor, quem não é membro, outro cliente.
-- Padrão das funções existentes (`pode_apontar`, `pode_fiscalizar_usina`): security definer, search_path fixo, só
-- `authenticated` executa. O app usa `pode_registrar_aplicacao` (lib/auth.ts, podeRegistrarAplicacao) no botão e na ação.
--
-- O que NÃO muda (de propósito):
--   * UPDATE e DELETE de `aplicacao_cbuq` e de `trecho` seguem com `pode_escrever_obra_ids()`: apontador e fiscal NÃO
--     editam nem apagam o que criaram (quem corrige é o operador, o gestor ou o administrador).
--   * "Registrar descarga" e "Fechar aplicação do dia" do apontador seguem pelas funções do banco de sempre (`pode_apontar`);
--     o fiscal segue sem fechar aplicação.
--   * Nenhuma leitura nova: ficha, relatório, lote e fator de pagamento continuam fechados a esses dois papéis
--     (política `so_quem_ve_relatorios` e a 0180); a leitura de `aplicacao_cbuq` e de `trecho` já era de todo membro da obra.
--   * Leitor continua sem registrar. As demais tabelas com política `leitor_sem_escrita_*` não são tocadas.
-- Efeito colateral aceito: com a política de `trecho` aberta ao INSERT desses dois papéis, eles também poderiam inserir
-- um trecho sem aplicação pela API; o trecho órfão é inerte (sem filhos) e o app só o cria junto da aplicação.
-- Paridade com o texto: app/lib/__tests__/registrar_aplicacao_paridade_sql.test.ts (lista de papéis).

create or replace function public.pode_registrar_aplicacao_obra_ids() returns setof uuid
    language sql stable security definer
    set search_path to 'public'
    as $$
  select o.id
    from public.obra o
   where o.tenant_id = (select public.current_tenant_id())
     and (
       (select public.is_tenant_admin())
       or exists (
         select 1 from public.projeto_membership pm
          where pm.projeto_id = o.projeto_id
            and pm.user_id = (select auth.uid())
            and pm.role in ('owner', 'admin', 'gestor', 'operador', 'apontador', 'fiscal_usina')
       )
     )
$$;

create or replace function public.pode_registrar_aplicacao(p_obra uuid) returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select p_obra in (select public.pode_registrar_aplicacao_obra_ids())
$$;

revoke all on function public.pode_registrar_aplicacao_obra_ids() from public, anon;
revoke all on function public.pode_registrar_aplicacao(uuid) from public, anon;
grant execute on function public.pode_registrar_aplicacao_obra_ids() to authenticated;
grant execute on function public.pode_registrar_aplicacao(uuid) to authenticated;

alter policy leitor_sem_escrita_ins on public.aplicacao_cbuq
  with check (
    ((obra_id is null) and (select public.pode_escrever_tenant()))
    or (obra_id in (select public.pode_registrar_aplicacao_obra_ids()))
  );

alter policy leitor_sem_escrita_ins on public.trecho
  with check (
    ((obra_id is null) and (select public.pode_escrever_tenant()))
    or (obra_id in (select public.pode_registrar_aplicacao_obra_ids()))
  );
