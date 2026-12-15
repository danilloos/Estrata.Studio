-- 0190_evento_acesso_vinculo_projeto: três eventos de acesso novos, com o AUTOR: incluir alguém num projeto, mudar o
-- papel dele no projeto e retirá-lo do projeto.
--
-- Por quê: o vínculo usuário × projeto (`projeto_membership`) é gravado pela conexão do dono do banco (a action usa
-- `createAdminClient`), então o gatilho de auditoria (0185) sai com autor nulo ("sistema"). A linha automática continua
-- existindo ao lado, intocada; o evento abaixo diz QUEM fez, em qual projeto e com qual papel (antes e depois).
--
-- Menor extensão segura de `registrar_evento_acesso` (0181/0186): três parâmetros novos, TIPADOS e opcionais, em vez de
-- texto livre ou jsonb aberto:
--   p_projeto uuid, p_papel text, p_papel_antes text
-- Nada de texto do chamador vai para a trilha, a não ser a justificativa de sempre (até 500 caracteres):
--   * o NOME do projeto e o do alvo vêm do banco, nunca do chamador;
--   * o projeto tem de ser do cliente efetivo de quem chama (senão 42501, como o alvo de outro cliente);
--   * `p_papel` e `p_papel_antes` têm de ser valores do enum `user_role` (senão 22023);
--   * o banco CONFERE o vínculo atual (o evento é gravado ANTES do efeito): "incluido" exige que o vínculo ainda não
--     exista; "papel_alterado" e "removido" exigem que exista com o papel anterior informado (senão 22023). Assim o
--     evento não serve para forjar uma história que o estado do banco não sustenta;
--   * cada tipo aceita só os parâmetros dele; os tipos antigos não aceitam nenhum (22023 se vierem).
-- Eventos novos (lista fixa `v_eventos`):
--   vinculo_projeto_incluido        — p_projeto + p_papel
--   vinculo_projeto_papel_alterado  — p_projeto + p_papel_antes + p_papel (diferentes)
--   vinculo_projeto_removido        — p_projeto + p_papel_antes
-- Quem pode chamar: o mesmo de antes, `is_tenant_admin()` (administrador do cliente; o da plataforma enquanto assume o
-- cliente) — é exatamente quem hoje administra vínculos (`podeAdministrar` nas actions de usuário). Gestor, fiscal e demais
-- papéis recebem 42501.
-- Conteúdo gravado em `depois`: as três chaves de sempre (evento, alvo_nome, justificativa) e, nos tipos de vínculo,
-- projeto_id, projeto_nome e papel / papel_antes quando existirem. Nunca e-mail nem token.
--
-- A assinatura muda (3 → 6 argumentos): a antiga é removida (função, não dado) para não haver duas funções de mesmo nome
-- (a chamada por nome da Data API ficaria ambígua). Chamadas antigas de 3 argumentos continuam valendo (os três novos
-- têm padrão nulo). Privilégios refeitos: só `authenticated`.
-- Rótulos: EVENTO_ACESSO_LABEL em app/lib/admin/schema.ts. Paridade: app/lib/__tests__/evento_acesso_sql.test.ts.
-- Teste: C820 a C826 de db/tests/rls_isolation_test.sql.

drop function if exists public.registrar_evento_acesso(uuid, text, text);

create or replace function public.registrar_evento_acesso(
    p_alvo uuid,
    p_evento text,
    p_justificativa text default null,
    p_projeto uuid default null,
    p_papel text default null,
    p_papel_antes text default null)
    returns table(alvo_nome text, alvo_email text)
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
declare
  v_eventos constant text[] := array['link_senha_gerado', 'usuario_bloqueado', 'usuario_desbloqueado', 'convite_revogado',
                                     'vinculo_projeto_incluido', 'vinculo_projeto_papel_alterado', 'vinculo_projeto_removido'];
  v_papeis constant text[] := enum_range(null::public.user_role)::text[];
  v_uid uuid := auth.uid();
  v_just text := nullif(btrim(coalesce(p_justificativa, '')), '');
  v_tenant uuid;
  v_alvo public.app_user%rowtype;
  v_projeto_nome text;
  v_atual text;
  v_extra jsonb := '{}'::jsonb;
begin
  if v_uid is null or not exists (select 1 from public.app_user u where u.id = v_uid) then
    raise exception 'sessão inválida' using errcode = '42501';
  end if;
  if p_evento is null or not (p_evento = any (v_eventos)) then
    raise exception 'tipo de evento inválido' using errcode = '22023';
  end if;
  if char_length(v_just) > 500 then
    raise exception 'justificativa passa de 500 caracteres' using errcode = '22001';
  end if;

  -- Parâmetros de vínculo: cada tipo aceita só os seus.
  if p_evento = 'vinculo_projeto_incluido' then
    if p_projeto is null or p_papel is null or p_papel_antes is not null then
      raise exception 'parâmetros de vínculo inválidos' using errcode = '22023';
    end if;
  elsif p_evento = 'vinculo_projeto_papel_alterado' then
    if p_projeto is null or p_papel is null or p_papel_antes is null or p_papel = p_papel_antes then
      raise exception 'parâmetros de vínculo inválidos' using errcode = '22023';
    end if;
  elsif p_evento = 'vinculo_projeto_removido' then
    if p_projeto is null or p_papel_antes is null or p_papel is not null then
      raise exception 'parâmetros de vínculo inválidos' using errcode = '22023';
    end if;
  elsif p_projeto is not null or p_papel is not null or p_papel_antes is not null then
    raise exception 'este tipo de evento não aceita dados de vínculo' using errcode = '22023';
  end if;
  if p_papel is not null and not (p_papel = any (v_papeis)) then
    raise exception 'papel inválido' using errcode = '22023';
  end if;
  if p_papel_antes is not null and not (p_papel_antes = any (v_papeis)) then
    raise exception 'papel inválido' using errcode = '22023';
  end if;

  if not public.is_tenant_admin() then
    raise exception 'só o administrador do cliente registra este evento' using errcode = '42501';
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

  if p_projeto is not null then
    select p.nome into v_projeto_nome from public.projeto p where p.id = p_projeto and p.tenant_id = v_tenant;
    if not found then
      raise exception 'projeto não encontrado neste cliente' using errcode = '42501';
    end if;
    select pm.role::text into v_atual from public.projeto_membership pm where pm.user_id = p_alvo and pm.projeto_id = p_projeto;
    if p_evento = 'vinculo_projeto_incluido' and v_atual is not null then
      raise exception 'o usuário já está neste projeto' using errcode = '22023';
    elsif p_evento <> 'vinculo_projeto_incluido' and v_atual is distinct from p_papel_antes then
      raise exception 'o vínculo atual não confere com o papel anterior informado' using errcode = '22023';
    end if;
    v_extra := jsonb_build_object('projeto_id', p_projeto, 'projeto_nome', v_projeto_nome)
            || case when p_papel is not null then jsonb_build_object('papel', p_papel) else '{}'::jsonb end
            || case when p_papel_antes is not null then jsonb_build_object('papel_antes', p_papel_antes) else '{}'::jsonb end;
  end if;

  insert into public.auditoria (tenant_id, user_id, acao, entidade_tipo, entidade_id, depois)
  values (v_tenant, v_uid, 'EVENTO', 'app_user', p_alvo,
          jsonb_build_object('evento', p_evento, 'alvo_nome', v_alvo.nome, 'justificativa', v_just) || v_extra);

  return query select v_alvo.nome::text, v_alvo.email::text;
end $$;

revoke all on function public.registrar_evento_acesso(uuid, text, text, uuid, text, text) from public, anon;
grant execute on function public.registrar_evento_acesso(uuid, text, text, uuid, text, text) to authenticated;

comment on function public.registrar_evento_acesso(uuid, text, text, uuid, text, text) is
  'Registra na trilha auditoria um evento de acesso (lista fixa de tipos) sobre um usuário do cliente efetivo de quem chama. Autor = auth.uid(); só administrador do cliente. Eventos de vínculo (projeto, papel, papel anterior) são conferidos contra o estado atual de projeto_membership.';
