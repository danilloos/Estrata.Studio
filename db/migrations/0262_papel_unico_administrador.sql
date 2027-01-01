-- 0262_papel_unico_administrador: Proprietário e Administrador da concessão viram um papel só.
--
-- Decisão do dono: os dois papéis faziam a mesma coisa em todas as ações. Quem era 'owner' passa a 'admin' e mantém tudo o que podia.
-- O valor continua no tipo `user_role` e nas funções que o citam (o Postgres não remove valor de enum); a restrição impede que volte a ser usado.

update public.projeto_membership set role = 'admin' where role = 'owner';

alter table public.projeto_membership
  add constraint projeto_membership_sem_owner check (role <> 'owner');
