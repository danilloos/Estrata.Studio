"use client";

import { useEffect, useRef, useState } from "react";
import type { MarcaCliente as Marca } from "@/lib/obra/marca";

/** Altura da imagem e corpo do nome por lugar de uso (T-216, §Home-Obras §16.2). */
const TAMANHO = {
  cabecalho: { img: "h-8 max-w-[160px] sm:h-10 sm:max-w-[200px]", texto: "text-[15px] font-medium" },
  cartao: { img: "h-10 max-w-[160px]", texto: "text-app-body font-medium" },
  mini: { img: "h-5 max-w-[96px]", texto: "text-app-label" },
} as const;

export type TamanhoLogo = keyof typeof TAMANHO;

/** Logo com troca para o nome em texto quando não há URL ou a imagem não carrega. */
export interface LogoProps {
  url: string | null;
  nome: string;
  tamanho?: TamanhoLogo;
  /** O nome já está escrito ao lado: imagem sem texto alternativo e, sem imagem, nada. */
  decorativa?: boolean;
}

export function Logo({ url, nome, tamanho = "cabecalho", decorativa = false }: LogoProps) {
  const [quebrou, setQuebrou] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // O <img> vem do servidor: se falhou antes da hidratação, o onError não disparou.
  useEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth === 0) setQuebrou(true);
  }, [url]);
  if ((!url || quebrou) && decorativa) return null;
  if (!url || quebrou) {
    return <span className={`block min-w-0 font-display leading-tight text-forest-ink truncate max-w-[22ch] ${TAMANHO[tamanho].texto}`}>{nome}</span>;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- logo dinâmico do storage do cliente
    <img ref={ref} src={url} alt={decorativa ? "" : nome} onError={() => setQuebrou(true)} className={`w-auto object-contain ${TAMANHO[tamanho].img}`} />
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
