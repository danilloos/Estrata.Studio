"use client";

import { useEffect, useState } from "react";

/**
 * Count-up do valor do `KpiCard` (T-159 fatia 4).
 *
 * O estado inicial é o valor FINAL — SSR, ausência de JS e
 * `prefers-reduced-motion` já pintam o número certo, e a animação só existe
 * depois que o efeito roda no cliente.
 *
 * Os quadros intermediários herdam as casas decimais do próprio texto final
 * (o servidor já formatou em pt-BR), em vez de exigir que cada caller repita
 * a configuração do `toLocaleString`. O último quadro assenta no texto final
 * literal: o que fica na tela é sempre o que o servidor calculou, nunca uma
 * reformatação local que poderia divergir.
 */

/** Espelhado no `animation-delay` de `.animate-regua-enter` (globals.css). */
export const KPI_COUNT_UP_MS = 400;

export function KpiValorAnimado({ ate, final }: { ate: number; final: string }) {
  const [texto, setTexto] = useState(final);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const casas = final.split(",")[1]?.length ?? 0;
    const formato = new Intl.NumberFormat("pt-BR", {
      minimumFractionDigits: casas,
      maximumFractionDigits: casas,
    });

    const inicio = performance.now();
    let frame = 0;
    const passo = (agora: number) => {
      const t = Math.min((agora - inicio) / KPI_COUNT_UP_MS, 1);
      if (t >= 1) {
        setTexto(final);
        return;
      }
      // Ease-out cúbica — mesma sensação de desaceleração da curva lattice.
      setTexto(formato.format(ate * (1 - Math.pow(1 - t, 3))));
      frame = requestAnimationFrame(passo);
    };
    frame = requestAnimationFrame(passo);

    return () => cancelAnimationFrame(frame);
  }, [ate, final]);

  return <>{texto}</>;
}
