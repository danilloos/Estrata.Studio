"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ResumoFuro } from "@/lib/sondagem/schema";

/** Espera no hover antes de ler, para não disparar leitura ao varrer o mapa. */
export const ESPERA_HOVER_MS = 150;
/** Furos guardados no cache do módulo; o mais antigo sai primeiro. */
export const MAX_ENTRADAS_CACHE = 100;

export type EstadoResumoFuro = "ocioso" | "carregando" | "ok" | "erro";

export interface ResumoFuroLido {
  estado: EstadoResumoFuro;
  resumo: ResumoFuro | null;
  tentarDeNovo: () => void;
}

// Cache por furo com a promessa (leituras em curso também ficam aqui).
// Map mantém a ordem de inserção: a primeira chave é a mais antiga.
const cache = new Map<string, Promise<ResumoFuro>>();

export function limparCacheResumoFuro(): void {
  cache.clear();
}

function guardar(id: string, p: Promise<ResumoFuro>) {
  cache.set(id, p);
  while (cache.size > MAX_ENTRADAS_CACHE) {
    const maisAntigo = cache.keys().next().value;
    if (maisAntigo === undefined) break;
    cache.delete(maisAntigo);
  }
}

function ler(id: string, signal: AbortSignal): Promise<ResumoFuro> {
  const p = (async () => {
    const res = await fetch(`/api/sondagens/${encodeURIComponent(id)}/resumo`, { signal });
    if (!res.ok) throw new Error(`resumo ${res.status}`);
    return (await res.json()) as ResumoFuro;
  })();
  guardar(id, p);
  // Erro ou cancelamento não ficam no cache: a próxima leitura tenta de novo.
  const soltar = () => {
    if (cache.get(id) === p) cache.delete(id);
  };
  let concluida = false;
  p.then(() => { concluida = true; }, soltar);
  // Cancelar uma leitura ainda em curso a tira do cache; uma já concluída fica.
  signal.addEventListener("abort", () => { if (!concluida) soltar(); });
  return p;
}

interface Lido {
  id: string;
  tentativa: number;
  estado: "carregando" | "ok" | "erro";
  resumo: ResumoFuro | null;
}

/**
 * Leitura do resumo do furo para o balão (DECISÃO-128). Hover espera
 * `ESPERA_HOVER_MS`; `imediato` (balão fixado) lê na hora. Trocar o `id`
 * cancela a leitura anterior.
 */
export function useResumoFuro(id: string | null, { imediato }: { imediato: boolean }): ResumoFuroLido {
  const [tentativa, setTentativa] = useState(0);
  const [lido, setLido] = useState<Lido | null>(null);
  const imediatoRef = useRef(imediato);
  const dispararRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    imediatoRef.current = imediato;
    if (imediato) dispararRef.current?.();
  }, [imediato]);

  useEffect(() => {
    dispararRef.current = null;
    if (!id) return;
    const ctrl = new AbortController();
    let vivo = true;
    let disparado = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const disparar = () => {
      if (disparado) return;
      disparado = true;
      if (timer) clearTimeout(timer);
      const p = cache.get(id) ?? ler(id, ctrl.signal);
      p.then(
        (resumo) => {
          if (vivo) setLido({ id, tentativa, estado: "ok", resumo });
        },
        () => {
          if (vivo && !ctrl.signal.aborted) setLido({ id, tentativa, estado: "erro", resumo: null });
        }
      );
    };
    dispararRef.current = disparar;

    if (imediatoRef.current || tentativa > 0 || cache.has(id)) disparar();
    else timer = setTimeout(disparar, ESPERA_HOVER_MS);

    return () => {
      vivo = false;
      dispararRef.current = null;
      if (timer) clearTimeout(timer);
      ctrl.abort();
    };
  }, [id, tentativa]);

  const tentarDeNovo = useCallback(() => {
    setLido(null);
    setTentativa((n) => n + 1);
  }, []);

  if (!id) return { estado: "ocioso", resumo: null, tentarDeNovo };
  if (!lido || lido.id !== id || lido.tentativa !== tentativa) return { estado: "carregando", resumo: null, tentarDeNovo };
  return { estado: lido.estado, resumo: lido.resumo, tentarDeNovo };
}
