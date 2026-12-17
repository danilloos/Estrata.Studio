-- 0201_faixas_numeradas: a faixa de rolamento passa de faixa_a/faixa_b/faixa_c para faixa_1/faixa_2/faixa_3 (decisão do dono).
--
-- A lista continua com cinco opções: faixa_1, faixa_2, faixa_3, acostamento, central. Só mudam os três primeiros nomes.
-- Colunas com a lista: trecho.faixa, saida_carga.faixa, descarga_carga.faixa (as únicas com restrição desta lista).
--
-- O UPDATE roda com os gatilhos de "touch" desligados: eles mexeriam em atualizado_em do trecho e da aplicação ligada à
-- descarga, e a troca de nome não é uma edição. Os gatilhos de auditoria ficam ligados: cada linha trocada deixa o registro de
-- antes e depois. A migration roda como dono do banco, então as travas de período fechado não bloqueiam.
-- Valor fora da lista antiga não existe (a restrição antiga o recusava); o `where` só toca as linhas a trocar.

alter table public.trecho drop constraint trecho_faixa_check;
alter table public.saida_carga drop constraint saida_carga_faixa_check;
alter table public.descarga_carga drop constraint descarga_carga_faixa_check;

alter table public.trecho disable trigger trg_trecho_touch;
alter table public.descarga_carga disable trigger trg_descarga_atualiza_aplicacao;

update public.trecho
   set faixa = case faixa when 'faixa_a' then 'faixa_1' when 'faixa_b' then 'faixa_2' when 'faixa_c' then 'faixa_3' end
 where faixa in ('faixa_a', 'faixa_b', 'faixa_c');

update public.saida_carga
   set faixa = case faixa when 'faixa_a' then 'faixa_1' when 'faixa_b' then 'faixa_2' when 'faixa_c' then 'faixa_3' end
 where faixa in ('faixa_a', 'faixa_b', 'faixa_c');

update public.descarga_carga
   set faixa = case faixa when 'faixa_a' then 'faixa_1' when 'faixa_b' then 'faixa_2' when 'faixa_c' then 'faixa_3' end
 where faixa in ('faixa_a', 'faixa_b', 'faixa_c');

alter table public.trecho enable trigger trg_trecho_touch;
alter table public.descarga_carga enable trigger trg_descarga_atualiza_aplicacao;

alter table public.trecho add constraint trecho_faixa_check check ((faixa = any (array['faixa_1'::text, 'faixa_2'::text, 'faixa_3'::text, 'acostamento'::text, 'central'::text])));
alter table public.saida_carga add constraint saida_carga_faixa_check check ((faixa = any (array['faixa_1'::text, 'faixa_2'::text, 'faixa_3'::text, 'acostamento'::text, 'central'::text])));
alter table public.descarga_carga add constraint descarga_carga_faixa_check check ((faixa = any (array['faixa_1'::text, 'faixa_2'::text, 'faixa_3'::text, 'acostamento'::text, 'central'::text])));
