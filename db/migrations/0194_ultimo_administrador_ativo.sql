-- 0194_ultimo_administrador_ativo: "administrador ativo" passa a querer dizer "administrador que CONSEGUE ENTRAR".
--
-- Antes (0191) bastava a conta não estar cancelada. Conta bloqueada, ou com convite ainda não aceito, contava como
-- administrador, e o cliente podia ficar só com administradores que não entram. Agora, ao rebaixar, o banco confere se sobra
-- ao menos UM outro administrador que entra: marca ligada, conta não cancelada, conta de login existente, NÃO bloqueada e
-- com acesso real (senha definida ou alguma sessão já aberta; sem nenhum dos dois é convite pendente).
--
-- Desenho escolhido (i): o banco lê o esquema `neon_auth` ele mesmo, dentro de `definir_administrador_cliente`, sob a trava do
-- cliente. Motivos: (1) o serviço de login guarda os dados NO MESMO Postgres, no esquema `neon_auth`, tanto no Neon gerenciado
-- quanto no servidor próprio (`auth/migracoes/0001_neon_auth.sql`); (2) o dono do banco, que roda esta função, já lê essas
-- tabelas (`estadosDeAuth`, `outroAdminAtivo`); (3) a função NÃO recebe lista de fora: quem a chamar direto pela API de dados
-- não consegue passar ids "aptos" falsos, então a trava vale também para a chamada direta e nunca fica mais frouxa que a do
-- aplicativo. A alternativa (ii) (a action consulta o serviço e passa a lista) deixaria exatamente esse furo.
--
-- Serviço de login indisponível: se o esquema, uma tabela ou uma coluna não puder ser lida, rebaixar é RECUSADO com 55000
-- ("não foi possível conferir o serviço de login"), e nada muda. Promover e "sem mudança" não consultam o login.
-- Custo assumido: a regra "pode entrar" fica escrita duas vezes (aqui e em `estadosDeAuth`, app/lib/neon/usuarios.ts); se o
-- serviço de login mudar o esquema, rebaixar passa a ser recusado (55000) em vez de burlar a trava. A trava contra corrida
-- (dois rebaixamentos juntos) é a de sempre, por cliente; a action de bloquear toma a MESMA trava, então "bloquear o outro
-- administrador" e "rebaixar" também se enfileiram.
-- Teste: C853 a C855 de db/tests/rls_isolation_test.sql (com um substituto mínimo de `neon_auth`).

create function public.administrador_pode_entrar(p_id uuid) returns boolean
    language plpgsql stable security definer
    set search_path to 'public'
    as $$
begin
  return exists (
    select 1 from neon_auth."user" u
     where u.id = p_id and coalesce(u.banned, false) = false
       and (exists (select 1 from neon_auth.account a where a."userId" = u.id and a.password is not null)
            or exists (select 1 from neon_auth.session s where s."userId" = u.id)));
end $$;

revoke all on function public.administrador_pode_entrar(uuid) from public, anon, authenticated;

comment on function public.administrador_pode_entrar(uuid) is
  'Interno de definir_administrador_cliente: a conta de login existe, não está bloqueada e já tem acesso (senha ou sessão). Lê o esquema neon_auth. Ninguém de fora a executa.';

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
  v_resta boolean;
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
    -- Sobra ao menos OUTRO administrador que consegue entrar? Lê o serviço de login (neon_auth) sob a trava do cliente.
    -- Qualquer falha ao ler o login (esquema ausente, tabela ou coluna mudou, sem permissão) recusa o rebaixamento.
    if to_regclass('neon_auth."user"') is null or to_regclass('neon_auth.account') is null or to_regclass('neon_auth.session') is null then
      raise exception 'não foi possível conferir o serviço de login' using errcode = '55000';
    end if;
    begin
      select exists (select 1 from public.app_user o
                      where o.tenant_id = v_tenant and o.is_tenant_admin and o.cancelada_em is null and o.id <> p_alvo
                        and public.administrador_pode_entrar(o.id)) into v_resta;
    exception when undefined_table or undefined_column or insufficient_privilege then
      raise exception 'não foi possível conferir o serviço de login' using errcode = '55000';
    end;
    if not v_resta then
      raise exception 'o cliente ficaria sem administrador ativo' using errcode = '22023';
    end if;
  end if;

  update public.app_user u set is_tenant_admin = p_administrador where u.id = p_alvo;

  insert into public.auditoria (tenant_id, user_id, acao, entidade_tipo, entidade_id, depois)
  values (v_tenant, v_uid, 'EVENTO', 'app_user', p_alvo, jsonb_build_object('evento', v_tipo, 'alvo_nome', v_alvo.nome));

  return query select true, v_tipo, v_alvo.nome::text;
end $$;

comment on function public.definir_administrador_cliente(uuid, boolean) is
  'Marca ou desmarca alguém como administrador do cliente, num ato só: confere quem chama, trava o cliente, decide o tipo pelo estado, nunca deixa o cliente sem administrador que consiga entrar (lê o serviço de login; sem ele, recusa) e grava o evento legível na mesma transação. Sem mudança não grava nada. Só administrador do cliente.';
