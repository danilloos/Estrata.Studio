"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { carregarPontosAction } from "@/lib/obra/actions";
import type { PontoMaterial, Vista } from "@/lib/domain/obra/pontos";
import type { EstadoPontos } from "./ControleVista";

/**
 * Pontos de material sob demanda (T-212): carrega na 1ª vez que a vista vira "materiais".
 * `inicial`: undefined = ainda não carregado; null = o servidor tentou e falhou; array = pronto.
 */
export function usePontosMateriais(vista: Vista, inicial?: PontoMaterial[] | null) {
  const [pontos, setPontos] = useState<PontoMaterial[]>(inicial ?? []);
  const [estado, setEstado] = useState<EstadoPontos>(inicial === undefined ? "ocioso" : inicial === null ? "erro" : "pronto");
  const vivo = useRef(true);
  // StrictMode roda a limpeza e o efeito de novo: o efeito religa a flag.
  useEffect(() => {
    vivo.current = true;
    return () => { vivo.current = false; };
  }, []);

  const recarregar = useCallback(async () => {
    setEstado("carregando");
    try {
      const r = await carregarPontosAction();
      if (!vivo.current) return;
      if (r.ok) {
        setPontos(r.pontos);
        setEstado("pronto");
      } else {
        setEstado("erro");
      }
    } catch {
      if (vivo.current) setEstado("erro");
    }
  }, []);

  useEffect(() => {
    if (vista === "materiais" && estado === "ocioso") void recarregar();
  }, [vista, estado, recarregar]);

  return { pontos, estado, recarregar };
}
