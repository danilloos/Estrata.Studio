import { getActiveObraContext, podeGerirAplicacao } from "@/lib/auth";
import { listUsinas } from "@/lib/usina/queries";
import { listLotesForAplicacaoSelect, listPeriodosParaAplicacao } from "@/lib/trecho/aplicacao/queries";
import { AplicacaoCampoWizard } from "../AplicacaoCampoWizard";

/**
 * /campo/aplicar (T-30) — wizard de registro de aplicação CBUQ, passo a
 * passo, para o track de campo (375–768px). Chegada normal: link
 * "Registrar aplicação (sem vínculo)" em /campo, ou CTA de
 * `CampoConsulta` após resolver o ticket QR (`?loteId=`).
 */
export default async function CampoAplicarPage(
  props: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const { obraId } = await getActiveObraContext();
  const loteIdInicial =
    typeof searchParams.loteId === "string" && searchParams.loteId
      ? searchParams.loteId
      : undefined;

  // 0204 (fatia 6): cadastro manual é só do gestor e do administrador; no campo a aplicação nasce da descarga.
  if (!(await podeGerirAplicacao(obraId))) {
    return (
      <div className="p-4 max-w-[560px] mx-auto">
        <p className="rounded-lg border border-subtle bg-paper p-4 text-app-body text-lichen" data-testid="so-consulta">
          Só o gestor da obra ou o administrador cadastra a aplicação à mão. No campo, a aplicação nasce da descarga.
        </p>
      </div>
    );
  }

  const [usinas, lotes, periodos] = await Promise.all([
    listUsinas(obraId),
    listLotesForAplicacaoSelect(obraId),
    listPeriodosParaAplicacao(obraId),
  ]);

  return (
    <div className="p-4 max-w-[560px] mx-auto" data-testid="campo-aplicar-page">
      <header className="mb-3">
        <h1 className="font-sans font-bold text-forest-ink text-xl">
          Registrar aplicação
        </h1>
      </header>
      <AplicacaoCampoWizard
        lotes={lotes}
        usinas={usinas}
        periodos={periodos}
        loteIdInicial={loteIdInicial}
      />
    </div>
  );
}
