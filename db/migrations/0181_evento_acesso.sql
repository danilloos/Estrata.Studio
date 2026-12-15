-- 0181_evento_acesso: registro, na trilha `auditoria`, de um EVENTO de acesso que não é mudança de linha.
--
-- Primeiro uso: o administrador do cliente gera um link para outra pessoa criar uma nova senha (`link_senha_gerado`).
-- O token vive no esquema do serviço de login, que não tem gatilho de auditoria; sem este registro o poder ficaria
-- sem rastro. Quem chama é conferido AQUI, no banco: a função é, ao mesmo tempo, a autorização e o registro.
--
-- Por que uma função e não um INSERT do aplicativo: a trilha não aceita escrita de `authenticated` (só leitura, 0001
-- e 0179). Uma função `security definer` que gravasse o que lhe passam serviria para FORJAR trilha. Esta:
--   * não recebe autor nem cliente: o autor é `auth.uid()` e o cliente é o do ALVO (nunca nulo; é o defeito de
--     `projeto_membership`, que sai da trilha sem a marca do cliente e o administrador do cliente não o vê);
--   * só aceita tipos de evento de uma lista FIXA (`v_eventos`); outro texto é recusado (22023). Para um evento novo,
--     acrescente o tipo à lista, o rótulo em `app/lib/admin/schema.ts` (EVENTO_ACESSO_LABEL) e um caso na suíte de acesso;
--   * só deixa passar o administrador do cliente (`is_tenant_admin()`) cujo cliente efetivo (`current_tenant_id()`,
--     que já resolve o cliente assumido do administrador da plataforma) é o do alvo;
--   * recusa alvo inexistente, de outro cliente, com conta cancelada e, regra de escalada, o administrador da
--     PLATAFORMA quando quem chama não é da plataforma. Todas as recusas usam 42501, para não revelar se o alvo existe;
--   * grava só `evento`, `alvo_nome` e `justificativa` em `depois` (nada de token, link ou e-mail).
-- A tela /admin/auditoria lê `acao = 'EVENTO'` como evento (rótulo + justificativa), sem diff antes/depois.
-- O administrador do cliente e o da plataforma leem a linha; os demais papéis não (política da 0179: entidade_tipo
-- `app_user` não está na lista dos que os demais leem).
-- Devolve nome e e-mail do alvo, para a action seguir sem nova consulta.
-- Paridade com o texto: app/lib/__tests__/evento_acesso_sql.test.ts.

create or replace function public.registrar_evento_acesso(p_alvo uuid, p_evento text, p_justificativa text default null)
    returns table(alvo_nome text, alvo_email text)
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
declare
  v_eventos constant text[] := array['link_senha_gerado'];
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

revoke all on function public.registrar_evento_acesso(uuid, text, text) from public, anon;
grant execute on function public.registrar_evento_acesso(uuid, text, text) to authenticated;

comment on function public.registrar_evento_acesso(uuid, text, text) is
  'Registra na trilha auditoria um evento de acesso (lista fixa de tipos) sobre um usuário do cliente efetivo de quem chama. Autor = auth.uid(); só administrador do cliente; recusa alvo de outro cliente, cancelado ou administrador da plataforma (quando quem chama não é da plataforma).';
