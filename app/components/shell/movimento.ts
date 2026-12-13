"use client";

import { useReducedMotion, type Transition } from "framer-motion";

/** Curva do projeto (`ease-lattice`) e durações do DESIGN.md §Movimento, em segundos. */
const EASE_LATTICE = [0.2, 0.8, 0.2, 1] as const;
const DURACAO_ESTADO = 0.15;
const DURACAO_PAINEL = 0.22;

/**
 * Único lugar onde o shell decide entre mola e movimento reduzido (T-275 M4).
 * Usa `useReducedMotion` do Framer Motion: com `prefers-reduced-motion: reduce`
 * deslizes e molas viram transição de opacidade de 150 ms e o indicador troca
 * de lugar sem deslizar. Mola criticamente amortecida (`bounce: 0`); só ganha
 * um pouco de quique (até 0,2) quando o gesto soltou com velocidade.
 */
export function useMovimento() {
  const reduzido = Boolean(useReducedMotion());
  const fade: Transition = { duration: DURACAO_ESTADO, ease: EASE_LATTICE };
  const mola: Transition = reduzido ? { duration: 0 } : { type: "spring", bounce: 0, duration: 0.35 };
  return {
    reduzido,
    fade,
    mola,
    /** Mola da gaveta ao soltar o dedo: leva a velocidade do gesto. */
    molaComVelocidade: (velocidade: number): Transition =>
      reduzido
        ? fade
        : { type: "spring", bounce: Math.min(0.2, Math.abs(velocidade) / 5000), duration: 0.4, velocity: velocidade },
    /** Abrir/fechar grupo: altura em 220 ms (exceção do acordeão); reduzido = só opacidade. */
    painel: (reduzido
      ? { height: { duration: 0 }, opacity: fade }
      : {
          height: { duration: DURACAO_PAINEL, ease: EASE_LATTICE },
          opacity: { duration: DURACAO_PAINEL, ease: EASE_LATTICE },
        }) as Transition,
    /** Resposta ao toque: escala 0,97 ao apertar; reduzido não escala. */
    toque: reduzido ? { opacity: 0.7 } : { scale: 0.97 },
  };
}
