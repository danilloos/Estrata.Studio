/**
 * Tela — drill-down da usina (T-98 item 4): lotes, contas de ligante, saldo e
 * ajuste de RAP e tanques.
 *
 * O ligante aqui é só leitura: uma linha por conta, com o caminho para a tela
 * dela. Pedido, chegada e medição vivem em `/ligantes`.
 */

import { notFound } from "next/navigation";
import Link from "next/link";
import { cadastrosPendentes } from "@/lib/cadastro/pendentes";
import { requireUser, requireActiveObra, podeGerirUsina, podeAbrirLote, podeReabrirLote, podeVerLigantes, podeVerRelatorios } from "@/lib/auth";
import { listLotesDaUsina, listDosagensDaUsina } from "@/lib/lote/ciclo/queries";
import { hojeLocal } from "@/lib/domain/format";
import { LotesDaUsina } from "./LotesDaUsina";
import { DefinirCodigoUsina } from "../DefinirCodigoUsina";
import { DefinirLocalizacaoUsina } from "./DefinirLocalizacaoUsina";
import { getUsinaById } from "@/lib/usina/queries";
import { listEstoqueRap } from "@/lib/estoque_rap/queries";
import { lerContasResumo } from "@/lib/ligante_conta/resumo";
import { listLigantes } from "@/lib/nfe/queries";
import { listTanquesByUsina } from "@/lib/tanque_ligante/queries";
import { formatDecimal, formatCnpj } from "@/lib/domain/format";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { BackLink } from "@/components/ui/BackLink";
import { AjusteRapFormPanel } from "./AjusteRapFormPanel";
import { LigantesDaUsina } from "./LigantesDaUsina";
import { TanqueFormPanel } from "./TanqueFormPanel";
import { TanqueListagem } from "./TanqueListagem";

function SaldoRap({ valor, estimado }: { valor: number; estimado: boolean }) {
  return (
    <div className="bg-paper border border-subtle rounded-lg p-4 flex items-center gap-3" data-testid="usina-saldo-rap-card">
      <span aria-hidden className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: CHART_COLORS.chartOlive }} />
      <div className="min-w-0">
        <p className="text-app-label text-lichen">Saldo de RAP</p>
        <p className={`font-mono font-semibold text-lg tabular-nums ${valor < 0 ? "text-status-block-text" : "text-forest-ink"}`}>
          {formatDecimal(valor, 1)} t
        </p>
        {estimado && (
          <p className="text-app-label text-lichen" data-testid="usina-saldo-rap-estimado">
            Estimado: parte do volume usa a densidade da literatura.{" "}
            <Link href="/densidades" className="text-forest-ink underline">Informar a densidade da obra</Link>
          </p>
        )}
      </div>
    </div>
  );
}

export default async function UsinaDetalhePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const obraId = await requireActiveObra();

  const usina = await getUsinaById(id, obraId);
  if (!usina) notFound();

  // O fiscal da usina abre esta tela para abrir lote e acompanha as contas de ligante; o cadastro de tanques não é dele.
  const [verRelatorios, verLigantes] = await Promise.all([podeVerRelatorios(obraId), podeVerLigantes(obraId)]);
  const [podeGerir, podeAbrir, podeReabrir, lotes, dosagens, saldosRap, contas, ligantes, tanques] = await Promise.all([
    podeGerirUsina(obraId),
    podeAbrirLote(id),
    podeReabrirLote(id),
    listLotesDaUsina(id),
    listDosagensDaUsina(id),
    listEstoqueRap(obraId),
    verLigantes ? lerContasResumo() : [],
    verRelatorios ? listLigantes() : [],
    verRelatorios ? listTanquesByUsina(id) : [],
  ]);

  const cadastros = podeAbrir && (!usina.codigo || dosagens.length === 0) ? await cadastrosPendentes(obraId) : [];
  const saldoRap = saldosRap.find((s) => s.usina_id === id);

  const subParts = [
    usina.cnpj ? formatCnpj(usina.cnpj) : null,
    usina.municipio
      ? [usina.municipio, usina.uf].filter(Boolean).join("/")
      : null,
  ].filter(Boolean);

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="usina-detalhe-page">
      {verRelatorios ? <BackLink href="/usinas" label="Usinas" /> : <BackLink href="/lotes" label="Lotes" />}

      <header>
        <h1
          className="font-display text-app-h1 text-forest-ink"
          data-testid="usina-detalhe-titulo"
        >
          {usina.nome}
        </h1>
        <p className="text-app-body text-lichen mt-0.5" data-testid="usina-detalhe-codigo">
          Código: <span className="font-mono text-forest-ink">{usina.codigo ?? "—"}</span>
        </p>
        {podeGerir && !usina.codigo && <DefinirCodigoUsina usinaId={id} nome={usina.nome} />}
        {podeGerir && (
          <DefinirLocalizacaoUsina
            usinaId={id}
            latitude={usina.latitude == null ? null : Number(usina.latitude)}
            longitude={usina.longitude == null ? null : Number(usina.longitude)}
          />
        )}
        <p className="text-app-body text-lichen mt-0.5">
          {subParts.join(" · ")}
          {!usina.ativo && (
            <span className="text-status-block-text font-semibold"> · inativa</span>
          )}
        </p>
      </header>

      <LotesDaUsina
        obraId={obraId}
        cadastros={cadastros}
        usinaId={id}
        usinaCodigo={usina.codigo ?? null}
        lotes={lotes}
        dosagens={dosagens}
        hoje={hojeLocal()}
        podeAbrir={podeAbrir}
        podeReabrir={podeReabrir}
      />

      {verLigantes && <LigantesDaUsina contas={contas && contas.filter((c) => c.usinaId === id)} />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <SaldoRap valor={saldoRap?.saldo_t ?? 0} estimado={saldoRap?.estimado ?? false} />
        {podeGerir && <AjusteRapFormPanel usinaId={id} />}
      </div>

      {verRelatorios && (
        <>
          {podeGerir && <TanqueFormPanel usinaId={id} ligantes={ligantes} />}
          <TanqueListagem usinaId={id} rows={tanques} podeGerir={podeGerir} />
        </>
      )}
    </div>
  );
}
