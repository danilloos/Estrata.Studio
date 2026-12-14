-- 0176_ver_relatorios: "Ver relatórios" da matriz de permissões vale no banco.
-- Fichas de ensaio, indicadores de qualidade e o quadro de não conformidades (NC) só são lidos por
-- owner, admin, gestor, operador e leitor da obra, e pelo admin do cliente (inclui o Master Admin no
-- cliente assumido). Fiscal da usina e apontador deixam de ler essas tabelas.
-- As políticas novas são RESTRITIVAS de leitura: somam-se às que já existem e nunca abrem acesso.
-- As funções de gravação da usina e da pista (SECURITY DEFINER) não passam por elas.
-- Lista de papéis: paridade com PAPEIS_VER_RELATORIOS (app/lib/admin/schema.ts) em
-- app/lib/__tests__/ver_relatorios_paridade_sql.test.ts.

-- Obras do cliente atual em que o usuário vê relatórios.
create or replace function public.pode_ver_relatorios_obra_ids() returns setof uuid
    language sql stable security definer
    set search_path to 'public'
    as $$
  select o.id
    from public.obra o
   where o.tenant_id = (select public.current_tenant_id())
     and (
       (select public.is_tenant_admin())
       or exists (
         select 1 from public.projeto_membership pm
          where pm.projeto_id = o.projeto_id
            and pm.user_id = (select auth.uid())
            and pm.role in ('owner', 'admin', 'gestor', 'operador', 'leitor')
       )
     )
$$;

-- O usuário vê relatórios nesta obra? Usada pelo aplicativo (lib/auth.ts, podeVerRelatorios).
create or replace function public.pode_ver_relatorios(p_obra uuid) returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select p_obra in (select public.pode_ver_relatorios_obra_ids())
$$;

revoke all on function public.pode_ver_relatorios_obra_ids() from public, anon;
revoke all on function public.pode_ver_relatorios(uuid) from public, anon;
grant execute on function public.pode_ver_relatorios_obra_ids() to authenticated;
grant execute on function public.pode_ver_relatorios(uuid) to authenticated;

-- Fichas de ensaio. Também fecha, pela RLS da ficha, o histórico (ficha_en_saio_versao), o vínculo
-- NC-ficha (tarefa_ficha) e as visões de indicador vw_kpi_cumprimento, vw_kpi_repeticoes,
-- vw_kpi_taxa_nc e vw_kpi_tempo_medio (security_invoker).
drop policy if exists so_quem_ve_relatorios on public.ficha_en_saio;
create policy so_quem_ve_relatorios on public.ficha_en_saio as restrictive for select to authenticated
  using (obra_id in (select public.pode_ver_relatorios_obra_ids()));

-- Metas mensais do plano de qualidade (indicador de cumprimento).
drop policy if exists so_quem_ve_relatorios on public.plano_qualidade_meta;
create policy so_quem_ve_relatorios on public.plano_qualidade_meta as restrictive for select to authenticated
  using (obra_id in (select public.pode_ver_relatorios_obra_ids()));

-- NC: o quadro da obra é relatório. Quem não vê relatórios ainda lê a NC que abriu (a NC automática
-- da saída ou da descarga grava o fiscal/apontador como autor) e a NC de que é responsável ou apoio
-- (fn_tarefa_visivel). Tarefa que não é NC segue só com a política de sempre.
drop policy if exists so_quem_ve_relatorios on public.tarefa;
create policy so_quem_ve_relatorios on public.tarefa as restrictive for select to authenticated
  using (
    origem_tipo <> 'nc'
    or obra_id in (select public.pode_ver_relatorios_obra_ids())
    or public.fn_tarefa_visivel(id)
  );

drop policy if exists so_quem_ve_relatorios on public.tarefa_nc;
create policy so_quem_ve_relatorios on public.tarefa_nc as restrictive for select to authenticated
  using (
    obra_id in (select public.pode_ver_relatorios_obra_ids())
    or public.fn_tarefa_visivel(tarefa_id)
  );
