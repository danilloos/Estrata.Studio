/**
 * Página de impressão das etiquetas do concreto moldado (60 × 40 mm, uma por página). Fora do layout com menu, como a do
 * testemunho. `?moldagem=<id>` imprime todos os cilindros; `&cilindro=<id>` só o escolhido. A RLS esconde o que não é do usuário.
 */

import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { etiquetasDaMoldagem } from "@/lib/concreto/queries";
import { CSS_ETIQUETA } from "@/components/testemunho/EtiquetaTestemunho";
import { CSS_ETIQUETA_CONCRETO, FolhaEtiquetasConcreto } from "@/components/concreto/EtiquetaConcreto";
import { EmptyState } from "@/components/ui/EmptyState";
import { BarraImpressao } from "../testemunho/BarraImpressao";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const um = (v: string | string[] | undefined) => (typeof v === "string" && UUID.test(v) ? v : undefined);

export default async function EtiquetasConcretoImpressaoPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser();
  const sp = await props.searchParams;
  const moldagem = um(sp.moldagem);
  const etiquetas = moldagem ? await etiquetasDaMoldagem(moldagem, um(sp.cilindro)) : null;
  const voltar = moldagem ? `/concreto/${moldagem}` : "/fichas?categoria=concreto";

  if (!etiquetas || etiquetas === "cancelada") {
    return (
      <main className="p-4 max-w-2xl mx-auto">
        <EmptyState
          titulo={etiquetas === "cancelada" ? "Moldagem cancelada" : "Nenhuma etiqueta para imprimir"}
          descricao={
            etiquetas === "cancelada"
              ? "Moldagem cancelada não imprime etiqueta. Abra a moldagem para ver o motivo do cancelamento."
              : "A moldagem ou o cilindro não existe, ou não é da sua concessão."
          }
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
      <style>{CSS_ETIQUETA + CSS_ETIQUETA_CONCRETO}</style>
      <BarraImpressao total={etiquetas.length} voltar={voltar} />
      <FolhaEtiquetasConcreto etiquetas={etiquetas} />
    </main>
  );
}
