import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, it, expect, vi } from "vitest";
import { agruparEmBlocos, montarBloco, type Ponto } from "@/lib/domain/superficie/bloco";
import {
  executar,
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
  datum: string;
  srid: number;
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
  datum: "Imbituba",
  srid: 31984,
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
      return { tenantId: TENANT, srid: w.srid, datumVertical: w.datum };
    },
    async registrar(p): Promise<RetornoRegistrar> {
      w.chamadas.push("registrar");
      falha(w.antes, "registrar");
      w.registros.push(p);
      if (w.arq) return { arquivoId: w.arq.id, situacao: w.arq.fase === "completo" ? "ja_completo" : "retomada", fase: w.arq.fase, lotesBlocosOk: w.arq.lotesOk };
      w.arq = { id: "55555555-5555-4555-8555-555555555555", fase: "blocos", lotesOk: 0, esperados: p.pontosEsperados, abertoPor: admin, blocos: new Map(), pontos: 0 };
      return { arquivoId: w.arq.id, situacao: "novo", fase: "blocos", lotesBlocosOk: 0 };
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
    async concluir(): Promise<RetornoConcluir> {
      w.chamadas.push("concluir");
      falha(w.antes, "concluir");
      const a = w.arq!;
      if (a.pontos !== a.esperados) throw erroSql("23514", "Faltam pontos.");
      a.fase = "ladrilhos";
      return { fase: "ladrilhos", blocosGravados: a.blocos.size, pontosGravados: a.pontos, bytesBlocos: 0 };
    },
    async medirTamanho() {
      w.chamadas.push("medir");
      return { totalBytes: w.totalBytes, ladrilhos: 0, bytesLadrilhos: 0 };
    },
    async fechar() {},
  };
}

function armazenamentoFalso(w: Mundo): Armazenamento {
  return {
    async tamanho(chave) {
      w.chamadas.push("head");
      if (w.tamanhoNoHead !== null && w.objetos.has(chave)) return w.tamanhoNoHead;
      return w.objetos.get(chave)?.length ?? null;
    },
    async enviar(chave, caminho) {
      w.chamadas.push("put");
      w.objetos.set(chave, readFileSync(caminho));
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
    w.arq = { id: "55555555-5555-4555-8555-555555555555", fase: "completo", lotesOk: 4, esperados: 225, abertoPor: ADMIN, blocos: new Map(), pontos: 225 };
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(0);
    expect(m.saida()).toContain("já carregado");
    expect(w.chamadas).toEqual(["contexto", "registrar"]);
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

describe("carga: armazenamento e freio", () => {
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
    expect(s).toContain("Atenção");
    expect(s).toContain("2 GiB");
    expect(w.arq!.fase).toBe("ladrilhos");
    // o aviso sai antes do envio ao armazenamento
    expect(w.chamadas.indexOf("medir")).toBeLessThan(w.chamadas.indexOf("put"));
  });

  it("com folga não avisa; arquivo já completo nem mede", async () => {
    const w = novoMundo();
    const m = montar(xml, w);
    expect(await executar(ARGS, m.deps)).toBe(0);
    expect(m.saida()).not.toContain("Atenção");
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
        tamanho: a.tamanho,
        enviar: async (c, p) => {
          caminho = p;
          expect(statSync(p).size).toBeGreaterThan(0);
          await a.enviar(c, p);
        },
      };
    };
    await executar(ARGS, m.deps);
    expect(caminho).not.toBe("");
    expect(() => statSync(caminho)).toThrow();
  });
});
