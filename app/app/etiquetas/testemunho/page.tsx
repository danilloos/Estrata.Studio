/**
 * Página de impressão das etiquetas de testemunho (60 × 40 mm, uma por página). Fica fora do layout com menu para o
 * papel sair só com as etiquetas. Parâmetro: `lote` ou `reserva` (códigos reservados, em branco) ou `sondagem`
 * (testemunho já cadastrado, preenchido). A RLS esconde o que não é do usuário.
 */

import { requireUser } from "@/lib/auth";
import { etiquetasParaImprimir } from "@/lib/testemunho/queries";
import { CSS_ETIQUETA, FolhaEtiquetas } from "@/components/testemunho/EtiquetaTestemunho";
import { EmptyState } from "@/components/ui/EmptyState";
import Link from "next/link";
import { BarraImpressao } from "./BarraImpressao";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const um = (v: string | string[] | undefined) => (typeof v === "string" && UUID.test(v) ? v : undefined);

export default async function EtiquetasTestemunhoImpressaoPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser();
  const sp = await props.searchParams;
  const sondagem = um(sp.sondagem);
  const etiquetas = await etiquetasParaImprimir({ lote: um(sp.lote), reserva: um(sp.reserva), sondagem });
  const voltar = sondagem ? `/sondagens/${sondagem}` : "/sondagens/testemunho/etiquetas";

  if (!etiquetas) {
    return (
      <main className="p-4 max-w-2xl mx-auto">
        <EmptyState
          titulo="Nenhuma etiqueta para imprimir"
          descricao="O lote ou o código não existe, já foi usado, foi anulado, ou não é da sua concessão."
          acao={
            <Link href={voltar} className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center">
              Voltar
            </Link>
          }
        />
      </main>
    );
  }

  return (
    <main className="etq-pagina p-4">
      <style>{CSS_ETIQUETA}</style>
      <BarraImpressao total={etiquetas.length} voltar={voltar} />
      <FolhaEtiquetas etiquetas={etiquetas} />
    </main>
  );
}
