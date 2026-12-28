import {
  closestCorners,
  pointerWithin,
  type Announcements,
  type CollisionDetection,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { ETAPA_NC_LABEL } from "@/lib/tarefa/nc/status";
import { destinoDoArraste } from "@/lib/tarefa/nc/quadro";

/** Tempo da queda do cartão, em ms, e a velocidade (px/s) a partir da qual ele quica um pouco ao pousar. */
const DURACAO_QUEDA = 300;
const VELOCIDADE_DE_ARREMESSO = 900;
/** Dedo parado por mais que isto antes de soltar: não há arremesso. */
const PAUSA_ANTES_DE_SOLTAR = 80;

/** Mola amortecida amostrada como curva `linear()`, para a animação rodar fora do JavaScript. */
function curvaDeMola(amortecimento: number): string {
  const pontos = 24;
  const w = (2 * Math.PI) / (DURACAO_QUEDA / 1000);
  const valores = Array.from({ length: pontos + 1 }, (_, i) => {
    if (i === pontos) return 1;
    const t = ((i / pontos) * DURACAO_QUEDA) / 1000;
    if (amortecimento >= 1) return 1 - (1 + w * t) * Math.exp(-w * t);
    const oscilacao = w * Math.sqrt(1 - amortecimento ** 2);
    const seno = ((amortecimento * w) / oscilacao) * Math.sin(oscilacao * t);
    return 1 - Math.exp(-amortecimento * w * t) * (Math.cos(oscilacao * t) + seno);
  });
  return `linear(${valores.map((v) => v.toFixed(4)).join(", ")})`;
}

/** `null` com movimento reduzido: o cartão troca de lugar sem deslizar. */
export function animacaoDeQueda(reduzido: boolean, velocidade: number): { duration: number; easing: string } | null {
  if (reduzido) return null;
  const temLinear = typeof CSS !== "undefined" && !!CSS.supports?.("animation-timing-function", "linear(0, 1)");
  return {
    duration: DURACAO_QUEDA,
    easing: temLinear ? curvaDeMola(velocidade > VELOCIDADE_DE_ARREMESSO ? 0.8 : 1) : "cubic-bezier(0.2, 0.8, 0.2, 1)",
  };
}

export interface Velocimetro {
  anotar: (x: number, y: number) => void;
  /** Velocidade no momento de soltar, em px/s; zero se o dedo parou antes. */
  aoSoltar: () => number;
}

export function criarVelocimetro(agora: () => number = () => performance.now()): Velocimetro {
  let ultimo: { x: number; y: number; t: number } | null = null;
  let velocidade = 0;
  return {
    anotar(x, y) {
      const t = agora();
      if (ultimo && t > ultimo.t) velocidade = (Math.hypot(x - ultimo.x, y - ultimo.y) / (t - ultimo.t)) * 1000;
      ultimo = { x, y, t };
    },
    aoSoltar() {
      const v = ultimo && agora() - ultimo.t <= PAUSA_ANTES_DE_SOLTAR ? velocidade : 0;
      ultimo = null;
      velocidade = 0;
      return v;
    },
  };
}

/** Com o ponteiro vale a coluna debaixo dele (fora das colunas cancela); com o teclado, a mais próxima. */
export const colisaoDoQuadro: CollisionDetection = (args) =>
  args.pointerCoordinates ? pointerWithin(args) : closestCorners(args);

/** Setas para os lados levam o cartão à coluna vizinha. */
export const irParaColunaVizinha: KeyboardCoordinateGetter = (evento, { currentCoordinates, context }) => {
  const sentido = evento.code === "ArrowRight" ? 1 : evento.code === "ArrowLeft" ? -1 : 0;
  if (sentido === 0 || !context.collisionRect) return undefined;
  evento.preventDefault();
  const centro = context.collisionRect.left + context.collisionRect.width / 2;
  const vizinha = context.droppableContainers
    .getEnabled()
    .map((c) => context.droppableRects.get(c.id))
    .filter((r) => r !== undefined)
    .map((r) => ({ esquerda: r.left, topo: r.top, distancia: (r.left + r.width / 2 - centro) * sentido }))
    .filter((r) => r.distancia > 24)
    .sort((a, b) => a.distancia - b.distancia)[0];
  return vizinha ? { x: vizinha.esquerda + 8, y: vizinha.topo + 8 } : currentCoordinates;
};

const nomeDaColuna = (id: unknown) => {
  const etapa = destinoDoArraste(String(id ?? ""));
  return etapa ? `na coluna ${ETAPA_NC_LABEL[etapa]}` : "fora das colunas";
};

export function avisosDoArraste(nomeDaNc: (id: string) => string): Announcements {
  return {
    onDragStart: ({ active }) => `${nomeDaNc(String(active.id))} pega.`,
    onDragOver: ({ active, over }) => `${nomeDaNc(String(active.id))} ${nomeDaColuna(over?.id)}.`,
    onDragEnd: ({ active, over }) => `${nomeDaNc(String(active.id))} solta ${nomeDaColuna(over?.id)}.`,
    onDragCancel: ({ active }) => `Movimento cancelado. ${nomeDaNc(String(active.id))} voltou ao lugar.`,
  };
}

export const INSTRUCOES_DO_ARRASTE = {
  draggable:
    "Para mover a não conformidade, pressione Espaço, use as setas para os lados e Espaço de novo para soltar. Esc cancela. Enter abre o painel.",
};
