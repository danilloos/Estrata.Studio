-- 0248: a nota fiscal de ligante, com preço e PDF, só é lida por quem vê relatórios da obra.
--
-- Defeito: `nf_select` e `anexo_select` olham só a obra. O fiscal da usina e o apontador não têm tela de notas, mas liam a
-- linha inteira, com `valor_unitario`, e a chave do PDF pela API de dados.
-- Depois desta migration:
--   * nota e anexo de nota: administrador, gestor, operador e leitor da obra (a mesma regra da 0176);
--   * fiscal da usina: a visão abaixo, sem preço, sem observação (texto livre) e sem PDF, com as notas de todas as usinas que
--     atendem alguma obra da concessão dele;
--   * operador e leitor não usam a visão: leem a nota na tabela, só das obras deles;
--   * apontador e laboratório: nada.
-- As políticas são RESTRITIVAS e só de leitura: somam-se às que já existem e nunca abrem acesso. Nenhuma linha é alterada.

drop policy if exists so_quem_ve_relatorios on public.nota_fiscal;
create policy so_quem_ve_relatorios on public.nota_fiscal as restrictive for select to authenticated
  using (obra_id in (select public.pode_ver_relatorios_obra_ids()));

drop policy if exists anexo_nota_so_quem_ve_relatorios on public.anexo;
create policy anexo_nota_so_quem_ve_relatorios on public.anexo as restrictive for select to authenticated
  using (entidade_tipo <> 'nota_fiscal' or obra_id in (select public.pode_ver_relatorios_obra_ids()));

create or replace view public.vw_nota_fiscal_usina with (security_barrier = true) as
select n.id,
       n.usina_id,
       n.ligante_id,
       n.fornecedor_id,
       f.nome as fornecedor_nome,
       n.numero,
       n.data_nf,
       n.data_chegada,
       n.quantidade_t,
       n.status
  from public.nota_fiscal n
  left join public.fornecedor f on f.id = n.fornecedor_id and f.tenant_id = n.tenant_id
 where n.tenant_id = (select public.current_tenant_id())
   and n.usina_id in (
     select uo.usina_id
       from public.usina_obra uo
      where uo.tenant_id = (select public.current_tenant_id())
        and public.pode_fiscalizar_usina(uo.obra_id));

comment on view public.vw_nota_fiscal_usina is 'Notas de ligante das usinas que atendem as obras de quem fiscaliza usina, sem preço, observação nem PDF. Filtra por usina_obra; sem security_invoker de propósito. 0248.';

revoke all on public.vw_nota_fiscal_usina from public, anon, authenticated;
grant select on public.vw_nota_fiscal_usina to authenticated, service_role;
