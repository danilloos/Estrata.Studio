// Comando da carga da superfície topográfica inteira (LandXML). Nesta fatia só existe o `--dry-run`: lê o arquivo em fluxo e
// escreve o relatório de tamanho (pontos, blocos, bytes, repetição, ladrilhos). Sem banco, sem S3, sem gravar nada.
// A carga de verdade (registrar, enviar, gravar blocos) é a fatia 4. Toda a lógica está aqui, com as dependências injetadas,
// para teste sem banco; `superficie-carga.ts` liga as dependências reais.
//
// Fuso: o arquivo guarda o fuso de origem e o de destino (o da superfície). Se forem diferentes, a conversão acontece na
// carga (migration 0215, `origem_srid`/`destino_srid`); o relatório só diz isso, e os blocos são contados nas coordenadas do arquivo.

import { createHash } from "node:crypto";
import { formatDecimal } from "@/lib/domain/format";
import { chaveDoBloco, quantizar } from "@/lib/domain/superficie/bloco";
import { BLOCO_FORMATO, BLOCO_LIMITES } from "@/lib/domain/superficie/constantes";
import { lerSuperficieCompleta, type SuperficieEmMemoria } from "./superficie-fluxo";

export interface Dependencias {
  abrirFluxo(caminho: string): AsyncIterable<string | Uint8Array>;
  /** Não é chamado com `--dry-run`; a fatia 4 usa. Existe aqui para o teste provar que nenhuma conexão se abre. */
  abrirBanco?: (url: string, adminId: string) => Promise<unknown>;
  saida(mensagem: string): void;
  erro(mensagem: string): void;
}

export interface Argumentos {
  arquivo: string;
  datumVertical: string | null;
  origem: { fuso: number; hemisferio: "S" | "N" } | null;
  destino: { fuso: number; hemisferio: "S" | "N" } | null;
  dryRun: boolean;
}

// As quatro primeiras são da carga completa (fatia 4); aqui são aceitas e ignoradas.
const OPCOES = new Set(["projeto", "superficie", "admin", "justificativa", "arquivo", "datum", "fuso", "hemisferio", "fuso-destino", "hemisferio-destino", "dry-run"]);

export const USO =
  "Uso (nesta versão só mede, não grava):\n" +
  "  npm run superficie:carga -- --arquivo <levantamento.xml> --dry-run\n" +
  "       [--fuso <18 a 25> --hemisferio S|N] [--fuso-destino <n>] [--hemisferio-destino S|N] [--datum <texto>]\n" +
  "Sem --dry-run o comando recusa: a carga no banco vem na fatia seguinte. Sai com 0 (medido), 1 (falha ao ler), 2 (uso) ou 3 (ponto inválido).";

export function lerArgumentos(argv: string[]): { ok: true; args: Argumentos } | { ok: false; erros: string[] } {
  const erros: string[] = [];
  const v = new Map<string, string>();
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
    else if (!Number.isInteger(fuso) || fuso < 18 || fuso > (h === "S" ? 25 : 22)) erros.push(`--fuso${sufixo}: "${f}" não é fuso UTM do Brasil no hemisfério ${h} (S: 18 a 25; N: 18 a 22).`);
    else return { fuso, hemisferio: h as "S" | "N" };
    return null;
  };
  const origem = lugar("");
  if ((v.has("fuso-destino") || v.has("hemisferio-destino")) && !origem) erros.push("--fuso-destino e --hemisferio-destino pedem também --fuso e --hemisferio (a origem do arquivo).");
  const destinoDado = lugar("-destino", origem);
  const datum = v.get("datum")?.trim();
  if (datum !== undefined && (datum.length === 0 || datum.length > 60)) erros.push("--datum: use de 1 a 60 caracteres.");

  if (erros.length > 0) return { ok: false, erros };
  return { ok: true, args: { arquivo: v.get("arquivo")!, datumVertical: datum ?? null, origem, destino: destinoDado ?? origem, dryRun } };
}

// ---------------------------------------------------------------------------
// Medida
// ---------------------------------------------------------------------------

const LADRILHO_M = 128;
const INT32_MAX = 2147483647;
const MAX_LOTE_ID = BLOCO_LIMITES.indiceMax + 1;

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
  exata: Repeticao;
  cm: Repeticao;
}

const novaRepeticao = (): Repeticao => ({ grupos: 0, extras: 0, divergentes: 0, maiorIntervaloDmm: 0 });

/** Soma uma <Surface> à medida e a solta: nada dela fica retido além dos contadores. */
function medirSuperficie(s: SuperficieEmMemoria, med: Medida) {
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
    // Ponto que o bloco não guarda (fora de 0..200 000 blocos, ou cota fora de int32 em 0,1 mm): inválido (desenho C.15).
    if (n < 0 || e < 0 || bn > BLOCO_LIMITES.indiceMax || be > BLOCO_LIMITES.indiceMax || Math.abs(z) > INT32_MAX) {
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
    for (let t = t0; t <= t1; t++) for (let e = e0; e <= e1; e++) med.ladrilhos.add(t * 4_000_000 + e);
  }
}

// ---------------------------------------------------------------------------
// Relatório
// ---------------------------------------------------------------------------

const inteiro = (x: number) => formatDecimal(x, 0);
const nomeSemCaminho = (caminho: string) => caminho.split(/[\\/]/).pop() || caminho;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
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
    `<Surface> no arquivo: ${inteiro(c.superficies)}`,
    `pontos: ${inteiro(c.pontosLidos)} lidos, ${inteiro(invalidos)} inválidos`,
    `faces: ${inteiro(c.facesLidas)} lidas, ${inteiro(c.facesInvisiveis)} invisíveis, ${inteiro(c.facesValidas)} válidas, ${inteiro(c.facesSemPonto)} sem ponto, ${inteiro(c.facesInvalidas)} inválidas`,
    `blocos de 100 m: ${inteiro(contagens.length)} (${inteiro(partes)} partes); pontos por bloco: média ${formatDecimal(media, 1)}, mediana ${inteiro(mediana)}, máximo ${inteiro(contagens[contagens.length - 1] ?? 0)}; blocos acima de ${inteiro(BLOCO_LIMITES.pontosPorParte)} pontos: ${inteiro(acima)}`,
    `bytes de bloco: ${inteiro(bytesBloco)} (${formatDecimal(bytesBloco / MB, 2)} MB; ${formatDecimal(pontosNosBlocos === 0 ? 0 : bytesBloco / pontosNosBlocos, 1)} bytes por ponto neste arquivo; o formato gasta ${BLOCO_FORMATO.bytesPorPonto} por ponto mais ${BLOCO_FORMATO.cabecalhoBytes} por bloco)`,
    `repetição, contada dentro de cada <Surface>:`,
    `  mesma posição de 0,1 mm: ${rep(med.exata)}`,
    `  mesma célula de 1 cm (aproximação): ${rep(med.cm)}`,
    `ladrilhos de ${LADRILHO_M} m tocados por faces (limite superior, por caixa da face): ${inteiro(med.ladrilhos.size)}`,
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
  if (!args.dryRun) {
    deps.erro("Esta versão do comando só mede: use --dry-run. A carga no banco ainda não existe (fatia seguinte); nada foi lido nem gravado.");
    return 2;
  }

  const med: Medida = { blocos: new Map(), ladrilhos: new Set(), pontosInvalidosFaixa: 0, exata: novaRepeticao(), cm: novaRepeticao() };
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
    contagens = await lerSuperficieCompleta(observar(deps.abrirFluxo(args.arquivo)), (s) => medirSuperficie(s, med));
  } catch (e) {
    deps.erro(`Não foi possível ler o arquivo (${args.arquivo}): ${msg(e)}`);
    return 1;
  }
  const linhas = relatorio(args, { bytes, sha256: h.digest("hex"), segundos: (Date.now() - t0) / 1000 }, contagens, med);
  deps.saida(linhas.join("\n"));
  const invalidos = contagens.pontosInvalidos + med.pontosInvalidosFaixa;
  if (invalidos > 0) {
    deps.erro(`${inteiro(invalidos)} ponto(s) inválido(s) (não numérico, fora dos blocos 0 a ${inteiro(BLOCO_LIMITES.indiceMax)} ou cota fora de 214 km): a carga não gravaria nada.`);
    return 3;
  }
  return 0;
}
