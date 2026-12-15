-- 0186_evento_acesso_bloqueio_convite: três tipos novos de evento de acesso na trilha `auditoria`.
--
-- Bloquear um usuário, liberar o acesso dele e revogar um convite pendente não deixavam registro em
-- /admin/auditoria. Passam a usar `registrar_evento_acesso` (0181), chamada pela action ANTES do efeito:
--   usuario_bloqueado     — o administrador do cliente bloqueou o acesso do usuário;
--   usuario_desbloqueado  — o administrador do cliente liberou o acesso;
--   convite_revogado      — o administrador do cliente revogou o convite pendente (a conta nunca ativada é removida
--                           depois; a linha da trilha guarda o nome do alvo e a justificativa digitada, se houver).
-- Nada muda na função além da lista fixa de tipos (`v_eventos`): mesmas conferências (administrador do cliente do
-- alvo, alvo do mesmo cliente, conta não cancelada, escalada para administrador da plataforma), mesmo conteúdo
-- gravado (só `evento`, `alvo_nome`, `justificativa`; nunca e-mail nem token).
-- Rótulos: EVENTO_ACESSO_LABEL em app/lib/admin/schema.ts. Paridade: app/lib/__tests__/evento_acesso_sql.test.ts.
-- Teste: C762 a C765 de db/tests/rls_isolation_test.sql.

create or replace function public.registrar_evento_acesso(p_alvo uuid, p_evento text, p_justificativa text default null)
    returns table(alvo_nome text, alvo_email text)
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
declare
  v_eventos constant text[] := array['link_senha_gerado', 'usuario_bloqueado', 'usuario_desbloqueado', 'convite_revogado'];
  v_uid uuid := auth.uid();
  v_just text := nullif(btrim(coalesce(p_justificativa, '')), '');
  v_tenant uuid;
  v_alvo public.app_user%rowtype;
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

  insert into public.auditoria (tenant_id, user_id, acao, entidade_tipo, entidade_id, depois)
  values (v_tenant, v_uid, 'EVENTO', 'app_user', p_alvo,
          jsonb_build_object('evento', p_evento, 'alvo_nome', v_alvo.nome, 'justificativa', v_just));

  return query select v_alvo.nome::text, v_alvo.email::text;
end $$;
