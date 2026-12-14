import { useEffect, useRef } from "react";
import clsx from "clsx";
import { semAcento } from "@/lib/domain/format";
import type {
  Inconsistencia,
  TipoCampo,
} from "@/lib/domain/ficha_catalogo/_types";

/**
 * Helpers de formato, estilo e foco da GradeFicha — T-53 fatia 6.
 *
 * `inputCls` daqui NÃO é o de `@/components/ui/inputCls`: aquele não recebe
 * severidade, este tem assinatura própria (borda por severidade de
 * inconsistência). A divergência é anterior a esta fatia — o T-116, ao dedupar
 * `inputCls` em 27 arquivos, deixou este de fora de propósito.
 */

export function inputCls(
  severidade: "erro" | "alerta" | "info" | null,
  isCurrent: boolean,
  isReadOnly: boolean,
  isTravado = false,
): string {
  return clsx(
    // DS §9.6: "numerais sempre tabulares" — a grade é a superfície mais
    // densa em números do app; tnum não afeta texto não-numérico.
    // T-70: min-h-11 (44px) — alvo de toque mínimo pra prancheta tablet;
    // py-1.5 sozinho ficava ~32px, abaixo do mínimo Apple/Android (44-48px).
    "w-full min-h-11 px-2 py-2 rounded font-sans text-[13px] text-forest-ink tnum",
    "border bg-paper",
    severidade === "erro"
      ? "border-status-block-dot focus:ring-2 focus:ring-status-block-dot/30"
      : severidade === "alerta"
        ? "border-status-warn-dot focus:ring-2 focus:ring-status-warn-dot/30"
        : "border-subtle focus:border-forest-ink focus:ring-2 focus:ring-accent-500/20",
    isCurrent && !isReadOnly && !isTravado && "ring-1 ring-forest-ink/30",
    // T-80: "travada (hachura sutil)" — distinta do cinza plano de isReadOnly
    // (ficha terminal). Hachura via repeating-linear-gradient definida em
    // globals.css (`.grade-cell-travado`), tinta forest a 6% sobre parchment.
    isTravado
      ? "grade-cell-travado cursor-not-allowed text-lichen"
      : isReadOnly && "bg-parchment/40 cursor-not-allowed text-lichen",
    "outline-hidden transition-colors",
  );
}

export function tipoToInputType(tipo: TipoCampo): string {
  switch (tipo) {
    case "number":
      return "number";
    case "date":
      return "date";
    case "time":
      return "time";
    case "datetime":
      return "datetime-local";
    default:
      return "text";
  }
}

export function formatInputValue(value: unknown, tipo: TipoCampo): string {
  if (value === null || value === undefined) return "";
  if (tipo === "boolean") return value ? "true" : "false";
  return String(value);
}

export function parseInputValue(value: string, tipo: TipoCampo): unknown {
  if (value === "") return undefined;
  if (tipo === "number") {
    const num = Number(value);
    return Number.isFinite(num) ? num : undefined;
  }
  if (tipo === "boolean") return value === "true";
  return value;
}

export function formatDisplay(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") {
    return value.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
  }
  return String(value);
}

export function pickWorstSeverity(
  incs: readonly Inconsistencia[],
): "erro" | "alerta" | "info" | null {
  if (incs.length === 0) return null;
  if (incs.some((i) => i.severidade === "erro")) return "erro";
  if (incs.some((i) => i.severidade === "alerta")) return "alerta";
  return "info";
}

/**
 * Normaliza label da banda para slug ASCII usado em data-testid.
 * Ex.: "Cabeçalho" → "cabecalho", "CAP 50/70" → "cap-50-70",
 * "Classificação ISC" → "classificacao-isc".
 */
export function slugifyBanda(banda: string): string {
  return semAcento(banda)
    .replace(/[^a-z0-9]+/g, "-") // non-alphanum → dash
    .replace(/^-+|-+$/g, ""); // trim leading/trailing dashes
}

/**
 * Quando `isCurrent` muda, foca o input. Quando `isEditing` liga além disso,
 * seleciona todo conteúdo (cursor no fim não é padrão, mas select é mais útil).
 *
 * T-248 (a): o foco da PRIMEIRA vez (a ficha acabou de abrir) não rola a tela. Tabela larga (FE04, FE18,
 * FE21, FE24) abria rolada para a direita e escondia a coluna de rótulos. Depois, na navegação pelo
 * teclado, o foco rola normalmente até a célula.
 */
export function useEffectFocus(
  ref: React.MutableRefObject<HTMLInputElement | HTMLSelectElement | null>,
  isCurrent: boolean,
  isEditing: boolean,
) {
  const primeiraVez = useRef(true);
  useEffect(() => {
    const montagem = primeiraVez.current;
    primeiraVez.current = false;
    if (isCurrent && ref.current) {
      if (montagem) ref.current.focus({ preventScroll: true });
      else ref.current.focus();
      if (isEditing && "select" in ref.current) {
        ref.current.select();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCurrent, isEditing]);
}
