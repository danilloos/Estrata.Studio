-- 0272: valor em reais da produção e da medição: tira o privilégio das colunas de valor (DECISÃO-542). Parte 2 de 2: o que contrai.
--
-- Ordem de implantação (sem janela de quebra): 1) migration 0271; 2) publicar o aplicativo novo (lista as colunas, lê o valor pelas
-- visões, grava pela `producao_definir_valor` e fecha o período só pelo status); 3) esta migration. Aplicar esta antes do aplicativo
-- novo derruba Produção e Medição para todos os papéis (o aplicativo antigo lê e grava as duas colunas pela tabela).
--
-- O que muda:
--   1. `authenticated` perde `select`, `insert` e `update` de `producao_etapa.valor_unitario` e de `periodo_medicao.valor_acumulado`:
--      revoga o privilégio de tabela e concede de novo, coluna a coluna, todas as outras colunas que a tabela tem nesta migration.
--      As políticas de linha não mudam. Consequência: `select *` nessas duas tabelas dá 42501 para `authenticated`, a consulta lista as
--      colunas. Coluna nova em uma das duas tabelas, numa migration futura, precisa do seu `grant` por coluna (a suíte de acesso tem um
--      caso de paridade que pega a coluna sem grant).
--   2. Afirmação no fim: a migration CONFERE o privilégio efetivo (`has_column_privilege`, que considera `PUBLIC` e papel herdado) de
--      `authenticated` e de `anon` sobre as duas colunas, para `select`, `insert` e `update`. Se algum for verdadeiro, levanta exceção e
--      a migration inteira volta atrás: assim um grant a `PUBLIC`, ou um papel herdado com privilégio, não deixa o valor legível em silêncio.
--
-- Desfazer: conceder de volta `select, insert, update` em `producao_etapa` e em `periodo_medicao` para `authenticated`.

do $$
declare
  v_tab  text;
  v_col  text;
  v_cols text;
  v_priv text;
  v_rol  text;
begin
  for v_tab, v_col in
    select * from (values ('producao_etapa', 'valor_unitario'), ('periodo_medicao', 'valor_acumulado')) t(tab, col)
  loop
    execute format('revoke select, insert, update on table public.%I from authenticated', v_tab);
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
      from pg_catalog.pg_attribute a
     where a.attrelid = format('public.%I', v_tab)::regclass
       and a.attnum > 0 and not a.attisdropped
       and a.attname <> v_col;
    execute format('grant select (%1$s), insert (%1$s), update (%1$s) on table public.%2$I to authenticated', v_cols, v_tab);
  end loop;

  -- Privilégio efetivo (com PUBLIC e papéis herdados), não só o que este script revogou.
  for v_tab, v_col in
    select * from (values ('producao_etapa', 'valor_unitario'), ('periodo_medicao', 'valor_acumulado')) t(tab, col)
  loop
    foreach v_rol in array array['authenticated', 'anon'] loop
      foreach v_priv in array array['SELECT', 'INSERT', 'UPDATE'] loop
        if has_column_privilege(v_rol, format('public.%I', v_tab), v_col, v_priv) then
          raise exception '0272: % ainda tem % em public.%.% (grant a PUBLIC ou papel herdado?). Revogar na origem antes de aplicar.',
            v_rol, v_priv, v_tab, v_col;
        end if;
      end loop;
    end loop;
  end loop;
end $$;
