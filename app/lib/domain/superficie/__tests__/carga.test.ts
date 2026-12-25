import { describe, it, expect } from "vitest";
import type { Armazenamento, BancoSuperficie, DependenciasCarga, EntradaCarga, ItemBloco } from "../carga";
import { base64DeBytes, base64DeHex, executarCarga, hexDeBase64 } from "../carga";

// Tudo fictício. A sequência é testada só com as interfaces injetadas: sem disco, sem rede, sem sinais.
const SUPERFICIE = "22222222-2222-4222-8222-222222222222";
const TENANT = "11111111-1111-4111-8111-111111111111";
const SHA_GZ = "ab".repeat(32);
const SHA_ORIG = "cd".repeat(32);

const blocos = (n: number) => Array.from({ length: n }, (_, i) => ({ bn: 0, be: i, parte: 0, dados: new Uint8Array([i, 1, 2]), sha256: String(i).padStart(64, "0") }));

function entrada(extra: Partial<EntradaCarga> = {}): EntradaCarga {
  const b = blocos(3);
  return {
    superficie: SUPERFICIE,
    nome: "levantamento.xml",
    datumVertical: "Imbituba",
    origem: { fuso: 24, hemisferio: "S" },
    dtLevantamento: "2026-03-10",
    concluirSemRelevo: false,
    sridEsperado: 31984,
    sha256Original: SHA_ORIG,
    bytesOriginal: 1000,
    sha256Comprimido: SHA_GZ,
    bytesComprimido: 10,
    original: { bytes: new Uint8Array(10) },
    pontosEsperados: 3,
    superficies: 1,
    facesValidas: 2,
    blocos: b,
    lotes: [
      { de: 0, ate: 2 },
      { de: 2, ate: 3 },
    ],
    ...extra,
  };
}

function mundo(situacao: "novo" | "retomada" | "ja_completo" = "novo", lotesOk = 0, objetoExiste = false) {
  const chamadas: string[] = [];
  const lotes: { n: number; itens: ItemBloco[] }[] = [];
  const saida: string[] = [];
  const erro: string[] = [];
  let objeto: { tamanho: number; sha256Base64: string } | null = objetoExiste ? { tamanho: 10, sha256Base64: base64DeHex(SHA_GZ) } : null;
  const banco: BancoSuperficie = {
    contexto: async () => ({ tenantId: TENANT, srid: 31984, datumVertical: "Imbituba", tipo: "primitivo" }),
    registrar: async (p) => {
      chamadas.push("registrar");
      expect(p.chaveS3).toBe(`superficies/${TENANT}/${SUPERFICIE}/${SHA_ORIG}.xml.gz`);
      return { arquivoId: "arq", situacao, fase: "blocos", lotesBlocosOk: lotesOk };
    },
    arquivoGuardado: async () => ({ sha256Comprimido: SHA_GZ, tamanhoComprimido: 10, dtLevantamento: "2026-03-10", ladrilhosGravados: 0 }),
    confirmarObjeto: async (_id, tamanho, sha) => {
      chamadas.push("confirmar");
      expect(tamanho).toBe(10);
      expect(sha).toBe(SHA_GZ);
    },
    gravarLote: async (_id, n, itens) => {
      chamadas.push(`lote${n}`);
      lotes.push({ n, itens });
      return { reenvio: false, lotesBlocosOk: n + 1 };
    },
    concluir: async () => {
      chamadas.push("concluir");
      return { fase: "ladrilhos", blocosGravados: 3, pontosGravados: 3, bytesBlocos: 9 };
    },
    medirTamanho: async () => ({ totalBytes: 1024 * 1024, ladrilhos: 0, bytesLadrilhos: 0 }),
    fechar: async () => {
      chamadas.push("fechar");
    },
  };
  const armazenamento: Armazenamento = {
    cabecalho: async () => {
      chamadas.push("head");
      return objeto;
    },
    enviar: async () => {
      throw new Error("caminho não esperado");
    },
    enviarBytes: async (_chave, bytes, sha) => {
      chamadas.push("put");
      expect(bytes).toHaveLength(10);
      expect(sha).toBe(base64DeHex(SHA_GZ));
      objeto = { tamanho: bytes.length, sha256Base64: sha };
    },
  };
  const deps: DependenciasCarga = {
    abrirBanco: async () => banco,
    armazenamento,
    esperar: async () => {},
    saida: (m) => saida.push(m),
    erro: (m) => erro.push(m),
  };
  return { chamadas, lotes, saida, erro, deps };
}

describe("carga: sequência com interfaces injetadas", () => {
  it("arquivo novo: registrar, conferir, enviar, conferir, confirmar, lotes, concluir; fecha o banco", async () => {
    const m = mundo();
    expect(await executarCarga(entrada(), m.deps)).toBe(0);
    expect(m.chamadas).toEqual(["registrar", "head", "put", "head", "confirmar", "lote0", "lote1", "concluir", "fechar"]);
    expect(m.lotes[0].itens.map((i) => i.dados)).toEqual([base64DeBytes(new Uint8Array([0, 1, 2])), base64DeBytes(new Uint8Array([1, 1, 2]))]);
    expect(m.saida.at(-1)).toMatch(/^ESTADO: blocos gravados/);
  });

  it("retomada com 1 lote já gravado: pula o lote 0 e usa o objeto que já existe, sem enviar", async () => {
    const m = mundo("retomada", 1, true);
    expect(await executarCarga(entrada(), m.deps)).toBe(0);
    expect(m.chamadas).toEqual(["registrar", "head", "confirmar", "lote1", "concluir", "fechar"]);
    expect(m.saida.join("\n")).toContain("Retomando no lote 1 de 2.");
  });

  it("já completo: confere o objeto e sai com 0, sem lote", async () => {
    const m = mundo("ja_completo", 0, true);
    expect(await executarCarga(entrada(), m.deps)).toBe(0);
    expect(m.chamadas).toEqual(["registrar", "head", "fechar"]);
    expect(m.saida.at(-1)).toBe("ESTADO: completo.");
  });

  it("objeto existente com resumo diferente: saída 1 e nenhum lote", async () => {
    const m = mundo("novo", 0, true);
    const antes = m.deps.armazenamento.cabecalho;
    m.deps.armazenamento.cabecalho = async (c) => {
      const o = await antes(c);
      return o && { ...o, sha256Base64: base64DeHex("ef".repeat(32)) };
    };
    expect(await executarCarga(entrada(), m.deps)).toBe(1);
    expect(m.chamadas.some((c) => c.startsWith("lote"))).toBe(false);
  });

  it("original em bytes sem `enviarBytes` no armazenamento: falha clara antes de gravar lote", async () => {
    const m = mundo();
    delete m.deps.armazenamento.enviarBytes;
    expect(await executarCarga(entrada(), m.deps)).toBe(1);
    expect(m.erro.join("\n")).toContain("enviarBytes");
    expect(m.chamadas.some((c) => c.startsWith("lote"))).toBe(false);
  });

  it("fuso da superfície diferente do arquivo: saída 2, nada enviado", async () => {
    const m = mundo();
    expect(await executarCarga(entrada({ sridEsperado: 31985 }), m.deps)).toBe(2);
    expect(m.chamadas).toEqual(["fechar"]);
  });

  it("espera entre tentativas pelo relógio injetado e repete erro de rede", async () => {
    const m = mundo();
    const esperas: number[] = [];
    m.deps.esperar = async (ms) => void esperas.push(ms);
    const banco = await m.deps.abrirBanco();
    let falhou = 0;
    const gravar = banco.gravarLote;
    banco.gravarLote = async (...a) => {
      if (falhou++ < 2) throw Object.assign(new Error("rede"), { code: "ECONNRESET" });
      return gravar(...a);
    };
    expect(await executarCarga(entrada(), m.deps)).toBe(0);
    expect(esperas).toEqual([1000, 4000]);
  });
});

describe("carga: conversões puras", () => {
  it("base64 de bytes e hex <-> base64", () => {
    expect(base64DeBytes(new Uint8Array())).toBe("");
    expect(base64DeBytes(new Uint8Array([1]))).toBe("AQ==");
    expect(base64DeBytes(new Uint8Array([1, 2]))).toBe("AQI=");
    expect(base64DeBytes(new Uint8Array([1, 2, 3]))).toBe("AQID");
    expect(base64DeHex("ff00")).toBe("/wA=");
    expect(hexDeBase64("/wA=")).toBe("ff00");
    const grande = new Uint8Array(200_000).map((_, i) => i * 7);
    expect(base64DeBytes(grande)).toBe(Buffer.from(grande).toString("base64"));
  });
});
