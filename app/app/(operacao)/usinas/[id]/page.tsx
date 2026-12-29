/**
 * Tela — drill-down da usina (T-98 item 4): saldos consolidados (ligante +
 * RAP), ajustes de estoque e saldo por ligante.
 *
 * Absorveu `/estoque-ligante` (que virou `permanentRedirect("/usinas")`,
 * mesmo padrão de `/patios-fresado` → `/rap` no T-97). Os saldos vêm de
 * `listUsinasEstoque` — a mesma fonte do dashboard e dos mapas, pra os três
 * superfícies nunca divergirem.
 */

import { notFound } from "next/navigation";
import { requireUser, requireActiveObra, podeGerirUsina, podeAbrirLote, podeReabrirLote, podeVerRelatorios } from "@/lib/auth";
import { listLotesDaUsina, listDosagensDaUsina } from "@/lib/lote/ciclo/queries";
import { hojeLocal } from "@/lib/domain/format";
import { LotesDaUsina } from "./LotesDaUsina";
import { DefinirCodigoUsina } from "../DefinirCodigoUsina";
import { DefinirLocalizacaoUsina } from "./DefinirLocalizacaoUsina";
import { getUsinaById } from "@/lib/usina/queries";
import { listUsinasEstoque } from "@/lib/mapas/queries";
import { listEstoqueLigante } from "@/lib/estoque_ligante/queries";
import { listLigantes } from "@/lib/nfe/queries";
import { listTanquesByUsina } from "@/lib/tanque_ligante/queries";
import { formatDecimal, formatCnpj } from "@/lib/domain/format";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { BackLink } from "@/components/ui/BackLink";
import { AjusteLiganteFormPanel } from "./AjusteLiganteFormPanel";
import { AjusteRapFormPanel } from "./AjusteRapFormPanel";
import { EstoqueLiganteListagem } from "./EstoqueLiganteListagem";
import { TanqueFormPanel } from "./TanqueFormPanel";
import { TanqueListagem } from "./TanqueListagem";

interface SaldoCardProps {
  label: string;
  valor: number;
  unidade: string;
  cor: string;
  testid: string;
}

function SaldoCard({ label, valor, unidade, cor, testid }: SaldoCardProps) {
  return (
    <div
      className="bg-paper border border-subtle rounded-lg p-4 flex items-center gap-3"
      data-testid={testid}
    >
      <span
        aria-hidden
        className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
        style={{ backgroundColor: cor }}
      />
      <div className="min-w-0">
        <p className="text-app-label text-lichen">{label}</p>
        <p
          className={
            valor < 0
              ? "font-mono font-semibold text-lg text-status-block-text tabular-nums"
              : "font-mono font-semibold text-lg text-forest-ink tabular-nums"
          }
        >
          {formatDecimal(valor, 1)} {unidade}
        </p>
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

  // O fiscal da usina abre esta tela para abrir lote. Ele não lê a nota com preço (0248), então o estoque de ligante,
  // que é conta feita com as notas, nem é lido nem aparece para ele.
  const verRelatorios = await podeVerRelatorios(obraId);
  const [podeGerir, podeAbrir, podeReabrir, lotes, dosagens, estoques, saldosLigante, ligantes, tanques] = await Promise.all([
    podeGerirUsina(obraId),
    podeAbrirLote(id),
    podeReabrirLote(id),
    listLotesDaUsina(id),
    listDosagensDaUsina(id),
    listUsinasEstoque(obraId),
    verRelatorios ? listEstoqueLigante(obraId) : [],
    verRelatorios ? listLigantes() : [],
    verRelatorios ? listTanquesByUsina(id) : [],
  ]);

  const estoque = estoques.find((e) => e.usinaId === id);
  const saldoLiganteT = estoque?.saldoLiganteT ?? 0;
  const saldoRapM3 = estoque?.saldoRapM3 ?? 0;
  const linhasLigante = saldosLigante.filter((r) => r.usina_id === id);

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
        usinaId={id}
        usinaCodigo={usina.codigo ?? null}
        lotes={lotes}
        dosagens={dosagens}
        hoje={hojeLocal()}
        podeAbrir={podeAbrir}
        podeReabrir={podeReabrir}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {verRelatorios && (
          <SaldoCard
            label="Saldo de ligante"
            valor={saldoLiganteT}
            unidade="t"
            cor={CHART_COLORS.chartTeal}
            testid="usina-saldo-ligante-card"
          />
        )}
        <SaldoCard
          label="Saldo de RAP"
          valor={saldoRapM3}
          unidade="m³"
          cor={CHART_COLORS.chartOlive}
          testid="usina-saldo-rap-card"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {verRelatorios && (
          <AjusteLiganteFormPanel
            usinaId={id}
            ligantes={ligantes}
            tanques={tanques
              .filter((t) => t.ativo)
              .map((t) => ({
                id: t.tanque_id,
                codigo: t.codigo,
                usina_id: t.usina_id,
                ligante_id: t.ligante_id,
              }))}
          />
        )}
        <AjusteRapFormPanel usinaId={id} />
      </div>

      {verRelatorios && (
        <>
          <TanqueFormPanel usinaId={id} ligantes={ligantes} />
          <TanqueListagem usinaId={id} rows={tanques} />
          <EstoqueLiganteListagem rows={linhasLigante} />
        </>
      )}
    </div>
  );
}
