-- 0240_laboratorio_le_decisao: o laboratório lê as decisões das fichas que ele preenche (decisão do dono, 2026-12-27).
--
-- Por quê: a ficha reprovada ou devolvida voltava ao laboratório sem o motivo. A trava da 0226 fechava `ficha_decisao` para ele.
--   - Ler: só decisão de ficha que ele já enxerga (as da concessão dele), com a justificativa. O nome de quem decidiu continua
--     fechado para ele em `app_user`; a tela mostra um rótulo neutro.
--   - Escrever: nada muda. Só o gatilho da ficha grava aqui.
--   - Fiscal da usina, apontador e outra concessão continuam sem ler.
-- Mesmo desenho da emissão de ficha (0228). Volta: recriar as duas políticas como na 0182 e na 0226.
-- Teste: C1331, C1332, C1339, C1506 a C1508 de db/tests/rls_isolation_test.sql.

drop policy so_quem_ve_relatorios on public.ficha_decisao;
create policy so_quem_ve_relatorios on public.ficha_decisao as restrictive for select to authenticated
  using (
    obra_id in (select public.pode_ver_relatorios_obra_ids())
    or obra_id in (select public.laboratorio_obra_ids())
  );

drop policy laboratorio_sem_leitura on public.ficha_decisao;
create policy laboratorio_sem_leitura on public.ficha_decisao as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()) or ficha_id in (select f.id from public.ficha_en_saio f));
