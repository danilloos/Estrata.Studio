/** Impressão da etiqueta de uma amostra (migration 0254), 60 × 40 mm, fora do layout com menu. `?amostra=<id>`. A RLS esconde a alheia. */

import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { lerAmostra } from "@/lib/amostra_campo/queries";
import { nomeDaConcessionaria } from "@/lib/testemunho/queries";
import { EtiquetaAmostra } from "@/components/amostra/EtiquetaAmostra";
import { CSS_ETIQUETA } from "@/components/testemunho/EtiquetaTestemunho";
import { EmptyState } from "@/components/ui/EmptyState";
import { BarraImpressao } from "../testemunho/BarraImpressao";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EtiquetaAmostraPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const { amostra: id } = await props.searchParams;
  const r = typeof id === "string" && UUID.test(id) ? await lerAmostra(id) : null;
  const a = r?.ok ? r.amostra : null;
  if (!a || a.situacao === "cancelada") {
    return (
      <main className="p-4 max-w-2xl mx-auto">
        <EmptyState
          titulo="Nenhuma etiqueta para imprimir"
          descricao={r && !r.ok ? r.error : a ? "A amostra foi cancelada." : "A amostra não existe ou não é da sua concessão."}
          acao={
            <Link href={a ? `/amostras/${a.id}` : "/amostras"} className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center">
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
      <BarraImpressao total={1} voltar={`/amostras/${a.id}`} />
      <div className="etq-folha">
        <EtiquetaAmostra amostra={a} concessionaria={await nomeDaConcessionaria()} />
      </div>
    </main>
  );
}
