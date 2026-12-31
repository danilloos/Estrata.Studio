-- 0258 — o laboratório acha a peça também pelo código do celular.
--
-- Decisão do dono: sem sinal, a etiqueta do testemunho sai do aplicativo de campo com o código do aparelho e o QR desse código. A peça
-- fica com essa etiqueta até o laudo, e o recebimento do laboratório aceita o código.
--
-- O que muda: `vw_laboratorio_peca` ganha `codigo_provisorio`, a última coluna. As linhas que cada pessoa vê não mudam.
--
-- O aplicativo anterior continua funcionando com este banco.
-- Desfazer: `drop view public.vw_laboratorio_peca`, recriar como na 0246 e refazer os grants da 0226 e da 0245.
-- Teste: C1605 de db/tests/rls_isolation_test.sql.

create or replace view public.vw_laboratorio_peca with (security_barrier = true) as
select i.id as item_id,
       i.remessa_id,
       r.codigo as remessa_codigo,
       i.projeto_id,
       i.caixa,
       s.codigo || '-' || i.sufixo as codigo_peca,
       s.codigo as codigo_testemunho,
       i.sufixo,
       s.km,
       s.pav_sentido as sentido,
       s.pav_faixa as faixa,
       c.prof_de_m,
       c.prof_ate_m,
       c.funcao_pavimento,
       c.material_pavimento,
       c.material_pavimento_cod,
       i.sondagem_id,
       c.id as camada_id,
       s.codigo_provisorio
  from public.testemunho_remessa_item i
  join public.testemunho_remessa r on r.id = i.remessa_id and r.projeto_id = i.projeto_id
  join public.sondagem s on s.id = i.sondagem_id and s.excluido_em is null
  join public.sondagem_camada c on c.sondagem_id = i.sondagem_id and c.sufixo = i.sufixo
 where i.remessa_id in (select public.remessa_recebivel_ids());
