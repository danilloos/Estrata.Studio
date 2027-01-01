import { listAccessibleObras, podeEscrever, requireActiveObra, SO_CONSULTA } from "@/lib/auth";
import { CadastrosPendentes } from "@/components/cadastro/CadastrosPendentes";
import { cadastrosPendentes } from "@/lib/cadastro/pendentes";
import { listUsinasCRUD } from "@/lib/usina/queries";
import { listNfesPendentesEnsaio, getNfeById } from "@/lib/nfe/queries";
import { listFeCodes, FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import {
  UsinaEnsaiosWizard,
  type UsinaOption,
  type NfeOption,
  type FeOption,
} from "./UsinaEnsaiosWizard";

/**
 * Tela — Funil control-usina (2026-08-24): recebimento de carga de
 * ligante/emulsão na usina, separado do funil geral Control (que é
 * trecho/etapa-based, contexto de rodovia — não faz sentido pra usina).
 *
 * Parte de uma NF-e de ligante/emulsão pendente de ensaio (FE14/15/17,
 * familia="ligantes") — a ficha nasce vinculada à NF-e (`ficha_en_saio.
 * nfe_id`, migration 0049).
 *
 * A saída de lote (FE18/20) NÃO tem entrada manual aqui — é automática:
 * liberar o lote (`/lotes/[id]`) já abre as fichas + o card de tarefa pro
 * técnico responsável da usina (`lib/lote/queries.ts:updateLoteStatus`).
 *
 * Obra = a ativa (cookie/topbar) — mesmo padrão das telas irmãs do CYCLE
 * (/nfe, /lotes), diferente do funil geral (que tem
 * select de obra próprio pra suportar entrada por QR de qualquer lugar).
 */
export default async function UsinaEnsaiosPage(
  props: {
    searchParams?: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const primeiro = (v: string | string[] | undefined): string | undefined =>
    Array.isArray(v) ? v[0] : v;

  const obraId = await requireActiveObra();
  if (!(await podeEscrever(obraId))) {
    return (
      <div className="max-w-[640px] mx-auto px-4 py-5 lg:py-6">
        <p className="rounded-lg border border-subtle bg-paper p-4 text-app-body text-lichen" data-testid="so-consulta">
          {SO_CONSULTA}
        </p>
      </div>
    );
  }
  const usinaParam = primeiro(searchParams?.usina);
  const nfeIdParam = primeiro(searchParams?.nfeId);

  const [obras, usinasRaw] = await Promise.all([
    listAccessibleObras(),
    listUsinasCRUD(obraId),
  ]);

  const obraNome = obras?.find((o) => o.id === obraId)?.nome ?? "Obra ativa";
  const usinas: UsinaOption[] = usinasRaw
    .filter((u) => u.ativo)
    .map((u) => ({ id: u.id, nome: u.nome }));

  // Entrada única a partir da NF-e (unificação 2026-08-27, `NfeDetalhe`
  // "Análise do material" → `?nfeId=`): pula usina+seleção de NF-e — já
  // sabemos exatamente qual NF-e. `abrirFichaRecebimentoAction` só precisa
  // de obraId+nfeId+feCode, nunca usou usinaId.
  let nfeFixa: NfeOption | null = null;
  if (nfeIdParam) {
    const nf = await getNfeById(nfeIdParam, obraId);
    if (nf) {
      nfeFixa = {
        id: nf.id,
        numero: nf.numero,
        dataChegada: nf.data_chegada ?? nf.data_nf,
        quantidadeT: nf.quantidade_t,
        liganteNome: nf.ligante_nome ?? "—",
        liganteCodigo: nf.ligante_codigo ?? "",
      };
    }
  }

  const cadastros = usinas.length === 0 && !nfeFixa ? await cadastrosPendentes(obraId) : [];

  let nfes: NfeOption[] = [];
  if (usinaParam && !nfeFixa) {
    const rows = await listNfesPendentesEnsaio(obraId, usinaParam);
    nfes = rows.map((n) => ({
      id: n.id,
      numero: n.numero,
      dataChegada: n.data_chegada ?? n.data_nf,
      quantidadeT: n.quantidade_t,
      liganteNome: n.ligante_nome,
      liganteCodigo: n.ligante_codigo,
    }));
  }

  const feCodesLigante: FeOption[] = listFeCodes()
    .filter((code) => FICHA_CATALOG[code]?.familia === "ligantes")
    .map((code) => ({ code, label: FICHA_CATALOG[code]?.titulo ?? code }));

  return (
    <div className="max-w-[640px] mx-auto px-4 py-5 lg:py-6 space-y-4">
      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">
          Recebimento de Carga — Usina
        </h1>
        <p className="text-app-body text-lichen mt-0.5">
          Ensaio de caracterização de ligante/emulsão a partir da NF-e —{" "}
          {obraNome}. A saída de lote (FE18/FE20) abre sozinha quando o lote
          é liberado.
        </p>
      </header>

      <CadastrosPendentes pendencias={cadastros} obraId={obraId} tipos={["sem_usina"]} />
      <UsinaEnsaiosWizard
        obraId={obraId}
        usinas={usinas}
        usinaSelecionada={usinaParam ?? ""}
        nfes={nfes}
        feCodesLigante={feCodesLigante}
        nfeFixa={nfeFixa}
      />
    </div>
  );
}
