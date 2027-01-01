/**
 * Tela — Detalhe da jazida (Fase 5): edição + mapa/pontos/camadas/fotos +
 * histórico de caracterização (estudos vinculados).
 */

import { notFound } from "next/navigation";
import Link from "next/link";
import { BackLink } from "@/components/ui/BackLink";
import { CadastroLeitura } from "@/components/ui/CadastroLeitura";
import { AvisoCancelado } from "@/components/cancelamento/AvisoCancelado";
import { CancelarRegistro } from "@/components/cancelamento/CancelarRegistro";
import {
  getJazidaById,
  listPontosByJazida,
  listEstudosByJazida,
  listEnsaiosByJazidaRef,
} from "@/lib/jazida/queries";
import { podeGerirJazida } from "@/lib/auth";
import { formatDate } from "@/lib/domain/format";
import { JAZIDA_CONFIANCA_LABEL, JAZIDA_TIPO_LABEL } from "@/lib/jazida/schema";
import { derivarPonte } from "@/lib/jazida/ponte";
import { listFornecedores } from "@/lib/fornecedor/queries";
import {
  listEtapasByJazida,
  listEvidenciaStatusByJazida,
  listEvidenciasByJazida,
  listNcsByJazida,
  getAnaliseAtiva,
} from "@/lib/jazida_ciclo/queries";
import { etapaParaNumero } from "@/lib/jazida_ciclo/schema";
import type { ContextoAplicabilidade, OrigemJazida } from "@/lib/domain/jazida_catalogo";
import {
  listMalhasByJazida,
  listAmostrasByJazida,
} from "@/lib/jazida_amostragem/queries";
import { JazidaFormPanel } from "../JazidaFormPanel";
import { PontosColetaPanel } from "../PontosColetaPanel";
import { EstudosJazidaPanel } from "../EstudosJazidaPanel";
import { JazidaDetalheTabs } from "../JazidaDetalheTabs";
import { MalhaEtapa2Panel } from "../MalhaEtapa2Panel";
import { AmostragemPanel, type CamadaAproveitavel } from "../AmostragemPanel";

export default async function JazidaDetalhePage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const jazida = await getJazidaById(params.id);
  if (!jazida) notFound();

  const [
    pontos,
    estudos,
    fornecedores,
    etapas,
    evidenciasStatus,
    evidencias,
    ncs,
    analiseAtiva,
    podeGerir,
    malhas,
    amostras,
    ensaiosRef,
  ] = await Promise.all([
    listPontosByJazida(params.id),
    listEstudosByJazida(params.id),
    listFornecedores(),
    listEtapasByJazida(params.id),
    listEvidenciaStatusByJazida(params.id),
    listEvidenciasByJazida(params.id),
    listNcsByJazida(params.id),
    getAnaliseAtiva(params.id),
    podeGerirJazida(),
    listMalhasByJazida(params.id),
    listAmostrasByJazida(params.id),
    listEnsaiosByJazidaRef(params.id),
  ]);

  // Jazida cancelada abre só para consulta.
  const isAdmin = podeGerir && !jazida.cancelado_em;

  /** T-127 — ponte ensaio↔camada: derivação na leitura (pura). Ensaios FE02/
   * FE20 vinculados a pontos/amostras alimentam o badge da matriz de
   * evidências e o pré-preenchimento de CBR da análise — sem trigger. */
  const ponte = derivarPonte(ensaiosRef);

  /** T-126: camadas com horizonte aproveitável entre TODOS os pontos —
   * é onde amostras podem ser coletadas (3/horizonte, IN §Etapa 2). */
  const camadasAproveitaveis: CamadaAproveitavel[] = pontos.flatMap((p) =>
    p.camadas
      .filter((c) => c.horizonte_aproveitavel)
      .map((c) => ({ id: c.id, label: `${p.codigo} · camada ${c.ordem}` }))
  );

  /**
   * Contexto pra `resolverObrigatoriedade` (catálogo T-119): etapa atual =
   * a mais avançada com linha em `jazida_etapa` (senão 1, ninguém começou);
   * origem deriva de `jazida.tipo` — "pedreira" trata como "jazida" pra fins
   * de matriz (o catálogo só distingue jazida/empréstimo, IN §6 Anexo 2A/2B).
   * `usosPretendidos` fica ausente: `uso_previsto` é texto livre, não a enum
   * que a matriz espera (ver comentário em `MatrizEvidenciasPanel.tsx`).
   */
  const etapaAtual = etapas.length > 0
    ? Math.max(...etapas.map((e) => etapaParaNumero(e.etapa)))
    : 1;
  const origem: OrigemJazida = jazida.tipo === "emprestimo" ? "emprestimo" : "jazida";
  const contexto: ContextoAplicabilidade = { etapaAtual: etapaAtual as 1 | 2 | 3 | 4, origem };

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <BackLink href="/jazidas" label="Jazidas e Pedreiras" />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1
            className="font-display text-app-h1 text-forest-ink"
            data-testid="jazida-detalhe-titulo"
          >
            {jazida.codigo}
            <span className="font-sans font-semibold text-app-card text-lichen ml-2">
              {jazida.nome_curto}
            </span>
          </h1>
          {jazida.municipio && (
            <p className="mt-1 text-app-body text-lichen">
              {[jazida.municipio, jazida.uf].filter(Boolean).join(" · ")}
              {jazida.rodovia ? ` — ${jazida.rodovia}` : ""}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/jazidas/${jazida.id}/campo`}
            className="btn btn-outline btn-sm shrink-0"
            data-testid="jazida-link-ficha-campo"
          >
            Ficha de campo (Etapa 1)
          </Link>
          {isAdmin && (
            <CancelarRegistro
              tabela="jazida"
              id={jazida.id}
              rotulo="Cancelar jazida"
              titulo={`Cancelar a jazida ${jazida.codigo}`}
              efeito="A jazida sai das listas e o cadastro não pode mais ser editado. Os ensaios e estudos já feitos continuam guardados."
            />
          )}
        </div>
      </header>

      <AvisoCancelado registro={jazida} />

      <JazidaDetalheTabs
        cadastro={
          isAdmin ? (
            <JazidaFormPanel
              fornecedores={fornecedores}
              mode="edit"
              jazidaId={jazida.id}
              initial={jazida}
            />
          ) : (
            <CadastroLeitura
              quemEdita="Só o administrador do cliente edita este cadastro."
              campos={[
                ["Tipo", JAZIDA_TIPO_LABEL[jazida.tipo]],
                ["Confiança da localização", JAZIDA_CONFIANCA_LABEL[jazida.confianca_localizacao]],
                ["Rodovia", [jazida.rodovia, jazida.sentido].filter(Boolean).join(" · ")],
                ["Latitude e longitude", [jazida.latitude, jazida.longitude].filter((v) => v !== null).join(" · ")],
                ["Proprietário", jazida.proprietario_nome],
                ["Licença ambiental", jazida.licenca_ambiental_numero],
                ["Validade da licença", jazida.licenca_ambiental_validade && formatDate(jazida.licenca_ambiental_validade)],
                ["Uso previsto", jazida.uso_previsto],
              ]}
            />
          )
        }
        cicloVida={{ jazidaId: jazida.id, etapas, evidencias: evidenciasStatus, isAdmin }}
        matrizEvidencias={{
          jazidaId: jazida.id,
          evidencias,
          contexto,
          contagensEnsaios: ponte.contagens,
        }}
        ncs={{ jazidaId: jazida.id, ncs }}
        analise={{
          jazidaId: jazida.id,
          analiseAtiva,
          evidencias,
          contexto,
          cbrDerivado: ponte.cbr,
          podeAnalisar: isAdmin,
        }}
        pontos={
          <div className="space-y-6">
            <PontosColetaPanel
              jazidaId={jazida.id}
              pontos={pontos}
              jazidaLatitude={jazida.latitude}
              jazidaLongitude={jazida.longitude}
            />
            <MalhaEtapa2Panel jazidaId={jazida.id} malhas={malhas} />
            <AmostragemPanel
              jazidaId={jazida.id}
              camadasAproveitaveis={camadasAproveitaveis}
              amostras={amostras}
            />
          </div>
        }
        estudos={<EstudosJazidaPanel jazidaId={jazida.id} estudos={estudos} />}
      />
    </div>
  );
}
