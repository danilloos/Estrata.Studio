import { notFound } from "next/navigation";
import {
  getObraById,
  listEtapasByObra,
  listLotesOptions,
  listProjetosOptions,
  listTrechosByObra,
} from "@/lib/admin/queries";
import { lerLocalizacaoAcesso } from "@/lib/admin/trecho/queries";
import { TIPO_ACESSOS } from "@/lib/domain/malha/tipos_obra";
import { listSegmentosByObra } from "@/lib/segmento/queries";
import { ObraContextoPanel } from "./ObraContextoPanel";
import { ObraFormPanel } from "./ObraFormPanel";

export default async function AdminObraDetalhePage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const [obra, projetos, trechos, etapas, segmentos, lotes] = await Promise.all([
    getObraById(params.id),
    listProjetosOptions(),
    listTrechosByObra(params.id),
    listEtapasByObra(params.id),
    listSegmentosByObra(params.id),
    listLotesOptions(),
  ]);
  if (!obra) notFound();
  // T-282: só o acesso tem estado de localização (a confirmação mora em Trechos homogêneos).
  const localizacao = obra.tipo_catalogo === TIPO_ACESSOS ? await lerLocalizacaoAcesso(obra.id) : null;

  return (
    <div>
      <div className="pill-category inline-block">Cadastros</div>
      <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">{obra.nome}</h1>
      <p className="mt-1 font-mono text-app-cell text-mist">{obra.codigo ?? "sem código"}</p>

      <div className="mt-6">
        <ObraFormPanel
          key={`${obra.id}:${obra.nome}:${obra.nome_automatico}`}
          obra={obra}
          projetos={projetos}
          lotes={lotes}
          localizacao={localizacao}
        />
      </div>

      <ObraContextoPanel obraId={obra.id} trechos={trechos} etapas={etapas} segmentos={segmentos} />
    </div>
  );
}
