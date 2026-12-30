/**
 * Ícones do mapa da home de obras (T-212): desenha cada ícone num disco colorido em canvas e
 * registra como imagem do maplibre. `setStyle` apaga as imagens — chamar de novo após `style.load`.
 */
import type { maplibregl } from "@/lib/maplibre";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { ICONES, ICONE_CAMADAS, type DesenhoObra } from "@/lib/domain/obra/icones";
import { SITUACOES, type SituacaoObra } from "@/lib/domain/obra/escolha";
import { CAMADAS, CAMADA_ICONE, type CamadaId } from "@/lib/domain/obra/pontos";

export const COR_SITUACAO: Record<SituacaoObra, string> = {
  ativo: CHART_COLORS.obraAtiva,
  pausado: CHART_COLORS.obraPausada,
  encerrado: CHART_COLORS.obraEncerrada,
};

export const COR_CAMADA: Record<CamadaId, string> = {
  furos: CHART_COLORS.mapSondagem,
  jazidas: CHART_COLORS.mapJazida,
  pedreiras: CHART_COLORS.mapPedreira,
  usinas: CHART_COLORS.mapUsina,
};

export const nomeImagem = (icone: string, variante: string) => `t212-${icone}-${variante}`;

const LADO = 64; // px do canvas; pixelRatio 2 → 32 px na tela
const RAIO_ANEL = 30;
const RAIO_DISCO = 27;
const LADO_ICONE = 34; // a grade 24 do ícone ocupa 34 px do canvas
const TRACO = 2; // unidades da grade 24

type Ctx = CanvasRenderingContext2D;

function desenhar(ctx: Ctx, icone: DesenhoObra, cor: string, traco: string) {
  ctx.clearRect(0, 0, LADO, LADO);
  ctx.beginPath();
  ctx.arc(LADO / 2, LADO / 2, RAIO_ANEL, 0, Math.PI * 2);
  ctx.fillStyle = CHART_COLORS.mapContornoPonto;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(LADO / 2, LADO / 2, RAIO_DISCO, 0, Math.PI * 2);
  ctx.fillStyle = cor;
  ctx.fill();
  ctx.save();
  const escala = LADO_ICONE / 24;
  ctx.translate((LADO - LADO_ICONE) / 2, (LADO - LADO_ICONE) / 2);
  ctx.scale(escala, escala);
  ctx.strokeStyle = traco;
  ctx.lineWidth = TRACO;
  ctx.lineCap = "square";
  ctx.lineJoin = "miter";
  ctx.fillStyle = traco;
  ctx.fill(new Path2D(icone.cheio), "evenodd");
  ctx.stroke(new Path2D(icone.traco));
  ctx.restore();
}

/**
 * Pares (ícone, variante, cor do disco, cor do traço): tipo de obra × situação, e camada × cor da camada.
 * Discos de situação e de camada são escuros → traço branco (`mapContornoPonto`).
 * Assim o ícone passa de 3:1 contra o disco (WCAG 1.4.11).
 */
function variantes(): [string, string, string, string][] {
  const camadas = new Set<string>(ICONE_CAMADAS);
  const pares: [string, string, string, string][] = [];
  for (const icone of Object.keys(ICONES)) {
    if (camadas.has(icone)) continue;
    for (const s of SITUACOES) pares.push([icone, s, COR_SITUACAO[s], CHART_COLORS.mapContornoPonto]);
  }
  for (const c of CAMADAS) pares.push([CAMADA_ICONE[c], c, COR_CAMADA[c], CHART_COLORS.mapContornoPonto]);
  return pares;
}

/** Idempotente (pula imagem já registrada); sem canvas 2D ou Path2D não faz nada. */
export function registrarIcones(map: Pick<maplibregl.Map, "hasImage" | "addImage">): void {
  if (typeof document === "undefined" || typeof Path2D === "undefined") return;
  const canvas = document.createElement("canvas");
  canvas.width = LADO;
  canvas.height = LADO;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  for (const [icone, variante, cor, traco] of variantes()) {
    const nome = nomeImagem(icone, variante);
    if (map.hasImage(nome)) continue;
    desenhar(ctx, ICONES[icone], cor, traco);
    map.addImage(nome, ctx.getImageData(0, 0, LADO, LADO), { pixelRatio: 2 });
  }
}
