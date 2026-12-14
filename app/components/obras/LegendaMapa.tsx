import { SITUACAO_LABEL, SITUACOES, type SituacaoObra } from "@/lib/domain/obra/escolha";
import { IconeObra } from "./IconeObra";
import { ROTULO_TRACO, type EstiloTraco } from "./legenda_traco";
import { OPACIDADE_PROVISORIA } from "./mapa_camadas";
import { COR_SITUACAO } from "./mapa_icones";

export interface TipoLegenda { token: string; rotulo: string; n: number; icone: string }

export interface LegendaMapaProps {
  contagem: Record<SituacaoObra, number>;
  situacoesAtivas: SituacaoObra[];
  onAlternarSituacao: (s: SituacaoObra) => void;
  tipos: TipoLegenda[];
  tiposAtivos: string[];
  onAlternarTipo?: (token: string) => void;
  /** T-281: estilos de traçado presentes (só no nível de obra); vazio ou ausente = sem o grupo. */
  traco?: EstiloTraco[];
  /** T-282: celular. Só a situação fica à mostra; tipos e traçado vão num `<details>` fechado "Tipos e traçado". */
  recolhida?: boolean;
}

/** Amostra de 28×14 px de cada traçado; `currentColor` herda o texto da legenda. */
function Amostra({ estilo }: { estilo: EstiloTraco }) {
  const linha = (y: number, largura: number, tracejada = false) => (
    <line key={`${y}-${tracejada}`} x1="1" x2="27" y1={y} y2={y} strokeWidth={largura} strokeLinecap={tracejada ? "butt" : "round"}
      strokeDasharray={tracejada ? "4 3" : undefined} stroke="currentColor" />
  );
  const linhas: Record<EstiloTraco, React.JSX.Element[]> = {
    duplicacao: [linha(4, 3), linha(10, 3, true)],
    duplicacao_sem_lado: [linha(5.5, 3), linha(8.5, 3, true)],
    faixa_adicional: [linha(5, 4)],
    vias_marginais: [linha(4, 2.5)],
    sem_lado: [linha(7, 3)],
    demais: [linha(7, 5)],
    provisoria: [linha(7, 5)],
  };
  return (
    <svg width="28" height="14" viewBox="0 0 28 14" aria-hidden="true" className="shrink-0 text-forest-ink"
      opacity={estilo === "provisoria" ? OPACIDADE_PROVISORIA : undefined}>{linhas[estilo]}</svg>
  );
}

const ITEM =
  "flex shrink-0 items-center gap-1.5 rounded-input px-2 py-1 min-h-[32px] [@media(pointer:coarse)]:min-h-11 text-app-label font-medium " +
  "transition-colors duration-state ease-lattice motion-reduce:transition-none hover:bg-accent-50 active:scale-[0.97]";

/** Legenda do mapa de obras: cor = situação (linha 1), ícone = tipo (linha 2), traçado (linha 3). */
export function LegendaMapa({
  contagem, situacoesAtivas, onAlternarSituacao, tipos, tiposAtivos, onAlternarTipo, traco = [], recolhida = false,
}: LegendaMapaProps) {
  const grupoTipos = tipos.length > 0 && (
    <div role="group" aria-label="Legenda: tipo de obra" className="flex gap-1 overflow-x-auto border-t border-data pt-1">
      {tipos.map((t) => {
        const ativo = tiposAtivos.length === 0 || tiposAtivos.includes(t.token);
        const conteudo = (
          <>
            <IconeObra chave={t.icone} size={16} />
            {t.rotulo} ({t.n})
          </>
        );
        return onAlternarTipo ? (
          <button key={t.token} type="button" aria-pressed={ativo} onClick={() => onAlternarTipo(t.token)}
            className={`${ITEM} ${ativo ? "text-forest-ink" : "text-lichen opacity-60"}`}>
            {conteudo}
          </button>
        ) : (
          <span key={t.token} className={`${ITEM} text-forest-ink`}>{conteudo}</span>
        );
      })}
    </div>
  );
  const grupoTraco = traco.length > 0 && (
    <div role="group" aria-label="Legenda: traçado" className="flex flex-col gap-0.5 border-t border-data pt-1">
      {traco.map((e) => (
        <span key={e} className="flex items-center gap-2 px-2 py-0.5 text-app-label text-forest-ink">
          <Amostra estilo={e} />
          {ROTULO_TRACO[e]}
        </span>
      ))}
    </div>
  );
  const temDetalhes = tipos.length > 0 || traco.length > 0;

  return (
    <div className="pointer-events-auto flex max-w-full flex-col self-start gap-1 rounded-card border border-data bg-paper/95 p-1.5 shadow-sm">
      <div role="group" aria-label="Legenda: situação da obra" className="flex gap-1.5">
        {SITUACOES.map((s) => {
          const ativa = situacoesAtivas.includes(s);
          return (
            <button key={s} type="button" aria-pressed={ativa} onClick={() => onAlternarSituacao(s)}
              className={`${ITEM} ${ativa ? "text-forest-ink" : "text-lichen opacity-60"}`}>
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: COR_SITUACAO[s] }} aria-hidden="true" />
              {SITUACAO_LABEL[s]} ({contagem[s]})
            </button>
          );
        })}
      </div>
      {recolhida && temDetalhes ? (
        <details className="border-t border-data">
          <summary className="flex min-h-[44px] cursor-pointer items-center px-2 text-app-label font-medium text-forest-ink">
            Tipos e traçado
          </summary>
          <div className="flex max-h-[40dvh] flex-col gap-1 overflow-y-auto">
            {grupoTipos}
            {grupoTraco}
          </div>
        </details>
      ) : (
        <>
          {grupoTipos}
          {grupoTraco}
        </>
      )}
    </div>
  );
}
