-- 0177_projeto_nome_unico: o nome do projeto é único por cliente.
-- Comparação sem diferença de maiúsculas e sem espaços nas pontas. Projeto excluído
-- (excluido_em preenchido) não conta: o nome dele pode ser usado de novo. Outro cliente
-- pode usar o mesmo nome.
-- A migration não renomeia nada sozinha: se já houver nomes repetidos entre projetos ativos
-- do mesmo cliente, ela para com a lista dos repetidos. Corrija os nomes e aplique de novo.

do $$
declare
  v_repetidos text;
begin
  select string_agg(format('cliente %s: "%s" (%s projetos)', tenant_id, nome_norm, qtd), E'\n' order by tenant_id, nome_norm)
    into v_repetidos
    from (
      select tenant_id, lower(btrim(nome)) as nome_norm, count(*) as qtd
        from public.projeto
       where excluido_em is null
       group by tenant_id, lower(btrim(nome))
      having count(*) > 1
    ) r;

  if v_repetidos is not null then
    raise exception E'Há projetos ativos com o mesmo nome no mesmo cliente. Renomeie os repetidos e aplique de novo:\n%', v_repetidos
      using errcode = '23505';
  end if;
end
$$;

create unique index ux_projeto_tenant_nome
    on public.projeto (tenant_id, lower(btrim(nome)))
 where excluido_em is null;
