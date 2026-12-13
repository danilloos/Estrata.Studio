import { resolverRefCamada } from "@/lib/sondagem/ensaios";
import { getActiveObraContext } from "@/lib/auth";
import { listEnsaios, listLotesForEnsaioSelect, listProjetosDosagemForEnsaioSelect } from "@/lib/ensaio/queries";
import type { EnsaioFormValues } from "@/lib/ensaio/schema";
import {
  isEnsaioEtapaFilterValue,
  isEnsaioParecerFilterValue,
} from "@/lib/ensaio/status";
import { listEquipamentosComTipos } from "@/lib/equipamento/queries";
import { listEstudosSoloForEnsaioSelect } from "@/lib/estudo_solo/queries";
import { listEstudosConcretoForEnsaioSelect } from "@/lib/estudo_concreto/queries";
import { listPontosForEnsaioSelect } from "@/lib/jazida/queries";
import { listAmostrasForEnsaioSelect } from "@/lib/jazida_amostragem/queries";
import { parsePageParam } from "@/lib/domain/pagination";
import {
  listEnsaiosCampo,
  listAplicacoesForSelect,
} from "@/lib/ensaio_campo/queries";
import { isTipoEnsaioCampo } from "@/lib/ensaio_campo/status";
import { getLimiteEfetivo } from "@/lib/limite_aceite/queries";
import { EnsaiosTabs } from "./EnsaiosTabs";

/**
 * Tela 11 — Ensaios: Laboratório + Campo em abas (T-23 + T-30, unificado T-95).
 *
 * Server Component que busca as duas listas (RLS filtra por obra ativa do
 * cookie) em paralelo e passa pro wrapper client `EnsaiosTabs`. Revalidação
 * automática após Server Actions (`createEnsaioAction`/`createEnsaioCampoAction`
 * — revalidatePath em cada `actions.ts`).
 *
 * **T-95 (revisão do menu lateral)**: "Ensaios" e "Ensaios de campo" eram 2
 * itens de menu pro MESMO nó da cadeia de rastreabilidade (pós-Aplicação),
 * só variando a origem do dado (`ensaio` vs `ensaio_campo`) — unificados
 * numa página com abas, mesmo padrão do `InsumosPanel` (T-93). `/ensaios_campo`
 * agora redireciona pra cá (308, preserva links/bookmarks existentes).
 *
 * Cadeia de rastreabilidade: NF-e → Lote → Aplicação → **Ensaio** (aba
 * Laboratório) / **Ensaio de campo** (aba Campo) → Medição.
 *
 * **Misto de escopos:** `ensaio`/`ensaio_campo`/`lote_usinagem` filtram por
 * `obra_id` (obra ativa), mas `projeto_dosagem` PERMANECE com `project_id`
 * (catálogo no nível concessão). Por isso `getActiveObraContext()` devolve
 * ambos os IDs.
 */
export default async function EnsaiosPage(
  props: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const { obraId, projetoId } = await getActiveObraContext();
  const page = parsePageParam(searchParams);
  // T-49: a aba Campo precisa do SEU param. As abas não colidem no client
  // (Radix só monta a ativa), mas o `Promise.all` abaixo carrega as duas
  // listagens no servidor — com um param único, paginar uma paginaria a
  // query da outra junto, em silêncio.
  const pageCampo = parsePageParam(searchParams, "pageCampo");
  const tipoCampoRaw =
    typeof searchParams.tipoCampo === "string" ? searchParams.tipoCampo : "todos";
  const filtroTipoCampo = isTipoEnsaioCampo(tipoCampoRaw) ? tipoCampoRaw : "todos";
  const etapaRaw = typeof searchParams.etapa === "string" ? searchParams.etapa : "todos";
  const parecerRaw = typeof searchParams.parecer === "string" ? searchParams.parecer : "todos";
  const filtroEtapa = isEnsaioEtapaFilterValue(etapaRaw) ? etapaRaw : "todos";
  const filtroParecer = isEnsaioParecerFilterValue(parecerRaw) ? parecerRaw : "todos";

  // T-127 — deep-link "Registrar ensaio" vindo do detalhe da jazida (Pontos de
  // coleta / Amostragem). Mesmo padrão T-16.y do /lotes/[id]: validação
  // server-side autoritativa — ref_tipo restrito aos 2 novos valores e ref_id
  // obrigatório; URL stale/inválida simplesmente não pré-preenche (form abre
  // limpo, zod revalida no submit). Sem lockRef: o alvo continua editável.
  const refTipoRaw = typeof searchParams.ref_tipo === "string" ? searchParams.ref_tipo : "";
  const refIdRaw = typeof searchParams.ref_id === "string" ? searchParams.ref_id : "";
  const refLabelRaw = typeof searchParams.ref_label === "string" ? searchParams.ref_label : "";
  let ensaioInitialValues: Partial<EnsaioFormValues> | undefined;
  if (
    searchParams.action === "addEnsaio" &&
    (refTipoRaw === "ponto_coleta" || refTipoRaw === "amostra") &&
    refIdRaw
  ) {
    ensaioInitialValues = {
      // Caracterização do material da jazida — defaults editáveis, não lock.
      familia: "solos_agregados",
      etapa: "laboratorio",
      ref_tipo: refTipoRaw,
      ref_id: refIdRaw,
      ref_label: refLabelRaw,
    };
  }

  // T-193 — "Registrar ensaio" vindo de uma camada de sondagem. Diferente da jazida,
  // o alvo vem TRAVADO e o rótulo é resolvido no servidor (a camada precisa existir
  // e ser visível ao usuário); URL inválida não pré-preenche nada.
  let lockRefSondagem: string | undefined;
  if (searchParams.action === "addEnsaio" && refTipoRaw === "sondagem_camada" && refIdRaw) {
    const camada = await resolverRefCamada(refIdRaw);
    if (camada) {
      ensaioInitialValues = {
        familia: "solos_agregados",
        etapa: "laboratorio",
        ref_tipo: "sondagem_camada",
        ref_id: refIdRaw,
        ref_label: camada.rotulo,
      };
      lockRefSondagem = `Ensaio vinculado à camada ${camada.rotulo}.`;
    }
  }

  const [
    { rows: ensaiosLab, total },
    lotes,
    projetosDosagem,
    equipamentos,
    estudosSolo,
    estudosConcreto,
    pontosColeta,
    amostras,
    ensaiosCampo,
    aplicacoes,
    limiteMetaGc,
  ] = await Promise.all([
    listEnsaios(obraId, {
      page,
      etapa: filtroEtapa === "todos" ? undefined : filtroEtapa,
      parecer: filtroParecer === "todos" ? undefined : filtroParecer,
    }),
    listLotesForEnsaioSelect(obraId),
    listProjetosDosagemForEnsaioSelect(projetoId ?? ""),
    listEquipamentosComTipos(),
    listEstudosSoloForEnsaioSelect(),
    listEstudosConcretoForEnsaioSelect(),
    listPontosForEnsaioSelect(),
    listAmostrasForEnsaioSelect(),
    listEnsaiosCampo(obraId, {
      page: pageCampo,
      tipo: filtroTipoCampo === "todos" ? undefined : filtroTipoCampo,
    }),
    listAplicacoesForSelect(obraId),
    getLimiteEfetivo(obraId, "meta_gc"),
  ]);

  return (
    <div className="space-y-4 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <header>
        <h1 className="font-sans font-bold text-forest-ink text-xl">Ensaios</h1>
        <p className="text-app-body text-lichen mt-0.5">
          Input de resultados — laboratório (usinagem, dosagem, estudos) e
          campo (corpo de prova extraído em pista).
        </p>
      </header>

      <EnsaiosTabs
        laboratorio={{
          rows: ensaiosLab,
          page,
          total,
          filtroEtapa,
          filtroParecer,
          lotes,
          projetosDosagem,
          equipamentos,
          estudosSolo,
          estudosConcreto,
          pontosColeta,
          amostras,
          initialValues: ensaioInitialValues,
          lockRef: Boolean(lockRefSondagem),
          lockRefTexto: lockRefSondagem,
          defaultOpen: Boolean(ensaioInitialValues),
        }}
        campo={{
          rows: ensaiosCampo.rows,
          page: pageCampo,
          total: ensaiosCampo.total,
          filtroTipo: filtroTipoCampo,
          aplicacoes,
          metaGc: limiteMetaGc.min_percent,
        }}
      />
    </div>
  );
}
