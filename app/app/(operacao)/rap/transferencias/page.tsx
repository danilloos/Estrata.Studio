/**
 * Tela — Transferências de RAP (T-98, cluster Usina/RAP/Dosagem).
 *
 * Registra o único caminho de entrada de RAP numa usina sem registro
 * automático: material que já estava numa pilha de estrada e foi levado
 * por outro caminhão até a usina. Ver Handoff.md §"Planos consolidados"
 * (o plano do cluster foi consolidado lá em 2026-08-30).
 */

import Link from "next/link";
import { CadastroFlutuante } from "@/components/ui/CadastroFlutuante";
import { TransferenciaRapFormPanel } from "./TransferenciaRapFormPanel";
import { listPilhasEstradaForSelect } from "@/lib/pilha/queries";
import { listUsinas } from "@/lib/usina/queries";
import { BackLink } from "@/components/ui/BackLink";
import { quemCancela, requireUser, requireActiveObra } from "@/lib/auth";
import { listTransferenciasRap } from "@/lib/transferencia_rap/queries";
import { parsePageParam } from "@/lib/domain/pagination";
import { TransferenciaRapListagem } from "./TransferenciaRapListagem";

export default async function TransferenciasRapPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser();
  const obraId = await requireActiveObra();

  const page = parsePageParam(await searchParams);
  const [{ rows: transferencias, total }, pilhas, usinas, podeCancelar] = await Promise.all([
    listTransferenciasRap(obraId, { page }),
    listPilhasEstradaForSelect(obraId),
    listUsinas(obraId),
    quemCancela(obraId),
  ]);

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="transferencias-rap-page">
      <BackLink href="/rap" label="Pilhas de RAP" />
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Transferências de RAP</h1>
          <p className="text-app-body text-lichen mt-1">
            RAP levado de uma pilha na rodovia até a baia de uma usina — o caminho "direto da obra"
            já é registrado pela Fresagem.
          </p>
        </div>
        {/* T-165 f3: cadastro flutuante com estado na URL (?novo=1); a rota
            /rap/transferencias/novo virou redirect para cá. */}
        <CadastroFlutuante
          title="Nova transferência de RAP"
          subtitle="Registre o transporte de RAP de uma pilha na rodovia até a baia de uma usina."
          ctaLabel="+ Nova transferência"
          testId="rap-transferencias-cadastro"
        >
          {pilhas.length === 0 || usinas.length === 0 ? (
            <p className="text-app-body text-lichen">
              {pilhas.length === 0
              ? "Nenhuma pilha de estrada disponível como origem (só pilhas sem usina vinculada contam)."
              : "Nenhuma usina cadastrada ainda."}{" "}
              <Link href={pilhas.length === 0 ? "/rap" : "/usinas"} className="text-forest-ink hover:underline">
                Cadastre {pilhas.length === 0 ? "uma pilha" : "uma usina"}
              </Link>{" "}
              antes de registrar a transferência.
            </p>
          ) : (
            <TransferenciaRapFormPanel pilhas={pilhas} usinas={usinas} />
          )}
        </CadastroFlutuante>
      </div>

      <TransferenciaRapListagem
        rows={transferencias}
        page={page}
        total={total}
        cancelaveis={transferencias.filter((r) => !r.cancelado_em && podeCancelar(r.criado_por)).map((r) => r.id)}
      />
    </div>
  );
}
