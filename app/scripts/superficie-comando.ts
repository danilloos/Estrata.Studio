// Comando da carga da superfície topográfica inteira (LandXML), um arquivo por vez.
//   --dry-run: lê o arquivo em fluxo e escreve o relatório de tamanho (pontos, blocos, bytes, repetição, ladrilhos). Sem banco, sem S3.
//   sem --dry-run (fatia 4): hash e gzip numa passada, registra o arquivo, envia o .gz ao armazenamento, avisa o banco de que o
//   original foi conferido (migration 0221; sem o aviso o banco não conclui), grava os blocos em lotes
//   e conclui a fase de blocos. O relevo de 1 m (ladrilhos) vem em fatia posterior: o arquivo fica na fase `ladrilhos`.
// Esta é a casca de Node (argumentos, arquivo temporário, zlib, createHash, sinais). O núcleo que a tela de carga divide com o comando
// está em `lib/domain/superficie/`: o leitor (`fluxo.ts`), a validação e a montagem dos blocos (`validacao.ts`) e a sequência da carga
// com o banco e o armazenamento injetados (`carga.ts`). `superficie-carga.ts` liga as dependências reais.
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
import { chaveDoBloco, quantizar } from "@/lib/domain/superficie/bloco";
import { executarCarga, inteiro, limpo, msg, type Armazenamento, type BancoSuperficie } from "@/lib/domain/superficie/carga";
import { BLOCO_FORMATO, BLOCO_LIMITES } from "@/lib/domain/superficie/constantes";
import { ErroLimitePontos, lerSuperficieCompleta, type SuperficieEmMemoria } from "@/lib/domain/superficie/fluxo";
import { partirEmLotes } from "@/lib/domain/superficie/lotes";
import { AcumuladorDePontos, FAIXA_UTM, foraDaFaixaUtm, foraDoBloco, montarBlocosDoArquivo } from "@/lib/domain/superficie/validacao";

// Os tipos do banco e do armazenamento moraram aqui; o banco real e o armazenamento real ainda os importam daqui.
export type { Armazenamento, BancoSuperficie, ItemBloco, ObjetoArmazenado, ParametrosRegistrar, RetornoConcluir, RetornoLote, RetornoRegistrar } from "@/lib/domain/superficie/carga";
export { FAIXA_UTM };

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

const nomeSemCaminho = (caminho: string) => limpo(caminho.split(/[\\/]/).pop() || caminho);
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
// Carga (sem --dry-run): a casca de Node. A sequência com o banco e o armazenamento é `executarCarga` (lib/domain/superficie/carga.ts).
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

    // 2. Pontos de todas as <Surface> do arquivo juntos, validados (faixa do bloco e do fuso) e guardados em vetor tipado.
    const pontos = new AcumuladorDePontos(origem.hemisferio);
    let contagens: Awaited<ReturnType<typeof lerSuperficieCompleta>>;
    try {
      contagens = await lerSuperficieCompleta(observar(deps.abrirFluxo(args.arquivo)), (s) => pontos.adicionar(s.pontos), { maxPontos: args.maxPontos ?? MAX_PONTOS_PADRAO });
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
    const invalidos = contagens.pontosInvalidos + pontos.invalidosFaixa;
    if (invalidos > 0) {
      deps.erro(
        `${inteiro(invalidos)} ponto(s) inválido(s) (não numérico, fora dos blocos 0 a ${inteiro(BLOCO_LIMITES.indiceMax)}, cota fora de 214 km ou fora da faixa de coordenadas do fuso ${origem.fuso} ${origem.hemisferio}: ` +
          `leste de ${inteiro(FAIXA_UTM.leste.min)} a ${inteiro(FAIXA_UTM.leste.max)}, norte de ${inteiro(FAIXA_UTM.norte[origem.hemisferio].min)} a ${inteiro(FAIXA_UTM.norte[origem.hemisferio].max)}): nada foi gravado.`,
      );
      return 3;
    }
    if (pontos.n === 0) {
      deps.erro(`O arquivo ${nome} não tem nenhum ponto <P>: nada foi gravado.`);
      return 1;
    }
    const sha256Original = hOriginal.digest("hex");
    const sha256Comprimido = hGz.digest("hex");

    // 5 (preparo). Blocos na ordem (bn, be, parte), com os bytes e o hash de cada um, e os lotes de envio.
    const blocos = montarBlocosDoArquivo(pontos.xyz, pontos.n, (d) => createHash("sha256").update(d).digest("hex"));
    const lotes = partirEmLotes(blocos.map((b) => b.dados.length), LOTE_LIMITES);

    // Registro, original no armazenamento, lotes e conclusão: a sequência é a mesma da tela, com o banco aberto só aqui.
    return await executarCarga(
      {
        superficie,
        nome,
        datumVertical,
        origem,
        dtLevantamento,
        concluirSemRelevo: args.concluirSemRelevo,
        sridEsperado: sridDoFuso(origem.fuso, origem.hemisferio),
        sha256Original,
        bytesOriginal,
        sha256Comprimido,
        bytesComprimido: bytesGz,
        original: { caminho: gzCaminho },
        pontosEsperados: pontos.n,
        superficies: contagens.superficies,
        facesValidas: contagens.facesValidas,
        blocos,
        lotes,
      },
      {
        abrirBanco: () => deps.abrirBanco!(deps.urlBanco!, admin),
        armazenamento,
        esperar: deps.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))),
        saida: (m) => deps.saida(m),
        erro: (m) => deps.erro(m),
      },
    );
  } catch (e) {
    deps.erro(`Falha inesperada: ${msg(e)}`);
    return 1;
  } finally {
    process.off("SIGINT", aoSigint);
    process.off("SIGTERM", aoSigterm);
    await rm(pasta, { recursive: true, force: true });
  }
}
