// Comando da carga da superfície topográfica inteira (LandXML), um arquivo por vez.
//   --dry-run: lê o arquivo em fluxo e escreve o relatório de tamanho (pontos, blocos, bytes, repetição, ladrilhos). Sem banco, sem S3.
//   sem --dry-run (fatia 4): hash e gzip numa passada, registra o arquivo, envia o .gz ao armazenamento, avisa o banco de que o
//   original foi conferido (migration 0221; sem o aviso o banco não conclui), grava os blocos em lotes
//   e conclui a fase de blocos. O relevo de 1 m (ladrilhos) vem em fatia posterior: o arquivo fica na fase `ladrilhos`.
// Toda a lógica está aqui, com as dependências injetadas, para teste sem banco nem S3; `superficie-carga.ts` liga as reais.
//
// Fuso: o banco aceita arquivo em fuso diferente do da superfície (migration 0215, `origem_srid`/`destino_srid`), mas o projeto
// não tem conversão de coordenadas entre fusos UTM e este comando não inventa uma: a carga recusa fuso diferente (saída 2).
// O `--dry-run` só avisa, e os blocos são contados nas coordenadas do arquivo.

import { createHash } from "node:crypto";
import { createWriteStream, rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createGzip } from "node:zlib";
import { LOTE_LIMITES, sridDoFuso } from "@/lib/cadastro/superficie/schema";
import { formatDecimal } from "@/lib/domain/format";
import { chaveDoBloco, quantizar, agruparEmBlocos, montarBloco, type Ponto } from "@/lib/domain/superficie/bloco";
import { BLOCO_FORMATO, BLOCO_LIMITES } from "@/lib/domain/superficie/constantes";
import { partirEmLotes } from "@/lib/domain/superficie/lotes";
import { ErroLimitePontos, lerSuperficieCompleta, type SuperficieEmMemoria } from "./superficie-fluxo";

export interface ItemBloco {
  bn: number;
  be: number;
  parte: number;
  sha256: string;
  /** Bytes do bloco em base64. */
  dados: string;
}
export interface ParametrosRegistrar {
  superficieId: string;
  nome: string;
  sha256Original: string;
  tamanhoOriginal: number;
  sha256Comprimido: string;
  tamanhoComprimido: number;
  chaveS3: string;
  pontosEsperados: number;
  fuso: number;
  hemisferio: "S" | "N";
  datumVertical: string;
  /** Data do levantamento (AAAA-MM-DD): a leitura escolhe, entre medidas no mesmo lugar, a do levantamento mais recente. */
  dtLevantamento: string;
  resumo: Record<string, unknown>;
}
export interface RetornoRegistrar {
  arquivoId: string;
  situacao: "novo" | "retomada" | "ja_completo";
  fase: string;
  lotesBlocosOk: number;
}
export interface RetornoLote {
  reenvio: boolean;
  lotesBlocosOk: number;
}
export interface RetornoConcluir {
  fase: string;
  blocosGravados: number;
  pontosGravados: number;
  bytesBlocos: number;
}
/** O banco, já agindo em nome do administrador de `--admin`. Cada chamada é uma transação. */
export interface BancoSuperficie {
  /** Dados da superfície que o script precisa antes de registrar; `null` se não existe ou o administrador não a enxerga. */
  contexto(superficieId: string): Promise<{ tenantId: string; srid: number; datumVertical: string; tipo: string } | null>;
  registrar(p: ParametrosRegistrar): Promise<RetornoRegistrar>;
  /**
   * Avisa o banco (migration 0221) de que o original comprimido foi conferido no armazenamento: tamanho e resumo sha256 (hex) do objeto medido no HEAD.
   * O banco compara com o registro do arquivo e só então carimba; sem o carimbo `concluir` é recusado. É um aviso do comando, não uma prova.
   */
  confirmarObjeto(arquivoId: string, tamanho: number, sha256Comprimido: string): Promise<void>;
  gravarLote(arquivoId: string, lote: number, itens: ItemBloco[]): Promise<RetornoLote>;
  concluir(arquivoId: string, resumo: Record<string, unknown>): Promise<RetornoConcluir>;
  /** Resumo (sha256 em hex) e tamanho do gzip que o banco guardou ao registrar o arquivo; lidos na transação do administrador. */
  arquivoGuardado(arquivoId: string): Promise<{ sha256Comprimido: string | null; tamanhoComprimido: number | null; dtLevantamento?: string | null; ladrilhosGravados: number } | null>;
  /** Tamanho total (com TOAST e índices) das tabelas de bloco e ladrilho, medido com a conexão do dono. */
  medirTamanho(): Promise<{ totalBytes: number; ladrilhos: number; bytesLadrilhos: number }>;
  fechar(): Promise<void>;
}
/** O que o HEAD devolve de um objeto: tamanho e resumo sha256 em base64 (`null` se o armazenamento não devolveu o resumo). */
export interface ObjetoArmazenado {
  tamanho: number;
  sha256Base64: string | null;
}
export interface Armazenamento {
  /** HEAD com o resumo pedido; `null` se o objeto não existe. */
  cabecalho(chave: string): Promise<ObjetoArmazenado | null>;
  /** Envia o arquivo como objeto privado, na chave dada, com o resumo sha256 (base64) do corpo e sem sobrescrever objeto existente. */
  enviar(chave: string, caminho: string, sha256Base64: string): Promise<void>;
}

export interface Dependencias {
  abrirFluxo(caminho: string): AsyncIterable<string | Uint8Array>;
  /** Conexão do dono do banco (`TOPOGRAFIA_DATABASE_URL`). Só a carga usa; com `--dry-run` nenhuma conexão se abre. */
  urlBanco?: string;
  abrirBanco?: (url: string, adminId: string) => Promise<BancoSuperficie>;
  abrirArmazenamento?: () => Armazenamento;
  /** Espera entre tentativas; o teste troca por uma função instantânea. */
  esperar?: (ms: number) => Promise<void>;
  /** Encerra o processo (SIGINT 130, SIGTERM 143); o teste troca por uma função que só anota. Padrão: `process.exit`. */
  sair?: (codigo: number) => void;
  saida(mensagem: string): void;
  erro(mensagem: string): void;
}

export interface Argumentos {
  arquivo: string;
  datumVertical: string | null;
  origem: { fuso: number; hemisferio: "S" | "N" } | null;
  destino: { fuso: number; hemisferio: "S" | "N" } | null;
  dryRun: boolean;
  /** `--concluir-sem-relevo`: fecha o arquivo com zero ladrilhos (só na carga real). */
  concluirSemRelevo: boolean;
  dtLevantamento: string | null;
  superficie: string | null;
  admin: string | null;
  /** Teto de pontos da leitura da carga (`--max-pontos`); `null` = `MAX_PONTOS_PADRAO`. */
  maxPontos: number | null;
  /** Opções aceitas que o comando ignora (`--projeto`, `--justificativa`): o comando avisa. */
  ignoradas: string[];
}

/**
 * Teto de pontos por arquivo que a carga aceita ler: 5.000.000, o padrão do banco (migration 0216). Quem manda é o BANCO: o
 * administrador da plataforma pode ter subido o limite do cliente, e então `--max-pontos <n>` sobe esta constante. Ela só existe para
 * a leitura abortar cedo, antes de montar os blocos, em vez de gastar memória num arquivo que o banco recusaria.
 */
export const MAX_PONTOS_PADRAO = 5_000_000;

// Texto que vem do usuário ou do arquivo (nome, opção, valor, mensagem de erro) vai ao terminal sem caractere de controle (C0, DEL, C1, ESC).
const limpo = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");

// `--projeto` e `--justificativa` são aceitas e ignoradas: as funções de arquivo e de lote não pedem projeto nem justificativa.
const OPCOES = new Set(["projeto", "superficie", "admin", "justificativa", "arquivo", "datum", "fuso", "hemisferio", "fuso-destino", "hemisferio-destino", "dt-levantamento", "max-pontos", "dry-run", "concluir-sem-relevo"]);

export const USO =
  "Uso:\n" +
  "  medir:   npm run superficie:carga -- --arquivo <levantamento.xml> --dry-run [--fuso <18 a 25> --hemisferio S|N] [--datum <texto>]\n" +
  "  carregar: npm run superficie:carga -- --arquivo <levantamento.xml> --superficie <uuid> --admin <uuid> --datum <texto> --fuso <n> --hemisferio S|N --dt-levantamento AAAA-MM-DD\n" +
  "            (variável TOPOGRAFIA_DATABASE_URL e STORAGE_S3_*; o fuso do arquivo tem de ser o da superfície; um arquivo por vez;\n" +
  `            --max-pontos <n> sobe o teto de leitura de ${MAX_PONTOS_PADRAO} pontos, só se o banco aceita mais;\n` +
  "            --concluir-sem-relevo fecha o arquivo sem o relevo de 1 m, para ler cota e seção já; só na carga real e só em terreno primitivo)\n" +
  "Sai com 0 (feito ou já carregado), 1 (arquivo ilegível, incompleto ou cortado, ou erro do banco/armazenamento), 2 (uso, data do levantamento diferente da gravada, ou --concluir-sem-relevo em superfície que não é terreno primitivo), 3 (ponto inválido ou fora da faixa UTM do fuso), 4 (passou de 2 GiB) ou 5 (objeto diferente: tamanho ou resumo sha256, no armazenamento ou na conferência do banco).\n" +
  "Na carga, a última linha da saída é `ESTADO: ...` (blocos gravados, arquivo ainda não visível; ou completo; completo (sem relevo)).";

export function lerArgumentos(argv: string[]): { ok: true; args: Argumentos } | { ok: false; erros: string[] } {
  const erros: string[] = [];
  const v = new Map<string, string>();
  let dryRun = false;
  let concluirSemRelevo = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      erros.push(`Argumento solto "${limpo(a)}": cada opção começa com "--".`);
      continue;
    }
    const nome = a.slice(2);
    if (!OPCOES.has(nome)) {
      erros.push(`Opção desconhecida: ${limpo(a)}.`);
      continue;
    }
    if (nome === "dry-run") {
      dryRun = true;
      continue;
    }
    if (nome === "concluir-sem-relevo") {
      concluirSemRelevo = true;
      continue;
    }
    const valor = argv[i + 1];
    if (valor === undefined || valor.startsWith("--")) erros.push(`A opção --${nome} precisa de um valor.`);
    else v.set(nome, argv[++i]);
  }
  if (!v.has("arquivo") && !erros.some((e) => e.includes("--arquivo "))) erros.push("Falta --arquivo (arquivo LandXML da superfície; um por vez).");

  // Destino: o que faltar (fuso ou hemisfério) vem da origem.
  const lugar = (sufixo: "" | "-destino", padrao?: { fuso: number; hemisferio: "S" | "N" } | null) => {
    const f = v.get(`fuso${sufixo}`) ?? (padrao ? String(padrao.fuso) : undefined);
    const h = (v.get(`hemisferio${sufixo}`) ?? padrao?.hemisferio)?.trim().toUpperCase();
    if (f === undefined && h === undefined) return null;
    const fuso = Number(f);
    if (h !== "S" && h !== "N") erros.push(`--hemisferio${sufixo}: use S ou N (junto com --fuso${sufixo}).`);
    else if (!Number.isInteger(fuso) || fuso < 18 || fuso > (h === "S" ? 25 : 22)) erros.push(`--fuso${sufixo}: "${limpo(String(f))}" não é fuso UTM do Brasil no hemisfério ${h} (S: 18 a 25; N: 18 a 22).`);
    else return { fuso, hemisferio: h as "S" | "N" };
    return null;
  };
  const origem = lugar("");
  if ((v.has("fuso-destino") || v.has("hemisferio-destino")) && !origem) erros.push("--fuso-destino e --hemisferio-destino pedem também --fuso e --hemisferio (a origem do arquivo).");
  const destinoDado = lugar("-destino", origem);
  const datum = v.get("datum")?.trim();
  if (datum !== undefined && (datum.length === 0 || datum.length > 60)) erros.push("--datum: use de 1 a 60 caracteres.");
  const dt = v.get("dt-levantamento")?.trim();
  if (dt !== undefined) {
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dt);
    const data = d ? new Date(Date.UTC(+d[1], +d[2] - 1, +d[3])) : null;
    if (!data || data.toISOString().slice(0, 10) !== dt) erros.push(`--dt-levantamento: "${limpo(dt)}" não é uma data AAAA-MM-DD válida.`);
    else if (dt > new Date().toISOString().slice(0, 10)) erros.push(`--dt-levantamento: ${dt} está no futuro.`);
  }
  if (dryRun && concluirSemRelevo) erros.push("--concluir-sem-relevo só vale na carga real: não combina com --dry-run.");
  const mp = v.get("max-pontos")?.trim();
  if (mp !== undefined && !/^[1-9]\d{0,14}$/.test(mp)) erros.push(`--max-pontos: "${limpo(mp)}" não é um número inteiro maior que zero.`);

  if (erros.length > 0) return { ok: false, erros };
  return {
    ok: true,
    args: { arquivo: v.get("arquivo")!, datumVertical: datum ?? null, origem, destino: destinoDado ?? origem, dryRun, concluirSemRelevo, dtLevantamento: dt ?? null, superficie: v.get("superficie") ?? null, admin: v.get("admin") ?? null, maxPontos: mp === undefined ? null : Number(mp), ignoradas: ["projeto", "justificativa"].filter((o) => v.has(o)).map((o) => `--${o}`) },
  };
}

// ---------------------------------------------------------------------------
// Medida
// ---------------------------------------------------------------------------

const LADRILHO_M = 128;
/** Face cuja caixa passa disto em ladrilhos (12,8 km de lado) não é percorrida no `--dry-run`: é contada à parte. */
const MAX_LADRILHOS_POR_FACE = 10_000;
const INT32_MAX = 2147483647;
const MAX_LOTE_ID = BLOCO_LIMITES.indiceMax + 1;

/**
 * Faixa de coordenada (metros) que a leitura do banco aceita (migration 0218, `superficie_cota_no_ponto`): leste de 100 000 a 900 000;
 * norte de 6 000 000 a 10 000 000 no hemisfério sul (SIRGAS 2000, 31978 a 31985) e de 0 a 1 200 000 no norte. Ponto fora dela
 * seria gravado e travado, e nunca lido: a carga recusa antes de gravar (saída 3). Fica aqui (e não em `lib/`) porque só o comando a usa.
 */
export const FAIXA_UTM = {
  leste: { min: 100_000, max: 900_000 },
  norte: { S: { min: 6_000_000, max: 10_000_000 }, N: { min: 0, max: 1_200_000 } },
} as const;

/** `n` e `e` em 0,1 mm (já quantizados). */
const foraDaFaixaUtm = (n: number, e: number, hemisferio: "S" | "N") => {
  const faixa = FAIXA_UTM.norte[hemisferio];
  return e < FAIXA_UTM.leste.min * 10000 || e > FAIXA_UTM.leste.max * 10000 || n < faixa.min * 10000 || n > faixa.max * 10000;
};

/** Ponto que o bloco não guarda (fora de 0..200 000 blocos, ou cota fora de int32 em 0,1 mm): inválido (desenho C.15). */
const foraDoBloco = (n: number, e: number, z: number, bn: number, be: number) =>
  n < 0 || e < 0 || bn > BLOCO_LIMITES.indiceMax || be > BLOCO_LIMITES.indiceMax || Math.abs(z) > INT32_MAX;

interface Repeticao {
  grupos: number;
  extras: number;
  divergentes: number;
  maiorIntervaloDmm: number;
}

/** Pontos na mesma célula de `passo` dmm (passo 1 = mesma posição de 0,1 mm). Ordena os índices; o resto é uma passada. */
function repeticoes(qn: Float64Array, qe: Float64Array, qz: Float64Array, passo: number, ac: Repeticao) {
  const m = qn.length;
  const idx = new Uint32Array(m);
  for (let i = 0; i < m; i++) idx[i] = i;
  const cn = passo === 1 ? qn : qn.map((x) => Math.floor(x / passo));
  const ce = passo === 1 ? qe : qe.map((x) => Math.floor(x / passo));
  idx.sort((a, b) => cn[a] - cn[b] || ce[a] - ce[b]);
  for (let i = 0; i < m; ) {
    let j = i + 1;
    let zMin = qz[idx[i]];
    let zMax = zMin;
    while (j < m && cn[idx[j]] === cn[idx[i]] && ce[idx[j]] === ce[idx[i]]) {
      zMin = Math.min(zMin, qz[idx[j]]);
      zMax = Math.max(zMax, qz[idx[j]]);
      j++;
    }
    if (j - i > 1) {
      ac.grupos++;
      ac.extras += j - i - 1;
      if (zMax > zMin) {
        ac.divergentes++;
        ac.maiorIntervaloDmm = Math.max(ac.maiorIntervaloDmm, zMax - zMin);
      }
    }
    i = j;
  }
}

interface Medida {
  blocos: Map<number, number>;
  ladrilhos: Set<number>;
  pontosInvalidosFaixa: number;
  /** Faces cuja caixa passa de `MAX_LADRILHOS_POR_FACE` ladrilhos: não entram na contagem de ladrilhos. */
  facesForaDoLimite: number;
  exata: Repeticao;
  cm: Repeticao;
}

const novaRepeticao = (): Repeticao => ({ grupos: 0, extras: 0, divergentes: 0, maiorIntervaloDmm: 0 });

/** Soma uma <Surface> à medida e a solta: nada dela fica retido além dos contadores. */
function medirSuperficie(s: SuperficieEmMemoria, med: Medida, hemisferio: "S" | "N" | null) {
  const total = s.pontos.length / 3;
  const qn = new Float64Array(total);
  const qe = new Float64Array(total);
  const qz = new Float64Array(total);
  let m = 0;
  for (let i = 0; i < total; i++) {
    const n = quantizar(s.pontos[3 * i]);
    const e = quantizar(s.pontos[3 * i + 1]);
    const z = quantizar(s.pontos[3 * i + 2]);
    const { bn, be } = chaveDoBloco(n, e);
    if (foraDoBloco(n, e, z, bn, be) || (hemisferio !== null && foraDaFaixaUtm(n, e, hemisferio))) {
      med.pontosInvalidosFaixa++;
      continue;
    }
    const chave = bn * MAX_LOTE_ID + be;
    med.blocos.set(chave, (med.blocos.get(chave) ?? 0) + 1);
    qn[m] = n;
    qe[m] = e;
    qz[m] = z;
    m++;
  }
  repeticoes(qn.subarray(0, m), qe.subarray(0, m), qz.subarray(0, m), 1, med.exata);
  repeticoes(qn.subarray(0, m), qe.subarray(0, m), qz.subarray(0, m), 100, med.cm);

  // Ladrilhos de 128 m tocados por alguma face, pela caixa da face (limite superior; o desenho conta o exato na fatia do relevo).
  const p = s.pontos;
  const lad = (x: number) => Math.floor(x / LADRILHO_M);
  for (let f = 0; f < s.faces.length; f += 3) {
    const a = 3 * s.faces[f], b = 3 * s.faces[f + 1], c = 3 * s.faces[f + 2];
    const t0 = lad(Math.min(p[a], p[b], p[c])), t1 = lad(Math.max(p[a], p[b], p[c]));
    const e0 = lad(Math.min(p[a + 1], p[b + 1], p[c + 1])), e1 = lad(Math.max(p[a + 1], p[b + 1], p[c + 1]));
    // Vértice distante (ponto solto em 0,0 ligado a pontos de um fuso inteiro): a caixa teria centenas de milhões de ladrilhos.
    if ((t1 - t0 + 1) * (e1 - e0 + 1) > MAX_LADRILHOS_POR_FACE) {
      med.facesForaDoLimite++;
      continue;
    }
    for (let t = t0; t <= t1; t++) for (let e = e0; e <= e1; e++) med.ladrilhos.add(t * 4_000_000 + e);
  }
}

// ---------------------------------------------------------------------------
// Relatório
// ---------------------------------------------------------------------------

const inteiro = (x: number) => formatDecimal(x, 0);
const nomeSemCaminho = (caminho: string) => limpo(caminho.split(/[\\/]/).pop() || caminho);
const msg = (e: unknown) => limpo(e instanceof Error ? e.message : String(e));
const MB = 1024 * 1024;

function relatorio(args: Argumentos, tamanho: { bytes: number; sha256: string; segundos: number }, c: Awaited<ReturnType<typeof lerSuperficieCompleta>>, med: Medida): string[] {
  const contagens = [...med.blocos.values()].sort((a, b) => a - b);
  const pontosNosBlocos = contagens.reduce((s, x) => s + x, 0);
  const partes = contagens.reduce((s, x) => s + Math.ceil(x / BLOCO_LIMITES.pontosPorParte), 0);
  const bytesBloco = partes * BLOCO_FORMATO.cabecalhoBytes + pontosNosBlocos * BLOCO_FORMATO.bytesPorPonto;
  const mediana = contagens.length === 0 ? 0 : contagens[Math.floor((contagens.length - 1) / 2)];
  const media = contagens.length === 0 ? 0 : pontosNosBlocos / contagens.length;
  const acima = contagens.filter((x) => x > BLOCO_LIMITES.pontosPorParte).length;
  const rep = (r: Repeticao) =>
    `grupos: ${inteiro(r.grupos)}, pontos além do primeiro: ${inteiro(r.extras)}, grupos com cota diferente: ${inteiro(r.divergentes)}, maior intervalo de cota: ${formatDecimal(r.maiorIntervaloDmm / 10000, 2)} m`;
  const lugar = (l: { fuso: number; hemisferio: string } | null) => (l ? `${l.fuso} ${l.hemisferio}` : null);
  const convertido = args.origem && args.destino && (args.origem.fuso !== args.destino.fuso || args.origem.hemisferio !== args.destino.hemisferio);
  const invalidos = c.pontosInvalidos + med.pontosInvalidosFaixa;
  return [
    "Superfície: relatório de tamanho (--dry-run: nada foi gravado, nenhuma conexão de banco foi aberta)",
    `arquivo: ${nomeSemCaminho(args.arquivo)}`,
    `tamanho: ${inteiro(tamanho.bytes)} bytes (${formatDecimal(tamanho.bytes / MB, 2)} MB), sha256 ${tamanho.sha256}`,
    lugar(args.origem)
      ? `fuso de origem: ${lugar(args.origem)}; de destino: ${lugar(args.destino)} (${convertido ? "convertido na carga; os blocos abaixo estão contados nas coordenadas do arquivo, sem converter" : "sem conversão"})`
      : "fuso de origem: não informado (use --fuso e --hemisferio)",
    `datum vertical: ${args.datumVertical ?? "não informado (use --datum)"}`,
    `data do levantamento: ${args.dtLevantamento ?? "não informada (use --dt-levantamento; a carga exige)"}`,
    `<Surface> no arquivo: ${inteiro(c.superficies)}`,
    `pontos: ${inteiro(c.pontosLidos)} lidos, ${inteiro(invalidos)} inválidos`,
    `faces: ${inteiro(c.facesLidas)} lidas, ${inteiro(c.facesInvisiveis)} invisíveis, ${inteiro(c.facesValidas)} válidas, ${inteiro(c.facesSemPonto)} sem ponto, ${inteiro(c.facesInvalidas)} inválidas`,
    `blocos de 100 m: ${inteiro(contagens.length)} (${inteiro(partes)} partes); pontos por bloco: média ${formatDecimal(media, 1)}, mediana ${inteiro(mediana)}, máximo ${inteiro(contagens[contagens.length - 1] ?? 0)}; blocos acima de ${inteiro(BLOCO_LIMITES.pontosPorParte)} pontos: ${inteiro(acima)}`,
    `bytes de bloco: ${inteiro(bytesBloco)} (${formatDecimal(bytesBloco / MB, 2)} MB; ${formatDecimal(pontosNosBlocos === 0 ? 0 : bytesBloco / pontosNosBlocos, 1)} bytes por ponto neste arquivo; o formato gasta ${BLOCO_FORMATO.bytesPorPonto} por ponto mais ${BLOCO_FORMATO.cabecalhoBytes} por bloco)`,
    `repetição, contada dentro de cada <Surface>:`,
    `  mesma posição de 0,1 mm: ${rep(med.exata)}`,
    `  mesma célula de 1 cm (aproximação): ${rep(med.cm)}`,
    `ladrilhos de ${LADRILHO_M} m tocados por faces (limite superior, por caixa da face): ${inteiro(med.ladrilhos.size)}`,
    `faces fora do limite de ladrilhos (${inteiro(MAX_LADRILHOS_POR_FACE)} por face; não entram na contagem acima): ${inteiro(med.facesForaDoLimite)}`,
    `tempo de leitura e medida: ${formatDecimal(tamanho.segundos, 1)} s`,
  ];
}

export async function executar(argv: string[], deps: Dependencias): Promise<number> {
  const lido = lerArgumentos(argv);
  if (!lido.ok) {
    deps.erro("Argumentos inválidos:");
    for (const e of lido.erros) deps.erro(`  - ${e}`);
    deps.erro(USO);
    return 2;
  }
  const args = lido.args;
  if (args.ignoradas.length > 0) deps.erro(`Aviso: ${args.ignoradas.join(" e ")} ${args.ignoradas.length > 1 ? "foram ignoradas" : "foi ignorada"}: o comando não usa ${args.ignoradas.length > 1 ? "essas opções" : "essa opção"} (as funções do banco não pedem projeto nem justificativa).`);
  if (!args.dryRun) return carregar(args, deps);

  const med: Medida = { blocos: new Map(), ladrilhos: new Set(), pontosInvalidosFaixa: 0, facesForaDoLimite: 0, exata: novaRepeticao(), cm: novaRepeticao() };
  const h = createHash("sha256");
  let bytes = 0;
  async function* observar(fluxo: AsyncIterable<string | Uint8Array>) {
    for await (const p of fluxo) {
      const b = typeof p === "string" ? Buffer.from(p, "utf8") : p;
      h.update(b);
      bytes += b.length;
      yield p;
    }
  }
  const t0 = Date.now();
  let contagens: Awaited<ReturnType<typeof lerSuperficieCompleta>>;
  try {
    contagens = await lerSuperficieCompleta(observar(deps.abrirFluxo(args.arquivo)), (s) => medirSuperficie(s, med, args.origem?.hemisferio ?? null));
  } catch (e) {
    deps.erro(`Não foi possível ler o arquivo (${limpo(args.arquivo)}): ${msg(e)}`);
    return 1;
  }
  const linhas = relatorio(args, { bytes, sha256: h.digest("hex"), segundos: (Date.now() - t0) / 1000 }, contagens, med);
  deps.saida(linhas.join("\n"));
  const invalidos = contagens.pontosInvalidos + med.pontosInvalidosFaixa;
  if (invalidos > 0) {
    deps.erro(`${inteiro(invalidos)} ponto(s) inválido(s) (não numérico, fora dos blocos 0 a ${inteiro(BLOCO_LIMITES.indiceMax)} ou cota fora de 214 km ou, com --fuso, fora da faixa de coordenadas do fuso): a carga não gravaria nada.`);
    return 3;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Carga (sem --dry-run)
// ---------------------------------------------------------------------------

const TETO_BYTES = 2147483648; // 2 GiB (desenho B.4); o alerta antes do envio e o código 4 depois são do script, o banco não impõe teto
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ESPERAS_MS = [1000, 4000, 16000]; // até 3 repetições, espera crescente
const ESTADO_BLOCOS = "ESTADO: blocos gravados; arquivo ainda não visível (falta o relevo).";
const ESTADO_COMPLETO = "ESTADO: completo.";
const ESTADO_SEM_RELEVO = "ESTADO: completo (sem relevo).";
// Erro HTTP do armazenamento que manda repetir: 429 e 5xx (o adaptador S3 sobe com `code` "HTTP_<status>").
const HTTP_REPETIR = /^HTTP_(429|5\d\d)$/;
// Erro de rede (postgres.js e Node) e os dois SQLSTATE que mandam repetir: 40001 (serialização) e 57014 (cancelado por tempo).
const REPETIR = new Set([
  "40001", "57014", "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT",
  "CONNECTION_CLOSED", "CONNECTION_DESTROYED", "CONNECTION_ENDED", "CONNECT_TIMEOUT",
]);

type ComCodigo = { code?: unknown; cause?: { code?: unknown } };
const codigoDe = (e: unknown): string | undefined => {
  const c = e as ComCodigo;
  const v = c?.code ?? c?.cause?.code;
  return typeof v === "string" ? v : undefined;
};

/** Repete a MESMA chamada (mesmos bytes) em erro de rede, 40001, 57014 ou HTTP 429/5xx do armazenamento; qualquer outro erro sobe na hora. `tambem`: SQLSTATE a repetir só nesta chamada. */
async function comTentativas<T>(f: () => Promise<T>, deps: Dependencias, tambem: string[] = []): Promise<T> {
  const esperar = deps.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let i = 0; ; i++) {
    try {
      return await f();
    } catch (e) {
      const c = codigoDe(e);
      if (i >= ESPERAS_MS.length || !c || !(REPETIR.has(c) || HTTP_REPETIR.test(c) || tambem.includes(c))) throw e;
      await esperar(ESPERAS_MS[i]);
    }
  }
}

/** Texto para o terminal: SQLSTATE e mensagem do banco, mais a explicação de duas recusas que têm saída conhecida. */
function falhaDoBanco(e: unknown, etapa: "registrar" | "lote" | "confirmar" | "concluir"): string {
  const c = codigoDe(e);
  let t = `Falha no banco${c ? ` (SQLSTATE ${c})` : ""}: ${msg(e)}`;
  if (c === "23514" && etapa === "registrar") t += "\nSe a recusa for de teto de pontos, só o administrador da plataforma muda o teto do cliente (superficie_limite_definir). Nada foi enviado.";
  if (c === "42501" && etapa === "lote") t += "\nSó o usuário que abriu o arquivo envia os lotes dele: na retomada use o mesmo --admin do primeiro envio.";
  if (c === "42501" && etapa === "confirmar") t += "\nSó o usuário que abriu o arquivo confirma o original dele: na retomada use o mesmo --admin do primeiro envio. Nenhum lote foi gravado nesta rodada.";
  if (c === "23514" && etapa === "confirmar") t += "\nO objeto no armazenamento não bate com o que o banco guarda do arquivo. Não sobrescreva; fale com o responsável pelo banco. Nenhum lote foi gravado nesta rodada.";
  return t;
}

/** Compara o que o HEAD devolveu com o esperado (tamanho e resumo); devolve o problema em texto, ou null se confere. */
function problemaDoObjeto(o: ObjetoArmazenado | null, esperado: { tamanho: number; sha256Base64: string }): string | null {
  if (!o) return "o objeto não existe no armazenamento";
  if (o.tamanho !== esperado.tamanho) return `o objeto tem tamanho ${o.tamanho} e o esperado é ${esperado.tamanho}`;
  if (o.sha256Base64 === null) return "o armazenamento não devolveu o resumo do objeto (x-amz-checksum-sha256): não dá para conferir o conteúdo";
  if (o.sha256Base64 !== esperado.sha256Base64) return "o resumo sha256 do objeto é diferente do esperado (conteúdo diferente)";
  return null;
}

async function carregar(args: Argumentos, deps: Dependencias): Promise<number> {
  const faltam: string[] = [];
  if (!args.superficie) faltam.push("--superficie");
  if (!args.admin) faltam.push("--admin");
  if (!args.datumVertical) faltam.push("--datum");
  if (!args.dtLevantamento) faltam.push("--dt-levantamento");
  if (!args.origem) faltam.push("--fuso e --hemisferio");
  if (faltam.length > 0) {
    deps.erro(`Para carregar faltam: ${faltam.join(", ")}. Para só medir o arquivo, use --dry-run.`);
    deps.erro(USO);
    return 2;
  }
  const { superficie: superficieDada, admin: adminDado, datumVertical, origem, dtLevantamento } = args as Argumentos & { superficie: string; admin: string; datumVertical: string; dtLevantamento: string; origem: NonNullable<Argumentos["origem"]> };
  if (!UUID.test(superficieDada) || !UUID.test(adminDado)) {
    deps.erro("--superficie e --admin precisam ser uuid.");
    return 2;
  }
  // O uuid do banco é sempre minúsculo: a chave do objeto e a conferência de quem abriu o arquivo dependem disso.
  const superficie = superficieDada.toLowerCase();
  const admin = adminDado.toLowerCase();
  if (args.destino && (args.destino.fuso !== origem.fuso || args.destino.hemisferio !== origem.hemisferio)) {
    deps.erro("Esta versão não faz a conversão de coordenadas entre fusos UTM: o fuso do arquivo tem de ser o da superfície (retire --fuso-destino).");
    return 2;
  }
  if (!deps.urlBanco || !deps.abrirBanco) {
    deps.erro("Falta a variável TOPOGRAFIA_DATABASE_URL (conexão do dono do banco).");
    return 2;
  }
  let armazenamento: Armazenamento;
  try {
    armazenamento = deps.abrirArmazenamento!();
  } catch (e) {
    deps.erro(`Armazenamento não configurado (STORAGE_S3_*): ${msg(e)}`);
    return 2;
  }

  const nome = nomeSemCaminho(args.arquivo);
  const pasta = await mkdtemp(join(tmpdir(), "superficie-"));
  let banco: BancoSuperficie | null = null;
  // Ctrl+C (SIGINT, 130) e kill (SIGTERM, 143): apaga a pasta temporária e sai; o `finally` abaixo não roda quando o processo sai aqui.
  const sair = deps.sair ?? ((c: number) => process.exit(c));
  const aoSinal = (codigo: number) => () => {
    rmSync(pasta, { recursive: true, force: true });
    sair(codigo);
  };
  const aoSigint = aoSinal(130);
  const aoSigterm = aoSinal(143);
  process.once("SIGINT", aoSigint);
  process.once("SIGTERM", aoSigterm);
  try {
    // 1. Hash do original e gzip para arquivo temporário, na mesma passada em que os pontos são lidos.
    const gzCaminho = join(pasta, "original.xml.gz");
    const gz = createGzip();
    const arquivoGz = createWriteStream(gzCaminho);
    const hOriginal = createHash("sha256");
    const hGz = createHash("sha256");
    let bytesOriginal = 0;
    let bytesGz = 0;
    gz.on("data", (c: Buffer) => {
      hGz.update(c);
      bytesGz += c.length;
    });
    gz.pipe(arquivoGz);
    const gzFim = new Promise<void>((ok, nao) => {
      arquivoGz.on("finish", ok);
      arquivoGz.on("error", nao);
      gz.on("error", nao);
    });
    // Erro de disco (tmpdir cheio ou sem acesso) ao gravar o gzip: guardado para a mensagem não dizer "arquivo ilegível".
    let erroDeDisco: unknown = null;
    arquivoGz.on("error", (e) => {
      erroDeDisco = e;
    });
    gzFim.catch(() => {});
    async function* observar(fluxo: AsyncIterable<string | Uint8Array>) {
      for await (const p of fluxo) {
        const b = typeof p === "string" ? Buffer.from(p, "utf8") : p;
        hOriginal.update(b);
        bytesOriginal += b.length;
        if (!gz.write(b)) await once(gz, "drain");
        yield p;
      }
    }

    // 2. Pontos de todas as <Surface> do arquivo juntos: o bloco (bn, be) é único por arquivo, então não pode sair um por <Surface>.
    // Ficam em vetor tipado (24 bytes por ponto), não em objetos: só um bloco de cada vez vira objeto, na montagem.
    let xyz = new Float64Array(3 * 4096);
    let nPontos = 0;
    let invalidosFaixa = 0;
    let contagens: Awaited<ReturnType<typeof lerSuperficieCompleta>>;
    try {
      contagens = await lerSuperficieCompleta(observar(deps.abrirFluxo(args.arquivo)), (s) => {
        for (let i = 0; i < s.pontos.length; i += 3) {
          const n = quantizar(s.pontos[i]);
          const e = quantizar(s.pontos[i + 1]);
          const z = quantizar(s.pontos[i + 2]);
          const { bn, be } = chaveDoBloco(n, e);
          if (foraDoBloco(n, e, z, bn, be) || foraDaFaixaUtm(n, e, origem.hemisferio)) invalidosFaixa++;
          else {
            if (3 * nPontos + 3 > xyz.length) {
              const maior = new Float64Array(Math.ceil((xyz.length * 1.5) / 3) * 3);
              maior.set(xyz);
              xyz = maior;
            }
            xyz.set(s.pontos.subarray(i, i + 3), 3 * nPontos++);
          }
        }
      }, { maxPontos: args.maxPontos ?? MAX_PONTOS_PADRAO });
      gz.end();
      await gzFim;
    } catch (e) {
      gz.destroy();
      arquivoGz.destroy();
      if (e instanceof ErroLimitePontos) {
        deps.erro(
          `O arquivo ${limpo(args.arquivo)} tem mais de ${inteiro(e.limite)} pontos: a leitura parou antes de montar os blocos e nada foi gravado. ` +
            `${inteiro(MAX_PONTOS_PADRAO)} é o padrão do banco; se o administrador da plataforma subiu o limite deste cliente, use --max-pontos <n> (o banco é quem decide).`,
        );
        return 1;
      }
      if (erroDeDisco) {
        deps.erro(`Não foi possível gravar a cópia comprimida no disco temporário (${limpo(tmpdir())}): ${msg(erroDeDisco)}. Libere espaço ou aponte TMPDIR para outro disco. Nada foi gravado.`);
        return 1;
      }
      deps.erro(`Não foi possível ler o arquivo (${limpo(args.arquivo)}): ${msg(e)}`);
      return 1;
    }
    const invalidos = contagens.pontosInvalidos + invalidosFaixa;
    if (invalidos > 0) {
      deps.erro(
        `${inteiro(invalidos)} ponto(s) inválido(s) (não numérico, fora dos blocos 0 a ${inteiro(BLOCO_LIMITES.indiceMax)}, cota fora de 214 km ou fora da faixa de coordenadas do fuso ${origem.fuso} ${origem.hemisferio}: ` +
          `leste de ${inteiro(FAIXA_UTM.leste.min)} a ${inteiro(FAIXA_UTM.leste.max)}, norte de ${inteiro(FAIXA_UTM.norte[origem.hemisferio].min)} a ${inteiro(FAIXA_UTM.norte[origem.hemisferio].max)}): nada foi gravado.`,
      );
      return 3;
    }
    if (nPontos === 0) {
      deps.erro(`O arquivo ${nome} não tem nenhum ponto <P>: nada foi gravado.`);
      return 1;
    }
    const sha256Original = hOriginal.digest("hex");
    const sha256Comprimido = hGz.digest("hex");

    // 5 (preparo). Blocos na ordem (bn, be, parte), com os bytes e o hash de cada um, e os lotes de envio.
    // Ordena os índices por bloco (empate: ordem do arquivo, como a ordenação estável do codec) e entrega cada bloco ao codec sozinho.
    const chaves = new Float64Array(nPontos);
    for (let i = 0; i < nPontos; i++) {
      const { bn, be } = chaveDoBloco(quantizar(xyz[3 * i]), quantizar(xyz[3 * i + 1]));
      chaves[i] = bn * (BLOCO_LIMITES.indiceMax + 1) + be;
    }
    const ordem = new Uint32Array(nPontos).map((_, i) => i);
    ordem.sort((a, b) => chaves[a] - chaves[b] || a - b);
    const blocos: { bn: number; be: number; parte: number; dados: Uint8Array; sha256: string }[] = [];
    for (let i = 0; i < nPontos; ) {
      let j = i;
      const grupo: Ponto[] = [];
      while (j < nPontos && chaves[ordem[j]] === chaves[ordem[i]]) {
        const k = 3 * ordem[j++];
        grupo.push({ norte: xyz[k], leste: xyz[k + 1], cota: xyz[k + 2] });
      }
      for (const b of agruparEmBlocos(grupo)) {
        const dados = montarBloco(b.pontos);
        blocos.push({ bn: b.bn, be: b.be, parte: b.parte, dados, sha256: createHash("sha256").update(dados).digest("hex") });
      }
      i = j;
    }
    const lotes = partirEmLotes(blocos.map((b) => b.dados.length), LOTE_LIMITES);
    const bytesBlocos = blocos.reduce((s, b) => s + b.dados.length, 0);

    try {
      banco = await deps.abrirBanco(deps.urlBanco, admin);
    } catch (e) {
      deps.erro(`Não foi possível abrir o banco: ${msg(e)}`);
      return 1;
    }
    const ctx = await banco.contexto(superficie).catch((e) => {
      deps.erro(falhaDoBanco(e, "registrar"));
      return undefined;
    });
    if (ctx === undefined) return 1;
    if (ctx === null) {
      deps.erro("Superfície não encontrada, ou o --admin informado não a enxerga (não é administrador do cliente dela).");
      return 1;
    }
    // Só o terreno primitivo pode ser concluído sem o relevo: nos outros tipos o relevo não poderia ser gerado depois sem mudar o banco.
    if (args.concluirSemRelevo && ctx.tipo !== "primitivo") {
      deps.erro(`--concluir-sem-relevo só vale para superfície de terreno primitivo, e esta é de tipo ${limpo(ctx.tipo)}: nada foi gravado. Carregue sem a opção.`);
      return 2;
    }
    if (ctx.srid !== sridDoFuso(origem.fuso, origem.hemisferio)) {
      deps.erro(`O arquivo está no fuso ${origem.fuso} ${origem.hemisferio} e a superfície no SRID ${ctx.srid}. Esta versão não faz a conversão entre fusos UTM: nada foi gravado.`);
      return 2;
    }
    const chave = `superficies/${ctx.tenantId}/${superficie}/${sha256Original}.xml.gz`;

    // 3. Registro.
    let reg: RetornoRegistrar;
    try {
      reg = await comTentativas(
        () =>
          banco!.registrar({
            superficieId: superficie,
            nome,
            sha256Original,
            tamanhoOriginal: bytesOriginal,
            sha256Comprimido,
            tamanhoComprimido: bytesGz,
            chaveS3: chave,
            pontosEsperados: nPontos,
            fuso: origem.fuso,
            hemisferio: origem.hemisferio,
            datumVertical,
            dtLevantamento,
            resumo: { versao_codificador: BLOCO_FORMATO.versao, superficies: contagens.superficies, faces_validas: contagens.facesValidas },
          }),
        deps,
        ["23505"], // corrida entre dois comandos: o banco aceitou o outro; pedir de novo devolve a retomada
      );
    } catch (e) {
      deps.erro(falhaDoBanco(e, "registrar"));
      return 1;
    }
    // O objeto esperado no armazenamento: o gzip de agora e, na retomada, o que o banco guardou ao registrar. Se o gzip gerado agora
    // difere do guardado (outra versão do zlib), vale o do banco: o objeto já enviado é usado e NUNCA regravado.
    let esperado = { tamanho: bytesGz, sha256Base64: Buffer.from(sha256Comprimido, "hex").toString("base64") };
    let gzipDifere = false;
    let ladrilhosGravados = 0;
    if (reg.situacao !== "novo") {
      try {
        const g = await comTentativas(() => banco!.arquivoGuardado(reg.arquivoId), deps);
        ladrilhosGravados = g?.ladrilhosGravados ?? 0;
        // A data do levantamento gravada na primeira vez não muda nunca e decide qual medida vale na leitura: data diferente é erro de digitação.
        if (g?.dtLevantamento && g.dtLevantamento !== dtLevantamento) {
          deps.erro(`O banco guarda este arquivo com a data de levantamento ${g.dtLevantamento} e o comando recebeu ${dtLevantamento} (--dt-levantamento). A data gravada não muda; nada foi alterado. Rode de novo com --dt-levantamento ${g.dtLevantamento}.`);
          return 2;
        }
        if (g?.sha256Comprimido && g.tamanhoComprimido && (g.sha256Comprimido.toLowerCase() !== sha256Comprimido || g.tamanhoComprimido !== bytesGz)) {
          gzipDifere = true;
          esperado = { tamanho: g.tamanhoComprimido, sha256Base64: Buffer.from(g.sha256Comprimido, "hex").toString("base64") };
          deps.saida("O gzip gerado agora difere do que o banco guardou na primeira vez: o objeto já guardado será conferido e usado, sem regravar.");
        }
      } catch (e) {
        deps.erro(falhaDoBanco(e, "registrar"));
        return 1;
      }
    }
    if (args.concluirSemRelevo && reg.fase === "ladrilhos" && ladrilhosGravados > 0) {
      deps.erro(`O arquivo ${nome} já tem ${inteiro(ladrilhosGravados)} ladrilhos gravados: --concluir-sem-relevo não se aplica. Nada foi apagado nem concluído.`);
      return 1;
    }
    // Sem mexer no armazenamento além de HEAD (e PUT só quando o objeto não existe): objeto existente divergente é recusado, nunca sobrescrito.
    const objetoExistente = async () => {
      try {
        const o = await comTentativas(() => armazenamento.cabecalho(chave), deps);
        return { o, erro: null as string | null };
      } catch (e) {
        return { o: null, erro: `Falha no armazenamento: ${msg(e)}` };
      }
    };

    if (reg.situacao === "ja_completo") {
      const { o, erro } = await objetoExistente();
      const problema = erro ?? problemaDoObjeto(o, esperado);
      if (problema) {
        deps.erro(`O banco já tem o arquivo ${nome} completo, mas o original no armazenamento não confere (${chave}): ${problema}.`);
        return 1;
      }
      deps.saida(`Arquivo ${nome} já carregado (hash ${sha256Original}): nada enviado; o original no armazenamento confere (tamanho e resumo).`);
      deps.saida(ESTADO_COMPLETO);
      return 0;
    }
    deps.saida(`Arquivo ${nome}: ${reg.situacao === "novo" ? "registrado" : "retomada"}, ${inteiro(nPontos)} pontos, ${inteiro(blocos.length)} blocos em ${inteiro(lotes.length)} lotes.`);
    // Alerta (não para a carga): o total já no banco mais os bytes de bloco deste arquivo passariam de 2 GiB.
    try {
      const antes = await comTentativas(() => banco!.medirTamanho(), deps);
      if (antes.totalBytes + bytesBlocos > TETO_BYTES) {
        deps.saida(`Alerta: o banco já tem ${formatDecimal(antes.totalBytes / MB, 2)} MB e este arquivo soma ${formatDecimal(bytesBlocos / MB, 2)} MB de blocos: o total passa do teto de 2 GiB. A carga segue; o comando para no fim se o teto passar.`);
      }
    } catch (e) {
      deps.saida(`Alerta do teto de 2 GiB não calculado: ${msg(e)}`);
    }

    // 4. Armazenamento: objeto existente é conferido (tamanho e resumo) e usado; ausente é enviado com o resumo e conferido de novo.
    {
      const { o, erro } = await objetoExistente();
      if (erro) {
        deps.erro(erro);
        return 1;
      }
      if (o) {
        const problema = problemaDoObjeto(o, esperado);
        if (problema) {
          deps.erro(`O objeto ${chave} já existe no armazenamento e não confere: ${problema}. Não foi sobrescrito e nenhum bloco foi gravado.`);
          return 1;
        }
      } else {
        if (gzipDifere) {
          deps.erro(`O objeto ${chave} sumiu do armazenamento e o gzip gerado agora difere do que o banco guardou: não envio um objeto que o banco não reconheceria. Nada foi gravado.`);
          return 1;
        }
        try {
          await comTentativas(() => armazenamento.enviar(chave, gzCaminho, esperado.sha256Base64), deps);
        } catch (e) {
          deps.erro(`Falha no armazenamento: ${msg(e)}`);
          return 1;
        }
        const { o: depois, erro: erroDepois } = await objetoExistente();
        if (erroDepois) {
          deps.erro(erroDepois);
          return 1;
        }
        const problema = problemaDoObjeto(depois, esperado);
        if (problema) {
          deps.erro(`O objeto ${chave} ficou diferente do enviado: ${problema}. Parei antes de gravar blocos.`);
          return 5;
        }
      }
    }

    // 4b. Aviso ao banco (0221): o original acabou de ser conferido (tamanho e resumo iguais ao `esperado`, que é o que o registro do arquivo guarda). Sem o carimbo o banco recusa `concluir`.
    // Vale também na retomada e com --concluir-sem-relevo; repetir é permitido. Falha aqui para antes de qualquer lote: 23514 (o banco discorda do objeto) sai com 5, o resto com 1.
    try {
      await comTentativas(() => banco!.confirmarObjeto(reg.arquivoId, esperado.tamanho, Buffer.from(esperado.sha256Base64, "base64").toString("hex")), deps);
    } catch (e) {
      deps.erro(falhaDoBanco(e, "confirmar"));
      return codigoDe(e) === "23514" ? 5 : 1;
    }

    // 5 e 6. Lotes a partir do contador do banco (retomada), cada um numa transação, e fim da fase de blocos.
    if (reg.fase === "blocos") {
      if (reg.lotesBlocosOk > lotes.length) {
        deps.erro(`O banco já tem ${reg.lotesBlocosOk} lotes deste arquivo e o comando gera ${lotes.length}: o codificador mudou? Abra uma superfície nova.`);
        return 1;
      }
      if (reg.lotesBlocosOk > 0) deps.saida(`Retomando no lote ${reg.lotesBlocosOk} de ${lotes.length}.`);
      try {
        for (let n = reg.lotesBlocosOk; n < lotes.length; n++) {
          const itens = blocos.slice(lotes[n].de, lotes[n].ate).map((b) => ({ bn: b.bn, be: b.be, parte: b.parte, sha256: b.sha256, dados: Buffer.from(b.dados).toString("base64") }));
          await comTentativas(() => banco!.gravarLote(reg.arquivoId, n, itens), deps);
          if ((n + 1) % 100 === 0) deps.saida(`  ${inteiro(n + 1)} de ${inteiro(lotes.length)} lotes`);
        }
      } catch (e) {
        deps.erro(falhaDoBanco(e, "lote"));
        deps.erro("Rode o mesmo comando de novo para continuar do último lote gravado.");
        return 1;
      }
      try {
        await comTentativas(() => banco!.concluir(reg.arquivoId, {}), deps);
      } catch (e) {
        deps.erro(falhaDoBanco(e, "concluir"));
        return 1;
      }
    } else {
      deps.saida(`Nada a enviar: blocos já concluídos (fase ${reg.fase}).`);
    }
    // Opção do dono: fecha o arquivo com zero ladrilhos (já passou pela conferência do armazenamento acima).
    if (args.concluirSemRelevo) {
      try {
        await comTentativas(() => banco!.concluir(reg.arquivoId, { ladrilhos_esperados: 0, sem_relevo: true }), deps);
      } catch (e) {
        deps.erro(falhaDoBanco(e, "concluir"));
        return 1;
      }
    }

    // 9. Medida e código 4. Tudo já está gravado: se a medida falhar, avisa e segue com o código que a carga merece (0).
    let medida: Awaited<ReturnType<BancoSuperficie["medirTamanho"]>> | null = null;
    try {
      medida = await comTentativas(() => banco!.medirTamanho(), deps);
    } catch (e) {
      deps.saida(`Aviso: os blocos estão gravados, mas a medida do tamanho no banco falhou (${msg(e)}); o teto de 2 GiB não foi conferido.`);
    }
    if (medida) {
      deps.saida(
        `arquivo ${nome}: ${inteiro(nPontos)} pontos, ${inteiro(blocos.length)} blocos, ${formatDecimal(bytesBlocos / MB, 2)} MB de blocos, ${inteiro(medida.ladrilhos)} ladrilhos, ` +
          `${formatDecimal(medida.bytesLadrilhos / MB, 2)} MB de ladrilhos; total no banco ${formatDecimal(medida.totalBytes / MB, 2)} MB, ${formatDecimal((100 * medida.totalBytes) / TETO_BYTES, 1)}% do teto de 2 GiB`,
      );
    }
    if (args.concluirSemRelevo) {
      deps.saida("Arquivo concluído sem relevo: o leitor já enxerga a cota e a seção, mas não há relevo de 1 m. O relevo vai precisar de um passo próprio mais tarde.");
      deps.saida(ESTADO_SEM_RELEVO);
    } else {
      deps.saida("Blocos gravados. O arquivo fica na fase ladrilhos: o relevo de 1 m vem em fatia posterior, e até lá leitor nenhum enxerga este arquivo (só o administrador).");
      deps.saida(ESTADO_BLOCOS);
    } // última linha da saída (a mensagem do código 4 vai para o canal de erro)
    if (medida && medida.totalBytes > TETO_BYTES) {
      deps.erro("Teto de 2 GiB passou. Confirme com o dono antes do próximo arquivo.");
      return 4;
    }
    return 0;
  } catch (e) {
    deps.erro(`Falha inesperada: ${msg(e)}`);
    return 1;
  } finally {
    process.off("SIGINT", aoSigint);
    process.off("SIGTERM", aoSigterm);
    await banco?.fechar().catch(() => {});
    await rm(pasta, { recursive: true, force: true });
  }
}
