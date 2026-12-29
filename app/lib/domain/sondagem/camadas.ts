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

/** O que a janela e o testemunho precisam ter para a conferência. Espelha `fn_sondagem_pav_conferida` (0224); a foto é regra só do aplicativo. */
export interface ConferenciaPavimento {
  tipo: "pavimento" | "testemunho";
  rodovia: string | null;
  km: number | null;
  via: string | null;
  tipoPista: string | null;
  faixa: string | null;
  sentido: string | null;
  lado: string | null;
  comprimentoCm: number | null;
  larguraCm: number | null;
  defeitos: readonly string[];
  temFoto: boolean;
}

function faltasDoPavimento(p: ConferenciaPavimento): string[] {
  const janela = p.tipo === "pavimento";
  const regras: [boolean, string][] = [
    [janela && !p.temFoto, "Anexe uma foto da janela."],
    [!p.rodovia?.trim(), "Informe a rodovia."],
    [p.km === null, "Informe o km."],
    [!p.via, "Informe a via (principal, marginal ou alça)."],
    [!p.tipoPista, "Informe a pista (simples ou dupla)."],
    [!p.faixa, "Informe a faixa."],
    [!p.sentido, "Informe o sentido."],
    [p.faixa === "acostamento" && p.lado !== "LD" && p.lado !== "LE", "Informe o lado do acostamento (LD ou LE)."],
    [janela && p.comprimentoCm === null, "Informe o comprimento da janela."],
    [janela && p.larguraCm === null, "Informe a largura da janela."],
    [janela && p.defeitos.length === 0, 'Marque os defeitos da superfície, ou "Sem defeito".'],
  ];
  return regras.filter(([falta]) => falta).map(([, motivo]) => motivo);
}

export function podeConferir(a: { camadas: Intervalo[]; profFinal: number; temBoletimPdf: boolean; pavimento?: ConferenciaPavimento }) {
  const motivos: string[] = [];
  if (!a.temBoletimPdf) motivos.push("Anexe o PDF do boletim.");
  if (a.pavimento) motivos.push(...faltasDoPavimento(a.pavimento));
  for (const p of verificarCamadas(a.camadas, a.profFinal)) {
    if (p.tipo === "lacuna") motivos.push(`Lacuna entre camadas: ${m(p.de)}–${m(p.ate)} m.`);
    if (p.tipo === "sobreposicao") motivos.push(`Camadas sobrepostas: ${m(p.de)}–${m(p.ate)} m.`);
    if (p.tipo === "aquem_do_fundo") motivos.push(`Camadas não chegam ao fundo do furo: faltam ${m(p.de)}–${m(p.ate)} m.`);
  }
  return motivos.length ? ({ ok: false, motivos } as const) : ({ ok: true } as const);
}
