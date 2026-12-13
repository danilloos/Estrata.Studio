"use client";

/**
 * GradePolynomial — placeholder para campos `tipo === "polynomial_lookup"`.
 *
 * Nenhuma FE Wave 1 usa polynomial_lookup; FE07 (Calibração) em Wave 2 usará.
 * Renderiza um placeholder informativo enquanto a UI completa não é construída.
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §6.5.3 (T-40.B Phase 2b).
 */

import { clsx } from "clsx";
import type { Campo } from "@/lib/domain/ficha_catalogo/_types";

export interface GradePolynomialProps {
readonly campo: Campo;
readonly value: unknown;
readonly severidade: "erro" | "alerta" | "info" | null;
readonly isReadOnly: boolean;
readonly onChange: (points: Array<{ x: number; y: number }>) => void;
}

export function GradePolynomial({
campo,
value,
severidade,
}: GradePolynomialProps) {
const pointsCount =
typeof value === "object" && value !== null && "points" in value
? (value as { points?: unknown[] }).points?.length ?? 0
: 0;

return (
<div
className={clsx(
"my-2 rounded border bg-paper px-3 py-2 text-[13px]",
severidade === "erro"
? "border-status-block-dot/60"
: severidade === "alerta"
? "border-status-warn-dot/60"
: "border-subtle"
)}
data-testid={`grade-polynomial-${campo.name}`}
data-tipo="polynomial_lookup"
>
<div className="font-semibold text-forest-ink">{campo.label}</div>
<div className="text-lichen mt-1">
Curva de calibração ({pointsCount} ponto{pointsCount === 1 ? "" : "s"}).
Editor visual será implementado em Wave 2 (FE07).
</div>
</div>
);
}
