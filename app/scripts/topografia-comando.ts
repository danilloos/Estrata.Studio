// Comando de carga da topografia do perfil a partir de LandXML (traçado) + superfície (modelo do terreno).
// Toda a lógica está aqui, com as dependências (arquivo, banco, terminal) injetadas, para teste sem banco.
// `topografia-landxml.ts` só liga as dependências reais. Nada aponta para produção por padrão.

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
}

export interface RetornoGravar {
  total: number;
  aceitos: number;
  gravados: number;
  recusados: number;
  mediados: number;
  pontos_em_media: number;
  substituidos: number;
  recusados_lista: { indice: number; motivo: string; distancia_m: number | null }[];
  recusados_lista_cortada: boolean;
}

export interface Banco {
  conferir(p: ParametrosConferir): Promise<LinhaConferencia[]>;
  gravar(p: ParametrosGravar): Promise<RetornoGravar>;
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
  tracado: string;
  superficies: string[];
  projetoId: string;
  eixoId: string;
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
  "data-levantamento", "passo", "limite", "faixa", "fuso", "hemisferio", "saida", "dry-run",
]);

export const USO =
  "Uso: npm run topografia:landxml -- --tracado <tracado.xml> --superficie <superficie.xml> [--superficie <outra.xml> …]\n" +
  "       --projeto <uuid da concessão> --eixo <uuid do eixo> --admin <uuid do administrador do cliente>\n" +
  '       --justificativa "<texto, 5 a 500 caracteres>" --referencia "<nome e hash do arquivo>"\n' +
  "       [--datum <texto>] [--data-levantamento AAAA-MM-DD] [--passo 20] [--limite 30] [--faixa 60]\n" +
  "       [--fuso <n>] [--hemisferio S|N] [--saida <pasta>] [--dry-run]\n" +
  `A conexão vem só da variável ${VARIAVEL_BANCO} (conexão do dono do banco). Sem --dry-run, grava e SUBSTITUI a topografia do eixo.`;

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
    if (valores.length === 0 || (nome !== "superficie" && valores.length > 1)) {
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

  exige("tracado", "arquivo LandXML do traçado");
  if (!v.get("superficie")?.length) erros.push("Falta --superficie (arquivo LandXML da superfície; pode repetir).");
  exige("projeto", "uuid da concessão");
  exige("eixo", "uuid do eixo");
  exige("admin", "uuid do administrador do cliente que assina a carga");
  if (!dryRun) {
    exige("justificativa", "motivo da carga, 5 a 500 caracteres");
    exige("referencia", "nome e hash do arquivo de origem, até 200 caracteres");
  }

  for (const [n, rotulo] of [["projeto", "concessão"], ["eixo", "eixo"], ["admin", "administrador"]] as const) {
    const x = um(n);
    if (x !== undefined && !UUID.test(x)) erros.push(`--${n}: "${x}" não é um uuid válido (${rotulo}).`);
  }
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
      tracado: um("tracado")!,
      superficies: v.get("superficie")!,
      projetoId: um("projeto")!,
      eixoId: um("eixo")!,
      adminId: um("admin")!,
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

export async function executar(argv: string[], deps: Dependencias): Promise<number> {
  const lido = lerArgumentos(argv);
  if (!lido.ok) {
    deps.erro("Argumentos inválidos:");
    for (const e of lido.erros) deps.erro(`  - ${e}`);
    deps.erro(USO);
    return 2;
  }
  const args = lido.args;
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
  const triangulos: number[] = [];
  const total: Omit<SuperficieLida, "triangulos"> = {
    superficies: 0, pontosLidos: 0, pontosGuardados: 0, pontosInvalidos: 0,
    facesLidas: 0, facesGuardadas: 0, facesInvisiveis: 0, facesSemPonto: 0, facesInvalidas: 0,
  };
  for (const caminho of args.superficies) {
    let s: SuperficieLida;
    try {
      s = await lerSuperficieEmFluxo(deps.abrirFluxo(caminho), dentro);
    } catch (e) {
      deps.erro(`Não foi possível ler a superfície ${caminho}: ${msg(e)}`);
      return 1;
    }
    for (let i = 0; i < s.triangulos.length; i++) triangulos.push(s.triangulos[i]);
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
  const indice = construirIndice(triangulos);
  if (indice.degenerados > 0) deps.saida(`Aviso: ${indice.degenerados} triângulo(s) degenerado(s) ignorado(s).`);

  // 3. Pontos pelo eixo
  const gerado = pontosDeCotaPorSuperficie(dados, (n, e) => cotaNoPonto(indice, n, e), { passoM: args.passoM });
  for (const a of gerado.avisos) deps.saida(`Aviso: ${a}`);
  for (const r of gerado.resumo) {
    deps.saida(`  ${r.alinhamento}: ${r.gerados} ponto(s) com cota` + (r.pulados ? `, ${r.pulados} sem cota na superfície (pulados)` : ""));
  }
  const pontos: PontoCota[] = gerado.pontos;
  if (pontos.length === 0) {
    deps.erro("Nenhum ponto do eixo ficou sobre a superfície; nada a conferir. Veja se traçado e superfície estão no mesmo sistema de coordenadas e se --faixa cobre as arestas.");
    return 1;
  }
  if (pontos.length > LIMITE_PONTOS_LOTE) {
    deps.erro(
      `O lote tem ${pontos.length} pontos e o banco aceita no máximo ${LIMITE_PONTOS_LOTE} por carga. ` +
        "A carga substitui a topografia do eixo inteira, então o lote não pode ser fatiado: aumente --passo.",
    );
    return 1;
  }
  const corpo = corpoPontos(pontos);
  deps.saida(`Lote: ${pontos.length} pontos (${(JSON.stringify(corpo).length / 1024).toFixed(0)} KB de JSON), um lote só para o eixo.`);

  // 4. Banco: conferir, relatório, gravar
  deps.saida(`Banco: ${alvo} (agindo como o administrador ${args.adminId}).`);
  let conexao: Awaited<ReturnType<Dependencias["abrirBanco"]>>;
  try {
    conexao = await deps.abrirBanco(url, args.adminId);
  } catch (e) {
    deps.erro(explicarErroBanco(e, args.adminId));
    return 1;
  }
  try {
    const base: ParametrosConferir = {
      projetoId: args.projetoId, eixoId: args.eixoId, pontos: corpo, fuso, hemisferio, limiteM: args.limiteM,
    };
    const conferencia = await conexao.banco.conferir(base);
    const porIndice = new Map(conferencia.map((c) => [c.indice, c]));
    const linhas: LinhaComparacao[] = pontos.map((p, i) => {
      const c = porIndice.get(i + 1);
      return { alinhamento: p.alinhamento, estaca: p.estaca, distanciaM: c?.distanciaM ?? null, aceito: c?.aceito ?? false };
    });
    const resumo = resumirComparacao(linhas, args.limiteM);
    const caminhoCsv = juntar(args.saida, "topografia-conferencia.csv");
    await deps.gravarArquivo(caminhoCsv, paraCsv(linhas));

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
    for (const c of conferencia) if (!c.aceito) motivos.set(c.motivo ?? "sem motivo", (motivos.get(c.motivo ?? "sem motivo") ?? 0) + 1);
    for (const [m, q] of motivos) deps.saida(`  recusados por "${m}": ${q}`);
    deps.saida(`Relatório: ${caminhoCsv}`);

    if (args.dryRun) {
      deps.saida("Simulação (--dry-run): nada foi gravado.");
      return 0;
    }
    const r = await conexao.banco.gravar({
      ...base,
      justificativa: args.justificativa!,
      fonteRef: args.referencia!,
      datumVertical: args.datumVertical,
      dtLevantamento: args.dtLevantamento,
    });
    deps.saida("Carga gravada:");
    deps.saida(`  pontos recebidos ${r.total}, aceitos ${r.aceitos}, gravados (linhas) ${r.gravados}, recusados ${r.recusados}`);
    deps.saida(`  linhas com média de cotas: ${r.mediados} (${r.pontos_em_media} pontos); linhas antigas substituídas: ${r.substituidos}`);
    for (const x of r.recusados_lista.slice(0, 20)) deps.saida(`  recusado: ponto ${x.indice} (${x.motivo})`);
    if (r.recusados_lista.length > 20 || r.recusados_lista_cortada) deps.saida("  … lista de recusados cortada; veja o CSV.");
    return 0;
  } catch (e) {
    deps.erro(explicarErroBanco(e, args.adminId));
    return 1;
  } finally {
    await conexao.fechar().catch(() => {});
  }
}
