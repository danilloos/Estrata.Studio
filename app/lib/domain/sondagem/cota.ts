/**
 * Importação da cota do terreno por marco da malha — SPECS §Sondagens §3.9, T-193 Task 10.
 *
 * Puro: texto CSV → linhas → pontos validados. O casamento com os marcos e a
 * gravação ficam em `lib/sondagem/cota_malha.ts`. Cabeçalho `rodovia;km;cota`
 * (`;`, `,` ou tab), decimal vírgula ou ponto, km como `56+300` ou `56,3`.
 * Um erro por linha: `erro` bloqueia a linha, `aviso` não.
 */
import { lerKm, lerNumero } from "@/lib/domain/malha/numeros";

export const COTA_MIN_M = -100;
export const COTA_MAX_M = 3000;
export const MAX_LINHAS_COTA = 200_000;
export const MAX_BYTES_COTA = 10 * 1024 * 1024;

export type CodigoCota =
  | "cabecalho"
  | "limite"
  | "rodovia_vazia"
  | "km_ilegivel"
  | "cota_ilegivel"
  | "cota_fora_faixa"
  | "duplicado"
  | "sem_marco";

export interface ProblemaCota {
  linha: number;
  nivel: "erro" | "aviso";
  codigo: CodigoCota;
  mensagem: string;
}

export interface LinhaCota {
  linha: number;
  rodovia: string;
  km: string;
  cota: string;
}

export interface PontoCota {
  rodovia: string;
  km: number;
  cota_m: number;
}

/** Chave de comparação da rodovia (caixa e espaços não distinguem). */
export function chaveRodovia(rodovia: string): string {
  return rodovia.trim().replace(/\s+/g, " ").toUpperCase();
}

export interface ResultadoCota {
  pontos: PontoCota[];
  /** Linha do arquivo de cada ponto (paralelo a `pontos`). */
  linhaDe: number[];
  problemas: ProblemaCota[];
}

export function lerPlanilhaCota(linhas: readonly LinhaCota[]): ResultadoCota {
  if (linhas.length > MAX_LINHAS_COTA) {
    return {
      pontos: [],
      linhaDe: [],
      problemas: [
        {
          linha: 0,
          nivel: "erro",
          codigo: "limite",
          mensagem: `O arquivo tem ${linhas.length} linhas; o máximo é ${MAX_LINHAS_COTA}. Divida em arquivos menores.`,
        },
      ],
    };
  }
  const problemas: ProblemaCota[] = [];
  const erro = (linha: number, codigo: CodigoCota, mensagem: string) =>
    problemas.push({ linha, nivel: "erro", codigo, mensagem });

  const validos: (PontoCota & { linha: number })[] = [];
  for (const l of linhas) {
    const rodovia = l.rodovia.trim().replace(/\s+/g, " ");
    if (!rodovia) {
      erro(l.linha, "rodovia_vazia", "Rodovia em branco.");
      continue;
    }
    const km = lerKm(l.km);
    if (km === null) {
      erro(l.linha, "km_ilegivel", `Km ilegível: "${l.km}". Use 56+300 ou 56,3.`);
      continue;
    }
    const cota = lerNumero(l.cota);
    if (cota === null) {
      erro(l.linha, "cota_ilegivel", `Cota ilegível: "${l.cota}".`);
      continue;
    }
    if (cota < COTA_MIN_M || cota > COTA_MAX_M) {
      erro(l.linha, "cota_fora_faixa", `Cota ${cota} m fora da faixa plausível (${COTA_MIN_M} a ${COTA_MAX_M} m).`);
      continue;
    }
    validos.push({ rodovia, km, cota_m: Math.round(cota * 1000) / 1000, linha: l.linha });
  }

  // Mesmo endereço duas vezes: não dá para saber qual vale — erro em todas.
  const porEndereco = new Map<string, number[]>();
  validos.forEach((v, i) => {
    const k = `${chaveRodovia(v.rodovia)}|${v.km}`;
    porEndereco.set(k, [...(porEndereco.get(k) ?? []), i]);
  });
  const descartar = new Set<number>();
  for (const idx of porEndereco.values()) {
    if (idx.length < 2) continue;
    const linhasRep = idx.map((i) => validos[i].linha);
    for (const i of idx) {
      descartar.add(i);
      erro(
        validos[i].linha,
        "duplicado",
        `${validos[i].rodovia} km ${validos[i].km} aparece nas linhas ${linhasRep.join(", ")}. Deixe uma só.`
      );
    }
  }
  problemas.sort((a, b) => a.linha - b.linha);

  const ficam = validos.filter((_, i) => !descartar.has(i));
  return {
    pontos: ficam.map(({ rodovia, km, cota_m }) => ({ rodovia, km, cota_m })),
    linhaDe: ficam.map((v) => v.linha),
    problemas,
  };
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/** UTF-8 (com ou sem BOM); se os bytes não forem UTF-8 válido, Windows-1252. */
export function decodificarCsv(bytes: Uint8Array): string {
  let texto: string;
  try {
    texto = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    texto = new TextDecoder("windows-1252").decode(bytes);
  }
  return texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto;
}

function dividir(linha: string, sep: string): string[] {
  const campos: string[] = [];
  let atual = "";
  let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (aspas) {
      if (c === '"' && linha[i + 1] === '"') {
        atual += '"';
        i++;
      } else if (c === '"') aspas = false;
      else atual += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) {
      campos.push(atual);
      atual = "";
    } else atual += c;
  }
  campos.push(atual);
  return campos.map((c) => c.trim());
}

function normalizarColuna(c: string): string {
  return c
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[\s_()-]+/g, "");
}

const ALIAS: Record<"rodovia" | "km" | "cota", string[]> = {
  rodovia: ["rodovia"],
  km: ["km"],
  cota: ["cota", "cotam", "cotadoterreno", "elevacao", "altitude"],
};

export function lerCsvCota(texto: string): { linhas: LinhaCota[]; problemas: ProblemaCota[] } {
  const cru = texto.split(/\r\n|\n|\r/);
  const naoVazias = cru.map((t, i) => ({ t, linha: i + 1 })).filter((x) => x.t.trim() !== "");
  const falha = (mensagem: string) => ({
    linhas: [],
    problemas: [{ linha: 1, nivel: "erro" as const, codigo: "cabecalho" as const, mensagem }],
  });
  if (naoVazias.length === 0) return falha("O arquivo está vazio.");

  const cab = naoVazias[0];
  const sep = cab.t.includes(";") ? ";" : cab.t.includes("\t") ? "\t" : ",";
  const nomes = dividir(cab.t, sep).map(normalizarColuna);
  const achar = (k: keyof typeof ALIAS) => nomes.findIndex((n) => ALIAS[k].includes(n));
  const [iRod, iKm, iCota] = [achar("rodovia"), achar("km"), achar("cota")];
  if (iRod < 0 || iKm < 0 || iCota < 0) {
    return falha("Cabeçalho esperado: rodovia;km;cota (nesta ou em outra ordem). Faltam colunas.");
  }

  const linhas = naoVazias.slice(1).map(({ t, linha }) => {
    const c = dividir(t, sep);
    return { linha, rodovia: c[iRod] ?? "", km: c[iKm] ?? "", cota: c[iCota] ?? "" };
  });
  return { linhas, problemas: [] };
}

// ---------------------------------------------------------------------------
// Cobertura (resumo por rodovia)
// ---------------------------------------------------------------------------

export interface CoberturaRodovia {
  rodovia: string;
  marcos: number;
  mdt: number;
  topografia: number;
  /** Marcos sem nenhuma cota (de qualquer fonte). */
  semCota: number;
  /** Trechos contíguos de marcos sem cota: km inicial e final e quantos marcos. */
  lacunas: { de: number; ate: number; marcos: number }[];
}

/**
 * Marcos × cotas → por rodovia, quantos têm cota por fonte e onde estão os
 * buracos. Um marco com as duas fontes conta nas duas colunas (a topografia
 * prevalece na consulta, §3.9).
 */
export function resumirCobertura(
  marcos: readonly { id: string; rodovia: string; km: number }[],
  cotas: readonly { malha_marco_id: string; fonte: string }[]
): CoberturaRodovia[] {
  const fontesDe = new Map<string, Set<string>>();
  for (const c of cotas) {
    const s = fontesDe.get(c.malha_marco_id) ?? new Set<string>();
    s.add(c.fonte);
    fontesDe.set(c.malha_marco_id, s);
  }
  const porRodovia = new Map<string, { id: string; km: number }[]>();
  for (const m of marcos) porRodovia.set(m.rodovia, [...(porRodovia.get(m.rodovia) ?? []), { id: m.id, km: m.km }]);

  return Array.from(porRodovia.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([rodovia, lista]) => {
      lista.sort((a, b) => a.km - b.km);
      const r: CoberturaRodovia = { rodovia, marcos: lista.length, mdt: 0, topografia: 0, semCota: 0, lacunas: [] };
      let aberta: CoberturaRodovia["lacunas"][number] | null = null;
      for (const m of lista) {
        const f = fontesDe.get(m.id);
        if (f?.has("mdt_anadem")) r.mdt++;
        if (f?.has("topografia_projeto")) r.topografia++;
        if (!f || f.size === 0) {
          r.semCota++;
          if (aberta) {
            aberta.ate = m.km;
            aberta.marcos++;
          } else {
            aberta = { de: m.km, ate: m.km, marcos: 1 };
            r.lacunas.push(aberta);
          }
        } else aberta = null;
      }
      return r;
    });
}
