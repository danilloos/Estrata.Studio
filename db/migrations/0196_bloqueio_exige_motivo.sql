-- 0196_bloqueio_exige_motivo: bloquear um usuário exige o motivo também DENTRO do banco (DECISÃO-222, 2026-12-16).
--
-- A tela e a action (`definirBloqueioUsuarioAction`) já recusam bloqueio sem motivo (texto, até 500 caracteres). Esta migration
-- repete a regra em `registrar_evento_acesso_app` (defesa em profundidade): se uma action futura errar, o banco recusa o evento
-- `usuario_bloqueado` sem justificativa com 22023. A função é a ÚNICA porta da trilha de acesso, por isso a regra mora aqui.
--
-- O que muda: só uma conferência nova. A ordem das recusas se mantém: sessão (42501), tipo (22023), tamanho (22001), autor e
-- cliente (42501), alvo (42501) e, por último, o motivo do bloqueio (22023). Quem não pode registrar continua vendo 42501.
-- Ajuste junto: a justificativa passa a ser aparada também de tab e quebra de linha (antes só espaços), para "só espaços e
-- quebras" valer como vazio, igual ao `trim` da action; justificativa com texto de verdade sai igual a antes.
-- O que NÃO muda: liberar (`usuario_desbloqueado`), link de senha, revogar convite e os quatro eventos "não concluído"
-- (inclusive `bloqueio_nao_concluido`) seguem sem motivo obrigatório. Assinatura, lista de tipos, grants e `security definer`
-- iguais aos da 0193 (create or replace mantém os grants; o revoke é repetido por clareza).
-- Teste: C864 de db/tests/rls_isolation_test.sql; paridade em app/lib/__tests__/evento_acesso_sql.test.ts.

create or replace function public.registrar_evento_acesso_app(p_autor uuid, p_cliente uuid, p_alvo uuid, p_evento text, p_justificativa text default null)
    returns table(alvo_nome text, alvo_email text)
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
declare
  v_eventos constant text[] := array['link_senha_gerado', 'usuario_bloqueado', 'usuario_desbloqueado', 'convite_revogado',
                                      'link_senha_nao_gerado', 'bloqueio_nao_concluido', 'liberacao_nao_concluida', 'convite_nao_revogado'];
  v_just text := nullif(btrim(coalesce(p_justificativa, ''), E' \t\r\n'), '');
  v_autor public.app_user%rowtype;
  v_plataforma boolean;
  v_alvo public.app_user%rowtype;
begin
  select * into v_autor from public.app_user u where u.id = p_autor;
  if p_autor is null or not found or v_autor.cancelada_em is not null then
    raise exception 'sessão inválida' using errcode = '42501';
  end if;
  if p_evento is null or not (p_evento = any (v_eventos)) then
    raise exception 'tipo de evento inválido' using errcode = '22023';
  end if;
  if char_length(v_just) > 500 then
    raise exception 'justificativa passa de 500 caracteres' using errcode = '22001';
  end if;

  v_plataforma := exists (select 1 from public.platform_admin pa where pa.id = p_autor);
  if p_cliente is null
     or not ( (v_autor.tenant_id = p_cliente and (v_autor.is_tenant_admin or v_plataforma))
              or (v_plataforma and exists (select 1 from public.platform_assuncao a join public.tenant t on t.id = a.tenant_id
                                            where a.master_id = p_autor and a.tenant_id = p_cliente and a.fim is null
                                              and t.status = 'ativo' and a.ultimo_acesso > now() - interval '70 minutes')) ) then
    raise exception 'só o administrador do cliente registra este evento' using errcode = '42501';
  end if;

  select * into v_alvo from public.app_user u where u.id = p_alvo;
  if not found or v_alvo.tenant_id is distinct from p_cliente or v_alvo.cancelada_em is not null then
    raise exception 'usuário não encontrado neste cliente' using errcode = '42501';
  end if;
  if not v_plataforma and exists (select 1 from public.platform_admin pa where pa.id = p_alvo) then
    raise exception 'usuário não encontrado neste cliente' using errcode = '42501';
  end if;

  if p_evento = 'usuario_bloqueado' and v_just is null then
    raise exception 'bloquear exige o motivo' using errcode = '22023';
  end if;

  insert into public.auditoria (tenant_id, user_id, acao, entidade_tipo, entidade_id, depois)
  values (p_cliente, p_autor, 'EVENTO', 'app_user', p_alvo,
          jsonb_build_object('evento', p_evento, 'alvo_nome', v_alvo.nome, 'justificativa', v_just));

  return query select v_alvo.nome::text, v_alvo.email::text;
end $$;

revoke all on function public.registrar_evento_acesso_app(uuid, uuid, uuid, text, text) from public, anon, authenticated;
