"use client";

import { useEffect, useRef, useState } from "react";
import type { MarcaCliente as Marca } from "@/lib/obra/marca";

/** Altura da imagem e corpo do nome por lugar de uso (T-216, §Home-Obras §16.2). */
const TAMANHO = {
  cabecalho: { img: "h-8 max-w-[160px] sm:h-10 sm:max-w-[200px]", texto: "text-[15px] font-medium truncate max-w-[22ch]" },
  cartao: { img: "h-10 max-w-[160px]", texto: "text-app-body font-medium truncate max-w-[22ch]" },
  mini: { img: "h-5 max-w-[96px]", texto: "text-app-label truncate max-w-[22ch]" },
  barra: { img: "max-h-14 max-w-full", texto: "text-app-h2 text-center line-clamp-2" },
} as const;

export type TamanhoLogo = keyof typeof TAMANHO;

/** Logo com troca para o nome em texto quando não há URL ou a imagem não carrega. */
export interface LogoProps {
  url: string | null;
  nome: string;
  tamanho?: TamanhoLogo;
  /** O nome já está escrito ao lado: imagem sem texto alternativo e, sem imagem, nada. */
  decorativa?: boolean;
  /** Sobre fundo escuro: o nome que substitui a imagem sai claro. */
  inverso?: boolean;
  /** Logo feita para fundo claro, mostrada sobre fundo escuro: o que é escuro vira branco e a cor que contrasta fica. */
  negativo?: boolean;
}

/**
 * Filtro da logo em negativo. A primeira matriz põe a luminância do ponto na transparência; a rampa separa o que tem
 * contraste de 3:1 ou mais com o fundo da barra (luminância 0,17); o resto recebe branco, com a transparência original.
 */
function FiltroNegativo() {
  return (
    <svg aria-hidden="true" width="0" height="0" className="absolute">
      <filter id="logo-negativo" colorInterpolationFilters="linearRGB">
        <feColorMatrix in="SourceGraphic" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0.2126 0.7152 0.0722 0 0" />
        <feComponentTransfer result="claro">
          <feFuncA type="linear" slope="20" intercept="-2.9" />
        </feComponentTransfer>
        <feFlood floodColor="white" />
        <feComposite in2="SourceAlpha" operator="in" result="branco" />
        <feComposite in="claro" in2="branco" operator="atop" />
      </filter>
    </svg>
  );
}

export function Logo({ url, nome, tamanho = "cabecalho", decorativa = false, inverso = false, negativo = false }: LogoProps) {
  // Guarda qual endereço falhou: ao trocar de cliente, a logo nova tem a própria chance.
  const [falhou, setFalhou] = useState<string | null>(null);
  const quebrou = url !== null && falhou === url;
  const ref = useRef<HTMLImageElement>(null);
  // O <img> vem do servidor: se falhou antes da hidratação, o onError não disparou.
  useEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth === 0) setFalhou(url);
  }, [url]);
  if ((!url || quebrou) && decorativa) return null;
  if (!url || quebrou) {
    return <span className={`block min-w-0 font-display leading-tight ${inverso ? "text-paper" : "text-forest-ink"} ${TAMANHO[tamanho].texto}`}>{nome}</span>;
  }
  return (
    <>
      {negativo && <FiltroNegativo />}
      {/* eslint-disable-next-line @next/next/no-img-element -- logo dinâmico do storage do cliente */}
      <img
        ref={ref}
        src={url}
        alt={decorativa ? "" : nome}
        onError={() => setFalhou(url)}
        className={`w-auto object-contain ${TAMANHO[tamanho].img}${negativo ? " [filter:url(#logo-negativo)]" : ""}`}
      />
    </>
  );
}

/**
 * T-210 — canto superior esquerdo de `/obras` e `/painel`: logo do cliente e,
 * quando o contexto aponta uma concessão (só uma visível, ou escolhida no
 * filtro), o logo da concessão. Sem logo, o nome (§Home-Obras §14 L1).
 */
export function MarcaCliente({ marca, concessaoId }: { marca: Marca; concessaoId: string | null }) {
  const concessao =
    marca.concessoes.find((c) => c.id === concessaoId) ??
    (marca.concessoes.length === 1 ? marca.concessoes[0] : undefined);
  const mesmaMarca = concessao && concessao.nome === marca.tenantNome;
  return (
    <div className="flex items-center gap-3 min-w-0 max-w-full">
      <Logo url={marca.tenantLogoUrl} nome={marca.tenantNome} />
      {concessao && !mesmaMarca && (
        <>
          <span aria-hidden className="h-6 border-l border-data" />
          <Logo key={concessao.id} url={concessao.logoUrl} nome={concessao.nome} />
        </>
      )}
    </div>
  );
}
