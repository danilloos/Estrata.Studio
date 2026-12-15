-- 0190_vinculo_projeto_atomico: incluir, mudar o papel ou retirar alguém de um projeto passa a ser UM ATO SÓ, feito pelo banco,
-- com o evento legível (quem fez, qual projeto, qual papel antes e depois) gravado na MESMA transação da mudança.
--
-- Por quê: o vínculo usuário × projeto (`projeto_membership`) era gravado pela action com a conexão do dono do banco, e o
-- evento com o autor era um passo SEPARADO (a action registrava, depois gravava). Isso deixava três furos:
--   * evento falso: quem chamava a função de evento direto pela API de dados gravava "incluiu / mudou o papel / retirou" sem
--     que o vínculo mudasse, repetível sem limite;
--   * corrida: duas chamadas simultâneas liam o mesmo estado e gravavam eventos duplicados ou incoerentes;
--   * texto livre: a justificativa de até 500 caracteres aceitava qualquer texto também nos eventos de vínculo.
--
-- `definir_vinculo_projeto(p_alvo, p_projeto, p_papel)`: p_papel nulo = retirar. NA MESMA TRANSAÇÃO a função:
--   1. confere quem chama (as regras de sempre): sessão de um usuário do banco; `is_tenant_admin()` (administrador do cliente;
--      o da plataforma enquanto assume o cliente) — é exatamente quem hoje administra vínculos (`podeAdministrar` nas actions);
--      alvo do mesmo cliente, não cancelado, e administrador da PLATAFORMA como alvo só por quem é da plataforma; projeto do
--      cliente efetivo; papel dentro do enum `user_role`. Recusas: 42501 (quem/onde), 22023 (dado inválido);
--   2. toma uma trava consultiva de transação por alvo+projeto (duas chamadas na mesma linha se enfileiram; a segunda vê o que
--      a primeira deixou) — inclusive para incluir, quando ainda não há linha para travar;
--   3. lê o estado real e decide o TIPO pelo estado, nunca pelo que o chamador diz: sem vínculo e papel dado = incluído; com
--      vínculo e papel dado diferente = papel alterado; com vínculo e papel nulo = removido; mesmo papel, ou retirar quem não
--      tem vínculo = SEM MUDANÇA (não grava nada, nem evento nem linha do gatilho; devolve `mudou = false`);
--   4. aplica a mudança (o gatilho de auditoria grava a linha técnica, com o autor, no mesmo instante) e grava o evento.
-- O evento nunca existe sem a mudança, nem a mudança sem o evento. Não há parâmetro de justificativa: a trilha de vínculo não
-- recebe texto livre (o nome do projeto e o do alvo vêm do banco). Conteúdo do evento: evento, alvo_nome, projeto_id,
-- projeto_nome, papel (se há) e papel_antes (se havia). Nunca e-mail nem token.
--
-- Porta lateral: os tipos de vínculo NÃO existem mais na função genérica `registrar_evento_acesso` (que fica só com os quatro
-- eventos cujo efeito mora no serviço de login: link de senha, bloquear, liberar, revogar convite) — chamá-la direto com eles
-- dá 22023. E o administrador do cliente deixa de escrever direto em `projeto_membership` pela API de dados: INSERT, UPDATE e
-- DELETE são revogados de `authenticated`. Levantamento dos caminhos que escrevem nessa tabela: as actions de usuário (conexão
-- do dono do banco), o convite, a instalação (`instalacao:criar`, conexão do dono), o cancelamento de conta
-- (`lib/conta/identidade.ts`, conexão do dono) e funções `security definer` (rodam como dono do banco). Nenhum usa a sessão do
-- usuário para escrever; o dono do banco e o papel de serviço seguem livres. Leitura (`membership_select`) intacta.
-- Teste: C820 a C827 de db/tests/rls_isolation_test.sql; concorrência com duas conexões: db/tests/vinculo_concorrencia_test.sh.
-- A linha automática do gatilho (0185) continua sendo gravada, com o autor, ao lado do evento (mesma transação, mesmo instante).

create function public.definir_vinculo_projeto(p_alvo uuid, p_projeto uuid, p_papel text default null)
    returns table(mudou boolean, tipo text, papel_antes text, papel_novo text, alvo_nome text, projeto_nome text)
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
declare
  v_papeis constant text[] := enum_range(null::public.user_role)::text[];
  v_uid uuid := auth.uid();
  v_tenant uuid;
  v_alvo public.app_user%rowtype;
  v_proj_nome text;
  v_atual text;
  v_tipo text;
begin
  if v_uid is null or not exists (select 1 from public.app_user u where u.id = v_uid) then
    raise exception 'sessão inválida' using errcode = '42501';
  end if;
  if p_alvo is null or p_projeto is null then
    raise exception 'alvo e projeto são obrigatórios' using errcode = '22023';
  end if;
  if p_papel is not null and not (p_papel = any (v_papeis)) then
    raise exception 'papel inválido' using errcode = '22023';
  end if;
  if not public.is_tenant_admin() then
    raise exception 'só o administrador do cliente altera vínculos' using errcode = '42501';
  end if;

  v_tenant := public.current_tenant_id();
  select * into v_alvo from public.app_user u where u.id = p_alvo;
  if not found or v_tenant is null or v_alvo.tenant_id is distinct from v_tenant or v_alvo.cancelada_em is not null then
    raise exception 'usuário não encontrado neste cliente' using errcode = '42501';
  end if;
  if not public.is_platform_admin()
     and exists (select 1 from public.platform_admin pa where pa.id = p_alvo) then
    raise exception 'usuário não encontrado neste cliente' using errcode = '42501';
  end if;
  select p.nome into v_proj_nome from public.projeto p where p.id = p_projeto and p.tenant_id = v_tenant;
  if not found then
    raise exception 'projeto não encontrado neste cliente' using errcode = '42501';
  end if;

  -- Trava de transação por alvo+projeto: a segunda chamada espera a primeira terminar e então lê o estado que ela deixou.
  perform pg_advisory_xact_lock(hashtextextended(p_alvo::text || ':' || p_projeto::text, 0));
  select pm.role::text into v_atual from public.projeto_membership pm where pm.user_id = p_alvo and pm.projeto_id = p_projeto;

  if v_atual is not distinct from p_papel then
    return query select false, null::text, null::text, null::text, v_alvo.nome::text, v_proj_nome::text;
    return;
  end if;

  if v_atual is null then
    v_tipo := 'vinculo_projeto_incluido';
    insert into public.projeto_membership (user_id, projeto_id, role) values (p_alvo, p_projeto, p_papel::public.user_role);
  elsif p_papel is null then
    v_tipo := 'vinculo_projeto_removido';
    delete from public.projeto_membership pm where pm.user_id = p_alvo and pm.projeto_id = p_projeto;
  else
    v_tipo := 'vinculo_projeto_papel_alterado';
    update public.projeto_membership pm set role = p_papel::public.user_role where pm.user_id = p_alvo and pm.projeto_id = p_projeto;
  end if;

  insert into public.auditoria (tenant_id, user_id, acao, entidade_tipo, entidade_id, depois)
  values (v_tenant, v_uid, 'EVENTO', 'app_user', p_alvo,
          jsonb_build_object('evento', v_tipo, 'alvo_nome', v_alvo.nome, 'projeto_id', p_projeto, 'projeto_nome', v_proj_nome)
          || case when p_papel is not null then jsonb_build_object('papel', p_papel) else '{}'::jsonb end
          || case when v_atual is not null then jsonb_build_object('papel_antes', v_atual) else '{}'::jsonb end);

  return query select true, v_tipo, v_atual, p_papel, v_alvo.nome::text, v_proj_nome::text;
end $$;

revoke all on function public.definir_vinculo_projeto(uuid, uuid, text) from public, anon;
grant execute on function public.definir_vinculo_projeto(uuid, uuid, text) to authenticated;

comment on function public.definir_vinculo_projeto(uuid, uuid, text) is
  'Inclui, muda o papel ou retira (papel nulo) o vínculo de um usuário com um projeto, num ato só: confere quem chama, trava alvo+projeto, decide o tipo pelo estado, aplica e grava o evento legível na mesma transação. Sem mudança não grava nada. Só administrador do cliente.';

-- Porta lateral: o administrador do cliente não escreve mais direto em projeto_membership pela API de dados.
revoke insert, update, delete on table public.projeto_membership from authenticated;
