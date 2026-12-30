-- 0178_ensaio_ver_relatorios: a tabela `ensaio` (resultados que alimentam a carta de controle) fecha para
-- fiscal da usina e apontador, no mesmo molde da 0176: política RESTRITIVA de leitura, com a MESMA função
-- (`pode_ver_relatorios_obra_ids()`, uma lista de papéis só no banco). Soma-se à política de sempre e nunca abre acesso.
-- Fecha também, por security_invoker, a visão `vw_kpi_cep` (carta de controle).
-- Nenhuma tela de campo (fiscal da usina, apontador) lê `ensaio`: conferido em app/ no mesmo trabalho.
-- As funções SECURITY DEFINER da usina e da pista não passam por esta política.
-- Paridade: app/lib/__tests__/ver_relatorios_ensaio_sql.test.ts.

drop policy if exists so_quem_ve_relatorios on public.ensaio;
create policy so_quem_ve_relatorios on public.ensaio as restrictive for select to authenticated
  using (obra_id in (select public.pode_ver_relatorios_obra_ids()));
