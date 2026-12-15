-- 0183_ficha_exclusao_so_admin: ficha de ensaio JÁ DECIDIDA só pode ser apagada pelo administrador do cliente.
--
-- Decisão do dono: o gestor deixa de poder apagar ficha decidida (até aqui gestor e administrador apagavam; só o
-- operador era barrado em status final, por `fn_ficha_trava_final`). Rascunho segue apagável por quem apaga hoje.
--
-- "Decidida" (definição exata, em `ficha_ja_decidida`):
--   * qualquer status diferente de `rascunho` (em_coleta, em_ensaio, validado, reprovado, repetido, descartado); OU
--   * ficha que já tem algum evento em `ficha_decisao` (inclui o rascunho que já mudou de status e voltou).
-- Rascunho nunca mexido (sem evento) NÃO é decidido. Limite conhecido: o histórico de decisões começou na 0182;
-- um rascunho que mudou de status ANTES dela, sem evento, é tratado como rascunho nunca decidido.
--
-- Como: gatilho BEFORE DELETE na ficha, no padrão de `fn_ficha_trava_final` (dono do banco e funções do dono passam
-- por `fn_chamador_privilegiado`; os demais precisam de `is_tenant_admin()`, que já resolve o cliente assumido do
-- administrador da plataforma). A função é do tipo "invoker" de propósito: com `security definer` a checagem de dono
-- do banco enxergaria sempre o dono. A leitura de `ficha_decisao` (fechada por RLS a quem não vê relatórios) fica
-- numa função `security definer` à parte, `ficha_ja_decidida`, que só responde sim ou não sobre UMA ficha que o
-- chamador já enxerga (RLS da ficha); não devolve dado.
--
-- Exclusão lógica (`excluido_em`): não é caminho real para usuário logado (a política de leitura recusa o UPDATE que
-- marca a linha, 42501, até do administrador do cliente; só o dono do banco marca). Não há gatilho para ela; o caso
-- C758 da suíte trava essa premissa.
--
-- Eventos de `ficha_decisao`: continuam depois do apagamento (0182 não tem chave estrangeira para a ficha).
-- Auditoria: `trg_audit_ficha` já grava o DELETE com `auth.uid()` como autor (C755).
-- Não apaga nem altera dado nenhum.

create or replace function public.ficha_ja_decidida(p_ficha uuid, p_status text) returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select p_status is distinct from 'rascunho'
      or exists (select 1 from public.ficha_decisao d where d.ficha_id = p_ficha)
$$;
revoke all on function public.ficha_ja_decidida(uuid, text) from public, anon;
grant execute on function public.ficha_ja_decidida(uuid, text) to authenticated;

comment on function public.ficha_ja_decidida(uuid, text) is
  'Ficha decidida = status diferente de rascunho OU com evento em ficha_decisao. Usada pela trava de exclusão (fn_ficha_exclusao_so_admin).';

create or replace function public.fn_ficha_exclusao_so_admin() returns trigger
    language plpgsql
    set search_path to 'public'
    as $$
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return old;
  end if;
  if public.ficha_ja_decidida(old.id, old.status) and not public.is_tenant_admin() then
    raise exception 'Ficha já decidida (status "%" ou com decisão registrada): só o administrador do cliente apaga.', old.status
      using errcode = '42501';
  end if;
  return old;
end $$;
revoke all on function public.fn_ficha_exclusao_so_admin() from public, anon, authenticated;

create trigger trg_ficha_exclusao_so_admin before delete on public.ficha_en_saio
  for each row execute function public.fn_ficha_exclusao_so_admin();
