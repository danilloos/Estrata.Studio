/** Etiqueta de teste, 60 × 40 mm, para conferir impressora, papel e leitura do QR. `?modelo=<id>`; sem modelo, sai uma de cada. */

import { requireUser } from "@/lib/auth";
import { urlDaAplicacao } from "@/lib/app-url";
import { MODELOS_ETIQUETA, modeloEtiqueta } from "@/lib/etiquetas/modelos";
import { nomeDaConcessionaria } from "@/lib/testemunho/queries";
import { CSS_EXEMPLO_IMPRESSAO, EtiquetaExemplo } from "@/components/etiquetas/EtiquetaExemplo";
import { BarraImpressao } from "../testemunho/BarraImpressao";

export const dynamic = "force-dynamic";

export default async function EtiquetaTestePage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const modelo = modeloEtiqueta((await props.searchParams).modelo);
  const modelos = modelo ? [modelo] : MODELOS_ETIQUETA;
  const concessionaria = await nomeDaConcessionaria();
  return (
    <main className="etq-pagina p-4">
      <style>{CSS_EXEMPLO_IMPRESSAO}</style>
      <BarraImpressao total={modelos.length} voltar="/etiquetas" />
      <div className="etq-folha">
        {modelos.map((m) => (
          <EtiquetaExemplo key={m.id} modelo={m.id} concessionaria={concessionaria} urlBase={urlDaAplicacao()} />
        ))}
      </div>
    </main>
  );
}
