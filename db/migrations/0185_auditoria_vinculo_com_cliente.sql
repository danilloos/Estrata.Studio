-- 0185_auditoria_vinculo_com_cliente: a mudança de vínculo de um usuário com um projeto (`projeto_membership`) sai na
-- trilha `auditoria` COM a marca do cliente.
--
-- Defeito: `projeto_membership` não tem coluna `tenant_id` (só user_id, projeto_id e papel); o gatilho comum
-- `fn_auditoria` lê o cliente da própria linha e gravava NULO. O administrador do cliente só lê linhas do seu cliente
-- (`auditoria_select`), então não via nenhuma mudança de vínculo; só o administrador da plataforma via.
--
-- Correção: função própria para essa tabela, igual à `fn_auditoria` em tudo (mesmos campos, mesmo autor
-- `auth.uid()`), mas com o cliente tirado do PROJETO do vínculo (`projeto.tenant_id`). Só linhas NOVAS ganham a marca:
-- as antigas NÃO são alteradas (a trilha não se mexe). `fn_auditoria`, comum a ~70 tabelas, não é tocada.
-- A entidade da linha continua sem `id` (a tabela tem chave composta), como antes; o usuário e o projeto estão em
-- `antes`/`depois`.
-- Teste: C760 e C761 de db/tests/rls_isolation_test.sql.

create or replace function public.fn_auditoria_projeto_membership() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_tenant uuid;
begin
  select p.tenant_id into v_tenant from public.projeto p
   where p.id = coalesce(new.projeto_id, old.projeto_id);
  insert into public.auditoria (tenant_id, user_id, acao, entidade_tipo, antes, depois)
  values (v_tenant, auth.uid(), tg_op, tg_table_name, v_old, v_new);
  return coalesce(new, old);
end $$;
revoke all on function public.fn_auditoria_projeto_membership() from public, anon, authenticated;

drop trigger trg_audit_projeto_membership on public.projeto_membership;
create trigger trg_audit_projeto_membership after insert or delete or update on public.projeto_membership
  for each row execute function public.fn_auditoria_projeto_membership();
