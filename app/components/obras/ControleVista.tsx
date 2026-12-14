import { CAMADAS, CAMADA_ICONE, CAMADA_LABEL, type CamadaId, type Vista } from "@/lib/domain/obra/pontos";
import { IconeObra } from "./IconeObra";
import { COR_CAMADA } from "./mapa_icones";
import { SegmentoDeslizante } from "./SegmentoDeslizante";

export type EstadoPontos = "ocioso" | "carregando" | "erro" | "pronto";

export interface ControleVistaProps {
  vista: Vista;
  onMudarVista: (v: Vista) => void;
  contagem: Record<CamadaId, number>;
  camadasAtivas: CamadaId[];
  onAlternarCamada: (c: CamadaId) => void;
  estado: EstadoPontos;
  onRecarregar?: () => void;
}

const OPCOES_VISTA = [
  { valor: "obras", rotulo: "Obras", icone: <IconeObra chave="obra" size={16} /> },
  { valor: "materiais", rotulo: "Investigação e materiais", rotuloCurto: "Materiais", icone: <IconeObra chave="furo" size={16} /> },
] as const;

/** Troca a vista do mapa (obras × investigação e materiais) e liga/desliga as camadas de material. */
export function ControleVista({
  vista, onMudarVista, contagem, camadasAtivas, onAlternarCamada, estado, onRecarregar,
}: ControleVistaProps) {
  return (
    <div className="pointer-events-none absolute top-3 right-14 z-10 flex max-w-[calc(100%-4.5rem)] flex-col items-end gap-1.5">
      <SegmentoDeslizante<Vista> rotulo="Vista do mapa" opcoes={OPCOES_VISTA} valor={vista} onChange={onMudarVista} />
      {vista === "materiais" && (
        <div role="group" aria-label="Camadas de material" aria-busy={estado === "carregando"}
          className="pointer-events-auto flex flex-col gap-0.5 rounded-card border border-data bg-paper/95 p-1.5 shadow-xs">
          {CAMADAS.map((c) => {
            const ativa = camadasAtivas.includes(c);
            return (
              <button key={c} type="button" aria-pressed={ativa} onClick={() => onAlternarCamada(c)}
                className={`flex min-h-[44px] items-center gap-2 rounded-input px-2 text-app-label font-medium transition-colors duration-state ease-lattice motion-reduce:transition-none hover:bg-accent-50 active:scale-[0.97] ${ativa ? "text-forest-ink" : "text-lichen opacity-60"}`}>
                <span className="inline-grid h-7 w-7 shrink-0 place-items-center rounded-full text-white" style={{ backgroundColor: COR_CAMADA[c] }} aria-hidden="true">
                  <IconeObra chave={CAMADA_ICONE[c]} size={16} />
                </span>
                <span className="sr-only sm:not-sr-only">{CAMADA_LABEL[c]}</span>
                <span className="ml-auto tabular-nums">{contagem[c]}</span>
              </button>
            );
          })}
          {estado === "carregando" && <p className="px-2 py-1 text-app-label text-lichen">Carregando pontos…</p>}
          {estado === "erro" && (
            <div role="alert" className="flex flex-col gap-1 px-2 py-1 text-app-label text-forest-ink">
              Não foi possível carregar os pontos.
              {onRecarregar && <button type="button" className="btn btn-outline btn-sm" onClick={onRecarregar}>Tentar novamente</button>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
