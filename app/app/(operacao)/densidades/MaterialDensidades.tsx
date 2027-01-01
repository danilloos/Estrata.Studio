import { CancelarRegistro } from "@/components/cancelamento/CancelarRegistro";
import { SetaIcon } from "@/components/icons/sinais";
import { formatDate, formatDecimal } from "@/lib/domain/format";
import { densidadeDeHoje, ESTADO_INFO, ESTADOS_DENSIDADE, type DensidadeReferencia, type MaterialComDensidade } from "@/lib/densidade/schema";

const valor = (n: number) => formatDecimal(n, 3);

/** Linha do material: o valor em uso por estado; aberta, mostra as medições da obra e a fonte da literatura. */
export function MaterialDensidades({ material, aberto, cancelaveis }: { material: MaterialComDensidade; aberto: boolean; cancelaveis: string[] }) {
  return (
    <details className="group" open={aberto} data-testid={`densidade-${material.codigo}`}>
      <summary className="list-none [&::-webkit-details-marker]:hidden cursor-pointer p-4 grid grid-cols-[1fr_auto] lg:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))_auto] gap-x-4 gap-y-3 items-center hover:bg-hover-row">
        <span className="font-semibold text-app-body text-forest-ink">{material.nome}</span>
        <span className="col-span-2 lg:col-span-4 order-3 lg:order-none grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2">
          {ESTADOS_DENSIDADE.map((e) => {
            const d = densidadeDeHoje(material, e);
            return (
              <span key={e} className="block min-w-0" data-testid={`densidade-${material.codigo}-${e}`}>
                <span className="block text-app-label text-lichen">{ESTADO_INFO[e].label}</span>
                <span className="block text-app-body tabular-nums text-forest-ink">{d ? valor(d.valor) : "—"}</span>
                {d && (
                  <span className={`block text-app-label ${d.origem === "campo" ? "text-status-ok-text font-semibold" : "text-lichen"}`}>
                    {d.origem === "campo" ? "Medida na obra" : "Literatura"}
                  </span>
                )}
              </span>
            );
          })}
        </span>
        <SetaIcon width={18} height={18} className="text-lichen transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
      </summary>
      <div className="px-4 pb-4 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="min-w-0">
          <h3 className="font-semibold text-app-body text-forest-ink">Medidas nesta obra</h3>
          {material.medidas.length === 0 ? (
            <p className="text-app-body text-lichen mt-1">Nenhuma. O sistema usa a literatura.</p>
          ) : (
            <ul className="divide-y divide-subtle">
              {material.medidas.map((d) => (
                <li key={d.id} className="py-3 flex items-start justify-between gap-3 flex-wrap" data-testid={`medida-${d.id}`}>
                  <div className="min-w-0 text-app-body">
                    <p className={d.cancelado_em ? "text-lichen line-through" : "text-forest-ink"}>
                      <span className="tabular-nums font-semibold">{valor(d.valor)} t/m³</span>, {ESTADO_INFO[d.estado].label.toLowerCase()}, em {formatDate(d.data)}
                    </p>
                    <p className="text-lichen break-words">{d.metodo}{d.observacao && `. ${d.observacao}`}</p>
                    {d.cancelado_em && <p className="text-status-block-text break-words">Cancelada. Motivo: {d.cancelamento_motivo}</p>}
                  </div>
                  {cancelaveis.includes(d.id) && (
                    <CancelarRegistro
                      tabela="densidade_obra"
                      id={d.id}
                      rotulo="Cancelar medida"
                      titulo="Cancelar esta densidade?"
                      efeito="O sistema volta a usar a medida anterior ou, se não houver, a literatura. O saldo de fresado muda na hora."
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="min-w-0">
          <h3 className="font-semibold text-app-body text-forest-ink">Literatura</h3>
          <ul className="divide-y divide-subtle">
            {ESTADOS_DENSIDADE.map((e) => {
              const r = material.referencias.find((x) => x.estado === e);
              return r && <LinhaLiteratura key={e} referencia={r} />;
            })}
          </ul>
        </div>
      </div>
    </details>
  );
}

function LinhaLiteratura({ referencia: r }: { referencia: DensidadeReferencia }) {
  return (
    <li className="py-3 text-app-body">
      <p className="text-forest-ink">
        {ESTADO_INFO[r.estado].label}: <span className="tabular-nums font-semibold">{valor(r.valor)} t/m³</span>
        {r.minimo !== null && r.maximo !== null && <span className="tabular-nums"> (de {valor(r.minimo)} a {valor(r.maximo)})</span>}
      </p>
      {r.observacao && <p className="text-lichen">{r.observacao}</p>}
      {r.fonte ? (
        <p className="text-lichen break-words">
          Fonte:{" "}
          {r.fonte_url ? (
            <a href={r.fonte_url} target="_blank" rel="noreferrer" className="text-forest-ink underline">{r.fonte}</a>
          ) : (
            r.fonte
          )}
        </p>
      ) : (
        <p className="text-status-warn-text">Sem fonte conferida. Confirme em campo antes de usar.</p>
      )}
    </li>
  );
}
