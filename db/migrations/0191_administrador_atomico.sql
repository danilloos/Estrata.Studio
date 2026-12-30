-- 0191_administrador_atomico: marcar ou desmarcar alguém como "administrador do cliente" (`app_user.is_tenant_admin`) passa a
-- ser UM ATO SÓ, feito pelo banco, com o evento legível (quem fez) gravado na MESMA transação da mudança.
--
-- Por quê: a marca era gravada pela action com a conexão do dono do banco (a linha do gatilho saía com autor nulo, "sistema")
-- e o evento com o autor era um passo separado. As mesmas três falhas da 0190 valiam aqui (evento sem mudança por chamada
-- direta, corrida entre duas chamadas, justificativa livre). Esta função fecha as três e mantém a trava do último
-- administrador ativo.
--
-- `definir_administrador_cliente(p_alvo, p_administrador)`. NA MESMA TRANSAÇÃO:
--   1. confere quem chama (mesmas regras de sempre): sessão de usuário do banco; `is_tenant_admin()`; alvo do mesmo cliente,
--      não cancelado; administrador da PLATAFORMA como alvo só por quem é da plataforma (42501);
--   2. toma uma trava consultiva de transação POR CLIENTE (duas mudanças de administrador no mesmo cliente se enfileiram; a
--      trava do cliente, e não só do alvo, é o que impede dois rebaixamentos simultâneos de deixarem o cliente sem ninguém) e
--      trava a linha do alvo (`for update`);
--   3. lê o estado real: se a marca já é a pedida, SEM MUDANÇA (não grava nada; devolve `mudou = false`); senão decide o tipo
--      pelo estado (`administrador_promovido` ou `administrador_rebaixado`);
--   4. rebaixar exige que reste ao menos OUTRO administrador ATIVO no cliente (marca ligada e conta não cancelada); senão 22023
--      "o cliente ficaria sem administrador ativo". Rebaixar a si mesmo é permitido quando resta outro (a tela já esconde o
--      caso; o banco não proíbe);
--   5. aplica a marca (o gatilho de auditoria grava a linha técnica, com o autor, no mesmo instante) e grava o evento.
-- Sem parâmetro de justificativa. Conteúdo do evento: evento e alvo_nome. Nunca e-mail nem token.
--
-- Limite conhecido (decisão de produto, relatado em AUTOR.vinculo.md): "ativo" é conta não cancelada. Conta bloqueada ou com
-- convite pendente vive no serviço de login (fora do banco da aplicação) e ainda conta como administrador.
--
-- Porta lateral: `registrar_evento_acesso` não conhece mais os tipos de administrador (22023 se chamada direto) e
-- `authenticated` perde INSERT e DELETE em `app_user` (o UPDATE da marca já era impossível: o privilégio de UPDATE só cobre as
-- colunas setor, nome, email e cargo). Caminhos que criam ou apagam `app_user`: o convite e a criação de conta
-- (`lib/neon/usuarios.ts`), a instalação, o cancelamento de conta e a revogação de convite — todos com a conexão do dono do banco.
-- Teste: C830 a C835 de db/tests/rls_isolation_test.sql.

create function public.definir_administrador_cliente(p_alvo uuid, p_administrador boolean)
    returns table(mudou boolean, tipo text, alvo_nome text)
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
declare
  v_uid uuid := auth.uid();
  v_tenant uuid;
  v_alvo public.app_user%rowtype;
  v_tipo text;
begin
  if v_uid is null or not exists (select 1 from public.app_user u where u.id = v_uid) then
    raise exception 'sessão inválida' using errcode = '42501';
  end if;
  if p_alvo is null or p_administrador is null then
    raise exception 'alvo e marca são obrigatórios' using errcode = '22023';
  end if;
  if not public.is_tenant_admin() then
    raise exception 'só o administrador do cliente altera administradores' using errcode = '42501';
  end if;

  v_tenant := public.current_tenant_id();
  if v_tenant is null then
    raise exception 'usuário não encontrado neste cliente' using errcode = '42501';
  end if;

  -- Trava por cliente, depois a linha do alvo: duas mudanças de administrador no mesmo cliente se enfileiram.
  perform pg_advisory_xact_lock(hashtextextended('administrador:' || v_tenant::text, 0));
  -- Quem chama pode ter perdido a marca enquanto esperava a trava (outra chamada o rebaixou): confere de novo, já com o estado
  -- que a outra deixou.
  if not public.is_tenant_admin() then
    raise exception 'só o administrador do cliente altera administradores' using errcode = '42501';
  end if;
  select * into v_alvo from public.app_user u where u.id = p_alvo for update;
  if not found or v_alvo.tenant_id is distinct from v_tenant or v_alvo.cancelada_em is not null then
    raise exception 'usuário não encontrado neste cliente' using errcode = '42501';
  end if;
  if not public.is_platform_admin()
     and exists (select 1 from public.platform_admin pa where pa.id = p_alvo) then
    raise exception 'usuário não encontrado neste cliente' using errcode = '42501';
  end if;

  if v_alvo.is_tenant_admin = p_administrador then
    return query select false, null::text, v_alvo.nome::text;
    return;
  end if;

  if p_administrador then
    v_tipo := 'administrador_promovido';
  else
    v_tipo := 'administrador_rebaixado';
    if not exists (select 1 from public.app_user o
                    where o.tenant_id = v_tenant and o.is_tenant_admin and o.cancelada_em is null and o.id <> p_alvo) then
      raise exception 'o cliente ficaria sem administrador ativo' using errcode = '22023';
    end if;
  end if;

  update public.app_user u set is_tenant_admin = p_administrador where u.id = p_alvo;

  insert into public.auditoria (tenant_id, user_id, acao, entidade_tipo, entidade_id, depois)
  values (v_tenant, v_uid, 'EVENTO', 'app_user', p_alvo, jsonb_build_object('evento', v_tipo, 'alvo_nome', v_alvo.nome));

  return query select true, v_tipo, v_alvo.nome::text;
end $$;

revoke all on function public.definir_administrador_cliente(uuid, boolean) from public, anon;
grant execute on function public.definir_administrador_cliente(uuid, boolean) to authenticated;

comment on function public.definir_administrador_cliente(uuid, boolean) is
  'Marca ou desmarca alguém como administrador do cliente, num ato só: confere quem chama, trava o cliente, decide o tipo pelo estado, nunca deixa o cliente sem administrador ativo e grava o evento legível na mesma transação. Sem mudança não grava nada. Só administrador do cliente.';

-- Porta lateral: o administrador do cliente não cria nem apaga linhas de app_user pela API de dados.
revoke insert, delete on table public.app_user from authenticated;
