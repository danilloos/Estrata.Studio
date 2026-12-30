"use client";

import { useEffect, useRef, useState } from "react";
import { CorteDoPavimento } from "./CorteDoPavimento";

/** Uma vez por visita: a marca vive na aba e some quando ela fecha. */
const CHAVE_VISTA = "pavitrack_cena_vista";
/** Tela larga e sem pedido de menos movimento; nos outros casos o desenho nem é carregado. */
const PODE_ANIMAR = "(min-width: 1024px) and (prefers-reduced-motion: no-preference)";

/**
 * Painel ao lado da entrada: o corte do pavimento parado e, uma vez por visita, a cena do corte até o laboratório por
 * cima dele. Todas as peças seguem a mesma linha do tempo, então pausar e repetir vale para o conjunto. A cena para
 * quando a pessoa começa a digitar e não recomeça sozinha.
 */
export function CenaDoTestemunho() {
  const palco = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState<string | null>(null);
  const [acao, setAcao] = useState<"Pausar" | "Continuar" | "Ver de novo">("Pausar");

  const pecas = () => palco.current?.getAnimations({ subtree: true }) ?? [];

  function parar(proxima: "Continuar" | "Ver de novo") {
    pecas().forEach((p) => p.pause());
    setAcao(proxima);
  }

  useEffect(() => {
    if (!window.matchMedia(PODE_ANIMAR).matches) return;
    let cancelada = false;
    const aoDigitar = () => {
      cancelada = true;
      // Já terminou: continua oferecendo "Ver de novo".
      setAcao((a) => (a === "Pausar" ? "Continuar" : a));
      palco.current?.getAnimations({ subtree: true }).forEach((p) => p.pause());
    };
    document.addEventListener("beforeinput", aoDigitar, { once: true });
    try {
      if (!sessionStorage.getItem(CHAVE_VISTA)) {
        import("./cena_testemunho").then(
          (m) => {
            if (cancelada) return;
            sessionStorage.setItem(CHAVE_VISTA, "1");
            setSvg(m.CENA_SVG);
          },
          () => {
            // Sem rede para o desenho: fica o corte parado.
          },
        );
      }
    } catch {
      // Armazenamento bloqueado no navegador: fica o corte parado.
    }
    return () => {
      cancelada = true;
      document.removeEventListener("beforeinput", aoDigitar);
    };
  }, []);

  function aoClicar() {
    if (acao === "Pausar") return parar("Continuar");
    if (acao === "Ver de novo") pecas().forEach((p) => (p.currentTime = 0));
    pecas().forEach((p) => p.play());
    setAcao("Pausar");
  }

  return (
    <div className="relative h-full">
      <CorteDoPavimento />
      {svg && (
        <div
          ref={palco}
          data-cena-testemunho
          className="animate-overlay-enter absolute inset-0 overflow-clip bg-parchment"
          onAnimationEnd={(e) => {
            if (e.animationName === "tt-camera") parar("Ver de novo");
          }}
        >
          <div className="sticky top-0 h-[100dvh]">
            <div
              aria-hidden
              className="h-full [&>svg]:block [&>svg]:h-full [&>svg]:w-full [&>svg]:overflow-visible"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
            <button type="button" onClick={aoClicar} className="btn btn-outline absolute bottom-6 right-6 bg-paper">
              {acao}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
