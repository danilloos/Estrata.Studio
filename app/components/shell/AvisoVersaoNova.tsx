"use client";

import { useEffect, useRef, useState } from "react";
import { getBuildNumber } from "@/lib/build-info";
import { ehAcaoNaoEncontrada, haVersaoNova } from "@/lib/versao/versao";

/**
 * Faixa "Há uma versão nova" (DECISÃO-230 B). Quem está com a tela aberta quando sai uma versão nova tem Server
 * Actions da versão antiga; o servidor novo não as reconhece e o toque parece não fazer nada. A tela percebe por:
 *  - consulta a `/api/versao` ao voltar para a aba, ao voltar a internet e a cada `intervaloMs` (no máximo uma por minuto);
 *  - resposta "ação não encontrada" do servidor (observada no `fetch` da janela; vale mesmo se a tela engolir o erro).
 * Nunca recarrega sozinha: a pessoa pode estar digitando. Sem sinal, a consulta falha em silêncio e não mostra nada.
 */

const MIN_ENTRE_CONSULTAS_MS = 60_000;
const PRAZO_CONSULTA_MS = 8_000;

export interface AvisoVersaoNovaProps {
  /** Número de build desta tela (padrão: o carimbado no build). */
  versaoAtual?: string;
  /** De quanto em quanto tempo conferir com a aba aberta (padrão: 10 minutos). */
  intervaloMs?: number;
  /** O que o botão faz (padrão: recarregar a página, que busca a versão nova na rede). */
  aoRecarregar?: () => void;
}

export function AvisoVersaoNova({
  versaoAtual = getBuildNumber(),
  intervaloMs = 10 * 60_000,
  aoRecarregar = () => window.location.reload(),
}: AvisoVersaoNovaProps) {
  const [nova, setNova] = useState(false);
  const ultima = useRef(0);

  useEffect(() => {
    if (versaoAtual === "dev") return;

    async function consultar() {
      const agora = Date.now();
      if (agora - ultima.current < MIN_ENTRE_CONSULTAS_MS) return;
      ultima.current = agora;
      const parar = new AbortController();
      const prazo = setTimeout(() => parar.abort(), PRAZO_CONSULTA_MS);
      try {
        const r = await window.fetch("/api/versao", { cache: "no-store", credentials: "omit", signal: parar.signal });
        if (!r.ok) return;
        const corpo: unknown = await r.json();
        const versao = corpo && typeof corpo === "object" ? (corpo as { versao?: unknown }).versao : undefined;
        if (haVersaoNova(versaoAtual, versao)) setNova(true);
      } catch {
        // Sem sinal, servidor no meio da publicação, resposta quebrada: tenta de novo na próxima volta.
      } finally {
        clearTimeout(prazo);
      }
    }

    const aoVoltarParaAba = () => {
      if (document.visibilityState === "visible") void consultar();
    };
    const aVoltaDaInternet = () => void consultar();
    document.addEventListener("visibilitychange", aoVoltarParaAba);
    window.addEventListener("online", aVoltaDaInternet);
    const volta = setInterval(() => {
      if (document.visibilityState !== "hidden") void consultar();
    }, intervaloMs);

    // Observa as respostas das Server Actions: "ação não encontrada" = esta tela é de uma versão anterior.
    const original = window.fetch;
    const observador: typeof window.fetch = async (...args) => {
      const r = await original.apply(window, args);
      try {
        if (ehAcaoNaoEncontrada(r)) setNova(true);
      } catch {
        // observar nunca pode quebrar a chamada
      }
      return r;
    };
    window.fetch = observador;

    return () => {
      document.removeEventListener("visibilitychange", aoVoltarParaAba);
      window.removeEventListener("online", aVoltaDaInternet);
      clearInterval(volta);
      if (window.fetch === observador) window.fetch = original;
    };
  }, [versaoAtual, intervaloMs]);

  if (!nova) return null;
  return (
    <div
      role="status"
      data-aviso-versao-nova
      className="fixed inset-x-4 bottom-4 z-65 mx-auto flex max-w-md items-center justify-between gap-3 rounded-lg border border-subtle bg-paper px-4 py-3 text-app-body text-forest-ink shadow-lg"
    >
      <span>Há uma versão nova do sistema. Recarregue quando puder.</span>
      <button type="button" onClick={aoRecarregar} className="btn btn-fill btn-sm min-h-[44px] shrink-0">
        Recarregar
      </button>
    </div>
  );
}
