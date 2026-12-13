import type { ResultadoParticao } from "@/lib/domain/malha/particao";
import type { LoteComFaixas, MarcoParticao } from "@/lib/malha/queries";
import { formatKmRange } from "@/lib/trecho/format";
import { NovoLotePanel } from "../lotes/NovoLotePanel";
import { FaixasDoLote } from "./FaixasDoLote";
import { RotuloLoteForm } from "./RotuloLoteForm";
import { MalhaPreviewMapa } from "./MalhaPreviewMapa";
import { COR_LACUNA, paletaDosLotes } from "./cores";
import { ROTULO_LOTE_PADRAO } from "@/lib/admin/trecho/schema";

/**
 * Etapa Lotes do wizard (T-169 f5) — dividir a malha em fatias por lote.
 * Spec §T-169-Malha §4: sobreposição é barrada pelo banco; aqui mostramos a
 * cobertura e as lacunas. A etapa só conta como concluída com 100%.
 */
export function EtapaLotes({
  concessao,
  lotes,
  marcos,
  particao,
  rotuloLote = ROTULO_LOTE_PADRAO,
}: {
  concessao: { id: string; nome: string };
  lotes: LoteComFaixas[];
  marcos: MarcoParticao[];
  particao: ResultadoParticao;
  /** T-281 — palavra que o cliente usa para o lote ({@link ROTULO_LOTE_PADRAO} se não lida). */
  rotuloLote?: string;
}) {
  const paleta = paletaDosLotes(lotes.map((l) => l.codigo));
  const rodovias = [
    ...new Set(marcos.flatMap((m) => (m.rodovia_coincidente ? [m.rodovia, m.rodovia_coincidente] : [m.rodovia]))),
  ].sort();
  const pct = particao.coberturaPct;

  return (
    <div className="space-y-6">
      <section aria-labelledby="etapa-lotes">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="etapa-lotes" className="font-display text-app-h2 text-forest-ink">
              Lotes — {concessao.nome}
            </h2>
            <p className="mt-1 text-app-body text-lichen max-w-2xl">
              Cada lote do PER é uma fatia da malha. As fatias não podem se sobrepor e, juntas,
              precisam cobrir a malha inteira.
            </p>
          </div>
          <NovoLotePanel projetos={[concessao]} />
        </div>

        <RotuloLoteForm projetoId={concessao.id} rotulo={rotuloLote} />

        <div className="mt-4" data-testid="cobertura-lotes">
          <div className="flex items-baseline justify-between text-app-body">
            <span className="text-forest-ink">
              <strong className="tnum">{pct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</strong> da
              malha coberta
            </span>
            <span className="text-lichen tnum">
              {particao.cobertos.toLocaleString("pt-BR")} de {particao.total.toLocaleString("pt-BR")} marcos
            </span>
          </div>
          <div
            className="mt-1.5 h-2 rounded-full bg-[rgba(0,31,31,0.08)] overflow-hidden"
            role="progressbar"
            aria-valuenow={Math.round(pct)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Cobertura da malha pelos lotes"
          >
            <div
              className={`h-full ${pct === 100 ? "bg-status-ok-text" : "bg-forest-ink"}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {particao.lacunas.length > 0 && (
          <div className="mt-4" data-testid="lacunas">
            <h3 className="text-app-label font-medium" style={{ color: COR_LACUNA }}>
              Trechos sem lote ({particao.lacunas.length})
            </h3>
            <ul className="mt-1 text-app-cell font-mono space-y-0.5">
              {particao.lacunas.map((l) => (
                <li key={`${l.rodovia}-${l.kmDe}`}>
                  {l.rodovia} · {formatKmRange(l.kmDe, l.kmAte)}{" "}
                  <span className="text-mist">({l.marcos} marcos)</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {marcos.length > 0 && (
        <MalhaPreviewMapa
          pontos={marcos.map((m, i) => ({ lon: m.lon, lat: m.lat, grupo: particao.lotePorMarco[i] }))}
          height={420}
        />
      )}

      {lotes.length === 0 ? (
        <p className="text-app-body text-lichen">Nenhum lote cadastrado. Comece pelo “+ Novo lote”.</p>
      ) : (
        <ul className="space-y-3">
          {lotes.map((l) => (
            <FaixasDoLote key={l.id} lote={l} rodovias={rodovias} cor={paleta[l.codigo]} />
          ))}
        </ul>
      )}
    </div>
  );
}
