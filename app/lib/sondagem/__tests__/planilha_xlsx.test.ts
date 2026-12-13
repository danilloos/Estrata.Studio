import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";
import { readFileSync } from "node:fs";
import path from "node:path";
import { COLUNAS, cabecalhoDaColuna, lerPlanilhaSondagens } from "@/lib/domain/sondagem/planilha";
import { ErroPlanilhaSondagens, lerArquivoSondagens, textoDaCelula } from "../planilha_xlsx";
import {
  IMPORTACAO_MAX_DESCOMPACTADO_BYTES,
  IMPORTACAO_MAX_ENTRADA_BYTES,
  verificarZip,
} from "@/lib/planilha/zip";

async function montar(montador: (wb: ExcelJS.Workbook) => void): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  montador(wb);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const cab = (aba: keyof typeof COLUNAS) => COLUNAS[aba].map(cabecalhoDaColuna);
const linhaLoca = (p: Record<string, unknown>) =>
  COLUNAS.LOCA.map((c) => (c.chave in p ? (p[c.chave] as ExcelJS.CellValue) : null));

describe("lerArquivoSondagens", () => {
  it("normaliza número, data, rich text e resultado de fórmula; tolera caixa da aba e abas extras", async () => {
    const bytes = await montar((wb) => {
      wb.addWorksheet("Capa").addRow(["nada"]);
      const ws = wb.addWorksheet("loca");
      ws.addRow(cab("LOCA"));
      ws.addRow(
        linhaLoca({
          codigo: { richText: [{ text: "SP-" }, { text: "01" }] },
          tipo: "SP",
          prof_final_m: 10.45,
          rodovia: { formula: "A1", result: "BR-116/BA" },
          km: 56.3,
          data_inicio: new Date(Date.UTC(2026, 1, 3)),
          utm_e: 485284.0024,
          utm_n: 90791327888,
        })
      );
      ws.addRow([]);
      wb.addWorksheet("GEOL").addRow(cab("GEOL"));
    });
    const linhas = await lerArquivoSondagens(bytes, "x.xlsx");
    const loca = linhas.filter((l) => l.aba === "LOCA");
    expect(loca).toHaveLength(1);
    expect(loca[0].linha).toBe(2);
    expect(loca[0].valores["Furo (LOCA_ID)"]).toBe("SP-01");
    expect(loca[0].valores["Prof. final m (LOCA_FDEP)"]).toBe("10.45");
    expect(loca[0].valores["Rodovia (LOCA_ROAD)"]).toBe("BR-116/BA");
    expect(loca[0].valores["Data de início (LOCA_STAR)"]).toBe("2026-02-03");
    expect(loca[0].valores["UTM norte m (LOCA_NATN)"]).toBe("90791327888");
    // ponta a ponta: o número com ponto decimal é lido; a UTM corrompida é recusada
    const r = lerPlanilhaSondagens(linhas);
    expect(r.problemas.map((p) => p.codigo)).toEqual(["utm_fora_da_faixa"]);
  });

  it("recusa arquivo que não é xlsx pelo conteúdo", async () => {
    await expect(lerArquivoSondagens(Buffer.from("%PDF-1.4 ..."), "x.xlsx")).rejects.toThrow(ErroPlanilhaSondagens);
    await expect(lerArquivoSondagens(Buffer.alloc(0), "x.xlsx")).rejects.toThrow(/vazio/);
  });

  it("recusa planilha sem a aba LOCA", async () => {
    const bytes = await montar((wb) => wb.addWorksheet("GEOL").addRow(cab("GEOL")));
    await expect(lerArquivoSondagens(bytes, "x.xlsx")).rejects.toThrow(/LOCA/);
  });

  it("recusa acima de 2000 furos sem ler nada", async () => {
    const bytes = await montar((wb) => {
      const ws = wb.addWorksheet("LOCA");
      ws.addRow(cab("LOCA"));
      for (let i = 0; i < 2001; i++) ws.addRow(linhaLoca({ codigo: `F${i}` }));
    });
    await expect(lerArquivoSondagens(bytes, "x.xlsx")).rejects.toThrow(/2000 furos/);
  });
});

describe("textoDaCelula", () => {
  it("hora do Excel vira HH:MM e booleano vira Sim/Não", () => {
    expect(textoDaCelula(new Date(Date.UTC(1899, 11, 30, 9, 5)))).toBe("09:05");
    expect(textoDaCelula(true)).toBe("Sim");
    expect(textoDaCelula({ error: "#N/A" } as ExcelJS.CellValue)).toBe("");
  });
});

describe("limite de descompactação (antes do load)", () => {
  async function inchada() {
    // Arquivo pequeno (strings distintas, bem compressíveis) mas com muito XML descompactado.
    return montar((wb) => {
      const ws = wb.addWorksheet("LOCA");
      ws.addRow(cab("LOCA"));
      const lixo = wb.addWorksheet("Lixo");
      for (let i = 0; i < 2000; i++) lixo.addRow([`${i}-${"abcdefghij".repeat(30)}`]);
    });
  }

  it("recusa pelo diretório central, com erro específico e sem chamar o load do exceljs", async () => {
    const bytes = await inchada();
    expect(bytes.length).toBeLessThan(200 * 1024);
    const proto = Object.getPrototypeOf(new ExcelJS.Workbook().xlsx) as { load: (...a: unknown[]) => unknown };
    const spy = vi.spyOn(proto, "load");
    try {
      await expect(lerArquivoSondagens(bytes, "x.xlsx", { maxDescompactadoBytes: 100 * 1024 })).rejects.toThrow(
        /grande demais.*descompactado/
      );
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("recusa quando uma única entrada passa do teto", async () => {
    await expect(lerArquivoSondagens(await inchada(), "x.xlsx", { maxEntradaBytes: 50 * 1024 })).rejects.toThrow(/grande demais/);
  });

  it("arquivo normal continua carregando com os tetos de produção (15 MB total, 10 MB por entrada)", async () => {
    expect(IMPORTACAO_MAX_DESCOMPACTADO_BYTES).toBe(15 * 1024 * 1024);
    expect(IMPORTACAO_MAX_ENTRADA_BYTES).toBe(10 * 1024 * 1024);
    const bytes = await montar((wb) => wb.addWorksheet("LOCA").addRow(cab("LOCA")));
    expect(await lerArquivoSondagens(bytes, "x.xlsx")).toEqual([]);
  });

  it("diretório ilegível → recusa", async () => {
    const bytes = Buffer.from(await montar((wb) => wb.addWorksheet("LOCA").addRow(cab("LOCA"))));
    bytes.fill(0, bytes.length - 22, bytes.length - 18); // apaga a assinatura do EOCD
    expect(verificarZip(new Uint8Array(bytes))).not.toBeNull();
  });
});

describe("verificarZip (tamanho REAL inflado)", () => {
  async function base() {
    return Buffer.from(await montar((wb) => wb.addWorksheet("LOCA").addRow(cab("LOCA"))));
  }
  const eocdDe = (b: Buffer) => b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  /** Posição da primeira entrada do diretório central cujo tamanho descompactado é > 0 e método 8. */
  function entradaDeflate(b: Buffer) {
    let pos = b.readUInt32LE(eocdDe(b) + 16);
    const fim = eocdDe(b);
    while (pos < fim) {
      if (b.readUInt16LE(pos + 10) === 8 && b.readUInt32LE(pos + 24) > 50) return pos;
      pos += 46 + b.readUInt16LE(pos + 28) + b.readUInt16LE(pos + 30) + b.readUInt16LE(pos + 32);
    }
    throw new Error("sem entrada deflate");
  }
  const naoCarrega = async (bytes: Buffer, limites = {}) => {
    const proto = Object.getPrototypeOf(new ExcelJS.Workbook().xlsx) as { load: (...a: unknown[]) => unknown };
    const spy = vi.spyOn(proto, "load");
    try {
      await expect(lerArquivoSondagens(bytes, "x.xlsx", limites)).rejects.toThrow(/grande demais/);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  };

  it("arquivo normal e o modelo commitado passam", async () => {
    expect(verificarZip(new Uint8Array(await base()))).toBeNull();
    const modelo = readFileSync(path.join(process.cwd(), "public/modelos/modelo-sondagens.xlsx"));
    expect(verificarZip(new Uint8Array(modelo))).toBeNull();
    expect((await lerArquivoSondagens(modelo, "m.xlsx")).length).toBeGreaterThan(0);
  });

  it("(a) declara tamanho pequeno mas infla além do teto → recusa sem chamar o load", async () => {
    const b = await base();
    const pos = entradaDeflate(b);
    const real = b.readUInt32LE(pos + 24);
    b.writeUInt32LE(10, pos + 24); // mente: declara 10 bytes
    expect(verificarZip(new Uint8Array(b), { maxEntradaBytes: 40 })).not.toBeNull();
    await naoCarrega(b);
    // e com o declarado verdadeiro, mas teto injetado menor que o real
    b.writeUInt32LE(real, pos + 24);
    await naoCarrega(b, { maxEntradaBytes: real - 1 });
    await naoCarrega(b, { maxDescompactadoBytes: real });
  });

  it("(b) declarado diferente do real (ambos pequenos) → recusa", async () => {
    const b = await base();
    const pos = entradaDeflate(b);
    b.writeUInt32LE(b.readUInt32LE(pos + 24) + 1, pos + 24);
    expect(verificarZip(new Uint8Array(b))).toMatch(/diferente|passou/);
    await naoCarrega(b);
  });

  it("(c) bytes antes do arquivo → recusa", async () => {
    const b = await base();
    expect(verificarZip(new Uint8Array(Buffer.concat([Buffer.from("JUNK"), b])))).toMatch(/PK/);
    // vão entre o fim dos dados e o diretório central (offset do CD não bate com o EOCD)
    const c = Buffer.from(b);
    c.writeUInt32LE(c.readUInt32LE(eocdDe(c) + 16) - 1, eocdDe(c) + 16);
    expect(verificarZip(new Uint8Array(c))).not.toBeNull();
  });

  it("(d) contagem e offset forjados → recusa sem lançar", async () => {
    const b = await base();
    const e = eocdDe(b);
    for (const [off, v, tam] of [[10, 500, 2], [10, 3, 2], [8, 501, 2], [16, b.length + 100, 4], [12, 0xfffffff0, 4], [10, 0xffff, 2]] as const) {
      const c = Buffer.from(b);
      if (tam === 2) c.writeUInt16LE(v, e + off);
      else c.writeUInt32LE(v, e + off);
      expect(() => verificarZip(new Uint8Array(c))).not.toThrow();
      expect(verificarZip(new Uint8Array(c))).not.toBeNull();
    }
    // offset local forjado para além do arquivo
    const c = Buffer.from(b);
    c.writeUInt32LE(b.length + 5, entradaDeflate(c) + 42);
    expect(verificarZip(new Uint8Array(c))).not.toBeNull();
    // arquivo truncado
    expect(verificarZip(new Uint8Array(b.subarray(0, 40)))).not.toBeNull();
  });

  it("(e) método de compressão não suportado e entrada cifrada → recusa", async () => {
    const b = await base();
    const pos = entradaDeflate(b);
    const c = Buffer.from(b);
    c.writeUInt16LE(9, pos + 10);
    expect(verificarZip(new Uint8Array(c))).toMatch(/método/);
    const d = Buffer.from(b);
    d.writeUInt16LE(d.readUInt16LE(pos + 8) | 1, pos + 8);
    expect(verificarZip(new Uint8Array(d))).toMatch(/cifrada/);
  });

  /**
   * Zip com entradas do diretório central repetidas, todas apontando para o MESMO blob
   * comprimido (o ataque do inflate repetido): `copias` cópias da entrada em `pos`.
   */
  function comEntradasRepetidas(b: Buffer, pos: number, copias: number) {
    const e = eocdDe(b);
    const inicioCd = b.readUInt32LE(e + 16);
    const tamEntrada = 46 + b.readUInt16LE(pos + 28) + b.readUInt16LE(pos + 30) + b.readUInt16LE(pos + 32);
    const entrada = b.subarray(pos, pos + tamEntrada);
    const cd = Buffer.concat([b.subarray(inicioCd, e), ...Array.from({ length: copias }, () => entrada)]);
    const eocd = Buffer.from(b.subarray(e, e + 22));
    const total = b.readUInt16LE(e + 10) + copias;
    eocd.writeUInt16LE(total, 8);
    eocd.writeUInt16LE(total, 10);
    eocd.writeUInt32LE(cd.length, 12);
    return Buffer.concat([b.subarray(0, inicioCd), cd, eocd]);
  }

  it("(f) duas entradas com o mesmo intervalo de bytes (sobrepostas) → recusa antes de inflar", async () => {
    const b = await base();
    const z = comEntradasRepetidas(b, entradaDeflate(b), 1);
    expect(verificarZip(new Uint8Array(z), { maxEntradas: 1000 })).toMatch(/sobrep/);
    await naoCarrega(z);
  });

  it("(g) soma dos tamanhos comprimidos maior que o corpo do arquivo → recusa", async () => {
    const b = await base();
    const pos = entradaDeflate(b);
    const corpo = b.readUInt32LE(eocdDe(b) + 16);
    const copias = Math.ceil(corpo / b.readUInt32LE(pos + 20)) + 1;
    const z = comEntradasRepetidas(b, pos, copias);
    expect(verificarZip(new Uint8Array(z), { maxEntradas: 10000 })).toMatch(/soma/);
  });

  it("(h) mais de 200 entradas → recusa", async () => {
    const b = await base();
    const z = comEntradasRepetidas(b, entradaDeflate(b), 200);
    expect(verificarZip(new Uint8Array(z))).toMatch(/entradas demais/);
  });

  it("entrada com data descriptor (bit 3): usa o tamanho comprimido do diretório central", async () => {
    const b = await base();
    const pos = entradaDeflate(b);
    b.writeUInt16LE(b.readUInt16LE(pos + 8) | 8, pos + 8);
    expect(verificarZip(new Uint8Array(b))).toBeNull();
  });
});
