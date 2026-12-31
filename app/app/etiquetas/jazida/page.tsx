/** Impressão da etiqueta de uma amostra de jazida, 60 × 40 mm, fora do layout com menu. `?amostra=<id>`. A RLS esconde a alheia. */

import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { urlDaAplicacao } from "@/lib/app-url";
import { etiquetaAmostraJazida } from "@/lib/jazida_amostragem/etiqueta";
import { lerAmostraDeJazida } from "@/lib/jazida_amostragem/queries";
import { EtiquetaAmostraJazida } from "@/components/jazida/EtiquetaAmostraJazida";
import { nomeDaConcessionaria } from "@/lib/testemunho/queries";
import { CSS_ETIQUETA_CONCRETO } from "@/components/concreto/EtiquetaConcreto";
import { CSS_ETIQUETA } from "@/components/testemunho/EtiquetaTestemunho";
import { EmptyState } from "@/components/ui/EmptyState";
import { BarraImpressao } from "../testemunho/BarraImpressao";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EtiquetaAmostraJazidaPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const { amostra: id } = await props.searchParams;
  const [linha, concessionaria] = await Promise.all([typeof id === "string" && UUID.test(id) ? lerAmostraDeJazida(id) : null, nomeDaConcessionaria()]);
  if (!linha) {
    return (
      <main className="p-4 max-w-2xl mx-auto">
        <EmptyState
          titulo="Nenhuma etiqueta para imprimir"
          descricao="A amostra não existe ou não é da sua empresa."
          acao={
            <Link href="/jazidas" className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center">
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
      <BarraImpressao total={1} voltar={`/jazidas/${linha.jazidaId}`} />
      <div className="etq-folha">
        <EtiquetaAmostraJazida etiqueta={etiquetaAmostraJazida({ amostra: linha, concessionaria, urlBase: urlDaAplicacao() })} />
      </div>
    </main>
  );
}
