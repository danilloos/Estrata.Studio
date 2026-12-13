-- T-250 fatia 1 — PRÉVIA de junção de usinas repetidas por obra. SÓ SELECT: não altera nada.
--
-- DECISÃO-73: "usinas repetidas por obra viram uma só na migração, com LISTA mostrada ao
-- usuário para confirmar antes de juntar." Este arquivo gera a lista. A junção em si só
-- roda depois que o usuário confirmar cada grupo.
--
-- Como rodar (leitura; use o papel dono do banco para ver todos os clientes):
--   psql "$DATABASE_URL" -X -f db/integracao/usinas_duplicadas.sql
--
-- Saída:
--   1. Grupos pelo MESMO NOME normalizado (minúsculas, sem acento, espaços colapsados).
--   2. Grupos pelo MESMO CNPJ (14 dígitos), mesmo com nomes diferentes.
-- Cada linha é uma usina do grupo, com a obra de origem e quantos lotes e aplicações
-- apontam para ela. Grupo = 2 ou mais usinas ativas (não excluídas) do MESMO cliente
-- em obras diferentes (ou sem obra de origem).

with base as (
  select u.id,
         u.tenant_id,
         u.nome,
         u.codigo,
         u.obra_id,
         regexp_replace(u.cnpj, '\D', '', 'g') as cnpj_limpo,
         btrim(regexp_replace(
           translate(lower(u.nome),
                     'áàâãäéèêëíìîïóòôõöúùûüçñ',
                     'aaaaaeeeeiiiiooooouuuucn'),
           '\s+', ' ', 'g')) as nome_norm
    from public.usina u
   where u.excluido_em is null
),
uso as (
  select b.id,
         (select count(*) from public.lote_usinagem l where l.usina_id = b.id) as lotes,
         (select count(*) from public.aplicacao_cbuq a where a.usina_id = b.id) as aplicacoes
    from base b
),
por_nome as (
  select b.*, 'nome'::text as criterio, b.nome_norm as chave,
         count(*) over (partition by b.tenant_id, b.nome_norm) as n_grupo
    from base b
   where b.nome_norm <> ''
),
por_cnpj as (
  select b.*, 'cnpj'::text as criterio, b.cnpj_limpo as chave,
         count(*) over (partition by b.tenant_id, b.cnpj_limpo) as n_grupo
    from base b
   where b.cnpj_limpo ~ '^\d{14}$'
),
grupos as (
  select * from por_nome where n_grupo > 1
  union all
  select * from por_cnpj where n_grupo > 1
)
select t.nome                         as cliente,
       g.criterio,
       g.chave,
       g.id                           as usina_id,
       g.nome                         as usina,
       g.codigo,
       o.nome                         as obra_de_origem,
       coalesce(uso.lotes, 0)         as lotes,
       coalesce(uso.aplicacoes, 0)    as aplicacoes
  from grupos g
  join public.tenant t on t.id = g.tenant_id
  left join public.obra o on o.id = g.obra_id
  left join uso on uso.id = g.id
 order by t.nome, g.criterio, g.chave, o.nome nulls first, g.nome;

-- Resumo: quantos grupos por cliente e critério.
with base as (
  select u.tenant_id,
         btrim(regexp_replace(
           translate(lower(u.nome), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'),
           '\s+', ' ', 'g')) as nome_norm,
         regexp_replace(u.cnpj, '\D', '', 'g') as cnpj_limpo
    from public.usina u
   where u.excluido_em is null
)
select t.nome as cliente, 'nome' as criterio, count(*) as grupos, sum(n) as usinas_envolvidas
  from (select tenant_id, nome_norm, count(*) n from base where nome_norm <> ''
         group by 1, 2 having count(*) > 1) x
  join public.tenant t on t.id = x.tenant_id
 group by t.nome
union all
select t.nome, 'cnpj', count(*), sum(n)
  from (select tenant_id, cnpj_limpo, count(*) n from base where cnpj_limpo ~ '^\d{14}$'
         group by 1, 2 having count(*) > 1) x
  join public.tenant t on t.id = x.tenant_id
 group by t.nome
order by 1, 2;
