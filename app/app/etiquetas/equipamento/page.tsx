/** Impressão da etiqueta de um equipamento, 60 × 40 mm, fora do layout com menu. `?equipamento=<id>`. A RLS esconde o alheio. */

import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { urlDaAplicacao } from "@/lib/app-url";
import { etiquetaEquipamento } from "@/lib/equipamento/etiqueta";
import { getEquipamentoById } from "@/lib/equipamento/queries";
import { EtiquetaEquipamento } from "@/components/equipamento/EtiquetaEquipamento";
import { nomeDaConcessionaria } from "@/lib/testemunho/queries";
import { CSS_ETIQUETA_CONCRETO } from "@/components/concreto/EtiquetaConcreto";
import { CSS_ETIQUETA } from "@/components/testemunho/EtiquetaTestemunho";
import { EmptyState } from "@/components/ui/EmptyState";
import { BarraImpressao } from "../testemunho/BarraImpressao";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EtiquetaEquipamentoPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const { equipamento: id } = await props.searchParams;
  const [linha, concessionaria] = await Promise.all([typeof id === "string" && UUID.test(id) ? getEquipamentoById(id) : null, nomeDaConcessionaria()]);
  if (!linha) {
    return (
      <main className="p-4 max-w-2xl mx-auto">
        <EmptyState
          titulo="Nenhuma etiqueta para imprimir"
          descricao="O equipamento não existe ou não é da sua empresa."
          acao={
            <Link href="/equipamentos" className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center">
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
      <BarraImpressao total={1} voltar={`/equipamentos/${linha.id}`} />
      <div className="etq-folha">
        <EtiquetaEquipamento etiqueta={etiquetaEquipamento({ equipamento: linha, concessionaria, urlBase: urlDaAplicacao() })} />
      </div>
    </main>
  );
}
