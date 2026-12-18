-- Perfil da rodovia: incluir ou apagar marco também refaz o perfil do terreno e o km da topografia.
--
-- Até a 0207, a recarga do perfil (`fn_perfil_recarregar`) disparava só quando o marco mudava de km, rodovia, km SNV, trecho SNV ou
-- posição, ou quando uma cota mudava. Incluir ou apagar um marco SEM cota não refazia nada: o perfil dos marcos e o km dos pontos
-- da topografia ficavam com o desenho antigo da malha. Decisão do dono: incluir e apagar marco também refazem.
--
-- Só gatilhos e uma função interna; nenhum dado é tocado e nenhuma função existente muda. Os gatilhos são por COMANDO (com tabela de
-- transição), nunca por linha: uma importação de milhares de marcos num comando refaz o perfil UMA vez por rodovia e concessão
-- afetadas, o mesmo desenho que a 0206 usa para cota e para update de marco. Se a recarga falha, o comando inteiro é desfeito.

-- Fim de um comando de insert ou de delete em `malha_marco`: recarrega, uma vez por concessão, as rodovias dos marcos tocados.
-- Quem recarrega é `fn_perfil_recarregar` (0206), que refaz o perfil dos marcos e, pela `fn_perfil_carregar_eixo`, o km da topografia.
-- Concessão ou cliente que já não existem (exclusão em cascata): `fn_perfil_recarregar` não faz nada.
create or replace function public.fn_malha_marco_recarregar_perfil_ins_del()
returns trigger
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare r record;
begin
  if tg_op = 'INSERT' then
    for r in
      select n.projeto_id, array_agg(distinct n.rodovia) as rodovias from t_novas n group by n.projeto_id order by n.projeto_id
    loop
      perform public.fn_perfil_recarregar(r.projeto_id, r.rodovias);
    end loop;
  else
    for r in
      select o.projeto_id, array_agg(distinct o.rodovia) as rodovias from t_antigas o group by o.projeto_id order by o.projeto_id
    loop
      perform public.fn_perfil_recarregar(r.projeto_id, r.rodovias);
    end loop;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_malha_marco_recarregar_ins on public.malha_marco;
create trigger trg_malha_marco_recarregar_ins after insert on public.malha_marco
  referencing new table as t_novas for each statement execute function public.fn_malha_marco_recarregar_perfil_ins_del();
drop trigger if exists trg_malha_marco_recarregar_del on public.malha_marco;
create trigger trg_malha_marco_recarregar_del after delete on public.malha_marco
  referencing old table as t_antigas for each statement execute function public.fn_malha_marco_recarregar_perfil_ins_del();

revoke all on function public.fn_malha_marco_recarregar_perfil_ins_del() from public, anon, authenticated;
