import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, it, expect, vi } from "vitest";
import { agruparEmBlocos, montarBloco, type Ponto } from "@/lib/domain/superficie/bloco";
import {
  executar,
  MAX_PONTOS_PADRAO,
  type Armazenamento,
  type BancoSuperficie,
  type Dependencias,
  type ItemBloco,
  type ParametrosRegistrar,
  type RetornoConcluir,
  type RetornoLote,
  type RetornoRegistrar,
} from "../superficie-comando";

// Tudo fictício. Origem: N 8 000 000 m, E 300 000 m. Superfície no fuso 24 sul (SIRGAS 2000, srid 31984).
const N0 = 8_000_000;
const E0 = 300_000;
const TENANT = "11111111-1111-4111-8111-111111111111";
const SUPERFICIE = "22222222-2222-4222-8222-222222222222";
const ADMIN = "33333333-3333-4333-8333-333333333333";
const OUTRO_ADMIN = "44444444-4444-4444-8444-444444444444";
const ARGS = ["--arquivo", "/tmp/levantamento-ficticio.xml", "--superficie", SUPERFICIE, "--admin", ADMIN, "--datum", "Imbituba", "--fuso", "24", "--hemisferio", "S", "--dt-levantamento", "2026-03-10"];

/** Grade de nBn x nBe blocos de 100 m, `porBloco` pontos em cada um. */
function pontosDaGrade(nBn: number, nBe: number, porBloco = 1): Ponto[] {
  const r: Ponto[] = [];
  for (let i = 0; i < nBn; i++)
    for (let j = 0; j < nBe; j++)
      for (let k = 0; k < porBloco; k++) r.push({ norte: N0 + 100 * i + 10 + k * 0.001, leste: E0 + 100 * j + 10, cota: 100 + k });
  return r;
}
const xmlDe = (ps: Ponto[]) =>
  `<?xml version="1.0"?><LandXML version="1.2"><Surfaces><Surface name="A"><Definition surfType="TIN"><Pnts>` +
  ps.map((p, i) => `<P id="${i + 1}">${p.norte.toFixed(5)} ${p.leste.toFixed(5)} ${p.cota}</P>`).join("") +
  `</Pnts><Faces></Faces></Definition></Surface></Surfaces></LandXML>`;

const erroSql = (code: string, message: string) => Object.assign(new Error(message), { code });

interface Arq {
  id: string;
  fase: string;
  lotesOk: number;
  esperados: number;
  abertoPor: string;
  blocos: Map<string, string>;
  pontos: number;
  /** Ladrilhos de relevo já gravados no arquivo (nenhum, nesta fatia). */
  ladrilhos?: number;
  /** Resumo e tamanho do gzip que o banco guardou ao registrar. */
  shaGz?: string;
  tamGz?: number;
  /** Data do levantamento gravada ao registrar. */
  dtLev?: string;
  /** `objeto_conferido_em` preenchido (migration 0221): o aviso do comando de que o original foi conferido no armazenamento. */
  conferido?: boolean;
}
interface Mundo {
  arq: Arq | null;
  chamadas: string[];
  totalBytes: number;
  antes: Map<string, Error[]>;
  depois: Map<string, Error[]>;
  registros: ParametrosRegistrar[];
  lotesEnviados: ItemBloco[][];
  objetos: Map<string, Buffer>;
  tamanhoNoHead: number | null;
  /** Armazenamento que não devolve o cabeçalho de resumo no HEAD. */
  semResumo: boolean;
  /** O PUT grava um byte diferente do enviado (mesmo tamanho). */
  corromperNoPut: boolean;
  puts: { chave: string; sha: string }[];
  /** O que `arquivoGuardado` devolve no lugar do que o registro guardou. */
  guardado: { sha256Comprimido: string | null; tamanhoComprimido: number | null } | null;
  medirFalha: boolean;
  resumosConcluir: Record<string, unknown>[];
  /** Tamanho e resumo (hex) que o comando mandou confirmar. */
  confirmacoes: { tamanho: number; sha256: string }[];
  datum: string;
  srid: number;
  /** Tipo da superfície que `contexto` devolve (`superficie.tipo`). */
  tipo: string;
}
const novoMundo = (): Mundo => ({
  arq: null,
  chamadas: [],
  totalBytes: 5 * 1024 * 1024,
  antes: new Map(),
  depois: new Map(),
  registros: [],
  lotesEnviados: [],
  objetos: new Map(),
  tamanhoNoHead: null,
  semResumo: false,
  corromperNoPut: false,
  puts: [],
  guardado: null,
  medirFalha: false,
  resumosConcluir: [],
  confirmacoes: [],
  datum: "Imbituba",
  srid: 31984,
  tipo: "primitivo",
});

/** Banco falso que repete as regras de `superficie_*` da migration (ordem do lote, reenvio, quem abriu o arquivo). */
function bancoFalso(w: Mundo, admin: string): BancoSuperficie {
  const falha = (m: Map<string, Error[]>, k: string) => {
    const fila = m.get(k);
    if (fila && fila.length > 0) throw fila.shift();
  };
  return {
    async contexto() {
      w.chamadas.push("contexto");
      return { tenantId: TENANT, srid: w.srid, datumVertical: w.datum, tipo: w.tipo };
    },
    async registrar(p): Promise<RetornoRegistrar> {
      w.chamadas.push("registrar");
      falha(w.antes, "registrar");
      w.registros.push(p);
      if (w.arq) return { arquivoId: w.arq.id, situacao: w.arq.fase === "completo" ? "ja_completo" : "retomada", fase: w.arq.fase, lotesBlocosOk: w.arq.lotesOk };
      w.arq = { id: "55555555-5555-4555-8555-555555555555", fase: "blocos", lotesOk: 0, esperados: p.pontosEsperados, abertoPor: admin, blocos: new Map(), pontos: 0, shaGz: p.sha256Comprimido, tamGz: p.tamanhoComprimido, dtLev: p.dtLevantamento };
      return { arquivoId: w.arq.id, situacao: "novo", fase: "blocos", lotesBlocosOk: 0 };
    },
    async arquivoGuardado() {
      w.chamadas.push("guardado");
      const a = w.arq!;
      if (w.guardado) return { ...w.guardado, ladrilhosGravados: a.ladrilhos ?? 0 };
      return { sha256Comprimido: a.shaGz ?? null, tamanhoComprimido: a.tamGz ?? null, dtLevantamento: a.dtLev ?? null, ladrilhosGravados: a.ladrilhos ?? 0 };
    },
    async gravarLote(_id, lote, itens): Promise<RetornoLote> {
      w.chamadas.push(`lote:${lote}`);
      falha(w.antes, `lote:${lote}`);
      const a = w.arq!;
      if (admin !== a.abertoPor) throw erroSql("42501", "Superfície fora do seu cliente ou da sua concessão.");
      let r: RetornoLote;
      if (lote < a.lotesOk) r = { reenvio: true, lotesBlocosOk: a.lotesOk };
      else if (lote > a.lotesOk) throw erroSql("23514", `Lote fora de ordem: esperado ${a.lotesOk}, recebido ${lote}.`);
      else {
        w.lotesEnviados.push(itens);
        for (const it of itens) {
          const chave = `${it.bn}/${it.be}/${it.parte}`;
          if (!a.blocos.has(chave)) {
            a.blocos.set(chave, it.sha256);
            a.pontos += (Buffer.from(it.dados, "base64").readUInt32BE(8));
          }
        }
        a.lotesOk++;
        r = { reenvio: false, lotesBlocosOk: a.lotesOk };
      }
      falha(w.depois, `lote:${lote}`);
      return r;
    },
    async confirmarObjeto(_id, tamanho, sha256) {
      w.chamadas.push("confirmar");
      w.confirmacoes.push({ tamanho, sha256 });
      falha(w.antes, "confirmar");
      const a = w.arq!;
      // Mesmas regras de `superficie_arquivo_objeto_confirmar` (migration 0221): só quem abriu o arquivo; tamanho e resumo iguais ao registro; arquivo completo não muda.
      if (admin !== a.abertoPor) throw erroSql("42501", "Superfície fora do seu cliente ou da sua concessão.");
      if (tamanho !== a.tamGz || sha256 !== a.shaGz) throw erroSql("23514", "O original no armazenamento não confere com o registro do arquivo.");
      if (a.fase !== "completo") a.conferido = true;
    },
    async concluir(_id, resumo): Promise<RetornoConcluir> {
      w.chamadas.push("concluir");
      w.resumosConcluir.push(resumo);
      falha(w.antes, "concluir");
      const a = w.arq!;
      // Mesmas regras de `superficie_arquivo_concluir` (migrations 0215 e 0221: o original conferido, nas duas etapas).
      if (a.fase === "blocos") {
        if (a.pontos !== a.esperados) throw erroSql("23514", "Faltam pontos.");
        if (!a.conferido) throw erroSql("23514", "O original do arquivo ainda não foi conferido no armazenamento.");
        a.fase = "ladrilhos";
      } else if (a.fase === "ladrilhos") {
        const esp = resumo.ladrilhos_esperados;
        if (typeof esp !== "number") throw erroSql("22023", "Informe ladrilhos_esperados (inteiro) no resumo.");
        if (esp !== (a.ladrilhos ?? 0)) throw erroSql("23514", `Ladrilhos gravados (${a.ladrilhos ?? 0}) diferentes dos esperados (${esp}).`);
        if (!a.conferido) throw erroSql("23514", "O original do arquivo ainda não foi conferido no armazenamento.");
        a.fase = "completo";
      } else throw erroSql("23514", "O arquivo já está completo.");
      return { fase: a.fase, blocosGravados: a.blocos.size, pontosGravados: a.pontos, bytesBlocos: 0 };
    },
    async medirTamanho() {
      w.chamadas.push("medir");
      if (w.medirFalha) throw new Error("conexão do dono caiu");
      return { totalBytes: w.totalBytes, ladrilhos: 0, bytesLadrilhos: 0 };
    },
    async fechar() {},
  };
}

function armazenamentoFalso(w: Mundo): Armazenamento {
  return {
    async cabecalho(chave) {
      w.chamadas.push("head");
      const fila = w.antes.get("head");
      if (fila && fila.length > 0) throw fila.shift();
      const o = w.objetos.get(chave);
      if (!o) return null;
      return { tamanho: w.tamanhoNoHead ?? o.length, sha256Base64: w.semResumo ? null : createHash("sha256").update(o).digest("base64") };
    },
    async enviar(chave, caminho, sha256Base64) {
      w.chamadas.push("put");
      const fila = w.antes.get("put");
      if (fila && fila.length > 0) throw fila.shift();
      w.puts.push({ chave, sha: sha256Base64 });
      if (w.objetos.has(chave)) return; // como o If-None-Match: * do armazenamento real, que não sobrescreve
      const b = Buffer.from(readFileSync(caminho));
      if (w.corromperNoPut) b[b.length - 1] ^= 1;
      w.objetos.set(chave, b);
    },
  };
}

function montar(xml: string, w: Mundo = novoMundo(), extra: Partial<Dependencias> = {}) {
  const saidas: string[] = [];
  const erros: string[] = [];
  const esperas: number[] = [];
  const abrirBanco = vi.fn(async (_url: string, admin: string) => bancoFalso(w, admin));
  const deps: Dependencias = {
    abrirFluxo: () =>
      (async function* () {
        for (let i = 0; i < xml.length; i += 4096) yield xml.slice(i, i + 4096);
      })(),
    urlBanco: "postgresql://fictício",
    abrirBanco,
    abrirArmazenamento: () => armazenamentoFalso(w),
    esperar: async (ms) => {
      esperas.push(ms);
    },
    saida: (m) => saidas.push(m),
    erro: (m) => erros.push(m),
    ...extra,
  };
  return { w, deps, abrirBanco, esperas, saida: () => saidas.join("\n"), erro: () => erros.join("\n") };
}

/** Itens que o codec da fatia 2 gera para os mesmos pontos: o que o banco deve receber. */
const esperados = (ps: Ponto[]) =>
  agruparEmBlocos(ps).map((b) => {
    const dados = montarBloco(b.pontos);
    return { bn: b.bn, be: b.be, parte: b.parte, sha256: createHash("sha256").update(dados).digest("hex") };
  });
const recebidos = (w: Mundo) => w.lotesEnviados.flat().map(({ bn, be, parte, sha256 }) => ({ bn, be, parte, sha256 }));

describe("carga: caminho feliz", () => {
  const ps = pontosDaGrade(15, 15); // 225 blocos de 1 ponto: 4 lotes (64, 64, 64, 33)
  const xml = xmlDe(ps);

  it("registra, envia o .gz na chave do banco, confere o tamanho, grava os lotes numerados e conclui", async () => {
    const m = montar(xml);
    const codigo = await executar(ARGS, m.deps);
    expect(codigo).toBe(0);
    const r = m.w.registros[0];
    const sha = createHash("sha256").update(xml).digest("hex");
    const chave = `superficies/${TENANT}/${SUPERFICIE}/${sha}.xml.gz`;
    expect(r.chaveS3).toBe(chave);
    expect(r.sha256Original).toBe(sha);
    expect(r.tamanhoOriginal).toBe(Buffer.byteLength(xml));
    expect(r.pontosEsperados).toBe(225);
    expect(r.nome).toBe("levantamento-ficticio.xml");
    expect(r.fuso).toBe(24);
    expect(r.hemisferio).toBe("S");
    expect(r.datumVertical).toBe("Imbituba");
    // O objeto guardado é o gzip do original, com o hash e o tamanho que foram ao banco.
    const gz = m.w.objetos.get(chave)!;
    expect(gunzipSync(gz).toString("utf8")).toBe(xml);
    expect(createHash("sha256").update(gz).digest("hex")).toBe(r.sha256Comprimido);
    expect(gz.length).toBe(r.tamanhoComprimido);
    // Lotes 0, 1, 2, 3 em ordem, depois concluir e a medida.
    expect(m.w.chamadas.filter((c) => c.startsWith("lote:"))).toEqual(["lote:0", "lote:1", "lote:2", "lote:3"]);
    expect(m.w.lotesEnviados.map((l) => l.length)).toEqual([64, 64, 64, 33]);
    expect(recebidos(m.w)).toEqual(esperados(ps));
    expect(m.w.chamadas.slice(-2)).toEqual(["concluir", "medir"]);
    // Linha de medida e aviso do relevo.
    const s = m.saida();
    expect(s).toContain("arquivo levantamento-ficticio.xml: 225 pontos, 225 blocos");
    expect(s).toContain("% do teto de 2 GiB");
    expect(s).toContain("relevo de 1 m");
    expect(s).toContain("fase ladrilhos");
  });

  it("segunda execução: o banco devolve retomada na fase ladrilhos, nada é enviado e sai com 0", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    const antes = JSON.stringify([...w.arq!.blocos]);
    w.chamadas.length = 0;
    w.lotesEnviados.length = 0;
    const m2 = montar(xml, w);
    expect(await executar(ARGS, m2.deps)).toBe(0);
    expect(w.chamadas.some((c) => c.startsWith("lote:") || c === "concluir" || c === "put")).toBe(false);
    expect(JSON.stringify([...w.arq!.blocos])).toBe(antes);
    expect(m2.saida()).toContain("blocos já concluídos");
  });
});

// Pesado (900 mil pontos): só roda com SUPERFICIE_TESTE_GRANDE=1, como os `.grande` desta pasta. 6 blocos de 150 000 pontos
// (1,8 MB cada, 10,8 MB no total) não cabem num lote de 8 MiB: o limite de bytes decide, não o de 64 itens.
describe.skipIf(process.env.SUPERFICIE_TESTE_GRANDE !== "1")("carga: arquivo grande", () => {
  it("lotes respeitam 64 itens, 8 MiB e o texto base64 máximo; a ordem e o total fecham", async () => {
    const POR_BLOCO = 150_000;
    async function* fluxo() {
      yield `<?xml version="1.0"?><LandXML version="1.2"><Surfaces><Surface name="A"><Definition surfType="TIN"><Pnts>`;
      let id = 1;
      for (let b = 0; b < 6; b++) {
        let buf = "";
        for (let k = 0; k < POR_BLOCO; k++) {
          // 150 000 pontos distintos dentro do bloco de 100 m (grade de 387 x 388 de 0,25 m), cota variando
          buf += `<P id="${id++}">${(N0 + 100 * b + (k % 387) * 0.25).toFixed(4)} ${(E0 + 1 + Math.floor(k / 387) * 0.25).toFixed(4)} ${(100 + (k % 50)).toString()}</P>`;
          if (buf.length > 1 << 20) {
            yield buf;
            buf = "";
          }
        }
        yield buf;
      }
      yield `</Pnts><Faces></Faces></Definition></Surface></Surfaces></LandXML>`;
    }
    const m = montar("", novoMundo(), { abrirFluxo: () => fluxo() });
    // Pico de memória do processo (maxRSS, em KB) acima do que ele já tinha antes da carga: leitura, blocos e envio juntos.
    const antes = process.resourceUsage().maxRSS;
    expect(await executar(ARGS, m.deps)).toBe(0);
    const pico = process.resourceUsage().maxRSS - antes;
    console.log(`MEMORIA pico acima da base: ${(pico / 1024).toFixed(0)} MB (maxRSS antes ${(antes / 1024).toFixed(0)} MB) para ${6 * POR_BLOCO} pontos`);
    const lotes = m.w.lotesEnviados;
    expect(lotes.length).toBeGreaterThan(1);
    for (const l of lotes) {
      expect(l.length).toBeLessThanOrEqual(64);
      expect(l.reduce((s, it) => s + Buffer.from(it.dados, "base64").length, 0)).toBeLessThanOrEqual(8 * 1024 * 1024);
      for (const it of l) expect(it.dados.length).toBeLessThanOrEqual(11_200_000);
    }
    expect(lotes.map((l) => l.length)).toEqual([4, 2]);
    expect(m.w.arq!.pontos).toBe(6 * POR_BLOCO);
    expect(m.w.arq!.blocos.size).toBe(6);
  }, 120_000);
});

describe("carga: retomada e reenvio", () => {
  const ps = pontosDaGrade(15, 15);
  const xml = xmlDe(ps);

  it("queda no lote 3 para com o SQLSTATE e o texto; rodar de novo continua no lote 3", async () => {
    const w = novoMundo();
    w.antes.set("lote:3", [erroSql("XX000", "falha interna fictícia")]);
    const m1 = montar(xml, w);
    expect(await executar(ARGS, m1.deps)).toBe(1);
    expect(m1.erro()).toContain("XX000");
    expect(m1.erro()).toContain("falha interna fictícia");
    expect(w.arq!.lotesOk).toBe(3);
    expect(m1.esperas).toEqual([]); // erro que não é de rede nem 40001/57014 não é repetido
    w.chamadas.length = 0;
    const m2 = montar(xml, w);
    expect(await executar(ARGS, m2.deps)).toBe(0);
    expect(w.chamadas.filter((c) => c.startsWith("lote:"))).toEqual(["lote:3"]); // 0, 1 e 2 já estavam no banco
    expect(w.arq!.blocos.size).toBe(225);
    expect(w.arq!.fase).toBe("ladrilhos");
    expect(recebidos(w)).toEqual(esperados(ps));
  });

  it("lote 2 gravado e resposta perdida: o reenvio do lote 2 não duplica nada", async () => {
    const w = novoMundo();
    w.depois.set("lote:2", [erroSql("CONNECTION_CLOSED", "conexão fechada")]);
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(0);
    expect(w.chamadas.filter((c) => c === "lote:2")).toHaveLength(2);
    expect(w.arq!.blocos.size).toBe(225);
    expect(w.arq!.pontos).toBe(225);
    expect(w.lotesEnviados).toHaveLength(4); // o segundo envio do lote 2 voltou como reenvio e não gravou
    expect(m.esperas).toHaveLength(1);
  });

  it("arquivo já completo: avisa, sai com 0 e não envia nada", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0); // carga de verdade: o objeto fica guardado
    w.arq!.fase = "completo";
    w.chamadas.length = 0;
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(0);
    expect(m.saida()).toContain("já carregado");
    // confere o objeto no armazenamento antes de sair com 0; não envia nada nem grava lote
    expect(w.chamadas).toEqual(["contexto", "registrar", "guardado", "head"]);
  });
});

describe("carga: tentativas", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));

  it("repete 40001, 57014 e erro de rede, com espera crescente, e depois grava", async () => {
    const w = novoMundo();
    w.antes.set("lote:0", [erroSql("40001", "serialização"), erroSql("57014", "tempo"), Object.assign(new Error("reset"), { code: "ECONNRESET" })]);
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(0);
    expect(m.esperas).toHaveLength(3);
    expect(m.esperas[1]).toBeGreaterThan(m.esperas[0]);
    expect(m.esperas[2]).toBeGreaterThan(m.esperas[1]);
  });

  it("depois de 3 repetições desiste e mostra o último erro", async () => {
    const w = novoMundo();
    w.antes.set("lote:0", [1, 2, 3, 4, 5].map(() => erroSql("40001", "serialização")));
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(1);
    expect(w.chamadas.filter((c) => c === "lote:0")).toHaveLength(4);
    expect(m.erro()).toContain("40001");
  });

  it.each([
    ["23505", "duplicado"],
    ["22P03", "malformado"],
    ["23514", "regra"],
    ["22023", "parâmetro"],
  ])("não repete SQLSTATE %s", async (code, texto) => {
    const w = novoMundo();
    w.antes.set("lote:0", [erroSql(code, texto)]);
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(1);
    expect(w.chamadas.filter((c) => c === "lote:0")).toHaveLength(1);
    expect(m.esperas).toEqual([]);
    expect(m.erro()).toContain(code);
    expect(m.erro()).toContain(texto);
  });
});

describe("carga: recusas do banco", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));

  it("teto de pontos (23514 no registro): mensagem clara, nada enviado", async () => {
    const w = novoMundo();
    w.antes.set("registrar", [erroSql("23514", "O arquivo tem 4 pontos e passa do limite de 3 pontos por arquivo.")]);
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(1);
    expect(m.erro()).toContain("passa do limite de 3 pontos por arquivo");
    expect(m.erro()).toContain("teto");
    expect(w.chamadas).not.toContain("put");
  });

  it("outro administrador na retomada (42501 no lote): diz para usar o mesmo --admin", async () => {
    const w = novoMundo();
    w.antes.set("lote:1", [erroSql("XX000", "queda")]);
    const grande = xmlDe(pontosDaGrade(10, 10)); // 100 blocos: 2 lotes
    expect(await executar(ARGS, montar(grande, w).deps)).toBe(1);
    const trocado = ARGS.map((a) => (a === ADMIN ? OUTRO_ADMIN : a));
    const m = montar(grande, w);
    expect(await executar(trocado, m.deps)).toBe(1);
    expect(m.erro()).toContain("42501");
    expect(m.erro()).toContain("mesmo --admin");
  });
});

describe("carga: armazenamento e teto de 2 GiB", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));

  it("HEAD com tamanho diferente do comprimido: sai com 5 e não grava lote", async () => {
    const w = novoMundo();
    w.tamanhoNoHead = 7;
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(5);
    expect(m.erro()).toContain("tamanho");
    expect(w.chamadas.some((c) => c.startsWith("lote:") || c === "concluir")).toBe(false);
  });

  it("objeto que já está no armazenamento com o tamanho certo não é enviado de novo", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    w.arq!.fase = "blocos";
    w.arq!.lotesOk = 0;
    w.arq!.blocos.clear();
    w.arq!.pontos = 0;
    w.chamadas.length = 0;
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    expect(w.chamadas).not.toContain("put");
  });

  it("total no banco acima de 2 GiB: o arquivo termina e o comando sai com 4", async () => {
    const w = novoMundo();
    w.totalBytes = 2147483648 + 1;
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(4);
    expect(m.erro()).toContain("Teto de 2 GiB passou. Confirme com o dono antes do próximo arquivo.");
    expect(w.arq!.fase).toBe("ladrilhos");
  });

  it("exatamente 2 GiB ainda passa", async () => {
    const w = novoMundo();
    w.totalBytes = 2147483648;
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
  });
});

describe("carga: data do levantamento", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));
  const semData = ARGS.slice(0, -2);

  it("vai ao banco como foi dada", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    expect(w.registros[0].dtLevantamento).toBe("2026-03-10");
  });

  it("falta, formato errado, data que não existe ou no futuro: sai com 2 antes de abrir banco ou armazenamento", async () => {
    for (const ruim of [null, "10/03/2026", "2026-3-10", "2026-02-30", "2999-01-01"]) {
      const m = montar(xml);
      const args = ruim === null ? semData : [...semData, "--dt-levantamento", ruim];
      expect(await executar(args, m.deps)).toBe(2);
      expect(m.erro()).toContain("--dt-levantamento");
      expect(m.abrirBanco).not.toHaveBeenCalled();
    }
  });

  it("no --dry-run é opcional; quando dada, aparece no relatório e é validada igual", async () => {
    const sem = montar(xml);
    expect(await executar([...semData, "--dry-run"], sem.deps)).toBe(0);
    expect(sem.saida()).toContain("data do levantamento: não informada");
    const com = montar(xml);
    expect(await executar([...ARGS, "--dry-run"], com.deps)).toBe(0);
    expect(com.saida()).toContain("data do levantamento: 2026-03-10");
    const ruim = montar(xml);
    expect(await executar([...semData, "--dt-levantamento", "2999-01-01", "--dry-run"], ruim.deps)).toBe(2);
  });
});

describe("carga: aviso antes do teto de 2 GiB", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));

  it("total atual mais os bytes de bloco do arquivo acima de 2 GiB: avisa, não para e carrega", async () => {
    const w = novoMundo();
    w.totalBytes = 2147483648 - 100; // 4 blocos de 476 bytes passam do teto
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(0);
    const s = m.saida();
    expect(s).toContain("Alerta");
    expect(s).toContain("2 GiB");
    expect(w.arq!.fase).toBe("ladrilhos");
    // o aviso sai antes do envio ao armazenamento
    expect(w.chamadas.indexOf("medir")).toBeLessThan(w.chamadas.indexOf("put"));
  });

  it("com folga não avisa; arquivo já completo nem mede", async () => {
    const w = novoMundo();
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(0);
    expect(m.saida()).not.toContain("Alerta");
    const w2 = novoMundo();
    w2.arq = { id: "55555555-5555-4555-8555-555555555555", fase: "completo", lotesOk: 1, esperados: 4, abertoPor: ADMIN, blocos: new Map(), pontos: 4 };
    await executar(ARGS, montar(xml, w2).deps);
    expect(w2.chamadas).not.toContain("medir");
  });
});

describe("carga: recusas antes de gravar", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));

  it("fuso de origem diferente do da superfície: recusa com saída 2, sem registrar", async () => {
    const w = novoMundo();
    const outro = ARGS.map((a) => (a === "24" ? "23" : a));
    const m = montar(xml, w);
    expect(await executar(outro, m.deps)).toBe(2);
    expect(m.erro()).toContain("conversão");
    expect(w.chamadas).not.toContain("registrar");
    expect(w.chamadas).not.toContain("put");
  });

  it("--fuso-destino diferente da origem: recusa com 2 sem abrir o banco", async () => {
    const m = montar(xml);
    expect(await executar([...ARGS, "--fuso-destino", "23"], m.deps)).toBe(2);
    expect(m.erro()).toContain("conversão");
    expect(m.abrirBanco).not.toHaveBeenCalled();
  });

  it("faltando --superficie, --admin, --datum ou a origem: sai com 2 e lembra o --dry-run", async () => {
    const m = montar(xml);
    expect(await executar(["--arquivo", "a.xml"], m.deps)).toBe(2);
    expect(m.erro()).toContain("--superficie");
    expect(m.erro()).toContain("--admin");
    expect(m.erro()).toContain("--datum");
    expect(m.erro()).toContain("--dry-run");
    expect(m.abrirBanco).not.toHaveBeenCalled();
  });

  it("--superficie e --admin precisam ser uuid", async () => {
    const m = montar(xml);
    const ruim = ARGS.map((a) => (a === ADMIN ? "nao-e-uuid" : a));
    expect(await executar(ruim, m.deps)).toBe(2);
    expect(m.erro()).toContain("uuid");
  });

  it("sem a variável de conexão: sai com 2", async () => {
    const m = montar(xml, novoMundo(), { urlBanco: undefined });
    expect(await executar(ARGS, m.deps)).toBe(2);
    expect(m.erro()).toContain("TOPOGRAFIA_DATABASE_URL");
  });

  it("ponto inválido: sai com 3 antes de abrir o banco", async () => {
    const m = montar(xml.replace("</Pnts>", `<P id="99">abc def 1</P></Pnts>`));
    expect(await executar(ARGS, m.deps)).toBe(3);
    expect(m.abrirBanco).not.toHaveBeenCalled();
  });

  it("arquivo ilegível: sai com 1", async () => {
    const m = montar(xml, novoMundo(), {
      abrirFluxo: () => {
        throw new Error("sem arquivo");
      },
    });
    expect(await executar(ARGS, m.deps)).toBe(1);
    expect(m.erro()).toContain("sem arquivo");
  });

  it("arquivo sem nenhum ponto: sai com 1", async () => {
    const m = montar(xmlDe([]));
    expect(await executar(ARGS, m.deps)).toBe(1);
    expect(m.erro()).toContain("nenhum ponto");
  });

  it("o gzip temporário some no fim", async () => {
    const m = montar(xml);
    let caminho = "";
    const ant = m.deps.abrirArmazenamento!;
    m.deps.abrirArmazenamento = () => {
      const a = ant();
      return {
        cabecalho: a.cabecalho,
        enviar: async (c, p, sha) => {
          caminho = p;
          expect(statSync(p).size).toBeGreaterThan(0);
          await a.enviar(c, p, sha);
        },
      };
    };
    await executar(ARGS, m.deps);
    expect(caminho).not.toBe("");
    expect(() => statSync(caminho)).toThrow();
  });
});

const httpErro = (status: number) => Object.assign(new Error(`falhou (${status})`), { code: `HTTP_${status}` });
const sha64 = (b: Buffer) => createHash("sha256").update(b).digest("base64");
const chaveDoMundo = (w: Mundo) => [...w.objetos.keys()][0];
/** Volta o arquivo do banco para o começo da fase de blocos, como se o comando tivesse caído antes dos lotes. */
function recomecar(w: Mundo) {
  w.arq!.fase = "blocos";
  w.arq!.lotesOk = 0;
  w.arq!.blocos.clear();
  w.arq!.pontos = 0;
  w.chamadas.length = 0;
  w.puts.length = 0;
}

describe("carga: integridade do original no armazenamento", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));

  it("o PUT leva o resumo sha256 (base64) do gzip, o mesmo que o banco recebeu", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    expect(w.puts).toHaveLength(1);
    expect(w.puts[0].sha).toBe(Buffer.from(w.registros[0].sha256Comprimido, "hex").toString("base64"));
    expect(w.puts[0].sha).toBe(sha64(w.objetos.get(w.puts[0].chave)!));
  });

  it("objeto já existente com o mesmo tamanho e outro conteúdo (adulterado): saída 1, sem sobrescrever e sem gravar lote", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    const chave = chaveDoMundo(w);
    const adulterado = Buffer.from(w.objetos.get(chave)!);
    adulterado[adulterado.length - 1] ^= 1;
    w.objetos.set(chave, adulterado);
    recomecar(w);
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(1);
    expect(m.erro()).toContain("resumo");
    expect(w.chamadas).not.toContain("put");
    expect(w.chamadas.some((c) => c.startsWith("lote:"))).toBe(false);
    expect(w.objetos.get(chave)).toEqual(adulterado);
  });

  it("objeto já existente com tamanho diferente: saída 1 sem sobrescrever (antes sobrescrevia)", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    const chave = chaveDoMundo(w);
    w.objetos.set(chave, Buffer.from("outro conteúdo, de outro tamanho"));
    recomecar(w);
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(1);
    expect(m.erro()).toContain("tamanho");
    expect(w.chamadas).not.toContain("put");
  });

  it("objeto já existente sem resumo no HEAD: saída 1, mensagem clara, sem sobrescrever", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    recomecar(w);
    w.semResumo = true;
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(1);
    expect(m.erro()).toContain("x-amz-checksum-sha256");
    expect(w.chamadas).not.toContain("put");
  });

  it("depois do PUT confere tamanho E resumo: mesmo tamanho com conteúdo trocado sai com 5 e não grava lote", async () => {
    const w = novoMundo();
    w.corromperNoPut = true;
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(5);
    expect(m.erro()).toContain("resumo");
    expect(w.chamadas.some((c) => c.startsWith("lote:") || c === "concluir")).toBe(false);
  });

  it("depois do PUT sem resumo no HEAD: saída 5", async () => {
    const w = novoMundo();
    w.semResumo = true;
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(5);
    expect(m.erro()).toContain("x-amz-checksum-sha256");
  });
});

describe("carga: retomada com gzip diferente do guardado", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));
  const antigo = Buffer.from("gzip gerado por outra versão do zlib");

  it("o objeto guardado confere com o banco: usa esse objeto, não envia nada e continua", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    const chave = chaveDoMundo(w);
    w.objetos.set(chave, antigo);
    w.arq!.shaGz = createHash("sha256").update(antigo).digest("hex");
    w.arq!.tamGz = antigo.length;
    recomecar(w);
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(0);
    expect(w.chamadas).not.toContain("put");
    expect(w.objetos.get(chave)).toEqual(antigo);
    expect(w.arq!.fase).toBe("ladrilhos");
    expect(m.saida()).toContain("difere");
  });

  it("o objeto não confere com o que o banco guarda: saída 1, sem sobrescrever", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    const chave = chaveDoMundo(w);
    w.objetos.set(chave, antigo); // o banco continua com o resumo do gzip de agora
    w.arq!.shaGz = "aa".repeat(32);
    w.arq!.tamGz = 123;
    recomecar(w);
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(1);
    expect(w.chamadas).not.toContain("put");
    expect(w.objetos.get(chave)).toEqual(antigo);
  });

  it("o objeto sumiu e o gzip de agora difere do guardado: saída 1, não grava um objeto que o banco não reconhece", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    w.objetos.delete(chaveDoMundo(w));
    w.arq!.shaGz = "aa".repeat(32);
    w.arq!.tamGz = 123;
    recomecar(w);
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(1);
    expect(w.chamadas).not.toContain("put");
    expect(m.erro()).toContain("difere");
  });
});

describe("carga: arquivo já completo confere o objeto", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));

  async function completo() {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    w.arq!.fase = "completo";
    w.chamadas.length = 0;
    return w;
  }

  it("objeto ausente: saída 1", async () => {
    const w = await completo();
    w.objetos.clear();
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(1);
    expect(m.erro()).toContain("não existe");
  });

  it("objeto adulterado: saída 1", async () => {
    const w = await completo();
    const chave = chaveDoMundo(w);
    const b = Buffer.from(w.objetos.get(chave)!);
    b[0] ^= 1;
    w.objetos.set(chave, b);
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(1);
  });

  it("objeto certo: saída 0 e a última linha é o estado completo", async () => {
    const w = await completo();
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(0);
    expect(m.saida().split("\n").pop()).toBe("ESTADO: completo.");
  });
});

describe("carga: última linha de estado", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));
  const BLOCOS = "ESTADO: blocos gravados; arquivo ainda não visível (falta o relevo).";

  it("blocos gravados e arquivo ainda não visível (código 0 e também depois do código 4)", async () => {
    const m = montar(xml);
    expect(await executar(ARGS, m.deps)).toBe(0);
    expect(m.saida().split("\n").pop()).toBe(BLOCOS);
    const w = novoMundo();
    w.totalBytes = 2147483648 + 1;
    const m4 = montar(xml, w);
    expect(await executar(ARGS, m4.deps)).toBe(4);
    expect(m4.saida().split("\n").pop()).toBe(BLOCOS);
  });

  it("segunda execução (fase ladrilhos): mesma frase; falha: nenhuma linha de estado", async () => {
    const w = novoMundo();
    await executar(ARGS, montar(xml, w).deps);
    const m2 = montar(xml, w);
    expect(await executar(ARGS, m2.deps)).toBe(0);
    expect(m2.saida().split("\n").pop()).toBe(BLOCOS);
    const w3 = novoMundo();
    w3.antes.set("lote:0", [erroSql("XX000", "queda")]);
    const m3 = montar(xml, w3);
    expect(await executar(ARGS, m3.deps)).toBe(1);
    expect(m3.saida()).not.toContain("ESTADO:");
  });
});

describe("carga: teto de pontos na leitura", () => {
  const xml = xmlDe(pontosDaGrade(2, 5)); // 10 pontos

  it("a constante local é a do banco: 5 milhões de pontos por arquivo", () => {
    expect(MAX_PONTOS_PADRAO).toBe(5_000_000);
  });

  it("--max-pontos abaixo do arquivo: saída 1 na leitura, antes de montar blocos ou abrir o banco", async () => {
    const m = montar(xml);
    expect(await executar([...ARGS, "--max-pontos", "5"], m.deps)).toBe(1);
    expect(m.erro()).toContain("mais de 5 pontos");
    expect(m.erro()).toContain("--max-pontos");
    expect(m.abrirBanco).not.toHaveBeenCalled();
  });

  it("--max-pontos sobe a constante: o mesmo arquivo carrega", async () => {
    const m = montar(xml);
    expect(await executar([...ARGS, "--max-pontos", "10"], m.deps)).toBe(0);
  });

  it("--max-pontos tem de ser inteiro positivo", async () => {
    for (const ruim of ["abc", "0", "-3", "1.5"]) {
      const m = montar(xml);
      expect(await executar([...ARGS, "--max-pontos", ruim], m.deps)).toBe(2);
      expect(m.erro()).toContain("--max-pontos");
    }
  });
});

describe("carga: uuid em minúsculas", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));

  it("--superficie e --admin em maiúsculas são normalizados depois de validar", async () => {
    const w = novoMundo();
    const maiusculas = ARGS.map((a) => (a === SUPERFICIE || a === ADMIN ? a.toUpperCase() : a));
    const m = montar(xml, w);
    expect(await executar(maiusculas, m.deps)).toBe(0);
    expect(w.registros[0].superficieId).toBe(SUPERFICIE);
    expect(w.registros[0].chaveS3).toContain(`/${SUPERFICIE}/`);
    expect(m.abrirBanco).toHaveBeenCalledWith("postgresql://fictício", ADMIN);
  });
});

describe("carga: texto do usuário no terminal", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));
  const CONTROLE = /[\u0000-\u0008\u000b-\u001f\u007f]/;

  it("nome do arquivo com ESC e outros caracteres de controle não chega ao terminal (carga, dry-run e erro)", async () => {
    const sujo = "/tmp/a\u001b[31mred\u0007\u0000.xml";
    const trocar = (args: string[]) => args.map((a) => (a === "/tmp/levantamento-ficticio.xml" ? sujo : a));
    const carga = montar(xml);
    await executar(trocar(ARGS), carga.deps);
    const seco = montar(xml);
    await executar([...trocar(ARGS), "--dry-run"], seco.deps);
    const ilegivel = montar(xml, novoMundo(), {
      abrirFluxo: () => {
        throw new Error("sem acesso");
      },
    });
    await executar(trocar(ARGS), ilegivel.deps);
    for (const t of [carga.saida(), carga.erro(), seco.saida(), ilegivel.erro()]) expect(t).not.toMatch(CONTROLE);
    expect(seco.saida()).toContain("a[31mred");
  });

  it("opção desconhecida e valor ruim com ESC não chegam ao terminal", async () => {
    const m = montar(xml);
    expect(await executar(["--arquivo", "a.xml", "--\u001b[2Jx", "solto\u001b[0m", "--fuso", "\u001b[1mzz", "--hemisferio", "S"], m.deps)).toBe(2);
    expect(m.erro()).toContain("Opção desconhecida");
    expect(m.erro()).not.toMatch(CONTROLE);
  });
});

describe("carga: sinal", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));
  const pastas = () => readdirSync(tmpdir()).filter((n) => n.startsWith("superficie-") && !n.startsWith("superficie-teste"));

  it.each([
    ["SIGINT", 130],
    ["SIGTERM", 143],
  ] as const)("%s: apaga a pasta temporária e sai com %i", async (sinal, codigo) => {
    const antes = new Set(pastas());
    let liberar!: () => void;
    const trava = new Promise<void>((r) => (liberar = r));
    const sair = vi.fn();
    const m = montar(xml, novoMundo(), {
      sair,
      abrirFluxo: () =>
        (async function* () {
          await trava;
          yield xml;
        })(),
    });
    const p = executar(ARGS, m.deps);
    await new Promise((r) => setTimeout(r, 100));
    const novas = pastas().filter((n) => !antes.has(n));
    expect(novas).toHaveLength(1);
    process.emit(sinal);
    expect(sair).toHaveBeenCalledWith(codigo);
    expect(existsSync(join(tmpdir(), novas[0]))).toBe(false);
    liberar();
    await p;
  });

  it("depois que o comando termina o sinal não é mais tratado por ele", async () => {
    const antes = process.listenerCount("SIGTERM");
    await executar(ARGS, montar(xml).deps);
    expect(process.listenerCount("SIGTERM")).toBe(antes);
  });
});

describe("carga: erro HTTP do armazenamento entra na regra de 3 tentativas", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));

  it("429 e 503 no HEAD: repete com espera de 1 s e 4 s e segue", async () => {
    const w = novoMundo();
    w.antes.set("head", [httpErro(429), httpErro(503)]);
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(0);
    expect(m.esperas).toEqual([1000, 4000]);
  });

  it("503 no PUT: desiste depois de 3 repetições (4 chamadas) com saída 1", async () => {
    const w = novoMundo();
    w.antes.set("put", [1, 2, 3, 4, 5].map(() => httpErro(503)));
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(1);
    expect(w.chamadas.filter((c) => c === "put")).toHaveLength(4);
    expect(m.esperas).toEqual([1000, 4000, 16000]);
  });

  it("403 não é repetido", async () => {
    const w = novoMundo();
    w.antes.set("head", [httpErro(403)]);
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(1);
    expect(m.esperas).toEqual([]);
  });
});

describe("carga: falha na medida final", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));

  it("medirTamanho falha depois de tudo gravado: avisa e sai com 0, sem 'Falha inesperada'", async () => {
    const w = novoMundo();
    w.medirFalha = true;
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(0);
    expect(w.arq!.fase).toBe("ladrilhos");
    expect(m.erro()).not.toContain("Falha inesperada");
    expect(m.saida()).toContain("conexão do dono caiu");
    expect(m.saida().split("\n").pop()).toBe("ESTADO: blocos gravados; arquivo ainda não visível (falta o relevo).");
  });
});

describe("carga: --concluir-sem-relevo", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));
  const SEM = [...ARGS, "--concluir-sem-relevo"];
  const SEM_RELEVO = "ESTADO: completo (sem relevo).";

  it("conclui o arquivo com zero ladrilhos: fica completo, resumo explica e a última linha é o estado sem relevo", async () => {
    const w = novoMundo();
    const m = montar(xml, w);
    expect(await executar(SEM, m.deps)).toBe(0);
    expect(w.arq!.fase).toBe("completo");
    expect(w.chamadas.filter((c) => c === "concluir")).toHaveLength(2); // blocos -> ladrilhos, ladrilhos -> completo
    expect(w.resumosConcluir[1]).toMatchObject({ ladrilhos_esperados: 0 });
    expect(m.saida()).toContain("sem relevo");
    expect(m.saida()).toContain("passo próprio");
    expect(m.saida()).not.toContain("leitor nenhum enxerga");
    expect(m.saida().split("\n").pop()).toBe(SEM_RELEVO);
  });

  it("a conferência do original no armazenamento vem antes de concluir", async () => {
    const w = novoMundo();
    expect(await executar(SEM, montar(xml, w).deps)).toBe(0);
    expect(w.chamadas.indexOf("head")).toBeGreaterThan(-1);
    expect(w.chamadas.indexOf("head")).toBeLessThan(w.chamadas.indexOf("concluir"));
  });

  it("objeto adulterado + a opção: saída 1, o arquivo não é concluído", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0); // sem a opção: fica na fase ladrilhos
    const chave = chaveDoMundo(w);
    const b = Buffer.from(w.objetos.get(chave)!);
    b[b.length - 1] ^= 1;
    w.objetos.set(chave, b);
    w.chamadas.length = 0;
    const m = montar(xml, w);
    expect(await executar(SEM, m.deps)).toBe(1);
    expect(w.arq!.fase).toBe("ladrilhos");
    expect(w.chamadas).not.toContain("concluir");
  });

  it("sem a opção nada muda: o arquivo para na fase ladrilhos e a última linha é a de blocos gravados", async () => {
    const w = novoMundo();
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(0);
    expect(w.arq!.fase).toBe("ladrilhos");
    expect(w.chamadas.filter((c) => c === "concluir")).toHaveLength(1);
    expect(m.saida().split("\n").pop()).toBe("ESTADO: blocos gravados; arquivo ainda não visível (falta o relevo).");
  });

  it("retomada: arquivo parado na fase ladrilhos com zero ladrilhos + a opção conclui, sem enviar nem gravar lote", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    w.chamadas.length = 0;
    w.resumosConcluir.length = 0;
    const m = montar(xml, w);
    expect(await executar(SEM, m.deps)).toBe(0);
    expect(w.arq!.fase).toBe("completo");
    expect(w.chamadas.some((c) => c.startsWith("lote:") || c === "put")).toBe(false);
    expect(w.chamadas.filter((c) => c === "concluir")).toHaveLength(1);
    expect(w.chamadas.indexOf("head")).toBeLessThan(w.chamadas.indexOf("concluir"));
    expect(m.saida().split("\n").pop()).toBe(SEM_RELEVO);
  });

  it("retomada com ladrilhos já gravados + a opção: recusa com saída 1, mensagem clara, não conclui nem apaga", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    w.arq!.ladrilhos = 7;
    w.chamadas.length = 0;
    const m = montar(xml, w);
    expect(await executar(SEM, m.deps)).toBe(1);
    expect(m.erro()).toContain("7 ladrilhos");
    expect(m.erro()).toContain("--concluir-sem-relevo");
    expect(w.arq!.fase).toBe("ladrilhos");
    expect(w.chamadas).not.toContain("concluir");
    expect(m.saida()).not.toContain("ESTADO:");
  });

  it("erro do banco ao concluir: saída 1 com o texto do banco, sem linha de estado", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0); // fase ladrilhos
    w.antes.set("concluir", [erroSql("XX000", "falha ao concluir")]);
    const m = montar(xml, w);
    expect(await executar(SEM, m.deps)).toBe(1);
    expect(m.erro()).toContain("falha ao concluir");
    expect(w.arq!.fase).toBe("ladrilhos");
    expect(m.saida()).not.toContain("ESTADO:");
  });

  it("segunda rodada depois de concluída sem relevo: já completo, nada muda", async () => {
    const w = novoMundo();
    expect(await executar(SEM, montar(xml, w).deps)).toBe(0);
    w.chamadas.length = 0;
    const m = montar(xml, w);
    expect(await executar(SEM, m.deps)).toBe(0);
    expect(w.chamadas.some((c) => c.startsWith("lote:") || c === "concluir" || c === "put")).toBe(false);
    expect(m.saida().split("\n").pop()).toBe("ESTADO: completo.");
  });

  it("no --dry-run é erro de uso (saída 2) e não abre o banco", async () => {
    const m = montar(xml);
    expect(await executar([...SEM, "--dry-run"], m.deps)).toBe(2);
    expect(m.erro()).toContain("--concluir-sem-relevo");
    expect(m.abrirBanco).not.toHaveBeenCalled();
  });

  it.each(["projeto", "executado"])("superfície de tipo %s: recusa (saída 2) antes de registrar e de enviar o original", async (tipo) => {
    const w = novoMundo();
    w.tipo = tipo;
    const m = montar(xml, w);
    expect(await executar(SEM, m.deps)).toBe(2);
    expect(m.erro()).toContain("terreno primitivo");
    expect(m.erro()).toContain(tipo);
    expect(m.erro()).toContain("nada foi gravado");
    expect(w.chamadas).toEqual(["contexto"]);
    expect(w.registros).toEqual([]);
    expect(w.puts).toEqual([]);
    expect(w.objetos.size).toBe(0);
    expect(w.arq).toBeNull();
    expect(m.saida()).not.toContain("ESTADO:");
  });

  it("superfície de tipo projeto sem a opção carrega como antes (fase ladrilhos)", async () => {
    const w = novoMundo();
    w.tipo = "projeto";
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(0);
    expect(w.arq!.fase).toBe("ladrilhos");
  });
});

describe("carga: arquivo cortado", () => {
  const completo = xmlDe(pontosDaGrade(3, 3));
  const cortes: [string, string][] = [
    ["no meio de <Pnts>", completo.slice(0, completo.indexOf("</Pnts>") - 20)],
    ["depois de </Surface>, sem </LandXML>", completo.slice(0, completo.indexOf("</Surfaces>"))],
  ];

  it.each(cortes)("cortado %s: saída 1 com mensagem clara, sem abrir banco nem armazenamento", async (_nome, xml) => {
    const w = novoMundo();
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(1);
    expect(m.erro()).toContain("incompleto ou cortado");
    expect(m.abrirBanco).not.toHaveBeenCalled();
    expect(w.chamadas).toEqual([]);
    expect(w.registros).toEqual([]);
    expect(w.objetos.size).toBe(0);
  });

  it.each(cortes)("--dry-run também recusa o arquivo cortado %s", async (_nome, xml) => {
    const m = montar(xml);
    expect(await executar([...ARGS, "--dry-run"], m.deps)).toBe(1);
    expect(m.erro()).toContain("incompleto ou cortado");
    expect(m.saida()).not.toContain("relatório de tamanho");
  });

  it("o arquivo íntegro continua carregando", async () => {
    expect(await executar(ARGS, montar(completo).deps)).toBe(0);
  });
});

describe("carga: coordenada fora da faixa do fuso", () => {
  const dentro = (n: number, e: number): Ponto[] => [{ norte: N0, leste: E0, cota: 100 }, { norte: n, leste: e, cota: 100 }];

  it.each([
    ["coordenada local (norte 5 000, leste 3 000)", dentro(5_000, 3_000)],
    ["norte e leste trocados", dentro(E0, N0)],
    ["leste abaixo de 100 000", dentro(N0, 99_999)],
    ["leste acima de 900 000", dentro(N0, 900_001)],
    ["norte abaixo de 6 000 000 (sul)", dentro(5_999_999, E0)],
    ["norte acima de 10 000 000 (sul)", dentro(10_000_001, E0)],
  ])("%s: saída 3 antes de abrir o banco, nada gravado", async (_nome, ps) => {
    const w = novoMundo();
    const m = montar(xmlDe(ps), w);
    expect(await executar(ARGS, m.deps)).toBe(3);
    expect(m.erro()).toContain("faixa");
    expect(m.abrirBanco).not.toHaveBeenCalled();
    expect(w.chamadas).toEqual([]);
  });

  it("as bordas da faixa passam (sul: leste 100 000 e 900 000, norte 6 000 000 e 10 000 000)", async () => {
    const ps: Ponto[] = [
      { norte: 6_000_000, leste: 100_000, cota: 1 },
      { norte: 10_000_000, leste: 900_000, cota: 1 },
    ];
    expect(await executar(ARGS, montar(xmlDe(ps)).deps)).toBe(0);
  });

  it("hemisfério norte: norte vai de 0 a 1 200 000", async () => {
    const args = ARGS.map((a) => (a === "S" ? "N" : a === "24" ? "22" : a));
    const ok: Ponto[] = [{ norte: 1_200_000, leste: 500_000, cota: 1 }];
    const ruim: Ponto[] = [{ norte: 1_200_001, leste: 500_000, cota: 1 }];
    const novo = () => {
      const w = novoMundo();
      w.srid = 31976; // SIRGAS 2000, fuso 22 norte
      return w;
    };
    expect(await executar(args, montar(xmlDe(ok), novo()).deps)).toBe(0);
    expect(await executar(args, montar(xmlDe(ruim), novo()).deps)).toBe(3);
  });

  it("--dry-run com --fuso e --hemisferio também conta o ponto fora da faixa", async () => {
    const m = montar(xmlDe(dentro(5_000, 3_000)));
    expect(await executar([...ARGS, "--dry-run"], m.deps)).toBe(3);
    expect(m.saida()).toContain("1 inválidos");
  });
});

describe("carga: data do levantamento na retomada", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));
  const com = (dt: string) => ARGS.map((a) => (a === "2026-03-10" ? dt : a));

  it("data diferente da gravada: saída 2 com as duas datas, nada alterado", async () => {
    const w = novoMundo();
    w.antes.set("lote:0", [erroSql("XX000", "queda fictícia")]);
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(1); // primeira execução registra e cai
    w.chamadas.length = 0;
    const m = montar(xml, w);
    expect(await executar(com("2026-04-01"), m.deps)).toBe(2);
    expect(m.erro()).toContain("2026-03-10");
    expect(m.erro()).toContain("2026-04-01");
    expect(w.chamadas.some((c) => c.startsWith("lote:") || c === "concluir" || c === "put")).toBe(false);
    expect(w.arq!.dtLev).toBe("2026-03-10");
  });

  it("data igual à gravada: a retomada segue", async () => {
    const w = novoMundo();
    w.antes.set("lote:0", [erroSql("XX000", "queda fictícia")]);
    await executar(ARGS, montar(xml, w).deps);
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
  });

  it("arquivo já completo e data diferente: também saída 2", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    w.arq!.fase = "completo";
    const m = montar(xml, w);
    expect(await executar(com("2026-04-01"), m.deps)).toBe(2);
    expect(m.erro()).toContain("2026-03-10");
  });
});

describe("carga: --dry-run com face de vértice distante", () => {
  it("face de caixa enorme não gera ladrilhos: é contada como fora do limite e o relatório sai", async () => {
    const ps: Ponto[] = [
      { norte: 1_000, leste: 1_000, cota: 1 },
      { norte: 30_000, leste: 30_000, cota: 1 }, // caixa de ~226 x 226 ladrilhos: acima de 10 000
      { norte: 1_100, leste: 1_000, cota: 1 },
      { norte: 1_010, leste: 1_010, cota: 1 },
      { norte: 1_010, leste: 1_100, cota: 1 },
    ];
    const xml =
      xmlDe(ps).replace("<Faces></Faces>", "<Faces><F>1 2 3</F><F>1 4 5</F></Faces>");
    const m = montar(xml);
    expect(await executar(["--arquivo", "a.xml", "--dry-run"], m.deps)).toBe(0);
    expect(m.saida()).toMatch(/faces fora do limite de ladrilhos \(10\.000 por face[^)]*\): 1\n/);
    // só a face pequena (1 ladrilho de 128 m na caixa 1 000..1 100 x 1 000..1 100: 1 a 2 por lado) entra na contagem
    expect(m.saida()).toMatch(/tocados por faces \(limite superior, por caixa da face\): [1-4]\n/);
  });

  it("sem face grande a linha diz 0", async () => {
    const m = montar(xmlDe(pontosDaGrade(2, 2)));
    expect(await executar(["--arquivo", "a.xml", "--dry-run"], m.deps)).toBe(0);
    expect(m.saida()).toMatch(/faces fora do limite de ladrilhos \(10\.000 por face[^)]*\): 0\n/);
  });
});

describe("carga: opções aceitas e ignoradas", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));

  it("--projeto e --justificativa avisam que foram ignoradas e a carga segue", async () => {
    const m = montar(xml);
    expect(await executar([...ARGS, "--projeto", "p", "--justificativa", "texto"], m.deps)).toBe(0);
    expect(m.erro()).toContain("--projeto");
    expect(m.erro()).toContain("--justificativa");
    expect(m.erro()).toContain("ignorada");
  });

  it("sem as opções não há aviso", async () => {
    const m = montar(xml);
    expect(await executar(ARGS, m.deps)).toBe(0);
    expect(m.erro()).not.toContain("ignorada");
  });
});

describe("carga: o original conferido no armazenamento é avisado ao banco antes de concluir (migration 0221)", () => {
  const xml = xmlDe(pontosDaGrade(2, 2));
  const SEM = [...ARGS, "--concluir-sem-relevo"];

  it("carga nova: confirma depois do HEAD, antes do primeiro lote e do concluir, com o tamanho e o resumo que o banco guardou", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    const c = w.chamadas;
    expect(c.filter((x) => x === "confirmar")).toHaveLength(1);
    expect(c.lastIndexOf("head")).toBeLessThan(c.indexOf("confirmar"));
    expect(c.indexOf("confirmar")).toBeLessThan(c.indexOf("lote:0"));
    expect(c.indexOf("confirmar")).toBeLessThan(c.indexOf("concluir"));
    expect(w.confirmacoes).toEqual([{ tamanho: w.arq!.tamGz, sha256: w.arq!.shaGz }]);
    expect(w.arq!.conferido).toBe(true);
  });

  it("com --concluir-sem-relevo: uma confirmação, antes dos dois concluir", async () => {
    const w = novoMundo();
    expect(await executar(SEM, montar(xml, w).deps)).toBe(0);
    expect(w.chamadas.filter((x) => x === "confirmar")).toHaveLength(1);
    expect(w.chamadas.indexOf("confirmar")).toBeLessThan(w.chamadas.indexOf("concluir"));
    expect(w.arq!.fase).toBe("completo");
  });

  it("retomada na fase ladrilhos + --concluir-sem-relevo (arquivo registrado antes da 0221, sem carimbo): confirma e só então conclui", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    w.arq!.conferido = false; // o carimbo que o arquivo antigo não tem
    w.chamadas.length = 0;
    expect(await executar(SEM, montar(xml, w).deps)).toBe(0);
    expect(w.chamadas.filter((x) => x === "confirmar")).toHaveLength(1);
    expect(w.chamadas.indexOf("confirmar")).toBeLessThan(w.chamadas.indexOf("concluir"));
    expect(w.arq!.fase).toBe("completo");
  });

  it("retomada no meio dos lotes: confirma de novo antes de continuar", async () => {
    const w = novoMundo();
    w.antes.set("lote:1", [erroSql("XX000", "queda")]);
    const grande = xmlDe(pontosDaGrade(10, 10)); // 100 blocos: 2 lotes
    expect(await executar(ARGS, montar(grande, w).deps)).toBe(1);
    w.chamadas.length = 0;
    expect(await executar(ARGS, montar(grande, w).deps)).toBe(0);
    expect(w.chamadas.indexOf("confirmar")).toBeGreaterThan(-1);
    expect(w.chamadas.indexOf("confirmar")).toBeLessThan(w.chamadas.indexOf("lote:1"));
  });

  it("arquivo já completo: o comando só confere o objeto e não chama a confirmação", async () => {
    const w = novoMundo();
    expect(await executar(SEM, montar(xml, w).deps)).toBe(0);
    w.chamadas.length = 0;
    expect(await executar(SEM, montar(xml, w).deps)).toBe(0);
    expect(w.chamadas).not.toContain("confirmar");
  });

  it("objeto diferente no armazenamento: não confirma", async () => {
    const w = novoMundo();
    w.tamanhoNoHead = 7;
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(5);
    expect(w.chamadas).not.toContain("confirmar");
  });

  it("falha da confirmação por outro administrador (42501): saída 1, manda usar o mesmo --admin, nenhum lote nem concluir", async () => {
    const w = novoMundo();
    w.antes.set("lote:0", [erroSql("XX000", "queda")]);
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(1);
    w.chamadas.length = 0;
    const m = montar(xml, w);
    expect(await executar(ARGS.map((a) => (a === ADMIN ? OUTRO_ADMIN : a)), m.deps)).toBe(1);
    expect(m.erro()).toContain("42501");
    expect(m.erro()).toContain("mesmo --admin");
    expect(w.chamadas.some((x) => x.startsWith("lote:") || x === "concluir")).toBe(false);
  });

  it("o banco recusa o tamanho ou o resumo (23514): saída 5, mensagem do banco, nenhum lote nem concluir", async () => {
    const w = novoMundo();
    w.antes.set("confirmar", [erroSql("23514", "O original no armazenamento não confere com o registro do arquivo")]);
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(5);
    expect(m.erro()).toContain("23514");
    expect(m.erro()).toContain("não confere");
    expect(w.chamadas.some((x) => x.startsWith("lote:") || x === "concluir")).toBe(false);
    expect(m.saida()).not.toContain("ESTADO:");
  });

  it("outro erro da confirmação: saída 1 com o texto do banco, nenhum lote nem concluir", async () => {
    const w = novoMundo();
    w.antes.set("confirmar", [erroSql("XX000", "falha ao confirmar")]);
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(1);
    expect(m.erro()).toContain("falha ao confirmar");
    expect(w.chamadas.some((x) => x.startsWith("lote:") || x === "concluir")).toBe(false);
    expect(m.saida()).not.toContain("ESTADO:");
  });

  it("o banco falso acompanha a regra: concluir sem confirmação é recusado (23514)", async () => {
    const w = novoMundo();
    expect(await executar(ARGS, montar(xml, w).deps)).toBe(0);
    w.arq!.fase = "blocos";
    w.arq!.conferido = false;
    await expect(bancoFalso(w, ADMIN).concluir(w.arq!.id, {})).rejects.toMatchObject({ code: "23514" });
  });
});
