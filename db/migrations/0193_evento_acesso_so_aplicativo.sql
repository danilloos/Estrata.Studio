-- 0193_evento_acesso_so_aplicativo: os quatro registros antigos da trilha (link de senha, bloquear, liberar, revogar convite)
-- passam a ser gravados SÓ pelo aplicativo. Ninguém os forja mais pela API de dados.
--
-- Por quê: `registrar_evento_acesso` (0181/0186) era executável por `authenticated`. Um administrador do cliente podia chamá-la
-- direto e gravar "bloqueei Fulano" sem ter bloqueado ninguém, repetidas vezes. O efeito desses quatro atos mora no serviço de
-- login (token, bloqueio, apagar conta), fora do banco da aplicação; por isso NÃO dá para fazer ato único como nas 0190/0191.
-- Desenho: só o aplicativo grava. A action confere a sessão (`autorizar` + `podeAdministrar`, em `lib/auth.ts`), chama esta
-- função pela conexão do dono do banco e passa o autor e o cliente que SAÍRAM DA SESSÃO; nunca valor vindo do navegador.
--
-- `registrar_evento_acesso_app(p_autor, p_cliente, p_alvo, p_evento, p_justificativa)`:
--   * nenhum papel de fora a executa (revoke de public, anon e authenticated); só o dono do banco, isto é, o aplicativo;
--   * por dentro ainda confere (defesa em profundidade, caso a action erre): o autor existe, não está cancelado e é
--     administrador do cliente pedido (marca no próprio cliente, ou administrador da plataforma no seu cliente ou num cliente
--     assumido com assunção aberta, mesma regra de `current_tenant_id()`); o alvo é do cliente, não cancelado; administrador
--     da plataforma como alvo só por quem é da plataforma. Recusas: 42501; tipo fora da lista: 22023; justificativa > 500: 22001;
--   * tipos: os quatro de antes (gravados ANTES do efeito) e quatro de "não concluído" (`link_senha_nao_gerado`,
--     `bloqueio_nao_concluido`, `liberacao_nao_concluida`, `convite_nao_revogado`), gravados pela action quando o efeito falha
--     DEPOIS do registro. Assim a trilha deixa de dizer só "pedido"; mostra também "o pedido não foi cumprido";
--   * grava só `evento`, `alvo_nome` e `justificativa` (nunca e-mail nem token); devolve nome e e-mail do alvo.
-- A função antiga (3 argumentos, com `auth.uid()`) é APAGADA. Os cinco tipos atômicos continuam fora desta função (22023).
-- Rótulos: EVENTO_ACESSO_LABEL em app/lib/admin/schema.ts. Paridade: app/lib/__tests__/evento_acesso_sql.test.ts.
-- Teste: C725 a C734, C762 a C765 (reescritos para a função nova) e C850 a C852 de db/tests/rls_isolation_test.sql.

drop function if exists public.registrar_evento_acesso(uuid, text, text);

create function public.registrar_evento_acesso_app(p_autor uuid, p_cliente uuid, p_alvo uuid, p_evento text, p_justificativa text default null)
    returns table(alvo_nome text, alvo_email text)
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
declare
  v_eventos constant text[] := array['link_senha_gerado', 'usuario_bloqueado', 'usuario_desbloqueado', 'convite_revogado',
                                      'link_senha_nao_gerado', 'bloqueio_nao_concluido', 'liberacao_nao_concluida', 'convite_nao_revogado'];
  v_just text := nullif(btrim(coalesce(p_justificativa, '')), '');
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

  insert into public.auditoria (tenant_id, user_id, acao, entidade_tipo, entidade_id, depois)
  values (p_cliente, p_autor, 'EVENTO', 'app_user', p_alvo,
          jsonb_build_object('evento', p_evento, 'alvo_nome', v_alvo.nome, 'justificativa', v_just));

  return query select v_alvo.nome::text, v_alvo.email::text;
end $$;

revoke all on function public.registrar_evento_acesso_app(uuid, uuid, uuid, text, text) from public, anon, authenticated;

comment on function public.registrar_evento_acesso_app(uuid, uuid, uuid, text, text) is
  'Grava na trilha auditoria um evento de acesso sobre um usuário do cliente. SÓ o aplicativo (dono do banco) executa: autor e cliente vêm da sessão conferida pela action; por dentro a função ainda confere autor administrador do cliente, alvo do cliente e escalada para a plataforma.';
