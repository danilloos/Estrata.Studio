import type { LoteComFaixas, MarcoParticao, ObraComFaixas, TipoObraCliente } from "@/lib/malha/queries";
import { foraDaFatia } from "@/lib/domain/malha/obras";
import { contarFaixasForaDoLote } from "@/lib/domain/malha/pendencias";
import type { FaixaLote as FaixaLoteParticao } from "@/lib/domain/malha/particao";
import { FAMILIAS_OBRA, TIPOS_OBRA } from "@/lib/domain/malha/tipos_obra";
import { FaixasDaObra, type FaixaObraUI } from "./FaixasDaObra";
import { NovaObraPanel } from "./NovaObraPanel";
import { RecalcularNomesObras } from "./RecalcularNomesObras";
import { ImportarObrasPer } from "./ImportarObrasPer";
import { MalhaPreviewMapa } from "./MalhaPreviewMapa";
import { paletaDosLotes } from "./cores";

/**
 * Etapa Obras do wizard (T-169 f6) — catálogo das obras do PER sobre a malha.
 * Spec §T-169-Malha §6: cadastro manual (obra com várias faixas), importação
 * dos KMZ PER com "juntar candidatas", tipos do cliente e o aviso "fora do
 * lote" derivado na leitura (§6.3 — nada no banco).
 */

/** Faixas do lote da obra, no formato de `verificarParticao`/`foraDaFatia`.
 * Sem lote (ou lote inexistente) devolve null — nada a comparar, sem aviso. */
function faixasDoLote(lotes: LoteComFaixas[], loteId: string | null): FaixaLoteParticao[] | null {
  if (!loteId) return null;
  const lote = lotes.find((l) => l.id === loteId);
  if (!lote) return null;
  return lote.faixas.map((f) => ({ ...f, lote: lote.codigo }));
}

/** Rodovias endereçáveis da malha — os dois endereços do leito coincidente (§2.1). */
export function rodoviasDaMalha(marcos: MarcoParticao[]): string[] {
  return [
    ...new Set(marcos.flatMap((m) => (m.rodovia_coincidente ? [m.rodovia, m.rodovia_coincidente] : [m.rodovia]))),
  ].sort();
}

/** Contagem por família + faixas fora do lote (§6.3) — usado pelas etapas Obras e Revisão. */
export function resumoDasObras(
  obras: ObraComFaixas[],
  lotes: LoteComFaixas[],
  tiposCliente: TipoObraCliente[]
): { porFamilia: Map<string, number>; foraTotal: number } {
  const porFamilia = new Map<string, number>();
  for (const o of obras) {
    const familia = tipoCatalogo(o, tiposCliente).familia;
    porFamilia.set(familia, (porFamilia.get(familia) ?? 0) + 1);
  }
  // Regra do "fora do lote" vive no motor de pendências (SPECS §T-168b).
  const foraTotal = contarFaixasForaDoLote(lotes, obras);
  return { porFamilia, foraTotal };
}

export function EtapaObras({
  concessao,
  obras,
  tiposCliente,
  lotes,
  marcos,
}: {
  concessao: { id: string; nome: string };
  obras: ObraComFaixas[];
  tiposCliente: TipoObraCliente[];
  lotes: LoteComFaixas[];
  marcos: MarcoParticao[];
}) {
  const rodovias = rodoviasDaMalha(marcos);
  const paleta = paletaDosLotes(obras.map((o) => o.id));
  const lotesSelect = lotes.map((l) => ({ id: l.id, codigo: l.codigo }));
  const { porFamilia, foraTotal } = resumoDasObras(obras, lotes, tiposCliente);

  return (
    <div className="space-y-6">
      <section aria-labelledby="etapa-obras">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="etapa-obras" className="font-display text-app-h2 text-forest-ink">
              Obras — {concessao.nome}
            </h2>
            <p className="mt-1 text-app-body text-lichen max-w-2xl">
              As obras previstas no PER (duplicações, interseções, praças…) e a restauração contínua.
              Cada uma ocupa trechos — faixas — da malha do seu lote.
            </p>
          </div>
          <div className="flex flex-col items-end gap-2">
            <NovaObraPanel projetoId={concessao.id} lotes={lotesSelect} tiposCliente={tiposCliente} rodovias={rodovias} />
            <RecalcularNomesObras projetoId={concessao.id} />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2" data-testid="obras-resumo">
          <span className="rounded-card bg-[rgba(0,31,31,0.03)] px-3 py-2 text-app-label text-forest-ink">
            <strong className="tnum">{obras.length}</strong> {obras.length === 1 ? "obra" : "obras"}
          </span>
          {[...porFamilia.entries()].map(([familia, n]) => (
            <span key={familia} className="rounded-card bg-[rgba(0,31,31,0.03)] px-3 py-2 text-app-label text-lichen">
              {rotuloFamilia(familia)}: <strong className="tnum">{n}</strong>
            </span>
          ))}
          {foraTotal > 0 && (
            <span
              className="rounded-card bg-status-warn-bg px-3 py-2 text-app-label text-status-warn-text"
              data-testid="obras-fora-lote"
            >
              {foraTotal === 1 ? "1 faixa fora do lote" : `${foraTotal} faixas fora do lote`}
            </span>
          )}
          <a href="/admin/tipos-obra" className="rounded-card bg-[rgba(0,31,31,0.03)] px-3 py-2 text-app-label text-forest-ink underline">
            Tipos do cliente ({tiposCliente.length})
          </a>
        </div>
      </section>

      {marcos.length > 0 && obras.some((o) => o.faixas.length > 0) && (
        <MalhaPreviewMapa pontos={pontosDasObras(obras, marcos)} height={360} />
      )}

      <ImportarObrasPer projetoId={concessao.id} lotes={lotesSelect} marcos={marcos} />

      {obras.length === 0 ? (
        <p className="text-app-body text-lichen">
          Nenhuma obra cadastrada. Importe o KMZ do PER ou comece pelo “+ Nova obra”.
        </p>
      ) : (
        <ul className="space-y-3">
          {obras.map((o) => {
            const doLote = faixasDoLote(lotes, o.lote_concessao_id) ?? [];
            return (
              <FaixasDaObra
                key={o.id}
                obra={{
                  id: o.id,
                  nome: o.nome,
                  tipoRotulo: rotuloTipo(o, tiposCliente),
                  familia: rotuloFamilia(tipoCatalogo(o, tiposCliente).familia),
                  ano_concessao: o.ano_concessao,
                  faixas: o.faixas.map((f) => ({
                    ...f,
                    foraDoLote: doLote.length > 0 ? foraDaFatia(f, doLote) : false,
                  })),
                }}
                rodovias={rodovias}
                cor={paleta[o.id]}
                loteCodigo={lotes.find((l) => l.id === o.lote_concessao_id)?.codigo ?? null}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Tipo da obra: catálogo fixo (chave) ou tipo do cliente (família escolhida no cadastro). */
function tipoCatalogo(o: ObraComFaixas, tiposCliente: TipoObraCliente[]): { familia: string } {
  const t = TIPOS_OBRA.find((x) => x.chave === o.tipo_catalogo);
  if (t) return { familia: t.familia };
  const cliente = tiposCliente.find((x) => x.id === o.tipo_cliente_id);
  return { familia: cliente?.familia ?? "outros" };
}

/** Rótulo do tipo para exibição: catálogo ou nome do tipo do cliente. */
function rotuloTipo(o: ObraComFaixas, tiposCliente: TipoObraCliente[]): string {
  const t = TIPOS_OBRA.find((x) => x.chave === o.tipo_catalogo);
  if (t) return t.rotulo;
  const cliente = tiposCliente.find((x) => x.id === o.tipo_cliente_id);
  return cliente?.nome ?? "sem tipo";
}

export function rotuloFamilia(familia: string): string {
  return FAMILIAS_OBRA.find((f) => f.chave === familia)?.rotulo ?? "Sem família";
}

/**
 * Marcos cobertos por faixas de obra, coloridos por obra. O `MalhaPreviewMapa`
 * deriva a cor do próprio `grupo` (paleta determinística por chave) — usar o
 * id da obra garante a MESMA cor no mapa e no cartão.
 */
function pontosDasObras(obras: ObraComFaixas[], marcos: MarcoParticao[]) {
  // Mesmo critério da partição: [início, fim) com o último marco coberto
  // pela faixa que termina nele.
  const ultimoKm = new Map<string, number>();
  for (const m of marcos) {
    ultimoKm.set(m.rodovia, Math.max(m.km, ultimoKm.get(m.rodovia) ?? -Infinity));
  }
  return marcos
    .map((m) => {
      const fim = ultimoKm.get(m.rodovia);
      const obra = obras.find((o) =>
        o.faixas.some(
          (f) =>
            f.rodovia === m.rodovia &&
            m.km >= f.km_inicial &&
            (m.km < f.km_final || (m.km === f.km_final && m.km === fim))
        )
      );
      if (!obra) return null;
      return { lon: m.lon, lat: m.lat, grupo: obra.id };
    })
    .filter((p): p is { lon: number; lat: number; grupo: string } => p !== null);
}
