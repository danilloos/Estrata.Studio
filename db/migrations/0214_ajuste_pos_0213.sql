-- Ajustes depois da 0213: rótulo da altitude do terreno primitivo e km do SNV na troca de trecho.
--
-- 1. Rótulo da altitude. As linhas de `eixo_perfil` com `fonte = 'topografia'` e `datum_vertical = 'ortométrica (Imbituba)'` passam a `datum_vertical = 'elipsoidal'`
--    (a altitude do terreno primitivo carregado é elipsoidal; o rótulo antigo estava errado). Só o rótulo muda: cota, km, ponto, datas e dono ficam como estão
--    (só `atualizado_em` é carimbado pelo gatilho `trg_eixo_perfil_touch`, que a trava permite).
--    O gatilho `trg_eixo_perfil_trava_topografia` (0213) proíbe mudar o datum dessas linhas; a migration o desliga só para esta troca, dentro do mesmo bloco `do`
--    (uma transação), e o liga de novo antes do fim do bloco. A desativação de gatilho é transacional: nenhuma outra sessão vê a trava desligada e, se algo falhar,
--    tudo volta (inclusive o estado do gatilho). A trava e a função dela não são tocadas, então ficam tão estritas quanto antes. Se não houver linha com o rótulo
--    antigo, nada é feito (o gatilho nem é mexido). Com linhas, grava uma linha em `auditoria` (acao `EVENTO`, entidade `eixo_perfil`, sem cliente nem concessão por
--    cobrir todas) só com o resumo: o rótulo de antes e de depois e quantas linhas mudaram. Repetir a migration não muda nada (já não há linha com o rótulo antigo).
-- 2. Km do SNV na troca de trecho. `fn_topografia_km_snv` devolvia nada quando o marco de trás (a) e o da frente (b) do ponto são de trechos SNV diferentes. Agora, quando os dois
--    têm km SNV e trecho e os trechos diferem, o ponto fica com o trecho e o km SNV do marco MAIS PERTO (por |km - p_km_conc|), com a distância somada ou descontada:
--    se o mais perto é a, km_snv = a.snv + (p_km_conc - a.km); se é b, km_snv = b.snv - (b.km - p_km_conc); empate fica com a. Três casas, como antes. Trechos iguais: a
--    interpolação de antes, sem mudança. Se o marco mais perto não tem km SNV ou trecho e o outro tem os dois, vale o outro; se o mais perto tem e o outro não, segue sem
--    resposta (como antes); se nenhum tem, sem resposta. Mesma assinatura, `stable`, `security invoker`, mesmo `search_path` e mesmos acessos.
-- 3. Não incluído: a remoção de `eixo_snv_corrigir` e `eixo_snv_corrigir_executar` (0213) fica para depois, porque `eixo_virar` ainda chama a segunda.
-- Desfazer: o item 1 não tem volta automática (para voltar, desligar o gatilho da trava numa transação e trocar `elipsoidal` por `ortométrica (Imbituba)` nas linhas da topografia
-- que a linha de auditoria `datum_topografia_elipsoidal` conta; só vale se o rótulo antigo for mesmo o desejado). Item 2: recriar `fn_topografia_km_snv` como na `0207`.

-- ---------------------------------------------------------------------------
-- 1. Rótulo da altitude do terreno primitivo
-- ---------------------------------------------------------------------------

do $$
declare v_n bigint;
begin
  select count(*) into v_n from public.eixo_perfil where fonte = 'topografia' and datum_vertical = 'ortométrica (Imbituba)';
  if v_n > 0 then
    alter table public.eixo_perfil disable trigger trg_eixo_perfil_trava_topografia;
    update public.eixo_perfil set datum_vertical = 'elipsoidal' where fonte = 'topografia' and datum_vertical = 'ortométrica (Imbituba)';
    alter table public.eixo_perfil enable trigger trg_eixo_perfil_trava_topografia;
    insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
    values (null, null, null, 'EVENTO', 'eixo_perfil', null,
            jsonb_build_object('datum_vertical', 'ortométrica (Imbituba)'),
            jsonb_build_object('evento', 'datum_topografia_elipsoidal', 'datum_vertical', 'elipsoidal', 'linhas', v_n));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Km do SNV na troca de trecho SNV
-- ---------------------------------------------------------------------------

-- `a` é o marco de trás (km <= ponto) e `b` o da frente (km >= ponto); `a_ok`/`b_ok` dizem se o marco tem km SNV e trecho. Linhas que saem:
-- ponto em cima de `a` com `a_ok`; os dois `ok` (mesmo trecho: interpola; trechos diferentes: o mais perto, empate em `a`); só um `ok` e o mais perto é o que não tem.
create or replace function public.fn_topografia_km_snv(p_projeto uuid, p_rodovia text, p_km_conc numeric)
returns table (trecho_snv text, km_snv numeric)
language sql stable security invoker
set search_path to 'public'
as $$
  select case when f.usa_a then a.trecho else b.trecho end,
         round(case when a.km = p_km_conc and f.a_ok then a.snv
                    when f.a_ok and f.b_ok and b.trecho = a.trecho then a.snv + (p_km_conc - a.km) / (b.km - a.km) * (b.snv - a.snv)
                    when f.usa_a then a.snv + (p_km_conc - a.km)
                    else b.snv - (b.km - p_km_conc) end, 3)
    from (select m.km,
                 case when jsonb_typeof(m.atributos -> 'km_snv') = 'number' then (m.atributos ->> 'km_snv')::numeric end as snv,
                 nullif(btrim(m.atributos ->> 'trecho_snv'), '') as trecho
            from public.malha_marco m
           where m.projeto_id = p_projeto and m.rodovia = p_rodovia and m.km <= p_km_conc
           order by m.km desc limit 1) a
   cross join
         (select m.km,
                 case when jsonb_typeof(m.atributos -> 'km_snv') = 'number' then (m.atributos ->> 'km_snv')::numeric end as snv,
                 nullif(btrim(m.atributos ->> 'trecho_snv'), '') as trecho
            from public.malha_marco m
           where m.projeto_id = p_projeto and m.rodovia = p_rodovia and m.km >= p_km_conc
           order by m.km limit 1) b
   cross join lateral (select a.snv is not null and a.trecho is not null as a_ok,
                              b.snv is not null and b.trecho is not null as b_ok,
                              (p_km_conc - a.km) <= (b.km - p_km_conc) as perto_a) g
   cross join lateral (select g.a_ok, g.b_ok, g.a_ok and (not g.b_ok or g.perto_a) as usa_a) f
   where (g.a_ok and a.km = p_km_conc) or (g.a_ok and g.b_ok)
      or (g.a_ok and not g.b_ok and not g.perto_a) or (g.b_ok and not g.a_ok and g.perto_a)
$$;

revoke all on function public.fn_topografia_km_snv(uuid, text, numeric) from public, anon, authenticated;
