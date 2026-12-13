/** Cobertura das camadas 0..prof_final — SPECS §Sondagens §7 (status conferida). */
import { formatDecimal } from "@/lib/domain/format";
export interface Intervalo { profDe: number; profAte: number }
export interface ProblemaCamadas { tipo: "lacuna" | "sobreposicao" | "aquem_do_fundo"; de: number; ate: number }
const TOL = 0.01; // 1 cm de ruído de digitação

export function verificarCamadas(camadas: Intervalo[], profFinal: number): ProblemaCamadas[] {
  const out: ProblemaCamadas[] = [];
  let cursor = 0;
  for (const c of [...camadas].sort((a, b) => a.profDe - b.profDe)) {
    if (c.profDe > cursor + TOL) out.push({ tipo: "lacuna", de: cursor, ate: c.profDe });
    else if (c.profDe < cursor - TOL) out.push({ tipo: "sobreposicao", de: c.profDe, ate: Math.min(cursor, c.profAte) });
    cursor = Math.max(cursor, c.profAte);
  }
  if (cursor < profFinal - TOL) out.push({ tipo: "aquem_do_fundo", de: cursor, ate: profFinal });
  return out;
}

const m = (v: number) => formatDecimal(v, 2);
export function podeConferir(a: { camadas: Intervalo[]; profFinal: number; temBoletimPdf: boolean }) {
  const motivos: string[] = [];
  if (!a.temBoletimPdf) motivos.push("Anexe o PDF do boletim.");
  for (const p of verificarCamadas(a.camadas, a.profFinal)) {
    if (p.tipo === "lacuna") motivos.push(`Lacuna entre camadas: ${m(p.de)}–${m(p.ate)} m.`);
    if (p.tipo === "sobreposicao") motivos.push(`Camadas sobrepostas: ${m(p.de)}–${m(p.ate)} m.`);
    if (p.tipo === "aquem_do_fundo") motivos.push(`Camadas não chegam ao fundo do furo: faltam ${m(p.de)}–${m(p.ate)} m.`);
  }
  return motivos.length ? ({ ok: false, motivos } as const) : ({ ok: true } as const);
}
