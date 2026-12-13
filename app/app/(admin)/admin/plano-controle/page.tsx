import { listFeCodes } from "@/lib/domain/ficha_catalogo";
import { listObrasParaPlanoControle, listPlanoControle } from "@/lib/plano_controle/queries";
import { listCalibracao } from "@/lib/limite_aceite/queries";
import { listFeHabilitadas } from "@/lib/fe_habilitada/queries";
import { listGateRegras } from "@/lib/gate/queries";
import { PlanoControlePanel } from "./PlanoControlePanel";
import { CalibracaoPanel } from "./CalibracaoPanel";
import { FeHabilitadaPanel } from "./FeHabilitadaPanel";
import { GateRegraPanel } from "./GateRegraPanel";

export default async function AdminPlanoControlePage({
  searchParams,
}: {
  searchParams: Promise<{ escopo?: string }>;
}) {
  const { escopo } = await searchParams;
  const obras = await listObrasParaPlanoControle();
  // Escopo vem da URL: só vale se for uma obra que o usuário enxerga.
  const obraId = escopo && obras.some((o) => o.id === escopo) ? escopo : null;
  const [rows, calibracao, feHabilitadas, gateRegras] = await Promise.all([
    listPlanoControle(),
    listCalibracao(obraId),
    listFeHabilitadas(),
    listGateRegras(),
  ]);

  return (
    <div>
      <div className="pill-category inline-block">Plano de Controle</div>
      <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">
        Plano de Controle Tecnológico
      </h1>
      <p className="mt-1 text-app-body text-lichen max-w-2xl">
        Regra de amostragem por FE (quantidade fixa ou frequência). O default
        do cliente vale para toda concessão; um override por obra sobrescreve
        localmente quando o contrato daquela obra diverge.
      </p>

      <div className="mt-6 space-y-6">
        <PlanoControlePanel rows={rows} obras={obras} feCodes={listFeCodes()} />
        <CalibracaoPanel rows={calibracao} obras={obras} obraId={obraId} />
        <FeHabilitadaPanel rows={feHabilitadas} obras={obras} feCodes={listFeCodes()} />
        <GateRegraPanel rows={gateRegras} obras={obras} />
      </div>
    </div>
  );
}
