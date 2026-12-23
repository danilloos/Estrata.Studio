-- Fecha as funções da extensão `postgis_raster` para quem não entrou no sistema.
--
-- Por quê. A extensão `postgis_raster` (instalada pela 0215, schema `public`) cria centenas de funções, procedimentos e agregados que nascem
-- executáveis por PUBLIC. Como `anon` (quem não entrou) e `authenticated` herdam de PUBLIC, qualquer visitante poderia chamá-las pelo serviço de dados.
-- Decisão do dono: depois desta migration, `anon` e PUBLIC não executam nenhuma função da extensão `postgis_raster`; `authenticated` continua executando.
--
-- O que NÃO muda. As funções da extensão `postgis` (núcleo) ficam como estão: o mapa e o perfil da rodovia dependem delas
-- (`st_transform`, `st_asmvt`, `st_makeline`, ...). Só entra aqui o que pertence à extensão `postgis_raster`.
--
-- Como acha as funções. Pela dependência de extensão (`pg_depend` com `deptype = 'e'` sobre a extensão `postgis_raster`), nunca por padrão de nome.
-- Cobre função, procedimento e agregado (o agregado também é `pg_proc`; `grant`/`revoke ... on function` vale para ele).
--
-- Quem mantém execução, no mínimo:
--   - `authenticated`: é o papel que o aplicativo usa para o dado do cliente (as funções de superfície são `security invoker`, então quem chama precisa executar o raster).
--   - o dono das funções (no local, `supabase_admin`) e o dono do banco/superusuário: o dono executa sempre, sem concessão; funções `security definer` do aplicativo
--     pertencem ao dono do banco e, no local, ele é superusuário.
--   - `service_role` NÃO recebe: nada no aplicativo chama raster por esse papel (as operações privilegiadas usam a conexão direta do dono do banco).
--     Se um dia precisar, conceda a ele numa migration própria, com o motivo.
--   - `authenticator` só troca para `anon`/`authenticated`; não executa por conta própria.
--
-- Quem consegue fechar. Só superusuário ou membro do papel dono das funções (servidor próprio, local e CI: `postgres` é superusuário e o dono é `supabase_admin`).
-- EM BANCO HOSPEDADO CUJO FORNECEDOR É O DONO DAS FUNÇÕES DA EXTENSÃO (medido: dono `cloud_admin`, papel da migration sem ser superusuário nem membro do dono),
-- ELAS NÃO FICAM FECHADAS: a migration só emite um aviso (WARNING), não tenta nada e não para a sequência de migrations. Só o dono (o fornecedor) pode fechá-las.
-- O que protege nesse caso: o serviço de dados recusa pedido sem token, e o papel de visitante precisa de acesso ao schema `public` para chegar às funções.
-- Como conferir em qualquer banco: `select count(*) from pg_proc p join pg_depend d on d.objid = p.oid and d.classid = 'pg_proc'::regclass and d.deptype = 'e'
-- join pg_extension e on e.oid = d.refobjid and e.extname = 'postgis_raster' where has_function_privilege('anon', p.oid, 'execute')` deve dar 0.
-- Quando o papel PODE mudar privilégio, o `revoke` de objeto sem permissão só avisa e não falha; por isso a migration CONFERE no fim e para com erro claro (42501)
-- se sobrar alguma função executável por `anon` ou PUBLIC.
--
-- Atualização da extensão. `alter extension postgis_raster update` pode recriar funções com os privilégios padrão (PUBLIC volta a executar).
-- Depois de atualizar a extensão, rode este arquivo de novo: é idempotente (`psql "$URL" -v ON_ERROR_STOP=1 -f db/migrations/0217_raster_fechar_anon.sql`,
-- sem passar pelo registro do `migrate.sh`). A suíte de acesso (casos C1210 a C1214) acusa se algo ficou aberto.
--
-- Idempotente: repetir não muda nada. Sem a extensão instalada, não faz nada e avisa.

do $$
declare
  v_ext oid;
  r record;
  v_alvo text;
  v_abertas int;
  v_total int;
  v_sem_dono int;
  v_donos text;
begin
  select e.oid into v_ext from pg_extension e where e.extname = 'postgis_raster';
  if v_ext is null then
    raise notice '0217: a extensão postgis_raster não está instalada; nada a fechar';
    return;
  end if;

  -- O papel atual pode mudar privilégio? Superusuário, ou membro do dono de TODAS as funções da extensão.
  select count(*), count(*) filter (where not pg_has_role(current_user, p.proowner, 'MEMBER')),
         string_agg(distinct pg_get_userbyid(p.proowner), ', ')
    into v_total, v_sem_dono, v_donos
    from pg_depend d
    join pg_proc p on p.oid = d.objid
   where d.classid = 'pg_proc'::regclass and d.refclassid = 'pg_extension'::regclass and d.refobjid = v_ext and d.deptype = 'e';
  if v_sem_dono > 0 and not exists (select 1 from pg_roles where rolname = current_user and rolsuper) then
    raise warning '0217: NÃO foi possível fechar as % funções da extensão postgis_raster: o papel % não é superusuário nem membro do dono (%). Elas CONTINUAM executáveis por quem não entrou (anon e PUBLIC). Só o dono pode fechá-las: peça a ele para rodar este arquivo.',
      v_total, current_user, v_donos;
    return;
  end if;

  for r in
    select p.oid, p.prokind, p.oid::regprocedure::text as assinatura
      from pg_depend d
      join pg_proc p on p.oid = d.objid
     where d.classid = 'pg_proc'::regclass
       and d.refclassid = 'pg_extension'::regclass
       and d.refobjid = v_ext
       and d.deptype = 'e'
     order by p.oid
  loop
    v_alvo := case when r.prokind = 'p' then 'procedure ' else 'function ' end || r.assinatura;
    execute format('revoke execute on %s from public, anon', v_alvo);
    execute format('grant execute on %s to authenticated', v_alvo);
  end loop;

  -- Conferência: revoke feito por quem não é dono nem superusuário não falha, só avisa. Aqui a falha é explícita.
  select count(*) into v_abertas
    from pg_depend d
    join pg_proc p on p.oid = d.objid
   where d.classid = 'pg_proc'::regclass
     and d.refclassid = 'pg_extension'::regclass
     and d.refobjid = v_ext
     and d.deptype = 'e'
     and (has_function_privilege('anon', p.oid, 'execute')
          or p.proacl is null
          or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'));
  if v_abertas > 0 then
    raise exception '0217: % função(ões) da extensão postgis_raster continuam executáveis por anon ou PUBLIC. Mesmo com permissão para mudar privilégio, o papel % não conseguiu revogar. Rode esta migration com o dono da extensão ou com um superusuário.',
      v_abertas, current_user
      using errcode = '42501';
  end if;
end $$;
