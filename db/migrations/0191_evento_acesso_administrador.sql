-- 0191_evento_acesso_administrador: dois eventos de acesso novos, com o AUTOR: tornar alguém administrador do cliente e
-- retirar dele o papel de administrador do cliente.
--
-- Por quê: marcar ou desmarcar "administrador do cliente" (`app_user.is_tenant_admin`) é feito pela action com a conexão do
-- dono do banco; o gatilho de auditoria sai com autor nulo ("sistema"). Quem promoveu ou rebaixou não ficava registrado.
-- A linha automática do gatilho continua existindo ao lado, intocada.
--
-- Mesma função `registrar_evento_acesso` e MESMA assinatura de 6 parâmetros da 0190 (create or replace; grants e comentário
-- ficam). Nenhum parâmetro novo: alvo, tipo e justificativa bastam; os dois tipos novos não aceitam dados de vínculo
-- (22023, pela regra que já existia para os tipos sem vínculo).
-- Tipos novos da lista fixa:
--   administrador_promovido  — exige que o alvo AINDA NÃO seja administrador do cliente (22023 senão);
--   administrador_rebaixado  — exige que o alvo SEJA administrador (22023 senão) E que reste ao menos outro administrador
--                              ATIVO no cliente, isto é, `is_tenant_admin` e conta não cancelada (22023 senão). Assim o
--                              evento nunca conta o rebaixamento que deixaria o cliente sem administrador ativo.
--                              Rebaixar a si mesmo é permitido quando resta outro (a tela já esconde o caso; a action não).
-- Limite conhecido: "ativo" aqui é conta não cancelada. Conta bloqueada ou com convite pendente vive no serviço de login
-- (fora do banco da aplicação) e ainda conta como administrador; fechar isso é decisão de produto (ver AUTOR.vinculo.md).
-- O evento é gravado ANTES do efeito (a action só muda a marca depois de registrar).
-- Mesmas recusas de sempre: só administrador do cliente (is_tenant_admin, 42501), alvo do mesmo cliente e não cancelado
-- (42501), administrador da PLATAFORMA como alvo recusado quando quem chama não é da plataforma (42501).
-- Conteúdo gravado: evento, alvo_nome, justificativa. Nunca e-mail nem token.
-- Rótulos: EVENTO_ACESSO_LABEL em app/lib/admin/schema.ts. Paridade: app/lib/__tests__/evento_acesso_sql.test.ts.
-- Teste: C830 a C835 de db/tests/rls_isolation_test.sql.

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
                                     'vinculo_projeto_incluido', 'vinculo_projeto_papel_alterado', 'vinculo_projeto_removido',
                                     'administrador_promovido', 'administrador_rebaixado'];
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

  -- Administrador do cliente: o evento só conta o que o estado atual sustenta.
  if p_evento = 'administrador_promovido' and v_alvo.is_tenant_admin then
    raise exception 'o usuário já é administrador do cliente' using errcode = '22023';
  elsif p_evento = 'administrador_rebaixado' then
    if not v_alvo.is_tenant_admin then
      raise exception 'o usuário não é administrador do cliente' using errcode = '22023';
    end if;
    if not exists (select 1 from public.app_user o
                    where o.tenant_id = v_tenant and o.is_tenant_admin and o.cancelada_em is null and o.id <> p_alvo) then
      raise exception 'o cliente ficaria sem administrador ativo' using errcode = '22023';
    end if;
  end if;

  insert into public.auditoria (tenant_id, user_id, acao, entidade_tipo, entidade_id, depois)
  values (v_tenant, v_uid, 'EVENTO', 'app_user', p_alvo,
          jsonb_build_object('evento', p_evento, 'alvo_nome', v_alvo.nome, 'justificativa', v_just) || v_extra);

  return query select v_alvo.nome::text, v_alvo.email::text;
end $$;
