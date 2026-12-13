import type { LoteComFaixas, ObraComFaixas, MarcoParticao, TipoObraCliente } from "@/lib/malha/queries";
import { verificarParticao } from "@/lib/domain/malha/particao";
import { descreverPendencia, pendenciasDasObras } from "@/lib/domain/malha/pendencias";
import { resumoDasObras, rodoviasDaMalha, rotuloFamilia } from "./EtapaObras";
import { formatKmRange } from "@/lib/trecho/format";
import { SegmentosDaObra } from "./SegmentosDaObra";
import { paletaDosLotes } from "./cores";

/**
 * Etapa Segmentos do wizard (T-169 f7) — dividir cada obra em trechos
 * homogêneos da malha. Spec §T-169-Malha §9: a etapa só "fecha" quando toda
 * obra tem ao menos um segmento (o stepper deriva de `obrasSemSegmento`).
 */
export function EtapaSegmentos({
  concessao,
  obras,
  lotes,
  marcos,
}: {
  concessao: { id: string; nome: string };
  obras: ObraComFaixas[];
  lotes: LoteComFaixas[];
  marcos: MarcoParticao[];
}) {
  const rodovias = rodoviasDaMalha(marcos);
  const paleta = paletaDosLotes(obras.map((o) => o.id));
  const semSegmento = obras.filter((o) => o.trechos.length === 0).length;
  const totalSegmentos = obras.reduce((s, o) => s + o.trechos.length, 0);

  return (
    <div className="space-y-6">
      <section aria-labelledby="etapa-segmentos">
        <h2 id="etapa-segmentos" className="font-display text-app-h2 text-forest-ink">
          Segmentos — {concessao.nome}
        </h2>
        <p className="mt-1 text-app-body text-lichen max-w-2xl">
          Cada obra é dividida em trechos homogêneos da malha (os segmentos). A geometria sai da
          malha — informe só rodovia e km.
        </p>
        <div className="mt-4 flex flex-wrap gap-2" data-testid="segmentos-resumo">
          <span className="rounded-card bg-[rgba(0,31,31,0.03)] px-3 py-2 text-app-label text-forest-ink">
            <strong className="tnum">{totalSegmentos}</strong>{" "}
            {totalSegmentos === 1 ? "segmento" : "segmentos"}
          </span>
          {semSegmento > 0 ? (
            <span
              className="rounded-card bg-status-warn-bg px-3 py-2 text-app-label text-status-warn-text"
              data-testid="obras-sem-segmento"
            >
              {semSegmento === 1
                ? "1 obra sem segmento"
                : `${semSegmento} obras sem segmento`}
            </span>
          ) : (
            <span
              className="rounded-card bg-status-ok-bg px-3 py-2 text-app-label text-status-ok-text"
              data-testid="obras-com-segmento-ok"
            >
              Todas as obras com segmento
            </span>
          )}
        </div>
      </section>

      <ul className="space-y-3">
        {obras.map((o) => (
          <SegmentosDaObra
            key={o.id}
            obra={{ id: o.id, nome: o.nome, faixas: o.faixas, trechos: o.trechos }}
            rodovias={rodovias}
            cor={paleta[o.id]}
          />
        ))}
      </ul>
    </div>
  );
}

/**
 * Etapa Revisão do wizard (§9): resumo de tudo o que foi configurado +
 * lista de avisos derivados na leitura (§6.3 fora-do-lote, obras sem
 * segmento, lacunas de cobertura). Não bloqueia nada — é o retrato final.
 */
export function EtapaRevisao({
  concessao,
  resumo,
  particao,
  obras,
  lotes,
  tiposCliente,
}: {
  concessao: { id: string; nome: string };
  resumo: { total: number; porRodovia: { rodovia: string; marcos: number; kmMin: number; kmMax: number }[] };
  particao: ReturnType<typeof verificarParticao>;
  obras: ObraComFaixas[];
  lotes: LoteComFaixas[];
  tiposCliente: TipoObraCliente[];
}) {
  const { porFamilia } = resumoDasObras(obras, lotes, tiposCliente);

  // Avisos vêm do motor de pendências (SPECS §T-168b §3). "Obra sem lote" fica
  // de fora: a Revisão nunca a mostrou — ela aparece na visão geral do /admin.
  const avisos = pendenciasDasObras(lotes, obras)
    .filter((p) => p.tipo !== "obra_sem_lote")
    .map(descreverPendencia);

  return (
    <div className="space-y-6">
      <section aria-labelledby="etapa-revisao">
        <h2 id="etapa-revisao" className="font-display text-app-h2 text-forest-ink">
          Revisão — {concessao.nome}
        </h2>
        <p className="mt-1 text-app-body text-lichen max-w-2xl">
          Retrato final da configuração. Nada aqui bloqueia — a implantação continua editável em
          qualquer etapa.
        </p>
      </section>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="revisao-resumo">
        <div className="rounded-card bg-paper elev-lattice p-4">
          <p className="text-app-eyebrow font-mono uppercase text-lichen">Malha</p>
          <p className="mt-1 font-display tnum text-app-h2 text-forest-ink">
            {resumo.total.toLocaleString("pt-BR")}
          </p>
          <p className="text-app-label text-lichen">marcos a cada 100 m</p>
        </div>
        <div className="rounded-card bg-paper elev-lattice p-4">
          <p className="text-app-eyebrow font-mono uppercase text-lichen">Cobertura pelos lotes</p>
          <p className="mt-1 font-display tnum text-app-h2 text-forest-ink">
            {particao.coberturaPct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%
          </p>
          <p className="text-app-label text-lichen">
            {particao.cobertos.toLocaleString("pt-BR")} de {particao.total.toLocaleString("pt-BR")} marcos
          </p>
        </div>
        <div className="rounded-card bg-paper elev-lattice p-4">
          <p className="text-app-eyebrow font-mono uppercase text-lichen">Lotes</p>
          <p className="mt-1 font-display tnum text-app-h2 text-forest-ink">
            {new Set(obras.map((o) => o.lote_concessao_id).filter(Boolean)).size}
          </p>
          <p className="text-app-label text-lichen">com obras atribuídas</p>
        </div>
        <div className="rounded-card bg-paper elev-lattice p-4">
          <p className="text-app-eyebrow font-mono uppercase text-lichen">Obras</p>
          <p className="mt-1 font-display tnum text-app-h2 text-forest-ink">{obras.length}</p>
          <ul className="mt-1 text-app-label text-lichen">
            {[...porFamilia.entries()].map(([fam, n]) => (
              <li key={fam}>
                {rotuloFamilia(fam)}: <strong className="tnum">{n}</strong>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-card bg-paper elev-lattice p-4">
          <p className="text-app-eyebrow font-mono uppercase text-lichen">Segmentos</p>
          <p className="mt-1 font-display tnum text-app-h2 text-forest-ink">
            {obras.reduce((s, o) => s + o.trechos.length, 0)}
          </p>
          <p className="text-app-label text-lichen">trechos homogêneos de obra</p>
        </div>
        <div className="rounded-card bg-paper elev-lattice p-4">
          <p className="text-app-eyebrow font-mono uppercase text-lichen">Tipos do cliente</p>
          <p className="mt-1 font-display tnum text-app-h2 text-forest-ink">{tiposCliente.length}</p>
          <p className="text-app-label text-lichen">somados ao catálogo do PER</p>
        </div>
      </div>

      <section className="rounded-card bg-paper elev-lattice p-5">
        <h3 className="font-display text-app-h2 text-forest-ink">Malha por rodovia</h3>
        <table className="mt-2 w-full border-collapse">
          <thead>
            <tr className="text-left text-app-eyebrow font-mono uppercase text-lichen">
              <th className="py-1.5 pr-3">Rodovia</th>
              <th className="py-1.5 pr-3">Extensão</th>
              <th className="py-1.5 text-right">Marcos</th>
            </tr>
          </thead>
          <tbody>
            {resumo.porRodovia.map((r) => (
              <tr key={r.rodovia} className="data-border">
                <td className="py-1.5 pr-3 text-app-cell">{r.rodovia}</td>
                <td className="py-1.5 pr-3 text-app-cell font-mono">{formatKmRange(r.kmMin, r.kmMax)}</td>
                <td className="py-1.5 text-right text-app-cell tnum">{r.marcos.toLocaleString("pt-BR")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="rounded-card bg-paper elev-lattice p-5" data-testid="revisao-avisos">
        <h3 className="font-display text-app-h2 text-forest-ink">Avisos</h3>
        {particao.lacunas.length > 0 && (
          <p className="mt-2 text-app-label text-status-warn-text">
            {particao.lacunas.length}{" "}
            {particao.lacunas.length === 1 ? "lacuna de cobertura" : "lacunas de cobertura"} na
            malha fora dos lotes (§4).
          </p>
        )}
        {avisos.length === 0 && particao.lacunas.length === 0 ? (
          <p className="mt-2 text-app-body text-status-ok-text">Nenhum aviso — configuração completa.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-app-label text-status-warn-text">
            {avisos.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
