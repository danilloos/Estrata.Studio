"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Geometria arrastável/redimensionável do cadastro flutuante (T-165).
 *
 * Motivação: o `FormPanel` abre centralizado e alto (até 88vh), cobrindo a
 * listagem que está atrás — inclusive os cabeçalhos de coluna. Quem cadastra
 * perde justamente a referência que o painel flutuante existia para preservar.
 * Em vez de encolher o painel para todo mundo, o usuário passa a mover e
 * redimensionar conforme a própria tela.
 *
 * `x`/`y` são deslocamento a partir do CENTRO (0,0 = centralizado), não
 * coordenada absoluta: o `FormPanel` soma `calc(-50% + x)` na propriedade
 * `translate` (CSS Transforms L2). No Tailwind 4 `-translate-x-1/2` gera essa
 * mesma propriedade, então o centro não pode mais vir de classe.
 */

/** Prefixo novo de propósito: o antigo (`pavicycle_painel_`) guardava o tamanho a cada abertura, sem ninguém ter puxado o canto. */
const PREFIXO_STORAGE = "estrata_painel_";
/** Quanto do painel precisa continuar alcançável na viewport. */
const MARGEM_VISIVEL_PX = 80;
/** Evita gravar em localStorage a cada quadro do redimensionamento. */
const DEBOUNCE_PERSISTENCIA_MS = 300;

export interface PainelGeometria {
  x: number;
  y: number;
  /** `null` = usa o tamanho padrão do CSS (nunca redimensionado). */
  w: number | null;
  h: number | null;
}

export const GEOMETRIA_PADRAO: PainelGeometria = { x: 0, y: 0, w: null, h: null };

/** Centro (-50%) e deslocamento saem juntos: os dois usam a mesma propriedade `translate`. */
export function translateDe(g: PainelGeometria): string {
  return `calc(-50% + ${g.x}px) calc(-50% + ${g.y}px)`;
}

/** Tamanho escrito no `style` do elemento; vazio = tamanho padrão do CSS. */
const medidaNoStyle = (v: string): number | null => (v ? parseFloat(v) : null);

function carregar(chave: string): PainelGeometria | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PREFIXO_STORAGE + chave);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<PainelGeometria>;
    if (typeof p?.x !== "number" || typeof p?.y !== "number") return null;
    return {
      x: p.x,
      y: p.y,
      w: typeof p.w === "number" ? p.w : null,
      h: typeof p.h === "number" ? p.h : null,
    };
  } catch {
    return null; // storage indisponível ou JSON corrompido — usa o padrão
  }
}

function salvar(chave: string, g: PainelGeometria): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFIXO_STORAGE + chave, JSON.stringify(g));
  } catch {
    // modo privado/quota — preferência visual não bloqueia o cadastro
  }
}

/**
 * Mantém o painel alcançável: o topo nunca sobe acima da viewport (senão a
 * alça de arraste fica inacessível) e sempre sobra `MARGEM_VISIVEL_PX` de
 * painel na tela. Devolve o MESMO objeto quando nada muda, para o
 * `setGeometria` funcional poder sair sem re-render.
 */
export function limitarNaViewport(g: PainelGeometria, w: number, h: number): PainelGeometria {
  if (typeof window === "undefined" || w === 0 || h === 0) return g;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const minX = MARGEM_VISIVEL_PX - w / 2 - vw / 2;
  const maxX = vw / 2 + w / 2 - MARGEM_VISIVEL_PX;
  const minY = h / 2 - vh / 2;
  const maxY = vh / 2 + h / 2 - MARGEM_VISIVEL_PX;

  const x = Math.min(Math.max(g.x, minX), maxX);
  const y = Math.min(Math.max(g.y, minY), maxY);
  return x === g.x && y === g.y ? g : { ...g, x, y };
}

export function usePainelFlutuante(chave: string, aberto: boolean) {
  const painelRef = useRef<HTMLDivElement | null>(null);
  const [geometria, setGeometria] = useState<PainelGeometria>(GEOMETRIA_PADRAO);

  // Espelho síncrono: o ResizeObserver e o fim do arraste precisam do valor
  // corrente sem entrar na lista de dependências e recriar os handlers.
  const geometriaRef = useRef(geometria);
  geometriaRef.current = geometria;

  const arrasteRef = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const persistir = useCallback(
    (g: PainelGeometria) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => salvar(chave, g), DEBOUNCE_PERSISTENCIA_MS);
    },
    [chave]
  );

  // Restaura a preferência salva a cada abertura.
  useEffect(() => {
    if (!aberto) return;
    setGeometria(carregar(chave) ?? GEOMETRIA_PADRAO);
  }, [aberto, chave]);

  // Já montado: corrige uma geometria que não cabe mais (usuário salvou num
  // monitor grande e abriu num notebook).
  useEffect(() => {
    if (!aberto) return;
    const el = painelRef.current;
    if (!el) return;
    setGeometria((g) => limitarNaViewport(g, el.offsetWidth, el.offsetHeight));
  }, [aberto, geometria.w, geometria.h]);

  // O redimensionamento é do CSS (`resize: both`): ao puxar o canto, o navegador escreve
  // `width`/`height` no `style`. Abrir o painel ou o conteúdo crescer não escreve nada ali,
  // e por isso não vira preferência. Como o painel é centrado, metade da mudança vai para a
  // posição: o canto oposto fica parado e o canto puxado anda junto com o ponteiro.
  useEffect(() => {
    if (!aberto) return;
    const el = painelRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    let antes = { w: el.offsetWidth, h: el.offsetHeight };
    const obs = new ResizeObserver(() => {
      const agora = { w: el.offsetWidth, h: el.offsetHeight };
      const { w: dw, h: dh } = { w: agora.w - antes.w, h: agora.h - antes.h };
      antes = agora;
      const g = geometriaRef.current;
      if (medidaNoStyle(el.style.width) === g.w && medidaNoStyle(el.style.height) === g.h) return;
      const nova = { x: g.x + dw / 2, y: g.y + dh / 2, w: agora.w, h: agora.h };
      geometriaRef.current = nova;
      el.style.translate = translateDe(nova); // já neste quadro, sem esperar o React
      setGeometria(nova);
      persistir(nova);
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [aberto, persistir]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const aoPressionarAlca = useCallback((e: React.PointerEvent<HTMLElement>) => {
    // Clique em controle dentro da alça (fechar, resetar) não vira arraste.
    if ((e.target as HTMLElement).closest("button")) return;
    const el = painelRef.current;
    if (!el) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const g = geometriaRef.current;
    arrasteRef.current = { px: e.clientX, py: e.clientY, ox: g.x, oy: g.y };
  }, []);

  const aoMoverAlca = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const a = arrasteRef.current;
    const el = painelRef.current;
    if (!a || !el) return;
    const proposta = {
      ...geometriaRef.current,
      x: a.ox + (e.clientX - a.px),
      y: a.oy + (e.clientY - a.py),
    };
    setGeometria(limitarNaViewport(proposta, el.offsetWidth, el.offsetHeight));
  }, []);

  const aoSoltarAlca = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!arrasteRef.current) return;
      arrasteRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      persistir(geometriaRef.current);
    },
    [persistir]
  );

  const restaurarPadrao = useCallback(() => {
    setGeometria(GEOMETRIA_PADRAO);
    persistir(GEOMETRIA_PADRAO);
  }, [persistir]);

  const ajustado = geometria.x !== 0 || geometria.y !== 0 || geometria.w !== null;

  return {
    painelRef,
    geometria,
    ajustado,
    restaurarPadrao,
    alcaProps: {
      onPointerDown: aoPressionarAlca,
      onPointerMove: aoMoverAlca,
      onPointerUp: aoSoltarAlca,
      onPointerCancel: aoSoltarAlca,
    },
  };
}
