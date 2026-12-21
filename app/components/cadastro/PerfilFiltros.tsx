import { formatDecimalAte } from "@/lib/domain/format";
import { LIMITE_KM_CONSULTA } from "@/lib/domain/cadastro/perfil_intervalo";

/**
 * Filtros do perfil da rodovia: rodovia (só quando há mais de uma), "Do marco km" e "Até o marco km". Formulário GET: o filtro
 * vai no URL e o link é compartilhável. Os campos ficam numa grade que aceita mais colunas; o código do trecho SNV é só texto.
 */
export interface PerfilFiltrosProps {
  concessaoId: string;
  /** Eixos principais em uso; o seletor de rodovia só aparece com mais de um. */
  eixos: { id: string; codigo: string; rodovia: string; uf: string }[];
  eixoId: string;
  de: { texto?: string; valor?: number };
  ate: { texto?: string; valor?: number };
  erro?: string | null;
  /** Trechos SNV que o intervalo toca, só como informação. */
  trechosSnv?: string[];
}

const campo =
  "mt-1 w-full min-h-11 rounded-input border border-data px-3 py-2 text-app-body font-mono tabular-nums transition-colors duration-state ease-lattice motion-reduce:transition-none";
const rotulo = "block text-app-label font-medium text-lichen";

export function PerfilFiltros({ concessaoId, eixos, eixoId, de, ate, erro, trechosSnv }: PerfilFiltrosProps) {
  const mostrar = (c: { texto?: string; valor?: number }) => c.texto ?? (c.valor === undefined ? "" : formatDecimalAte(c.valor, 3));
  return (
    <form method="get" action="/cadastro/perfil" data-testid="perfil-filtros" className="mb-4" noValidate>
      <input type="hidden" name="concessao" value={concessaoId} />
      {eixos.length <= 1 && <input type="hidden" name="eixo" value={eixoId} />}
      <div data-testid="perfil-filtros-grade" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        {eixos.length > 1 && (
          <label className="block">
            <span className={rotulo}>Rodovia</span>
            <select name="eixo" defaultValue={eixoId} className={`${campo} font-sans`}>
              {eixos.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.rodovia}/{e.uf} · {e.codigo}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block">
          <span className={rotulo}>Do marco km</span>
          <input
            name="de"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={mostrar(de)}
            aria-invalid={erro ? true : undefined}
            aria-describedby={erro ? "perfil-filtros-erro" : undefined}
            className={campo}
          />
        </label>
        <label className="block">
          <span className={rotulo}>Até o marco km</span>
          <input
            name="ate"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={mostrar(ate)}
            aria-invalid={erro ? true : undefined}
            aria-describedby={erro ? "perfil-filtros-erro" : undefined}
            className={campo}
          />
        </label>
        <div className="flex items-end">
          <button type="submit" className="btn btn-primary btn-sm min-h-11 w-full sm:w-auto">
            Mostrar perfil
          </button>
        </div>
      </div>
      {erro && (
        <p id="perfil-filtros-erro" role="alert" className="mt-2 text-app-label text-status-block-text">
          {erro}
        </p>
      )}
      <p className="mt-2 text-app-label text-lichen">
        Até {LIMITE_KM_CONSULTA} km por consulta.
        {trechosSnv && trechosSnv.length > 0 && (
          <span data-testid="perfil-trechos-snv" className="ml-2">
            {trechosSnv.length === 1 ? "Trecho SNV" : "Trechos SNV"}: <span className="font-mono">{trechosSnv.join(", ")}</span>
          </span>
        )}
      </p>
    </form>
  );
}
