-- Perfil da rodovia: a recarga do perfil dos marcos busca os dois marcos vizinhos por índice.
--
-- `fn_perfil_pontos_marco` (0206) chamava `cadastro_km_snv` uma vez por marco com cota. Essa função lê todos os marcos da rodovia a cada
-- chamada (a CTE `marcos` não usa o índice de `(projeto_id, rodovia, km)`), então a conta crescia com o quadrado do número de marcos:
-- numa rodovia com 3.000 marcos, mais da metade dos cerca de 12 s da recarga ia só nisso. A 0207 já tinha o mesmo problema na
-- topografia e o resolveu em `fn_topografia_km_snv` (busca por índice, mesma conta). Aqui a mesma busca entra DENTRO de
-- `fn_perfil_pontos_marco`, em vez de chamar `fn_topografia_km_snv`, porque esta não tem execute para `authenticated` e
-- `cadastro_perfil_marcos_fora` (a tela) chama `fn_perfil_pontos_marco` como o usuário.
--
-- Só a consulta muda. Mesma assinatura, `security invoker` (a RLS continua decidindo o que cada um vê), mesmo `search_path`, mesmos
-- grants (o `create or replace` os mantém) e o mesmo resultado, linha a linha: a interpolação entre os marcos vizinhos do mesmo
-- trecho SNV é a de `cadastro_km_snv` (0203), e os casos C1059 e C1068 em diante conferem a igualdade.

create or replace function public.fn_perfil_pontos_marco(p_eixo uuid)
returns table (trecho_snv text, km_snv numeric, marco_km numeric, cota_m numeric, fonte text, ordem integer, km_usado numeric)
language sql stable security invoker
set search_path to 'public'
as $$
  with e as (select x.projeto_id, x.rodovia, x.uf from public.eixo x where x.id = p_eixo),
  base as (
    select distinct on (m.id) m.id as marco_id, m.km, c.cota_m, c.fonte, e.projeto_id, e.rodovia
      from e
      join public.malha_marco m on m.projeto_id = e.projeto_id and m.rodovia = e.rodovia and m.uf = e.uf
      join public.malha_cota c on c.malha_marco_id = m.id
     order by m.id, (c.fonte = 'topografia_projeto') desc, c.fonte),
  pts as (
    select s.trecho_snv, s.km_snv, b.marco_id, b.km, b.cota_m, b.fonte
      from base b
     cross join lateral (
       select a.trecho as trecho_snv,
              case when a.km = b.km then round(a.snv, 3)
                   else round(a.snv + (b.km - a.km) / (n.km - a.km) * (n.snv - a.snv), 3) end as km_snv
         from (select m.km,
                      case when jsonb_typeof(m.atributos -> 'km_snv') = 'number' then (m.atributos ->> 'km_snv')::numeric end as snv,
                      nullif(btrim(m.atributos ->> 'trecho_snv'), '') as trecho
                 from public.malha_marco m
                where m.projeto_id = b.projeto_id and m.rodovia = b.rodovia and m.km <= b.km
                order by m.km desc limit 1) a,
              (select m.km,
                      case when jsonb_typeof(m.atributos -> 'km_snv') = 'number' then (m.atributos ->> 'km_snv')::numeric end as snv,
                      nullif(btrim(m.atributos ->> 'trecho_snv'), '') as trecho
                 from public.malha_marco m
                where m.projeto_id = b.projeto_id and m.rodovia = b.rodovia and m.km >= b.km
                order by m.km limit 1) n
        where a.snv is not null and a.trecho is not null
          and (a.km = b.km or (n.snv is not null and n.trecho = a.trecho))) s)
  select p.trecho_snv, p.km_snv, p.km, p.cota_m, p.fonte,
         (row_number() over w)::integer, first_value(p.km) over w
    from pts p
  window w as (partition by p.trecho_snv, p.km_snv order by p.km, p.marco_id)
$$;
