-- 0260_cadastros_pendentes: o que falta cadastrar ou configurar para a pessoa da sessão trabalhar, e quem resolve.
--
-- Decisão do dono: entra só o cadastro que trava o trabalho; cada pessoa vê o que trava o trabalho dela, com o atalho se puder resolver ou o nome
-- de quem resolve; aparece na página inicial e na tela onde o trabalho para.
--
-- Uma função só calcula tudo. Ela só lê, e só fala da obra pedida (ou, sem obra, das concessões em que a pessoa é do laboratório).
-- O que só falta depois de outro cadastro fica para depois: sem usina ligada, não se cobra código, mistura nem termômetro.
-- Limite de aceitação não entra: sem limite cadastrado vale o da norma, e nenhum registro para por isso.
--
-- `nivel` diz quem grava cada cadastro hoje: 1 = administrador do cliente; 2 = também o gestor da concessão; 3 = também o operador.

create function public.cadastros_pendentes(p_obra uuid) returns table (tipo text, itens jsonb, posso_resolver boolean, resolvem jsonb)
    language plpgsql stable security definer
    set search_path to ''
    as $$
declare
  v_tenant uuid := (select public.current_tenant_id());
  v_eu uuid := (select auth.uid());
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_projetos uuid[];
  v_escreve boolean := false;
  v_ficha boolean := false;
  v_amostra boolean := false;
  v_usina boolean := false;
  v_aponta boolean := false;
  v_tem_lab boolean;
  v_tem_usina boolean := false;
begin
  if p_obra is null then
    -- O laboratório não tem obra ativa: valem as concessões dele.
    select coalesce(array_agg(x), '{}') into v_projetos from public.laboratorio_projeto_ids() x;
  else
    select array_agg(o.projeto_id) into v_projetos from public.obra o where o.id = p_obra and o.tenant_id = v_tenant and o.excluido_em is null;
    v_escreve := coalesce(public.pode_escrever_obra(p_obra), false);
    v_ficha := coalesce(public.pode_preencher_ficha(p_obra), false);
    v_amostra := coalesce(public.pode_registrar_amostra(p_obra), false);
    v_usina := coalesce(public.pode_fiscalizar_usina(p_obra), false);
    v_aponta := coalesce(public.pode_apontar(p_obra), false);
  end if;
  if v_projetos is null or cardinality(v_projetos) = 0 or not (p_obra is null or v_ficha or v_amostra) then
    return;
  end if;
  v_tem_lab := exists (select 1 from public.laboratorio l where l.tenant_id = v_tenant and l.ativo and l.excluido_em is null);
  v_tem_usina := exists (select 1 from public.usina_obra uo join public.usina u on u.id = uo.usina_id
                          where uo.obra_id = p_obra and u.tenant_id = v_tenant and u.ativo and u.excluido_em is null);

  return query
  with falta (ordem, tipo, itens, nivel) as (
    -- A pessoa do laboratório sem laboratório no cadastro dela não vê amostra nem envio.
    select 1, 'pessoa_sem_laboratorio', '[]'::jsonb, 1
     where exists (select 1 from public.projeto_membership m
                    where m.user_id = v_eu and m.projeto_id = any (v_projetos) and m.role::text = 'laboratorio' and m.laboratorio_id is null)
    union all
    select 2, 'nenhum_laboratorio', '[]', 2 where p_obra is not null and not v_tem_lab
    union all
    select 3, 'sem_laboratorio', '[]', 2
     where v_ficha and v_tem_lab and not exists (select 1 from public.fn_obra_laboratorios(p_obra))
    union all
    -- Sem obra pedida: as obras com ficha em andamento, que são as que param.
    select 3, 'sem_laboratorio', jsonb_agg(jsonb_build_object('id', o.id, 'nome', o.nome) order by o.nome), 2
      from public.obra o
     where p_obra is null and o.projeto_id = any (v_projetos) and o.tenant_id = v_tenant and o.excluido_em is null
       and not exists (select 1 from public.fn_obra_laboratorios(o.id))
       and exists (select 1 from public.ficha_en_saio x where x.obra_id = o.id and x.excluido_em is null and x.status in ('rascunho', 'em_coleta', 'em_ensaio'))
    having count(*) > 0
    union all
    -- Qualquer responsável de qualquer laboratório da obra basta para assinar.
    select 4, 'sem_responsavel', jsonb_agg(jsonb_build_object('id', l.id, 'nome', l.nome) order by l.nome), 1
      from public.fn_obra_laboratorios(p_obra) l
     where v_ficha
    having count(*) > 0
       and not coalesce(bool_or(exists (select 1 from public.laboratorio_responsavel r
                                         where r.laboratorio_id = l.id and public.fn_responsavel_vale(l.id, r.user_id, v_projetos[1]))), false)
    union all
    select 4, 'sem_responsavel', jsonb_agg(distinct jsonb_build_object('id', l.id, 'nome', l.nome)), 1
      from public.projeto_membership m
      join public.laboratorio l on l.id = m.laboratorio_id and l.tenant_id = v_tenant and l.ativo and l.excluido_em is null
     where p_obra is null and m.user_id = v_eu and m.projeto_id = any (v_projetos) and m.role::text = 'laboratorio'
       and not exists (select 1 from public.laboratorio_responsavel r where r.laboratorio_id = l.id and public.fn_responsavel_vale(l.id, r.user_id, m.projeto_id))
    having count(*) > 0
    union all
    select 5, 'sem_trecho', '[]', 1
     where v_escreve and not exists (select 1 from public.trecho t where t.obra_id = p_obra and t.excluido_em is null)
    union all
    select 6, 'sem_etapa', '[]', 1
     where v_escreve and not exists (select 1 from public.etapa_obra e where e.obra_id = p_obra and e.ativo)
    union all
    -- Ligar usina que já existe no cliente é também do gestor; cadastrar a primeira é só do administrador.
    select 7, 'sem_usina', '[]', case when exists (select 1 from public.usina u where u.tenant_id = v_tenant and u.ativo and u.excluido_em is null) then 2 else 1 end
     where (v_escreve or v_usina) and not v_tem_usina
    union all
    select 8, 'usina_sem_codigo', jsonb_agg(jsonb_build_object('id', u.id, 'nome', u.nome) order by u.nome), 2
      from public.usina_obra uo join public.usina u on u.id = uo.usina_id
     where v_usina and uo.obra_id = p_obra and u.tenant_id = v_tenant and u.ativo and u.excluido_em is null and u.codigo is null
    having count(*) > 0
    union all
    select 9, 'sem_mistura', '[]', 3
     where v_usina and v_tem_usina and not exists (select 1 from public.projeto_dosagem d where d.project_id = any (v_projetos) and d.ativo)
    union all
    select 10, 'sem_termometro', '[]', 2
     where (v_usina or v_aponta) and v_tem_usina
       and not exists (select 1 from public.equipamento e
                        where e.tenant_id = v_tenant and e.tipo = 'termometro' and e.ativo and e.excluido_em is null
                          and e.data_validade >= v_hoje and (e.data_calibracao is null or e.data_calibracao <= v_hoje))
    union all
    select 11, 'sem_empreiteira', '[]', case when exists (select 1 from public.empreiteira e where e.tenant_id = v_tenant and e.excluido_em is null) then 2 else 1 end
     where (v_escreve or v_usina)
       and not exists (select 1 from public.obra_empreiteira oe join public.empreiteira e on e.id = oe.empreiteira_id and e.excluido_em is null
                        where oe.obra_id = p_obra and oe.ativa and oe.excluido_em is null
                          and (oe.data_inicio is null or oe.data_inicio <= v_hoje) and (oe.data_fim is null or oe.data_fim >= v_hoje))
  )
  select f.tipo, f.itens, coalesce(public.is_tenant_admin(), false) or coalesce(q.eu, false), q.nomes
    from falta f
    cross join lateral (
      select coalesce(jsonb_agg(distinct coalesce(nullif(btrim(u.nome), ''), u.email)), '[]') as nomes, bool_or(u.id = v_eu) as eu
        from public.app_user u
       where u.tenant_id = v_tenant and u.cancelada_em is null
         and (u.is_tenant_admin
              or exists (select 1 from public.projeto_membership m
                          where m.user_id = u.id and m.projeto_id = any (v_projetos)
                            and ((f.nivel >= 2 and m.role::text in ('gestor', 'admin', 'owner')) or (f.nivel >= 3 and m.role::text = 'operador'))))
    ) q
   order by f.ordem;
end $$;
revoke all on function public.cadastros_pendentes(uuid) from public, anon;
grant execute on function public.cadastros_pendentes(uuid) to authenticated;
