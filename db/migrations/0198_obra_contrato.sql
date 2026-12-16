-- 0198_obra_contrato: a obra ganha o campo `contrato` (decisão do dono, 2026-12-16).
--
-- Texto curto e opcional: o número ou a referência do contrato da obra. A ficha de ensaio aberta pelo assistente nasce com
-- ele; sem contrato na obra a ficha segue "A definir". Antes não havia contrato em lugar nenhum da obra (só
-- `obra_empreiteira.contrato_numero`, que é por empreiteira, e `limite_aceite.contrato_ref`, que é do limite).
--
-- O que acompanha a coluna:
--   - Limite de tamanho por CHECK (1 a 120 caracteres úteis), no mesmo estilo de `localizacao_estudo_ref`. Vazio vira nulo na action.
--   - Acesso: `obra` usa privilégio de TABELA (sem privilégio por coluna) e as políticas de linha de sempre. Quem edita obra
--     (administrador do cliente) edita o contrato; gestor, leitor e outro cliente não. Nada a conceder ou revogar aqui.
--   - Trilha: gatilho de auditoria só quando o contrato muda (como o da localização do acesso), guardando antes e depois.
--   - Obra dividida por TH (`obra_dividir_por_th`, na 0001, não copia o contrato): gatilho de INSERT herda o contrato da obra de
--     origem quando a nova não traz o próprio.
--   - Visões: nenhuma visão lê `obra.*`; não há o que recriar.
-- Teste: C874 a C878 de db/tests/rls_isolation_test.sql; paridade em app/lib/__tests__/obra_contrato_sql.test.ts.

alter table public.obra
  add column contrato text;

alter table public.obra
  add constraint obra_contrato_tamanho
  check (contrato is null or length(btrim(contrato)) between 1 and 120);

comment on column public.obra.contrato is 'Número ou referência do contrato da obra (texto curto, opcional, 1 a 120 caracteres). A ficha de ensaio aberta pelo assistente nasce com ele.';

create trigger trg_audit_obra_contrato
  after update of contrato on public.obra
  for each row
  when (old.contrato is distinct from new.contrato)
  execute function public.fn_auditoria();

create or replace function public.obra_contrato_herdar() returns trigger
    language plpgsql
    set search_path to 'public'
    as $$
begin
  if new.contrato is null and new.obra_origem_id is not null then
    select o.contrato into new.contrato from public.obra o where o.id = new.obra_origem_id;
  end if;
  return new;
end $$;

create trigger trg_obra_contrato_herdar
  before insert on public.obra
  for each row
  execute function public.obra_contrato_herdar();
