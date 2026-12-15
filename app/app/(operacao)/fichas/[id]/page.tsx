import { EXPORTERS } from "@/lib/export/excel";
import { notFound } from "next/navigation";
import { exigirVerRelatorios, requireUser, resolveUserContext } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase-server";
import {
  getFichaById,
  listVersoesByFichaId,
  listEquipamentosDaFicha,
  listDecisoesByFichaId,
} from "@/lib/ficha/queries";
import { ehValidadorFicha, feLigaLote } from "@/lib/ficha/status";
import { listLotesParaFicha } from "@/lib/lote/detalhe/queries";
import { brutoDeProjeto, valoresDeProjeto, listarFe02Validadas, resolverFe02Ref } from "@/lib/ficha/valores_projeto";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import { getLimitesFichaFlatValues } from "@/lib/limite_aceite/ficha_gates";
import { FichaDetalhe } from "./FichaDetalhe";
import { GradeFichaPanel } from "./grade/GradeFichaPanel";
import { HistoricoDecisoes } from "./HistoricoDecisoes";

/**
 * Tela — Detalhe da Ficha de Ensaio (T-40.0 + T-40.B Phase 2c migração).
 *
 * **Migração T-40.B Phase 2c (2026-08-05):** `/fichas/[id]` é a rota canônica.
 * Wave 1 FEs (FE02/FE17/FE19/FE20/FE22/FE33/FE34 — `getSpec()` responde)
 * renderizam `<GradeFichaPanel>` (Excel-like editor do spec §6.5). Demais FEs
 * (Wave 2+) fazem fallback para `<FichaDetalhe>` server-only legacy até serem
 * catalogadas.
 *
 * Antes: `/fichas/[id]` sempre renderizava FichaDetalhe (read-only); grade
 * ficava em `/fichas/[id]/grade` rota paralela. Agora: uma URL só, melhor UX.
 * `/fichas/[id]/grade` agora faz redirect 308 → `/fichas/[id]` (mantida para
 * links existentes e testes Playwright).
 *
 * Server Component — busca ficha + versões + userCtx em paralelo (Promise.all).
 * RLS filtra por tenant+obra automaticamente. `notFound()` se null.
 *
 * Trilha de rastreabilidade:
 *   - Upstream: ensaio_id (FK lógica para `ensaio`), projeto_dosagem_id,
 *     lote_usinagem_id.
 *   - Downstream: versões históricas (timeline auditoria jsonb).
 */
export default async function FichaDetalhePage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  // P-04: ficha é "Ver relatórios" — fiscal da usina e apontador voltam para /home.
  const obraId = await exigirVerRelatorios();
  const params = await props.params;
  const user = await requireUser();
  const { id } = params;

  const [ficha, versoes, equipamentos, historico] = await Promise.all([
    getFichaById(id, obraId),
    listVersoesByFichaId(id),
    listEquipamentosDaFicha(id),
    listDecisoesByFichaId(id),
  ]);
  const secaoDecisoes = <HistoricoDecisoes decisoes={historico.decisoes} desde={historico.desde} />;

  // 404 real — RLS já filtrou; null significa "não existe OU não acessível".
  if (!ficha) {
    notFound();
  }

  // Role gate server-side (botão Validar da grade e ações de status do detalhe — T-272 F11).
  // Em erro de RPC, resolveUserContext retorna false (deny by default).
  const supabase = await createServerClient();
  const userCtx = await resolveUserContext(supabase, user.id, obraId);
  const podeValidar = ehValidadorFicha(userCtx);

  // Wave 1 — GradeFichaPanel (Excel-like editor).
  const spec = getSpec(ficha.fe_code, ficha.variante ?? undefined);
  if (spec) {

    // T-91/T-182: gates de aprovação configuráveis por obra (FE20, FE19…) —
    // resolvido aqui (server) pro recalc live client-side; a action de
    // save resolve o MESMO valor de forma independente (defense in depth).
    const limitesConfig = await getLimitesFichaFlatValues(ficha.fe_code, obraId, ficha.variante);

    // S3a.4: valor de projeto do traço ligado à ficha (trava o campo na grade).
    // Só o traço entra aqui: a trava dos valores da FE02 de referência sai da FE02
    // escolhida na grade (DECISÃO-58), senão "Digitar manualmente" nunca destravaria.
    const valoresProjeto = await valoresDeProjeto(ficha.fe_code, ficha.projeto_dosagem_id);
    // T-245: curva de projeto do traço (FE20) trava a tabela de resultado bruto.
    const brutoProjeto = await brutoDeProjeto(ficha.fe_code, ficha.projeto_dosagem_id);
    // S3b.3: FE04 escolhe a FE02 validada da obra como referência.
    const fe02Opcoes = ficha.fe_code === "FE04" ? await listarFe02Validadas(obraId) : undefined;
    const fe02RefInvalida = (
      await resolverFe02Ref(ficha.fe_code, ficha.atributos?.fe02_ref_id, obraId)
    ).invalida;

    // T-227 S4.8: lotes da obra para o seletor "Lote" (só FE20/FE22).
    const lotesOpcoes = feLigaLote(ficha.fe_code) ? await listLotesParaFicha(obraId, ficha.lote_usinagem_id) : undefined;

    return (
      <>
      <GradeFichaPanel
        lotesOpcoes={lotesOpcoes}
        ficha={ficha}
        versoes={versoes}
        podeValidar={podeValidar}
        excelDisponivel={ficha.fe_code in EXPORTERS}
        equipamentos={equipamentos}
        limitesConfig={limitesConfig}
        valoresProjeto={valoresProjeto}
        brutoProjeto={brutoProjeto}
        fe02Opcoes={fe02Opcoes}
        fe02RefInvalida={fe02RefInvalida}
      />
      {secaoDecisoes}
      </>
    );
  }

  // Wave 2+ fallback — FichaDetalhe server-only (read-only legado).
  return (
    <>
      <FichaDetalhe ficha={ficha} versoes={versoes} equipamentos={equipamentos} podeValidar={podeValidar} />
      {secaoDecisoes}
    </>
  );
}
