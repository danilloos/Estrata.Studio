-- 0237 — mudança no cadastro da empresa (`tenant`) sai na trilha `auditoria` com o cliente e com o autor (DECISÃO-416).
--
-- Defeito: `tenant` não tem coluna `tenant_id` (a própria linha é o cliente), e a `fn_auditoria` comum gravava o cliente NULO.
-- E o aplicativo grava a empresa pela conexão do dono do banco, sem sessão: `auth.uid()` também saía NULO. Resultado: ninguém
-- sabia quem mudou, e o administrador do cliente nem via a linha (`auditoria_select` compara o cliente).
--
-- Correção: função própria para essa tabela, no modelo da 0185.
--   * cliente = o `id` da linha. Ao APAGAR fica nulo, como antes: a linha do cliente já não existe e a chave estrangeira recusaria.
--   * autor = a pessoa da sessão (`auth.uid()`). Só quando não há sessão vale `app.autor`, que o aplicativo informa na mesma
--     transação (`app/lib/admin/tenant/gravar.ts`), com o usuário que SAIU DA SESSÃO conferida pela action. Quem escreve pela API
--     de dados tem sessão, então não troca o autor (caso C1494).
-- `fn_auditoria`, comum às outras tabelas, não é tocada. As linhas antigas NÃO mudam: seguem sem cliente e sem autor.
-- O administrador da plataforma passa a ler as linhas novas dentro do cliente (assumindo-o), como nas outras tabelas.
-- Janela entre banco e aplicativo: aplicar ANTES do aplicativo novo; o antigo segue salvando, com o cliente e sem o autor.
-- Desfazer: recriar `trg_audit_tenant` com `public.fn_auditoria()` e apagar `public.fn_auditoria_tenant()`.
-- Teste: C1493 a C1495 de db/tests/rls_isolation_test.sql.

create function public.fn_auditoria_tenant() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
begin
  insert into public.auditoria (tenant_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (
    case when tg_op <> 'DELETE' then new.id end,
    coalesce(auth.uid(), nullif(current_setting('app.autor', true), '')::uuid),
    tg_op,
    tg_table_name,
    coalesce(new.id, old.id),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;
revoke all on function public.fn_auditoria_tenant() from public, anon, authenticated;

drop trigger trg_audit_tenant on public.tenant;
create trigger trg_audit_tenant after insert or delete or update on public.tenant
  for each row execute function public.fn_auditoria_tenant();
