-- ============================================================================
-- 0222_superficie_anulada_visivel_admin.sql — Superfície topográfica: o administrador do cliente passa a ler a superfície anulada e os arquivos dela.
-- ============================================================================
-- O que muda: a política de leitura de `superficie` (troca) e as de `superficie_bloco` e `superficie_ladrilho` (troca, para NÃO abrirem o que a de `superficie` abre). Nenhuma tabela, coluna,
--   função, privilégio ou regra de escrita muda. Reaplicável: `drop policy if exists` + `create policy`.
-- Por que: a soma do teto de pontos do cliente (0216) conta os arquivos de superfície anulada. Sem ver a anulada, o administrador via um uso do teto menor que o real e não achava o arquivo que
--   ocupava a cota. Decisão do dono: o administrador do cliente enxerga a anulada, marcada como anulada. Os demais usuários continuam sem ver.
-- O que a política nova abre, exatamente.
--   · `superficie`: o administrador do cliente (`is_tenant_admin()`, a mesma condição que `fn_superficie_contexto` e as funções de escrita usam) lê também a linha anulada, dentro do próprio
--     cliente e das concessões que alcança (`user_project_ids()`). Quem não é administrador segue lendo só a superfície publicada e não anulada.
--   · `superficie_arquivo` (política NÃO trocada): ela já exige `superficie_id in (select s.id from public.superficie s)`, a subconsulta passa pela política de `superficie`; então o administrador
--     ganha, por consequência, as linhas de arquivo da superfície anulada (todas as fases, como já via nas outras). Operador e leitor não ganham nada.
--   · `superficie_bloco` e `superficie_ladrilho`: pela mesma consequência, a política antiga passaria a mostrar ao administrador os blocos e ladrilhos de arquivo completo de superfície anulada.
--     Isto é fechado aqui: as duas políticas ganham a condição `superficie_id in (select s.id from public.superficie s where s.anulada_em is null)`. Blocos e ladrilhos da anulada seguem invisíveis
--     para todos (a tela não precisa deles).
-- O que NÃO muda. `fn_superficie_contexto(p, false)` (usada por `superficie_cota_no_ponto`, `superficie_secao_no_km` e `superficie_resumo`) já escreve `anulada_em is null` na própria consulta e não
--   depende da política para esconder a anulada: as três funções seguem recusando a anulada com 42501, também para o administrador. Nenhuma outra função ou consulta do aplicativo lista superfície
--   para uso (só a tela `/admin/superficies` e o comando de carga, que usa a conexão do dono).
-- Como desfazer: recolocar as três políticas pelo texto da 0215 (`anulada_em is null and (estado = 'publicada' or admin)` em `superficie`; sem a condição nova em bloco e ladrilho).
-- ============================================================================

-- Superfície: o administrador lê tudo do cliente e das concessões que alcança, anulada inclusive; os demais, só a publicada e não anulada.
drop policy if exists superficie_select on public.superficie;
create policy superficie_select on public.superficie for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids())
         and ((select public.is_tenant_admin()) or (anulada_em is null and estado = 'publicada')));

-- Bloco: só arquivo completo, de superfície NÃO anulada (a subconsulta de arquivo passa a incluir a anulada para o administrador; a condição de `anulada_em` fecha isso).
drop policy if exists superficie_bloco_select on public.superficie_bloco;
create policy superficie_bloco_select on public.superficie_bloco for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids())
         and superficie_id in (select s.id from public.superficie s where s.anulada_em is null)
         and arquivo_id in (select a.id from public.superficie_arquivo a where a.fase = 'completo'));

-- Ladrilho: igual à da 0215, mais a superfície não anulada. (`arquivo_id` nulo segue o aviso da 0215: nunca grave ladrilho sem arquivo antes de o arquivo estar completo.)
drop policy if exists superficie_ladrilho_select on public.superficie_ladrilho;
create policy superficie_ladrilho_select on public.superficie_ladrilho for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids())
         and superficie_id in (select s.id from public.superficie s where s.anulada_em is null)
         and (arquivo_id is null or arquivo_id in (select a.id from public.superficie_arquivo a where a.fase = 'completo')));
