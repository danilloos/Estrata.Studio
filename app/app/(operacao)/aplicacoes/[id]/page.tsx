import { SetaIcon } from "@/components/icons/sinais";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getAplicacaoById,
  listAplicacaoFotos,
} from "@/lib/trecho/aplicacao/queries";
import { podeAnexarFotoAplicacao, podeGerirAplicacao, podeVerLotes, SO_QUEM_REGISTROU_FOTOS } from "@/lib/auth";
import { listCargasRecusadasDaAplicacao } from "@/lib/descarga/queries";
import { formatDate, formatTimestamp, FUSO_PADRAO } from "@/lib/domain/format";
import { ReabrirAplicacao } from "./ReabrirAplicacao";
import { CargasRecusadasDaAplicacao } from "./CargasRecusadasDaAplicacao";
import { AREA_EM_ABERTO } from "@/lib/trecho/format";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  MOTIVO_APLICACAO_LABEL,
  motivoAplicacaoToBadgeStatus,
} from "@/lib/trecho/status";
import { FotosCampoPanel } from "@/components/campo/FotosCampoPanel";
import { RecebidoDepoisDaParada } from "@/components/obras/RecebidoDepoisDaParada";
import { lancamentoAtrasado } from "@/lib/obra/atraso_queries";
import { anexarFotoAction } from "../actions";

/**
 * /aplicacoes/[id] (T-66) — detalhe da aplicação + fotos de campo.
 *
 * Destino natural pós-registro no fluxo de campo: resumo do lançamento
 * (trecho, lote vinculado, térmico) + upload de fotos (só-online v1).
 */
export default async function AplicacaoDetalhePage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const aplicacao = await getAplicacaoById(params.id);
  if (!aplicacao) notFound();

  const [fotos, atraso] = await Promise.all([listAplicacaoFotos(aplicacao.id), lancamentoAtrasado("aplicacao_cbuq", aplicacao.id)]);
  const verLote = await podeVerLotes();
  const podeAnexar = await podeAnexarFotoAplicacao(aplicacao.id);
  // 0204 (P5): reabrir é do gestor e do administrador (mesma função da action); só vale para a fechada que veio da descarga.
  const podeReabrir = aplicacao.por_descarga && aplicacao.fechada_em !== null && (await podeGerirAplicacao(aplicacao.obra_id));
  // 0204 (P7): cargas recusadas na pista, só leitura (derivadas por trecho, faixa e dia: a linha da recusada não tem aplicação).
  const recusadas =
    aplicacao.por_descarga && aplicacao.trecho
      ? await listCargasRecusadasDaAplicacao({
          obraId: aplicacao.obra_id,
          rodovia: aplicacao.trecho.rodovia,
          kmInicial: aplicacao.trecho.km_inicial,
          kmFinal: aplicacao.trecho.km_final,
          faixas: aplicacao.faixas,
          dia: aplicacao.data_aplicacao,
        })
      : [];

  const km =
    aplicacao.trecho != null
      ? `${aplicacao.trecho.km_inicial.toLocaleString("pt-BR")} – ${aplicacao.trecho.km_final.toLocaleString("pt-BR")}`
      : "—";

  return (
    <div className="space-y-4 p-4 lg:p-6 max-w-[760px] mx-auto" data-testid="aplicacao-detalhe-page">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">
            Aplicação · {formatDate(aplicacao.data_aplicacao)}
          </h1>
          <p className="text-app-label text-lichen mt-1">
            <Link href="/aplicacoes" className="inline-flex min-h-11 items-center gap-1.5 text-accent-700 underline lg:min-h-0">
              <SetaIcon para="esquerda" />
              voltar às aplicações
            </Link>
          </p>
        </div>
        {/*
          O badge codifica o MOTIVO da aplicação (tom: corretiva = danger,
          programada = attention, ampliação = success) — não o status do
          registro. Sem o `label` explícito o pill saía escrito "Reprovado"
          numa aplicação em rascunho (achado do passe visual T-66), lido como
          "aplicação reprovada". O tom permanece; o texto agora diz o motivo.
        */}
        <StatusBadge
          status={motivoAplicacaoToBadgeStatus(
            aplicacao.motivo_aplicacao as never
          )}
          label={
            MOTIVO_APLICACAO_LABEL[
              aplicacao.motivo_aplicacao as keyof typeof MOTIVO_APLICACAO_LABEL
            ] ?? aplicacao.motivo_aplicacao
          }
        />
      </header>

      <RecebidoDepoisDaParada atraso={atraso} />

      <section className="rounded-lg border border-subtle bg-paper p-4 elev-lattice">
        <dl className="grid grid-cols-2 gap-4 text-app-body">
          <div className="col-span-2">
            <dt className="text-label-sm font-sans font-semibold text-lichen">
              Trecho
            </dt>
            <dd className="text-forest-ink font-semibold">
              {aplicacao.trecho
                ? `${aplicacao.trecho.rodovia} · km ${km} · ${aplicacao.trecho.sentido}/${aplicacao.trecho.pista}`
                : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-label-sm font-sans font-semibold text-lichen">
              Lote (ticket)
            </dt>
            <dd className="text-forest-ink font-semibold">
              {aplicacao.lote && !verLote ? (
                <span data-testid="aplicacao-lote-sem-link">{aplicacao.lote.ticket}</span>
              ) : aplicacao.lote ? (
                <Link
                  href={`/lotes/${aplicacao.lote.id}`}
                  className="text-accent-700 underline"
                  data-testid="aplicacao-link-lote"
                >
                  {aplicacao.lote.ticket}
                </Link>
              ) : (
                "—"
              )}
            </dd>
          </div>
          <div>
            <dt className="text-label-sm font-sans font-semibold text-lichen">
              Usina
            </dt>
            <dd className="text-forest-ink font-semibold">
              {aplicacao.usina?.nome ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="text-label-sm font-sans font-semibold text-lichen">
              Espessura
            </dt>
            <dd className="text-forest-ink font-semibold">
              {aplicacao.espessura_mm.toLocaleString("pt-BR")} mm
            </dd>
          </div>
          <div>
            <dt className="text-label-sm font-sans font-semibold text-lichen">
              Temperatura
            </dt>
            <dd className="text-forest-ink font-semibold">
              {aplicacao.temperatura_c != null
                ? `${aplicacao.temperatura_c.toLocaleString("pt-BR")} °C`
                : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-label-sm font-sans font-semibold text-lichen">
              Área
            </dt>
            <dd className="text-forest-ink font-semibold">
              {/* T-250 6b: aplicação aberta pela descarga ainda sem área = "em aberto". */}
              {aplicacao.area_m2 === null
                ? AREA_EM_ABERTO
                : `${aplicacao.area_m2.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} m²`}
            </dd>
          </div>
          <div>
            <dt className="text-label-sm font-sans font-semibold text-lichen">
              Quantidade
            </dt>
            <dd className="text-forest-ink font-semibold">
              {aplicacao.quantidade_t.toLocaleString("pt-BR", {
                maximumFractionDigits: 1,
              })}{" "}
              t
            </dd>
          </div>
          {aplicacao.observacao && (
            <div className="col-span-2">
              <dt className="text-label-sm font-sans font-semibold text-lichen">
                Observação
              </dt>
              <dd className="text-forest-ink">{aplicacao.observacao}</dd>
            </div>
          )}
        </dl>
      </section>

      {aplicacao.reaberta_em && (
        <p className="rounded-lg border border-subtle bg-paper p-3 text-app-body" data-testid="aplicacao-reaberta">
          Reaberta em {formatTimestamp(aplicacao.reaberta_em, FUSO_PADRAO)}
          {aplicacao.justificativa_reabertura ? `. Justificativa: ${aplicacao.justificativa_reabertura}` : "."}
          {aplicacao.fechada_em === null ? " Aguarda o apontador corrigir e fechar de novo." : ""}
        </p>
      )}
      {podeReabrir && <ReabrirAplicacao aplicacaoId={aplicacao.id} />}

      <CargasRecusadasDaAplicacao cargas={recusadas} />

      <FotosCampoPanel
        entidadeId={aplicacao.id}
        fieldName="aplicacao_id"
        fotos={fotos.map((f) => ({
          id: f.id,
          url: f.url,
          nome_arquivo: f.nome_arquivo,
        }))}
        action={anexarFotoAction}
        podeAnexar={podeAnexar}
        semPermissao={SO_QUEM_REGISTROU_FOTOS}
      />
    </div>
  );
}
