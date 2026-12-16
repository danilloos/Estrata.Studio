-- 0197_vw_aplicacao_lote: uma aplicação pode ter cargas de mais de um lote; a visão dá uma linha por aplicação e lote
-- (DECISÃO-223, "a aplicação nasce da descarga", fatia 1, 2026-12-16).
--
-- Hoje a aplicação guarda um único lote (`aplicacao_cbuq.lote_id`, o da primeira carga) e cada descarga guarda o próprio. Quem
-- filtra por `aplicacao_cbuq.lote_id` perde a aplicação no segundo lote. A visão lê as descargas VÁLIDAS ligadas à aplicação e soma
-- as toneladas por lote. A carga inteira vai para uma só aplicação (P1): o elo continua `descarga_carga.aplicacao_id`; não há
-- tabela aplicação x carga. Carga recusada nunca entra (`descarga_carga_aplicacao_ck`).
--
-- Descarga válida = a mesma regra do gatilho `fn_aplicacao_quantidade_descarga`: status 'registrada' e conferência vazia ou
-- 'aceita' (pendente e cancelada na conferência não contam; descarga cancelada tem status 'cancelada'). Por isso, para cada
-- aplicação por descarga, a soma das linhas da visão é igual a `aplicacao_cbuq.quantidade_t`.
--
-- Aplicação antiga (`por_descarga = false`) e aplicação por descarga ainda sem descarga válida: uma linha, do `lote_id` (o "lote
-- principal"), com a quantidade da aplicação. `lote_id` continua existindo e não muda de significado.
--
-- Isolamento: visão `security_invoker` (o isolamento da tabela vale para quem consulta; visão do dono vazou entre clientes antes,
-- ver 0022 do histórico). O peso mora em `saida_carga`, que só quem tem a usina (ou o administrador) lê; o gestor e o apontador da
-- OBRA não leem a saída. Por isso o peso vem de `fn_descarga_peso_t(descarga)`, que devolve o peso só de uma descarga que o
-- chamador já pode ler pela regra de `descarga_carga_select` (mesmo cliente e administrador, obra ou usina dele); fora disso, nulo.
-- Teste: C870 a C873 de db/tests/rls_isolation_test.sql; paridade em app/lib/__tests__/vw_aplicacao_lote_sql.test.ts.

create or replace function public.fn_descarga_peso_t(p_descarga uuid)
    returns numeric
    language sql stable security definer
    set search_path to 'public'
    as $$
  select s.peso_t
    from public.descarga_carga d
    join public.saida_carga s on s.id = d.saida_id
   where d.id = p_descarga
     and d.tenant_id = (select public.current_tenant_id())
     and ((select public.is_tenant_admin())
          or d.obra_id in (select public.user_obra_ids())
          or d.usina_id in (select public.user_usina_ids()))
$$;

revoke all on function public.fn_descarga_peso_t(uuid) from public, anon;
grant execute on function public.fn_descarga_peso_t(uuid) to authenticated, service_role;

create view public.vw_aplicacao_lote with (security_invoker = true) as
select a.id as aplicacao_id, a.tenant_id, a.obra_id, d.lote_id,
       sum(public.fn_descarga_peso_t(d.id)) as quantidade_t,
       count(*)::int as cargas
  from public.aplicacao_cbuq a
  join public.descarga_carga d on d.aplicacao_id = a.id
 where a.por_descarga and a.excluido_em is null
   and d.status = 'registrada' and coalesce(d.conferencia_status, 'aceita') = 'aceita'
   and d.lote_id is not null and d.saida_id is not null
 group by a.id, a.tenant_id, a.obra_id, d.lote_id
union all
select a.id, a.tenant_id, a.obra_id, a.lote_id, a.quantidade_t, 0
  from public.aplicacao_cbuq a
 where a.excluido_em is null and a.lote_id is not null
   and (not a.por_descarga
        or not exists (select 1 from public.descarga_carga d
                        where d.aplicacao_id = a.id and d.status = 'registrada'
                          and coalesce(d.conferencia_status, 'aceita') = 'aceita'
                          and d.lote_id is not null and d.saida_id is not null));

revoke all on public.vw_aplicacao_lote from public, anon;
grant select on public.vw_aplicacao_lote to authenticated;
grant all on public.vw_aplicacao_lote to service_role;

comment on view public.vw_aplicacao_lote is
  'Uma linha por aplicação e lote. Por descarga: toneladas das descargas válidas de cada lote. Antiga (ou sem descarga válida): lote_id da aplicação com a quantidade dela.';
