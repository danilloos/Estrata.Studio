/**
 * Tela — Listagem de Fresagem (Fase 2, plano dos 5 módulos).
 */

import Link from "next/link";
import { CadastroFlutuante } from "@/components/ui/CadastroFlutuante";
import { FresagemFormPanel } from "./FresagemFormPanel";
import { listEmpreiteirasForProducaoSelect } from "@/lib/empreiteira/queries";
import { listUsinas } from "@/lib/usina/queries";
import { listPilhasForSelect } from "@/lib/pilha/queries";
import { requireUser, requireActiveObra } from "@/lib/auth";
import { listEquipamentosForSelect, listFresagens } from "@/lib/fresagem/queries";
import { parsePageParam } from "@/lib/domain/pagination";
import { FresagemListagem } from "./FresagemListagem";

export default async function FresagemPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser();
  const obraId = await requireActiveObra();
  const page = parsePageParam(await searchParams);
  const [{ rows, total }, empreiteiras, equipamentos, patios, usinas] = await Promise.all([
    listFresagens(obraId, { page }),
    listEmpreiteirasForProducaoSelect(obraId),
    listEquipamentosForSelect(),
    listPilhasForSelect(obraId),
    listUsinas(obraId),
  ]);

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="fresagem-page">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Fresagem</h1>
          <p className="text-app-body text-lichen mt-1">
            {/* T-49: o contador vem do `count` da query, não de `rows.length` —
                com paginação, `rows.length` seria o tamanho da página. */}
            {total} registro{total === 1 ? "" : "s"} · Operação de fresar — origem, empresa,
            equipamento, quantidade e destino. Sem ticket rastreável — a quantidade é declaração do operador.
          </p>
        </div>
        {/* T-165 f3: cadastro flutuante com estado na URL (?novo=1); a rota
            /fresagem/novo virou redirect para cá. */}
        <CadastroFlutuante
          title="Nova fresagem"
          subtitle="Registre a operação de fresar — origem, empresa, equipamento, quantidade e destino (pátio de fresado ou direto na usina)."
          ctaLabel="+ Nova fresagem"
          testId="fresagem-cadastro"
        >
          {patios.length === 0 && usinas.length === 0 ? (
            <p className="text-app-body text-lichen">
              Nenhuma pilha de RAP ou usina cadastrada ainda.{" "}
              <Link href="/rap" className="text-forest-ink hover:underline">Cadastre uma pilha</Link>{" "}
              antes de registrar a fresagem.
            </p>
          ) : (
            <FresagemFormPanel empreiteiras={empreiteiras} equipamentos={equipamentos} patios={patios} usinas={usinas} />
          )}
        </CadastroFlutuante>
      </header>
      <FresagemListagem rows={rows} page={page} total={total} />
    </div>
  );
}
