import "server-only";
import { createHash } from "node:crypto";
import { detectarMimeArquivo, MIME_XLSX } from "@/lib/anexo/tipo";
import { PAGINA } from "@/lib/db/paginar";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { logger } from "@/lib/logger";
import { lerXlsx, type AbaXlsx } from "@/lib/planilha/ler_xlsx";
import { MENSAGEM_FORA_DOS_LIMITES, MENSAGEM_NAO_E_XLSX, verificarLimitesXlsx } from "@/lib/planilha/limites_xlsx";
import { verificarZip } from "@/lib/planilha/zip";
import { IMPORTACAO_MAX_BYTES } from "@/lib/sondagem/planilha_xlsx";
import { createServerClient } from "@/lib/supabase-server";
import { lerLeituras, reconhecerFormato } from "./planilhas";
import type { Formato, LeituraLida, ProblemaLinha, ReferenciaKm } from "./schema";

/**
 * Importação das leituras de monitoração do pavimento, em duas fases e sem estado no servidor (modelo: `lib/sondagem/importar.ts`).
 *   1. `analisarCarga`: lê o arquivo, confere o km no banco e devolve a prévia com o hash do arquivo. Não grava.
 *   2. `gravarCarga`: o cliente reenvia o MESMO arquivo com o hash. O arquivo é lido e conferido de novo aqui; nada da prévia
 *      vale além do hash. Só grava se não houver problema em nenhuma linha.
 */

export type AnaliseCarga =
  | {
      ok: true;
      hash: string;
      formato: Formato;
      segmentos: number;
      porParametro: Record<string, number>;
      semLeitura: number;
      porKmEscrito: number;
      /** No máximo `MAX_PROBLEMAS_PREVIA` problemas; a contagem inteira está em `totalProblemas`. */
      problemas: ProblemaLinha[];
      totalProblemas: number;
      /** Abas que não foram lidas como dados, na ordem do arquivo. */
      abasPuladas: string[];
      /** Pares "rodovia/UF" que a concessão não tem na referência de km, na ordem do arquivo. Calculado antes do corte dos problemas. */
      semReferencia: string[];
    }
  | { ok: false; error: string };

type AnaliseBoa = Extract<AnaliseCarga, { ok: true }>;

const MSG_CONFERENCIA: MensagensErroBanco = {
  rls: "Seu papel nesta concessão não confere o km das leituras.",
  padrao: "Não foi possível conferir o km no banco. Nada foi analisado; tente de novo.",
};

const MSG_GRAVACAO: MensagensErroBanco = {
  rls: "Seu papel nesta concessão não grava carga de pavimento.",
  duplicado: "Este trecho já tem leitura nesta campanha. Cancele a carga anterior antes de enviar a corrigida.",
  repetir: "Outra gravação estava em andamento. Tente de novo.",
  padrao: "Não foi possível gravar a carga. Confira se a campanha ainda existe e tente de novo; se continuar, avise o suporte.",
};

export const MAX_PROBLEMAS_PREVIA = 200;

/**
 * Frase do banco que pode ir à tela: SQLSTATE 22023 ou 23505 e escrita pela nossa função.
 * Critério: começa com maiúscula e termina com ponto final. Mensagem nativa do Postgres é em inglês,
 * começa com minúscula e não termina com ponto.
 */
function fraseDaFuncao(error: { code?: string | null; message?: string | null } | null): string | null {
  const m = error?.message?.trim();
  if (!m || (error?.code !== "22023" && error?.code !== "23505")) return null;
  return /^\p{Lu}.*\.$/su.test(m) ? m : null;
}

interface Preparo {
  analise: AnaliseBoa;
  leituras: LeituraLida[];
}

interface LinhaConversao {
  n: number;
  metodo: string;
}

/** Confere tamanho, tipo e estrutura do arquivo e lê as abas. Devolve a frase de recusa, ou as abas. */
async function abrirPlanilha(bytes: Buffer, nome: string): Promise<{ abas: AbaXlsx[] } | { error: string }> {
  if (bytes.length === 0) return { error: "O arquivo está vazio." };
  if (bytes.length > IMPORTACAO_MAX_BYTES) return { error: "O arquivo passa de 10 MB. Divida a planilha em mais de um arquivo." };
  if (detectarMimeArquivo(new Uint8Array(bytes.subarray(0, 16)), nome) !== MIME_XLSX) return { error: MENSAGEM_NAO_E_XLSX };

  // Antes de a biblioteca ver o arquivo: um xlsx pequeno pode descompactar para gigabytes.
  const visto = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const motivoZip = verificarZip(visto);
  if (motivoZip) {
    logger.warn({ motivo: motivoZip }, "[pavimento.importar] zip recusado");
    return { error: "A planilha é grande demais para importar. Remova abas e linhas sobrando ou divida em mais de um arquivo." };
  }
  const motivoLimites = await verificarLimitesXlsx(bytes);
  if (motivoLimites) {
    logger.warn({ motivo: motivoLimites }, "[pavimento.importar] planilha fora dos limites");
    return { error: MENSAGEM_FORA_DOS_LIMITES };
  }
  try {
    return { abas: lerXlsx(bytes) };
  } catch {
    return { error: "Não foi possível abrir a planilha: o arquivo está corrompido ou protegido." };
  }
}

async function preparar(
  projetoId: string,
  referencia: ReferenciaKm,
  bytes: Buffer,
  nome: string
): Promise<Preparo | { error: string }> {
  const aberta = await abrirPlanilha(bytes, nome);
  if ("error" in aberta) return aberta;

  const formato = reconhecerFormato(aberta.abas);
  if (!formato) {
    return {
      error: "Não reconheci o formato do arquivo. Use o modelo padrão, ou as planilhas de IRI, ATR ou FWD, sem misturar formatos.",
    };
  }
  const { leituras, problemas, abasPuladas } = lerLeituras(aberta.abas, formato);
  if (leituras.length === 0 && problemas.length === 0) {
    return { error: "O arquivo não tem nenhuma leitura. Confira se as linhas de dados estão preenchidas." };
  }

  // Uma chamada por rodovia, UF e aba, em blocos de no máximo `PAGINA` pontos: o banco devolve uma linha por ponto
  // (na numeração `n` do bloco) e a leitura pela API corta a resposta num teto de linhas.
  const grupos = new Map<string, number[]>();
  leituras.forEach((l, i) => {
    const chave = JSON.stringify([l.aba, l.rodovia, l.uf]);
    grupos.set(chave, [...(grupos.get(chave) ?? []), i]);
  });
  const supabase = await createServerClient();
  const doBanco = new Map<number, LinhaConversao>();
  for (const todos of grupos.values()) {
    const { rodovia, uf } = leituras[todos[0]];
    for (let de = 0; de < todos.length; de += PAGINA) {
      const indices = todos.slice(de, de + PAGINA);
      const { data, error } = await supabase.rpc("pavimento_converter", {
        p_projeto: projetoId,
        p_rodovia: rodovia,
        p_uf: uf,
        p_referencia: referencia,
        p_pontos: indices.map((i, k) => ({
          n: k + 1,
          km_ini: leituras[i].km_ini,
          km_fim: leituras[i].km_fim,
          lat: leituras[i].lat,
          lon: leituras[i].lon,
        })),
      });
      if (error) {
        logger.warn({ err: error, projetoId }, "[pavimento.importar] pavimento_converter");
        return { error: mensagemErroBanco(error, MSG_CONFERENCIA) };
      }
      const porN = new Map((data as LinhaConversao[] | null ?? []).map((r) => [r.n, r]));
      indices.forEach((i, k) => {
        const r = porN.get(k + 1);
        if (r) doBanco.set(i, r);
      });
    }
  }

  const semKm = (i: number) => {
    const r = doBanco.get(i);
    return !r || (r.metodo !== "coordenada" && r.metodo !== "km_escrito");
  };
  // Par rodovia/UF em que nenhum ponto tem correspondência: a concessão não tem referência dele; um problema só.
  const porPar = new Map<string, { total: number; sem: number[] }>();
  leituras.forEach((l, i) => {
    const chave = JSON.stringify([l.rodovia, l.uf]);
    const g = porPar.get(chave) ?? { total: 0, sem: [] };
    g.total += 1;
    if (semKm(i)) g.sem.push(i);
    porPar.set(chave, g);
  });
  const problemasDoKm: ProblemaLinha[] = [];
  let porKmEscrito = 0;
  const parJaDito = new Set<string>();
  const semReferencia: string[] = [];
  leituras.forEach((l, i) => {
    if (!semKm(i)) {
      if (doBanco.get(i)?.metodo === "km_escrito") porKmEscrito += 1;
      return;
    }
    const chave = JSON.stringify([l.rodovia, l.uf]);
    const g = porPar.get(chave)!;
    if (g.sem.length === g.total) {
      if (parJaDito.has(chave)) return;
      parJaDito.add(chave);
      semReferencia.push(`${l.rodovia}/${l.uf}`);
      problemasDoKm.push({ aba: l.aba, linha: l.linha, mensagem: `a concessão não tem referência de km para ${l.rodovia}/${l.uf}` });
      return;
    }
    problemasDoKm.push({
      aba: l.aba,
      linha: l.linha,
      mensagem: `sem correspondência na referência de km da concessão (rodovia ${l.rodovia}, UF ${l.uf}, km ${l.km_ini})`,
    });
  });

  const porParametro: Record<string, number> = {};
  for (const l of leituras) porParametro[l.parametro] = (porParametro[l.parametro] ?? 0) + 1;
  return {
    leituras,
    analise: {
      ok: true,
      hash: createHash("sha256").update(bytes).digest("hex"),
      formato,
      segmentos: leituras.length,
      porParametro,
      semLeitura: leituras.filter((l) => l.valor === null).length,
      porKmEscrito,
      problemas: [...problemas, ...problemasDoKm],
      totalProblemas: problemas.length + problemasDoKm.length,
      abasPuladas,
      semReferencia,
    },
  };
}

/** Lê e confere o arquivo sem gravar nada. A prévia traz só os primeiros problemas; `totalProblemas` é a contagem inteira. */
export async function analisarCarga(projetoId: string, referencia: ReferenciaKm, bytes: Buffer, nome: string): Promise<AnaliseCarga> {
  const p = await preparar(projetoId, referencia, bytes, nome);
  if ("error" in p) return { ok: false, error: p.error };
  return { ...p.analise, problemas: p.analise.problemas.slice(0, MAX_PROBLEMAS_PREVIA) };
}

/**
 * Grava a carga. O arquivo é lido de novo; só o hash da prévia é comparado. Com problema em qualquer linha, não grava.
 * A função do banco confere papel, sobreposição e duplicidade de novo e grava tudo ou nada.
 */
export async function gravarCarga(
  campanhaId: string,
  projetoId: string,
  referencia: ReferenciaKm,
  bytes: Buffer,
  nome: string,
  hashEsperado: string
): Promise<{ ok: true; cargaId: string } | { ok: false; error: string }> {
  const p = await preparar(projetoId, referencia, bytes, nome);
  if ("error" in p) return { ok: false, error: p.error };
  const { analise, leituras } = p;
  if (analise.hash !== hashEsperado) return { ok: false, error: "O arquivo mudou depois da conferência. Confira de novo." };
  if (analise.totalProblemas > 0) {
    return { ok: false, error: `O arquivo tem ${analise.totalProblemas} linha(s) com problema. Corrija a planilha e confira de novo.` };
  }

  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("gravar_carga_pavimento", {
    p_campanha: campanhaId,
    p_carga: { arquivo_nome: nome, sha256: analise.hash, formato: analise.formato, referencia_km: referencia },
    p_leituras: leituras,
  });
  if (error || typeof data !== "string") {
    logger.warn({ err: error, campanhaId }, "[pavimento.importar] gravar_carga_pavimento");
    const frase = fraseDaFuncao(error);
    if (frase) return { ok: false, error: frase };
    return { ok: false, error: mensagemErroBanco(error, MSG_GRAVACAO) };
  }
  return { ok: true, cargaId: data };
}
