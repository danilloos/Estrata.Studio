// Comando de carga da topografia do perfil a partir de LandXML (traçado) + superfície (modelo do terreno).
// Toda a lógica está aqui, com as dependências (arquivo, banco, terminal) injetadas, para teste sem banco.
// `topografia-landxml.ts` só liga as dependências reais. Nada aponta para produção por padrão.
//
// Três modos, escolhidos pelas opções:
//   - completo (padrão): lê traçado e superfícies, calcula os pontos e fala com o banco, tudo de uma vez;
//   - extrair (`--extrair <arquivo.json>`): lê traçado e superfícies, calcula os pontos e grava um JSON; não usa banco;
//   - carregar (`--pontos <arquivo.json>`): lê o JSON da etapa anterior e fala com o banco; não usa traçado nem superfície.
// Os arquivos grandes ficam num servidor sem banco e a gravação roda onde não há os arquivos; por isso as duas etapas.

import { createHash } from "node:crypto";
import { z } from "@/lib/zod";
import {
  construirIndice,
  corpoPontos,
  cotaNoPonto,
  lerLandXml,
  amostrarEixo,
  paraCsv,
  pontosDeCotaPorSuperficie,
  PASSO_PADRAO_M,
  resumirComparacao,
} from "@/lib/domain/landxml";
import type { CorpoPonto, DadosLandXml, LinhaComparacao, PontoCota } from "@/lib/domain/landxml";
import { criarFiltroFaixa, lerSuperficieEmFluxo, type PontoPlano, type SuperficieLida } from "./topografia-fluxo";

// ---------------------------------------------------------------------------
// Banco (contrato das funções da migration 0207)
// ---------------------------------------------------------------------------

export interface ParametrosConferir {
  projetoId: string;
  eixoId: string;
  pontos: CorpoPonto[];
  fuso: number;
  hemisferio: "S" | "N";
  limiteM: number;
}

export interface ParametrosGravar extends ParametrosConferir {
  justificativa: string;
  fonteRef: string;
  datumVertical: string | null;
  /** AAAA-MM-DD. */
  dtLevantamento: string | null;
}

export interface LinhaConferencia {
  indice: number;
  kmConc: number | null;
  kmSnv: number | null;
  trechoSnv: string | null;
  distanciaM: number | null;
  aceito: boolean;
  motivo: string | null;
  /** O eixo já tem ponto da topografia neste trecho e km: a carga descarta este ponto (terreno primitivo). */
  jaExiste: boolean;
}

export interface RetornoGravar {
  total: number;
  aceitos: number;
  gravados: number;
  recusados: number;
  mediados: number;
  pontos_em_media: number;
  /** Linhas novas gravadas (a carga só acrescenta; `substituidos` é sempre 0 e não é mais mostrado). */
  acrescentados: number;
  /** Pontos aceitos em km já gravado, descartados. */
  ja_existentes: number;
  recusados_lista: { indice: number; motivo: string; distancia_m: number | null }[];
  recusados_lista_cortada: boolean;
}

export interface Gravador {
  gravar(p: ParametrosGravar): Promise<RetornoGravar>;
}

export interface Banco extends Gravador {
  conferir(p: ParametrosConferir): Promise<LinhaConferencia[]>;
  /** Roda `f` numa transação só: se `f` falhar, todas as gravações feitas por ela são desfeitas. */
  transacao<T>(f: (g: Gravador) => Promise<T>): Promise<T>;
}

export interface Dependencias {
  env: Record<string, string | undefined>;
  lerArquivo(caminho: string): Promise<string>;
  abrirFluxo(caminho: string): AsyncIterable<string | Uint8Array>;
  /** Cria a pasta, se faltar, e grava o arquivo. */
  gravarArquivo(caminho: string, texto: string): Promise<void>;
  /** Abre a conexão e devolve o banco já agindo em nome do administrador `adminId`. */
  abrirBanco(url: string, adminId: string): Promise<{ banco: Banco; fechar(): Promise<void> }>;
  saida(mensagem: string): void;
  erro(mensagem: string): void;
}

// ---------------------------------------------------------------------------
// Argumentos
// ---------------------------------------------------------------------------

export interface Argumentos {
  /** Vazio no modo carregar (`--pontos`). */
  tracado: string;
  superficies: string[];
  /** Caminho do JSON a gravar (modo extrair); null nos outros modos. */
  extrair: string | null;
  /** Caminho do JSON a ler (modo carregar); null nos outros modos. */
  pontos: string | null;
  /** Percentual máximo de pontos recusados pelo banco para ainda gravar (0 a 100). */
  maxForaPct: number;
  projetoId: string;
  /** Um ou mais eixos (sem repetição), na ordem da linha de comando; a ordem desempata a escolha do eixo de cada ponto. */
  eixos: string[];
  adminId: string;
  justificativa: string | null;
  referencia: string | null;
  datumVertical: string | null;
  dtLevantamento: string | null;
  passoM: number;
  limiteM: number;
  faixaM: number;
  fuso: number | null;
  hemisferio: "S" | "N" | null;
  dryRun: boolean;
  saida: string;
}

export const LIMITE_PONTOS_LOTE = 100000;
export const VARIAVEL_BANCO = "TOPOGRAFIA_DATABASE_URL";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPCOES = new Set([
  "tracado", "superficie", "projeto", "eixo", "admin", "justificativa", "referencia", "datum",
  "data-levantamento", "passo", "limite", "faixa", "fuso", "hemisferio", "saida", "dry-run", "extrair", "pontos", "max-fora",
]);
const MAX_FORA_PADRAO_PCT = 5;

export const USO =
  "Uso (tudo de uma vez):\n" +
  "  npm run topografia:landxml -- --tracado <tracado.xml> --superficie <superficie.xml> [--superficie <outra.xml> …]\n" +
  "       --projeto <uuid da concessão> --eixo <uuid do eixo> --admin <uuid do administrador do cliente>\n" +
  '       --justificativa "<texto, 5 a 500 caracteres>" --referencia "<nome e hash do arquivo>"\n' +
  "       [--datum <texto>] [--data-levantamento AAAA-MM-DD] [--passo 20] [--limite 30] [--faixa 60]\n" +
  "       [--fuso <n>] [--hemisferio S|N] [--max-fora 5] [--saida <pasta>] [--dry-run]\n" +
  "Em duas etapas (os arquivos num servidor sem banco, a gravação em outro):\n" +
  "  1. Extrair, sem banco, onde estão os arquivos:\n" +
  "     npm run topografia:landxml -- --tracado <tracado.xml> --superficie <superficie.xml> [--superficie …]\n" +
  "       --extrair <pontos.json> [--passo 20] [--faixa 60] [--fuso <n>] [--hemisferio S|N]\n" +
  "     Grava o JSON de pontos (versão 1) com o sha256 de cada arquivo de origem. Não usa banco nem a variável de conexão.\n" +
  "  2. Carregar, com banco, onde está a conexão:\n" +
  "     npm run topografia:landxml -- --pontos <pontos.json> --projeto <uuid> --eixo <uuid> --admin <uuid>\n" +
  '       --justificativa "<texto>" --referencia "<nome e hash>" [--datum …] [--data-levantamento …] [--limite 30]\n' +
  "       [--max-fora 5] [--saida <pasta>] [--dry-run]\n" +
  "     Fuso e hemisfério vêm do JSON (--fuso/--hemisferio que divergir dele é erro). Não combina com --tracado, --superficie nem --extrair.\n" +
  "Vários eixos: repita --eixo <uuid> (ou liste vários uuids depois dele; sem repetir o mesmo). Cada ponto vai para o eixo que\n" +
  "  o aceita MAIS PERTO (empate: o primeiro eixo da linha de comando). Ponto que nenhum eixo aceita é recusado.\n" +
  "  Cada eixo é gravado só com os seus pontos, todos na mesma transação (ou todos gravam, ou nenhum). Eixo sem ponto não é gravado.\n" +
  "Trava: se mais de --max-fora % (padrão 5) dos pontos (no total, por todos os eixos) forem recusados pelo banco\n" +
  "  (fora do limite do eixo ou sem trecho), o comando NÃO grava e sai com código 3; o relatório é escrito mesmo assim. Com --dry-run só avisa.\n" +
  "Saída em --saida: topografia-conferencia.csv (com o eixo de cada ponto) e topografia-resumo.json (para máquina ler).\n" +
  `A conexão vem só da variável ${VARIAVEL_BANCO} (conexão do dono do banco). Sem --dry-run, grava e SUBSTITUI a topografia de cada eixo que recebeu pontos.`;

function numero(texto: string | undefined): number {
  return texto === undefined || texto.trim() === "" ? NaN : Number(texto.trim().replace(",", "."));
}

export function lerArgumentos(argv: string[]): { ok: true; args: Argumentos } | { ok: false; erros: string[] } {
  const erros: string[] = [];
  const v = new Map<string, string[]>();
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      erros.push(`Argumento solto "${a}": cada opção começa com "--".`);
      continue;
    }
    const nome = a.slice(2);
    if (!OPCOES.has(nome)) {
      erros.push(`Opção desconhecida: ${a}.`);
      continue;
    }
    if (nome === "dry-run") {
      dryRun = true;
      continue;
    }
    const valores: string[] = [];
    while (argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")) valores.push(argv[++i]);
    if (valores.length === 0 || (nome !== "superficie" && nome !== "eixo" && valores.length > 1)) {
      erros.push(
        valores.length === 0 ? `A opção --${nome} precisa de um valor.` : `A opção --${nome} aceita um valor só (use aspas se houver espaço).`,
      );
      continue;
    }
    v.set(nome, [...(v.get(nome) ?? []), ...valores]);
  }
  const um = (n: string) => v.get(n)?.[v.get(n)!.length - 1];
  const exige = (n: string, rotulo: string) => {
    if (um(n) === undefined && !erros.some((e) => e.includes(`--${n} `))) erros.push(`Falta --${n} (${rotulo}).`);
  };

  const extrair = um("extrair") ?? null;
  const pontosArq = um("pontos") ?? null;
  const soExtrair = extrair !== null && pontosArq === null;
  if (pontosArq !== null) {
    for (const n of ["tracado", "superficie", "extrair"]) {
      if (v.has(n)) erros.push(`--pontos não se combina com --${n}: use --pontos sozinho (carregar) ou --tracado/--superficie (tudo de uma vez ou --extrair).`);
    }
  }
  if (pontosArq === null) {
    exige("tracado", "arquivo LandXML do traçado");
    if (!v.get("superficie")?.length) erros.push("Falta --superficie (arquivo LandXML da superfície; pode repetir).");
  }
  if (!soExtrair) {
    exige("projeto", "uuid da concessão");
    exige("eixo", "uuid do eixo; pode repetir");
    exige("admin", "uuid do administrador do cliente que assina a carga");
    if (!dryRun) {
      exige("justificativa", "motivo da carga, 5 a 500 caracteres");
      exige("referencia", "nome e hash do arquivo de origem, até 200 caracteres");
    }
  }

  for (const [n, rotulo] of [["projeto", "concessão"], ["admin", "administrador"]] as const) {
    const x = um(n);
    if (x !== undefined && !UUID.test(x)) erros.push(`--${n}: "${x}" não é um uuid válido (${rotulo}).`);
  }
  const eixos = v.get("eixo") ?? [];
  for (const x of eixos) if (!UUID.test(x)) erros.push(`--eixo: "${x}" não é um uuid válido (eixo).`);
  const repetidos = eixos.filter((x, i) => eixos.findIndex((y) => y.toLowerCase() === x.toLowerCase()) !== i);
  if (repetidos.length > 0) erros.push(`--eixo repetido: ${[...new Set(repetidos)].join(", ")}. Cada eixo entra uma vez só.`);
  const just = um("justificativa")?.trim();
  if (just !== undefined && (just.length < 5 || just.length > 500)) erros.push("--justificativa: use de 5 a 500 caracteres.");
  const ref = um("referencia")?.trim();
  if (ref !== undefined && (ref.length === 0 || ref.length > 200)) erros.push("--referencia: use até 200 caracteres.");
  const datum = um("datum")?.trim();
  if (datum !== undefined && datum.length > 60) erros.push("--datum: passa de 60 caracteres.");

  const dt = um("data-levantamento");
  if (dt !== undefined) {
    const ok = /^\d{4}-\d{2}-\d{2}$/.test(dt) && new Date(`${dt}T00:00:00Z`).toISOString().slice(0, 10) === dt;
    if (!ok) erros.push(`--data-levantamento: "${dt}" não é uma data AAAA-MM-DD válida.`);
  }

  const passoM = um("passo") === undefined ? PASSO_PADRAO_M : numero(um("passo"));
  if (!(passoM > 0) || !Number.isFinite(passoM)) erros.push(`--passo: "${um("passo")}" não é um número maior que zero.`);
  const limiteM = um("limite") === undefined ? 30 : numero(um("limite"));
  if (!(limiteM > 0 && limiteM <= 1000)) erros.push(`--limite: "${um("limite")}" deve ser um número entre 0 e 1000 (metros).`);
  const faixaM = um("faixa") === undefined ? 60 : numero(um("faixa"));
  if (!(faixaM > 0 && faixaM <= 1000)) erros.push(`--faixa: "${um("faixa")}" deve ser um número entre 0 e 1000 (metros).`);

  const maxForaPct = um("max-fora") === undefined ? MAX_FORA_PADRAO_PCT : numero(um("max-fora"));
  if (!(maxForaPct >= 0 && maxForaPct <= 100)) erros.push(`--max-fora: "${um("max-fora")}" deve ser um percentual de 0 a 100.`);

  let fuso: number | null = null;
  if (um("fuso") !== undefined) {
    fuso = numero(um("fuso"));
    if (!Number.isInteger(fuso) || fuso < 18 || fuso > 25) {
      erros.push(`--fuso: "${um("fuso")}" não é um fuso UTM do Brasil (inteiro de 18 a 25).`);
      fuso = null;
    }
  }
  let hemisferio: "S" | "N" | null = null;
  if (um("hemisferio") !== undefined) {
    const h = um("hemisferio")!.trim().toUpperCase();
    if (h === "S" || h === "N") hemisferio = h;
    else erros.push(`--hemisferio: "${um("hemisferio")}" não vale (use S ou N).`);
  }

  if (erros.length > 0) return { ok: false, erros };
  return {
    ok: true,
    args: {
      tracado: um("tracado") ?? "",
      superficies: v.get("superficie") ?? [],
      extrair,
      pontos: pontosArq,
      maxForaPct,
      projetoId: um("projeto") ?? "",
      eixos,
      adminId: um("admin") ?? "",
      justificativa: just ?? null,
      referencia: ref ?? null,
      datumVertical: datum ?? null,
      dtLevantamento: dt ?? null,
      passoM,
      limiteM,
      faixaM,
      fuso,
      hemisferio,
      dryRun,
      saida: um("saida") ?? "topografia-saida",
    },
  };
}

// ---------------------------------------------------------------------------
// Fluxo
// ---------------------------------------------------------------------------

/** Passo (m) da amostra do eixo que serve de faixa; curva de raio mínimo de rodovia fica bem abaixo de 0,3 m de corda. */
const PASSO_FAIXA_M = 10;

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const f1 = (x: number | null) => (x === null ? "-" : x.toFixed(1).replace(".", ","));

function descreverBanco(url: string): string | null {
  try {
    const u = new URL(url);
    return `${u.hostname}${u.port ? `:${u.port}` : ""}${u.pathname}`;
  } catch {
    return null;
  }
}

function explicarErroBanco(e: unknown, adminId: string): string {
  const cod = (e as { code?: string } | null)?.code;
  if (cod === "42501") {
    return `O banco recusou: o usuário ${adminId} precisa ser administrador do cliente do eixo, com acesso de escrita à concessão. (${msg(e)})`;
  }
  if (cod === "22023" || cod === "22001" || cod === "23514") return `O banco recusou a carga: ${msg(e)}`;
  return `Falha ao falar com o banco: ${msg(e)}`;
}

function juntar(a: string, b: string): string {
  return `${a.replace(/\/+$/, "")}/${b}`;
}

/** Arquivo de pontos da etapa "extrair" (versão 1). Os números têm de ser finitos (JSON não tem NaN; o zod recusa Infinity). */
const ArquivoPontos = z
  .object({
    versao: z.literal(1, { error: "versão do arquivo não suportada (este comando lê a versão 1)" }),
    fuso: z.number().int().min(18).max(25),
    hemisferio: z.enum(["S", "N"], { error: "hemisfério deve ser S ou N" }),
    passoM: z.number().positive(),
    faixaM: z.number().positive(),
    fontes: z.array(
      z.object({
        nome: z.string().min(1),
        sha256: z.string().regex(/^[0-9a-f]{64}$/i, "sha256 deve ter 64 caracteres hexadecimais"),
        bytes: z.number().int().nonnegative(),
      }),
    ),
    alinhamentos: z.array(
      z.object({
        nome: z.string().min(1),
        comprimentoM: z.number().nonnegative(),
        pontos: z.number().int().nonnegative(),
        semCota: z.number().int().nonnegative(),
      }),
    ),
    pontos: z
      .array(z.object({ n: z.number(), e: z.number(), cota: z.number() }))
      .min(1, "o arquivo não tem nenhum ponto")
      .max(LIMITE_PONTOS_LOTE, `o lote passa de ${LIMITE_PONTOS_LOTE} pontos, o máximo que o banco aceita por carga`),
  })
  .refine((a) => a.alinhamentos.reduce((s, x) => s + x.pontos, 0) === a.pontos.length, {
    path: ["alinhamentos"],
    error: "a soma de pontos dos alinhamentos não bate com o total de pontos do arquivo",
  });

/** O que sai do cálculo (ou do arquivo de pontos) e entra no banco. */
interface Lote {
  /** Com alinhamento e estaca para o relatório; no modo carregar a estaca é aproximada (ordem × passo). */
  pontos: PontoCota[];
  fuso: number;
  hemisferio: "S" | "N";
  resumo: { alinhamento: string; comprimentoM: number; gerados: number; pulados: number }[];
  fontes: { nome: string; sha256: string; bytes: number }[];
  passoM: number;
  faixaM: number;
}

const nomeSemCaminho = (caminho: string) => caminho.split(/[\\/]/).pop() || caminho;

/** Pedaço do fluxo como bytes (o fluxo pode entregar texto). */
const bytesDe = (p: string | Uint8Array): Uint8Array => (typeof p === "string" ? Buffer.from(p, "utf8") : p);

/** Repassa o fluxo sem alterar e, no caminho, soma o sha256 e o tamanho: o arquivo não é carregado inteiro. */
async function* observar(fluxo: AsyncIterable<string | Uint8Array>, h: ReturnType<typeof createHash>, medida: { bytes: number }) {
  for await (const p of fluxo) {
    const b = bytesDe(p);
    h.update(b);
    medida.bytes += b.length;
    yield p;
  }
}

async function hashDoFluxo(fluxo: AsyncIterable<string | Uint8Array>): Promise<{ sha256: string; bytes: number }> {
  const h = createHash("sha256");
  const medida = { bytes: 0 };
  for await (const _ of observar(fluxo, h, medida)) void _;
  return { sha256: h.digest("hex"), bytes: medida.bytes };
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

  // Etapa "extrair": sem banco, sem variável de conexão.
  if (args.extrair !== null) {
    const r = await calcular(args, deps, true);
    if (typeof r === "number") return r;
    return gravarExtracao(args.extrair, r, deps);
  }

  const url = deps.env[VARIAVEL_BANCO];
  if (!url) {
    deps.erro(
      `A variável ${VARIAVEL_BANCO} não está definida. Informe a conexão do banco (do dono do banco) de DESENVOLVIMENTO ou de teste; ` +
        "este comando não usa DATABASE_URL_ADMIN para não gravar em produção sem querer.",
    );
    return 2;
  }
  const alvo = descreverBanco(url);
  if (!alvo) {
    deps.erro(`A variável ${VARIAVEL_BANCO} não é um endereço de banco válido.`);
    return 2;
  }

  const lote = args.pontos !== null ? await lerLote(args, args.pontos, deps) : await calcular(args, deps, false);
  if (typeof lote === "number") return lote;
  return carregar(args, deps, url, alvo, lote);
}

/** Lê e valida o JSON da etapa "extrair". Devolve o lote, ou o código de saída (mensagem já dada). */
async function lerLote(args: Argumentos, caminho: string, deps: Dependencias): Promise<Lote | number> {
  let texto: string;
  try {
    texto = await deps.lerArquivo(caminho);
  } catch (e) {
    deps.erro(`Não foi possível abrir o arquivo de pontos (${caminho}): ${msg(e)}`);
    return 1;
  }
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    deps.erro(`O arquivo de pontos (${caminho}) não é um JSON válido.`);
    return 1;
  }
  const r = ArquivoPontos.safeParse(bruto);
  if (!r.success) {
    const problemas = r.error.issues.slice(0, 5).map((i) => `${i.path.length ? i.path.join(".") : "(arquivo)"}: ${i.message}`);
    const mais = r.error.issues.length > 5 ? ` (e mais ${r.error.issues.length - 5})` : "";
    deps.erro(`O arquivo de pontos (${caminho}) não vale: ${problemas.join("; ")}${mais}. Gere de novo com --extrair.`);
    return 1;
  }
  const a = r.data;
  if (args.fuso !== null && args.fuso !== a.fuso) {
    deps.erro(`--fuso ${args.fuso} diverge do fuso ${a.fuso} do arquivo de pontos (${caminho}); tire a opção ou gere o arquivo de novo.`);
    return 2;
  }
  if (args.hemisferio !== null && args.hemisferio !== a.hemisferio) {
    deps.erro(`--hemisferio ${args.hemisferio} diverge do hemisfério ${a.hemisferio} do arquivo de pontos (${caminho}); tire a opção ou gere o arquivo de novo.`);
    return 2;
  }
  // O arquivo guarda só n, e e cota; alinhamento e estaca (para o relatório) saem da ordem dos pontos e do passo.
  const pontos: PontoCota[] = [];
  let i = 0;
  for (const al of a.alinhamentos) {
    for (let k = 0; k < al.pontos; k++) {
      const p = a.pontos[i++];
      pontos.push({ alinhamento: al.nome, estaca: Math.min(k * a.passoM, al.comprimentoM), n: p.n, e: p.e, cota: p.cota });
    }
  }
  deps.saida(
    `Pontos: ${pontos.length} em ${a.alinhamentos.length} alinhamento(s), lidos de ${caminho}; UTM fuso ${a.fuso}${a.hemisferio}; ` +
      `fontes: ${a.fontes.map((f) => `${f.nome} (sha256 ${f.sha256.slice(0, 12)}…)`).join(", ") || "nenhuma"}.`,
  );
  return {
    pontos, fuso: a.fuso, hemisferio: a.hemisferio, passoM: a.passoM, faixaM: a.faixaM, fontes: a.fontes,
    resumo: a.alinhamentos.map((x) => ({ alinhamento: x.nome, comprimentoM: x.comprimentoM, gerados: x.pontos, pulados: x.semCota })),
  };
}

async function gravarExtracao(caminho: string, lote: Lote, deps: Dependencias): Promise<number> {
  const corpo = {
    versao: 1,
    fuso: lote.fuso,
    hemisferio: lote.hemisferio,
    passoM: lote.passoM,
    faixaM: lote.faixaM,
    fontes: lote.fontes,
    alinhamentos: lote.resumo.map((r) => ({ nome: r.alinhamento, comprimentoM: r.comprimentoM, pontos: r.gerados, semCota: r.pulados })),
    pontos: corpoPontos(lote.pontos),
  };
  try {
    await deps.gravarArquivo(caminho, JSON.stringify(corpo));
  } catch (e) {
    deps.erro(`Não foi possível gravar o arquivo de pontos (${caminho}): ${msg(e)}`);
    return 1;
  }
  const semCota = lote.resumo.reduce((s, r) => s + r.pulados, 0);
  deps.saida("Extração:");
  for (const r of lote.resumo) deps.saida(`  ${r.alinhamento}: ${r.gerados} ponto(s) com cota, ${r.pulados} sem cota`);
  deps.saida(`  total: ${lote.pontos.length} ponto(s) com cota, ${semCota} sem cota.`);
  for (const f of lote.fontes) deps.saida(`  fonte ${f.nome}: sha256 ${f.sha256}, ${f.bytes} bytes`);
  deps.saida(`Arquivo de pontos: ${caminho}. Nada foi enviado ao banco; use --pontos na etapa de carga.`);
  return 0;
}

/** Lê traçado e superfícies, e calcula os pontos. `comHash`: calcula o sha256 de cada arquivo (etapa "extrair"). */
async function calcular(args: Argumentos, deps: Dependencias, comHash: boolean): Promise<Lote | number> {
  const fontes: Lote["fontes"] = [];
  // 1. Traçado
  let dados: DadosLandXml;
  try {
    const texto = await deps.lerArquivo(args.tracado);
    const r = lerLandXml(texto);
    if (!r.ok) {
      deps.erro(`Não foi possível ler o traçado (${args.tracado}): ${r.erro}`);
      return 1;
    }
    dados = r.dados;
    if (comHash) fontes.push({ nome: nomeSemCaminho(args.tracado), ...(await hashDoFluxo(deps.abrirFluxo(args.tracado))) });
  } catch (e) {
    deps.erro(`Não foi possível abrir o arquivo do traçado (${args.tracado}): ${msg(e)}`);
    return 1;
  }
  const fuso = args.fuso ?? dados.sistemaCoordenadas?.fuso ?? null;
  const hemisferio = args.hemisferio ?? dados.sistemaCoordenadas?.hemisferio ?? null;
  if (fuso === null || hemisferio === null) {
    deps.erro(
      `O traçado não informa ${fuso === null ? "o fuso UTM" : "o hemisfério"} (sistema de coordenadas: ${dados.sistemaCoordenadas?.texto ?? "ausente"}). ` +
        "Informe --fuso <18 a 25> e --hemisferio <S|N>.",
    );
    return 2;
  }
  for (const a of dados.avisos) deps.saida(`Aviso: ${a}`);

  const validos = dados.alinhamentos.filter((a) => !a.erro && a.elementos.length > 0);
  for (const a of dados.alinhamentos) if (a.erro) deps.saida(`Aviso: alinhamento "${a.nome}" não lido (${a.erro}); fica fora da carga.`);
  if (validos.length === 0) {
    deps.erro("O traçado não tem nenhum alinhamento utilizável.");
    return 1;
  }
  const polilinhas: PontoPlano[][] = validos.map((a) => amostrarEixo(a, PASSO_FAIXA_M).map((p) => ({ n: p.norte, e: p.leste })));
  deps.saida(`Traçado: ${validos.length} alinhamento(s); UTM fuso ${fuso}${hemisferio}.`);

  // 2. Superfícies, em fluxo
  const dentro = criarFiltroFaixa(polilinhas, args.faixaM);
  // Uma superfície por vez: lê, monta o índice só dela, amostra a cota de todos os pontos do eixo e solta o índice antes
  // de abrir a próxima. A memória de pico segue o maior arquivo, não a soma. A lista de pontos do eixo (sem cota) é a mesma
  // para todas; cada superfície soma a cota onde cobre o ponto, e o ponto fica com a MÉDIA das superfícies que o cobrem.
  const esqueleto = pontosDeCotaPorSuperficie(dados, () => 0, { passoM: args.passoM });
  const somaCota = new Float64Array(esqueleto.pontos.length);
  const nCotas = new Uint16Array(esqueleto.pontos.length);
  const total: Omit<SuperficieLida, "triangulos"> = {
    superficies: 0, pontosLidos: 0, pontosGuardados: 0, pontosInvalidos: 0,
    facesLidas: 0, facesGuardadas: 0, facesInvisiveis: 0, facesSemPonto: 0, facesInvalidas: 0,
  };
  for (const caminho of args.superficies) {
    let s: SuperficieLida;
    const h = createHash("sha256");
    const medida = { bytes: 0 };
    try {
      const fluxo = deps.abrirFluxo(caminho);
      // O sha256 e o tamanho saem na mesma leitura que alimenta o leitor de superfície.
      s = await lerSuperficieEmFluxo(comHash ? observar(fluxo, h, medida) : fluxo, dentro);
      if (comHash) fontes.push({ nome: nomeSemCaminho(caminho), sha256: h.digest("hex"), bytes: medida.bytes });
    } catch (e) {
      deps.erro(`Não foi possível ler a superfície ${caminho}: ${msg(e)}`);
      return 1;
    }
    if (s.triangulos.length > 0) {
      // Superfície sem triângulo na faixa (não toca o eixo) nem chega a ter índice.
      const indice = construirIndice(s.triangulos);
      if (indice.degenerados > 0) deps.saida(`Aviso: ${caminho}: ${indice.degenerados} triângulo(s) degenerado(s) ignorado(s).`);
      const cotas = pontosDeCotaPorSuperficie(dados, (n, e) => cotaNoPonto(indice, n, e), { passoM: args.passoM });
      // Os pontos com cota são uma subsequência ordenada do esqueleto (mesma amostragem do eixo).
      let j = 0;
      for (const p of cotas.pontos) {
        const q = esqueleto.pontos;
        while (j < q.length && !(q[j].alinhamento === p.alinhamento && q[j].estaca === p.estaca && q[j].n === p.n && q[j].e === p.e)) j++;
        if (j >= q.length) break;
        somaCota[j] += p.cota;
        nCotas[j]++;
        j++;
      }
    }
    s.triangulos = new Float64Array(0); // solta os triângulos (o índice já saiu de escopo)
    for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += s[k];
    deps.saida(
      `Superfície ${caminho}: ${s.pontosLidos} pontos lidos, ${s.pontosGuardados} na faixa de ${args.faixaM} m; ` +
        `${s.facesLidas} faces, ${s.facesGuardadas} guardadas (${s.facesInvisiveis} invisíveis, ${s.facesSemPonto} fora da faixa).`,
    );
    if (s.pontosLidos === 0 || s.facesLidas === 0) deps.saida(`Aviso: ${caminho} não tem pontos e faces de superfície (Pnts/Faces).`);
    if (s.pontosInvalidos + s.facesInvalidas > 0) {
      deps.saida(`Aviso: ${caminho} tem ${s.pontosInvalidos} ponto(s) e ${s.facesInvalidas} face(s) ilegíveis, ignorados.`);
    }
  }

  // 3. Pontos pelo eixo: média das cotas das superfícies que cobrem o ponto
  const pontos: PontoCota[] = [];
  const resumoAl: { alinhamento: string; gerados: number; pulados: number }[] = [];
  let emMedia = 0;
  let k0 = 0;
  for (const r0 of esqueleto.resumo) {
    let gerados = 0;
    for (let k = k0; k < k0 + r0.gerados; k++) {
      if (nCotas[k] === 0) continue;
      if (nCotas[k] > 1) emMedia++;
      gerados++;
      pontos.push({ ...esqueleto.pontos[k], cota: Math.round((somaCota[k] / nCotas[k]) * 1000) / 1000 });
    }
    k0 += r0.gerados;
    resumoAl.push({ alinhamento: r0.alinhamento, gerados, pulados: r0.pulados + (r0.gerados - gerados) });
  }
  for (const a of esqueleto.avisos) deps.saida(`Aviso: ${a}`);
  for (const r of resumoAl) {
    deps.saida(`  ${r.alinhamento}: ${r.gerados} ponto(s) com cota` + (r.pulados ? `, ${r.pulados} sem cota na superfície (pulados)` : ""));
  }
  if (args.superficies.length > 1) {
    deps.saida(`${emMedia} ponto(s) em média das cotas de 2 ou mais superfícies (onde elas se sobrepõem).`);
  }
  if (pontos.length === 0) {
    deps.erro("Nenhum ponto do eixo ficou sobre a superfície; nada a conferir. Veja se traçado e superfície estão no mesmo sistema de coordenadas e se --faixa cobre as arestas.");
    return 1;
  }
  if (pontos.length > LIMITE_PONTOS_LOTE) {
    deps.erro(
      `O lote tem ${pontos.length} pontos e o banco aceita no máximo ${LIMITE_PONTOS_LOTE} por carga. ` +
        "O comando envia um lote só por carga: aumente --passo.",
    );
    return 1;
  }
  return {
    pontos, fuso, hemisferio, fontes, passoM: args.passoM, faixaM: args.faixaM,
    resumo: resumoAl.map((r) => ({
      ...r,
      comprimentoM: validos.find((a) => a.nome === r.alinhamento)?.comprimento ?? 0,
    })),
  };
}

/** Eixo escolhido de cada ponto (índice em `args.eixos`, ou null se nenhum aceita) e o que o relatório mostra dele. */
interface Atribuicao {
  eixo: number | null;
  distanciaM: number | null;
  kmConc: number | null;
  motivo: string | null;
}

/**
 * Cada ponto fica com o eixo que o aceita MAIS PERTO; empate, o primeiro eixo da linha de comando. Decide só depois de ter a
 * conferência de todos os eixos (não por ordem). Ponto que nenhum eixo aceita fica sem eixo, com o motivo do eixo em que
 * ficou mais perto (se algum deu distância) ou o primeiro motivo.
 */
function atribuirEixos(conferencias: LinhaConferencia[][], n: number): Atribuicao[] {
  const porEixo = conferencias.map((c) => new Map(c.map((l) => [l.indice, l])));
  const saida: Atribuicao[] = [];
  for (let i = 1; i <= n; i++) {
    let melhor: { k: number; c: LinhaConferencia } | null = null;
    let maisPerto: LinhaConferencia | null = null;
    let primeiroMotivo: string | null = null;
    porEixo.forEach((mapa, k) => {
      const c = mapa.get(i);
      if (!c) return;
      if (c.aceito) {
        if (melhor === null || (c.distanciaM ?? Infinity) < (melhor.c.distanciaM ?? Infinity)) melhor = { k, c };
      } else {
        if (c.distanciaM !== null && (maisPerto === null || c.distanciaM < maisPerto.distanciaM!)) maisPerto = c;
        primeiroMotivo ??= c.motivo;
      }
    });
    const m = melhor as { k: number; c: LinhaConferencia } | null;
    const p = maisPerto as LinhaConferencia | null;
    if (m) saida.push({ eixo: m.k, distanciaM: m.c.distanciaM, kmConc: m.c.kmConc, motivo: null });
    else saida.push({ eixo: null, distanciaM: p?.distanciaM ?? null, kmConc: null, motivo: p ? p.motivo : (primeiroMotivo ?? "sem retorno do banco") });
  }
  return saida;
}

/** CSV do `paraCsv` com a coluna final `eixo` (uuid; vazio se recusado). */
function csvComEixo(linhas: LinhaComparacao[], atrib: Atribuicao[], eixos: string[]): string {
  const cab = paraCsv([]); // só o cabeçalho
  const corpo = linhas.map((l, i) => `${paraCsv([l]).slice(cab.length + 1)};${atrib[i].eixo === null ? "" : eixos[atrib[i].eixo!]}`);
  return [`${cab};eixo`, ...corpo].join("\n");
}

interface EstatisticaEixo {
  eixo: string;
  pontos: number;
  kmIni: number | null;
  kmFim: number | null;
  distanciaMediaM: number | null;
  distanciaMaxM: number | null;
}

const arred3 = (x: number) => Math.round(x * 1000) / 1000;

function estatisticasPorEixo(eixos: string[], atrib: Atribuicao[]): EstatisticaEixo[] {
  return eixos.map((eixo, k) => {
    const meus = atrib.filter((a) => a.eixo === k);
    const kms = meus.map((a) => a.kmConc).filter((x): x is number => x !== null);
    const ds = meus.map((a) => a.distanciaM).filter((x): x is number => x !== null);
    return {
      eixo,
      pontos: meus.length,
      kmIni: kms.length ? Math.min(...kms) : null,
      kmFim: kms.length ? Math.max(...kms) : null,
      distanciaMediaM: ds.length ? arred3(ds.reduce((s, x) => s + x, 0) / ds.length) : null,
      distanciaMaxM: ds.length ? Math.max(...ds) : null,
    };
  });
}

const LIMITE_RECUSADOS_NO_RESUMO = 200;

/** Conteúdo de `topografia-resumo.json`: o resultado em forma que uma máquina lê sem interpretar o terminal. */
function montarResumoJson(
  args: Argumentos, corpo: CorpoPonto[], atrib: Atribuicao[], porEixo: EstatisticaEixo[], recusados: number, pct: number,
  gravacoes: Map<string, RetornoGravar>,
) {
  const recusadosLista: { indice: number; n: number; e: number; motivo: string | null; distanciaM: number | null }[] = [];
  for (let i = 0; i < atrib.length && recusadosLista.length < LIMITE_RECUSADOS_NO_RESUMO; i++) {
    if (atrib[i].eixo !== null) continue;
    recusadosLista.push({ indice: i + 1, n: corpo[i].n, e: corpo[i].e, motivo: atrib[i].motivo, distanciaM: atrib[i].distanciaM });
  }
  return {
    total: atrib.length,
    recusados,
    percentual: Math.round(pct * 100) / 100,
    corte: args.maxForaPct,
    gravou: gravacoes.size > 0,
    eixos: porEixo.map((e) => {
      const r = gravacoes.get(e.eixo);
      return {
        ...e,
        ...(r
          ? { gravacao: { total: r.total, aceitos: r.aceitos, gravados: r.gravados, recusados: r.recusados, mediados: r.mediados, pontosEmMedia: r.pontos_em_media, acrescentados: r.acrescentados, jaExistentes: r.ja_existentes } }
          : {}),
      };
    }),
    recusadosLista,
  };
}

/** Banco: conferir, relatório, trava de divergência e gravar. */
async function carregar(args: Argumentos, deps: Dependencias, url: string, alvo: string, lote: Lote): Promise<number> {
  const { pontos, fuso, hemisferio } = lote;
  const corpo = corpoPontos(pontos);
  // Cada chamada ao banco leva o lote inteiro (até LIMITE_PONTOS_LOTE pontos, o limite da migration 0207), um eixo por vez.
  deps.saida(`Lote: ${pontos.length} pontos (${(JSON.stringify(corpo).length / 1024).toFixed(0)} KB de JSON), conferido em ${args.eixos.length} eixo(s).`);

  deps.saida(`Banco: ${alvo} (agindo como o administrador ${args.adminId}).`);
  let conexao: Awaited<ReturnType<Dependencias["abrirBanco"]>>;
  try {
    conexao = await deps.abrirBanco(url, args.adminId);
  } catch (e) {
    deps.erro(explicarErroBanco(e, args.adminId));
    return 1;
  }
  try {
    // Confere TODOS os eixos com todos os pontos antes de decidir: a escolha do eixo depende da distância em cada um.
    const conferencias: LinhaConferencia[][] = [];
    for (const eixoId of args.eixos) {
      conferencias.push(
        await conexao.banco.conferir({ projetoId: args.projetoId, eixoId, pontos: corpo, fuso, hemisferio, limiteM: args.limiteM }),
      );
    }
    const atrib = atribuirEixos(conferencias, pontos.length);
    const linhas: LinhaComparacao[] = pontos.map((p, i) => ({
      alinhamento: p.alinhamento, estaca: p.estaca, distanciaM: atrib[i].distanciaM, aceito: atrib[i].eixo !== null,
    }));
    const resumo = resumirComparacao(linhas, args.limiteM);
    const caminhoCsv = juntar(args.saida, "topografia-conferencia.csv");
    await deps.gravarArquivo(caminhoCsv, csvComEixo(linhas, atrib, args.eixos));
    const caminhoResumo = juntar(args.saida, "topografia-resumo.json");

    const t = resumo.total;
    deps.saida("Conferência com o eixo do sistema:");
    deps.saida(`  pontos ${t.quantidade}: aceitos ${t.aceitos}, recusados ${t.recusados}`);
    deps.saida(`  distância ao eixo (m): média ${f1(t.media)}, mediana ${f1(t.mediana)}, máxima ${f1(t.maxima)}`);
    for (const a of resumo.porAlinhamento) {
      deps.saida(`  ${a.alinhamento}: ${a.aceitos}/${a.quantidade} aceitos, máxima ${f1(a.maxima)} m`);
    }
    for (const tr of t.trechos.slice(0, 10)) {
      deps.saida(`  acima do limite: ${tr.alinhamento}, estaca ${f1(tr.estacaInicial)} a ${f1(tr.estacaFinal)} (máx. ${f1(tr.distanciaMaximaM)} m)`);
    }
    if (t.trechos.length > 10) deps.saida(`  … e mais ${t.trechos.length - 10} trecho(s) acima do limite (veja o CSV).`);
    const motivos = new Map<string, number>();
    for (const a of atrib) if (a.eixo === null) motivos.set(a.motivo ?? "sem motivo", (motivos.get(a.motivo ?? "sem motivo") ?? 0) + 1);
    for (const [m, q] of motivos) deps.saida(`  recusados por "${m}": ${q}`);
    const porEixo = estatisticasPorEixo(args.eixos, atrib);
    deps.saida("Pontos por eixo:");
    for (const e of porEixo) {
      deps.saida(
        e.pontos === 0
          ? `  eixo ${e.eixo}: nenhum ponto atribuído; este eixo NÃO será gravado (a topografia dele fica como está).`
          : `  eixo ${e.eixo}: ${e.pontos} ponto(s), km ${f1(e.kmIni)} a ${f1(e.kmFim)}, distância média ${f1(e.distanciaMediaM)} m, máxima ${f1(e.distanciaMaxM)} m`,
      );
    }
    deps.saida(`Relatório: ${caminhoCsv}`);

    // Trava de divergência: muito ponto recusado sugere traçado ou superfície no lugar errado, ou eixo errado.
    // Conta em inteiros (recusados × 100 contra --max-fora × total) para o corte exato (5% de 20 = 1 ponto) não depender de ponto flutuante.
    const recusadosN = linhas.filter((l) => !l.aceito).length;
    const pct = (recusadosN * 100) / linhas.length;
    const passouDoCorte = recusadosN * 100 > args.maxForaPct * linhas.length;
    const fraseTrava = `${f1(pct)}% dos pontos (${recusadosN} de ${linhas.length}) foram recusados pelo banco (fora do limite do eixo ou sem trecho); o corte é ${String(args.maxForaPct).replace(".", ",")}% (--max-fora).`;
    const escreverResumo = (gravacoes: Map<string, RetornoGravar>) =>
      deps.gravarArquivo(
        caminhoResumo,
        JSON.stringify(montarResumoJson(args, corpo, atrib, porEixo, recusadosN, pct, gravacoes), null, 2),
      );
    if (args.dryRun) {
      if (passouDoCorte) deps.saida(`Aviso: ${fraseTrava} Sem --dry-run, a gravação seria recusada.`);
      await escreverResumo(new Map());
      deps.saida(`Resumo: ${caminhoResumo}`);
      deps.saida("Simulação (--dry-run): nada foi gravado.");
      return 0;
    }
    await escreverResumo(new Map()); // gravou: false; vale se a trava recusar ou se a gravação falhar
    deps.saida(`Resumo: ${caminhoResumo}`);
    if (passouDoCorte) {
      deps.erro(`Nada foi gravado: ${fraseTrava} Confira o relatório ${caminhoCsv}, os eixos informados e o sistema de coordenadas; para aceitar assim mesmo, suba --max-fora.`);
      return 3;
    }
    const comPontos = porEixo.filter((e) => e.pontos > 0);
    if (comPontos.length === 0) {
      deps.saida("Aviso: nenhum eixo recebeu ponto; nada foi gravado.");
      return 0;
    }
    const paraGravar = comPontos.map((e): ParametrosGravar => ({
      projetoId: args.projetoId, eixoId: e.eixo, fuso, hemisferio, limiteM: args.limiteM,
      pontos: corpo.filter((_, i) => atrib[i].eixo === args.eixos.indexOf(e.eixo)),
      justificativa: args.justificativa!,
      fonteRef: args.referencia!,
      datumVertical: args.datumVertical,
      dtLevantamento: args.dtLevantamento,
    }));
    let retornos: RetornoGravar[];
    if (paraGravar.length === 1) retornos = [await conexao.banco.gravar(paraGravar[0])];
    else {
      try {
        // Uma transação só: ou todos os eixos gravam, ou nenhum.
        retornos = await conexao.banco.transacao(async (g) => {
          const feitos: RetornoGravar[] = [];
          for (const p of paraGravar) feitos.push(await g.gravar(p));
          return feitos;
        });
      } catch (e) {
        deps.erro("A gravação de um dos eixos falhou: a transação foi desfeita e NENHUM eixo foi gravado.");
        throw e;
      }
    }
    const gravacoes = new Map(comPontos.map((e, i) => [e.eixo, retornos[i]] as const));
    await escreverResumo(gravacoes);
    deps.saida("Carga gravada:");
    for (const e of comPontos) {
      const r = gravacoes.get(e.eixo)!;
      deps.saida(`  eixo ${e.eixo}:`);
      deps.saida(`    pontos recebidos ${r.total}, aceitos ${r.aceitos}, gravados (linhas) ${r.gravados}, recusados ${r.recusados}`);
      deps.saida(`    linhas com média de cotas: ${r.mediados} (${r.pontos_em_media} pontos); linhas acrescentadas ${r.acrescentados}; pontos em km já gravado (descartados): ${r.ja_existentes}`);
      for (const x of r.recusados_lista.slice(0, 20)) deps.saida(`    recusado: ponto ${x.indice} (${x.motivo})`);
      if (r.recusados_lista.length > 20 || r.recusados_lista_cortada) deps.saida("    … lista de recusados cortada; veja o CSV.");
    }
    deps.saida(`Total: ${linhas.length} ponto(s), ${recusadosN} recusado(s) (${f1(pct)}%).`);
    return 0;
  } catch (e) {
    deps.erro(explicarErroBanco(e, args.adminId));
    return 1;
  } finally {
    await conexao.fechar().catch(() => {});
  }
}
