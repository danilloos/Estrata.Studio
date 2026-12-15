-- 0179_auditoria_leitura: a trilha `auditoria` guarda a linha inteira (antes/depois) de cada mudança de cerca de
-- 70 tabelas. A política de sempre (`auditoria_select`) deixava QUALQUER usuário do cliente ler a trilha toda
-- do cliente pela API de dados: o conteúdo de fichas, ensaios e não conformidades que as migrations 0176 e 0178
-- fecham, o histórico de outras obras e o de usuários. Esta migration fecha a leitura.
--
-- Quem lê: o administrador do cliente e o da plataforma, a trilha inteira; os demais papéis, só o histórico de
-- um registro que já enxergam e que alguma tela usa:
--   * tarefa: a linha do tempo de `getTarefaById` (app/lib/tarefa/queries.ts). A lista de tarefas vem de
--     `public.tarefa` com a RLS dela e a identidade de quem lê (inclui `so_quem_ve_relatorios` da 0176): fiscal e
--     apontador não leem o histórico de uma não conformidade, a não ser a que abriram ou de que são responsáveis;
--   * limite_aceite: o histórico de `listHistoricoLimite` (app/lib/limite_aceite/queries.ts), pelos limites que
--     a RLS de `limite_aceite` deixa o usuário ver (do cliente ou da obra dele);
--   * fresagem_registro: o painel "Histórico de versões" de /fresagem/[id] (`listVersoesRestauraveis` em
--     app/lib/auditoria/queries.ts, único chamador). Vale o que a RLS de `fresagem_registro` deixa ver (membro da
--     obra, registro não excluído); restaurar continua sendo só de admin do cliente e gestor da obra (`restaurar_versao`).
-- A política é RESTRITIVA e só de leitura: soma-se (E) a `auditoria_select` e `auditoria_select_platform`, que
-- ficam como estão (a linha sem cliente continua só do administrador da plataforma). O gatilho `fn_auditoria`
-- (security definer) e `restaurar_versao` (security definer) não passam por ela. Nenhuma linha é apagada nem alterada.
-- Efeito conhecido: o histórico de uma tarefa excluída (`excluido_em`) ou de um limite apagado só o administrador lê.
--
-- Por que uma função e não a subconsulta direto na política (medido com 65 mil linhas de trilha):
--   * `exists (select ... from public.tarefa)` dentro da política: o planejador soma o custo das subconsultas e da
--     RLS de `tarefa` em TODA consulta à trilha, inclusive a do administrador, que nunca as executa; o custo
--     estimado passa de 100000 e o Postgres liga o JIT (uma contagem de 6,9 ms virou 406 ms);
--   * função escalar chamada por linha: o administrador fica rápido, mas quem não é administrador e varre a trilha
--     sem filtro paga a RLS de `tarefa` a cada linha (11,8 s);
--   * esta função (devolve a lista de ids que o usuário enxerga, uma vez por consulta, em tabela hash): custo
--     estimado pequeno e fixo (sem JIT), o administrador não a chama, e a varredura sem filtro fica em milissegundos.
-- A função é SECURITY INVOKER de propósito: a RLS de `tarefa` e a de `limite_aceite` valem para quem lê. O
-- `set search_path` impede o Postgres de embutir a função na consulta (o que traria o custo de volta).
-- `(select ...)` nas funções de papel: avaliadas uma vez por consulta.
-- Paridade com o texto: app/lib/__tests__/auditoria_leitura_sql.test.ts.

create or replace function public.auditoria_ids_visiveis(p_tipo text) returns setof uuid
    language sql stable security invoker
    set search_path to 'public'
    as $$
  select t.id from public.tarefa t where p_tipo = 'tarefa'
  union all
  select l.id from public.limite_aceite l where p_tipo = 'limite_aceite'
  union all
  select f.id from public.fresagem_registro f where p_tipo = 'fresagem_registro'
$$;

revoke all on function public.auditoria_ids_visiveis(text) from public, anon;
grant execute on function public.auditoria_ids_visiveis(text) to authenticated;

drop policy if exists so_admin_ou_historico_visivel on public.auditoria;
create policy so_admin_ou_historico_visivel on public.auditoria as restrictive for select to authenticated
  using (
    (select public.is_tenant_admin())
    or (select public.is_platform_admin())
    or (entidade_tipo = 'tarefa' and entidade_id in (select public.auditoria_ids_visiveis('tarefa')))
    or (entidade_tipo = 'limite_aceite' and entidade_id in (select public.auditoria_ids_visiveis('limite_aceite')))
    or (entidade_tipo = 'fresagem_registro' and entidade_id in (select public.auditoria_ids_visiveis('fresagem_registro')))
  );
