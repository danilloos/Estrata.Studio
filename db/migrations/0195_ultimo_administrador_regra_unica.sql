-- 0195_ultimo_administrador_regra_unica: UMA regra, no banco, para os três atos que tiram um administrador do cliente:
-- rebaixar, bloquear e cancelar a conta. "Resta outro administrador que CONSEGUE ENTRAR?" (0194) passa a morar em duas funções
-- internas; `definir_administrador_cliente` (rebaixar), `definirBloqueio` (bloquear) e `cancelarIdentidade` (cancelar a conta)
-- só as chamam.
--
-- Antes: rebaixar lia o login dentro da função do banco; bloquear repetia a consulta e a trava no aplicativo; cancelar tinha
-- OUTRA regra (ainda contava convite pendente como administrador ativo). Três textos da mesma regra, a divergir.
--
-- Onde mora a trava: no banco, dentro de `exigir_outro_administrador_que_entra(alvo)`, que o ato chama DENTRO da transação que
-- muda o estado (a trava por cliente, `administrador:<cliente>`, é a mesma da 0191/0194 e dura até o fim dessa transação). Quem
-- chegar depois espera, e ao acordar vê o que o primeiro deixou (READ COMMITTED: cada comando seguinte lê o estado novo).
-- Conferir só na action deixaria dois cancelamentos simultâneos passarem; por isso a conferência fica no banco e na mesma
-- transação do efeito. A função NÃO recebe lista de fora e ninguém de fora a executa: só o dono do banco (bloquear e cancelar,
-- pela conexão do aplicativo) e `definir_administrador_cliente` (função do dono).
--
-- Regra (sem mudar o que já era testado):
--   - trava o cliente do alvo; alvo que não existe ou NÃO é administrador: passa, SEM ler o login (cancelar a conta de quem
--     não é administrador não depende do serviço de login);
--   - alvo administrador: precisa sobrar OUTRO administrador (marca ligada, conta não cancelada) que entre (não bloqueado, com
--     senha ou sessão, 0194); senão 22023 "o cliente ficaria sem administrador ativo";
--   - dados do login ilegíveis (esquema, tabela ou coluna ausente, sem permissão): 55000 e nada muda. Vale só para alvo
--     administrador.
-- Teste: C860 a C863 de db/tests/rls_isolation_test.sql; a corrida em db/tests/vinculo_concorrencia_test.sh (cenários 5 e 6).

create function public.resta_administrador_que_entra(p_tenant uuid, p_excluir uuid) returns boolean
    language plpgsql stable security definer
    set search_path to 'public'
    as $$
declare
  v_resta boolean;
begin
  if to_regclass('neon_auth."user"') is null or to_regclass('neon_auth.account') is null or to_regclass('neon_auth.session') is null then
    raise exception 'não foi possível conferir o serviço de login' using errcode = '55000';
  end if;
  begin
    select exists (select 1 from public.app_user o
                    where o.tenant_id = p_tenant and o.is_tenant_admin and o.cancelada_em is null and o.id <> p_excluir
                      and public.administrador_pode_entrar(o.id)) into v_resta;
  exception when undefined_table or undefined_column or insufficient_privilege then
    raise exception 'não foi possível conferir o serviço de login' using errcode = '55000';
  end;
  return v_resta;
end $$;

revoke all on function public.resta_administrador_que_entra(uuid, uuid) from public, anon, authenticated;

comment on function public.resta_administrador_que_entra(uuid, uuid) is
  'Interno: sobra, no cliente, algum administrador (fora p_excluir) que consegue entrar? Lê o esquema neon_auth; se não puder ler, 55000. Ninguém de fora a executa.';

create function public.exigir_outro_administrador_que_entra(p_alvo uuid) returns void
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
declare
  v_tenant uuid;
  v_admin boolean;
begin
  select u.tenant_id into v_tenant from public.app_user u where u.id = p_alvo;
  if v_tenant is null then
    return;
  end if;
  -- Mesma trava por cliente de `definir_administrador_cliente`: rebaixar, bloquear e cancelar a conta se enfileiram.
  perform pg_advisory_xact_lock(hashtextextended('administrador:' || v_tenant::text, 0));
  -- A marca é lida DEPOIS da trava: quem esperava vê o que o ato anterior deixou.
  select u.is_tenant_admin and u.cancelada_em is null into v_admin from public.app_user u where u.id = p_alvo;
  if not coalesce(v_admin, false) then
    return;
  end if;
  if not public.resta_administrador_que_entra(v_tenant, p_alvo) then
    raise exception 'o cliente ficaria sem administrador ativo' using errcode = '22023';
  end if;
end $$;

revoke all on function public.exigir_outro_administrador_que_entra(uuid) from public, anon, authenticated;

comment on function public.exigir_outro_administrador_que_entra(uuid) is
  'Interno: chamada DENTRO da transação do ato (rebaixar, bloquear, cancelar a conta). Trava o cliente; se o alvo é administrador e não sobra outro que entre, 22023; sem ler o login, 55000 (só para alvo administrador). Ninguém de fora a executa.';

-- Rebaixar passa a chamar a regra compartilhada (mesma assinatura, mesmos erros e mesma trava por cliente).
create or replace function public.definir_administrador_cliente(p_alvo uuid, p_administrador boolean)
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
    -- Regra única (0195): sobra outro administrador que consegue entrar? Recusa 22023; sem ler o login, 55000.
    perform public.exigir_outro_administrador_que_entra(p_alvo);
  end if;

  update public.app_user u set is_tenant_admin = p_administrador where u.id = p_alvo;

  insert into public.auditoria (tenant_id, user_id, acao, entidade_tipo, entidade_id, depois)
  values (v_tenant, v_uid, 'EVENTO', 'app_user', p_alvo, jsonb_build_object('evento', v_tipo, 'alvo_nome', v_alvo.nome));

  return query select true, v_tipo, v_alvo.nome::text;
end $$;

comment on function public.definir_administrador_cliente(uuid, boolean) is
  'Marca ou desmarca alguém como administrador do cliente, num ato só: confere quem chama, trava o cliente, decide o tipo pelo estado, nunca deixa o cliente sem administrador que consiga entrar (regra única exigir_outro_administrador_que_entra; sem ler o login, recusa) e grava o evento legível na mesma transação. Sem mudança não grava nada. Só administrador do cliente.';
