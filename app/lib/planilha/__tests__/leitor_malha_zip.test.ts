import { beforeEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { warn } from "./_logger_mock";
import { ErroPlanilha, gerarPlanilhaMalha, lerPlanilhaMalha } from "@/lib/malha/planilha_xlsx";
import { MENSAGEM_FORA_DOS_LIMITES, MENSAGEM_NAO_E_XLSX } from "@/lib/planilha/limites_xlsx";
import type { MarcoPlanilha } from "@/lib/domain/malha/planilha";

/**
 * O leitor da malha confere o zip (estrutura, tamanho inflado, número de entradas) ANTES de
 * `verificarLimitesXlsx`, como o leitor de sondagens. Os arquivos hostis são montados em memória.
 */

vi.mock("@/lib/logger", async () => (await import("./_logger_mock")).moduloLogger);

const marcos: MarcoPlanilha[] = Array.from({ length: 3 }, (_, i) => ({
  rodovia: "BR-000/XX",
  uf: "XX",
  km: 10 + i,
  rodovia_coincidente: null,
  km_coincidente: null,
  lon: -40 + i / 1000,
  lat: -10 + i / 1000,
  atributos: { zona: "Rural" },
  extras: {},
}));

async function comEntradas(
  base: Buffer,
  acrescentar: (zip: JSZip) => void
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(base);
  acrescentar(zip);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

function eventosDeZip(): unknown[] {
  return warn.mock.calls.filter((c) => String(c[1]).includes("zip recusado"));
}

beforeEach(() => warn.mockClear());

describe("lerPlanilhaMalha: conferência do zip", () => {
  it("(a) recusa arquivo que não é zip, pela conferência do zip", async () => {
    await expect(lerPlanilhaMalha(Buffer.from("isto não é um xlsx, é texto puro"))).rejects.toThrow(ErroPlanilha);
    expect(eventosDeZip()).toHaveLength(1);
  });

  it("(a2) arquivo que não é zip recebe a mesma mensagem do leitor de sondagens, não a de limites", async () => {
    const erro = await lerPlanilhaMalha(Buffer.from("isto não é um xlsx, é texto puro")).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroPlanilha);
    expect((erro as Error).message).toBe(MENSAGEM_NAO_E_XLSX);
    expect((erro as Error).message).toMatch(/não é uma planilha/);
    expect((erro as Error).message).not.toBe(MENSAGEM_FORA_DOS_LIMITES);
  });

  it("(b) recusa entrada com tamanho inflado acima do teto, mesmo comprimindo para poucos KB", async () => {
    const base = await gerarPlanilhaMalha(marcos);
    // 11 MB de zeros comprimem para ~11 KB; entrada fora de `.xml` escapa de verificarLimitesXlsx.
    const bomba = await comEntradas(base, (z) => z.file("xl/media/bomba.bin", Buffer.alloc(11 * 1024 * 1024)));
    expect(bomba.length).toBeLessThan(100 * 1024);
    const erro = await lerPlanilhaMalha(bomba).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroPlanilha);
    expect((erro as Error).message).toBe(MENSAGEM_FORA_DOS_LIMITES);
    expect(eventosDeZip()).toHaveLength(1);
  });

  it("(c) recusa zip com entradas demais", async () => {
    const base = await gerarPlanilhaMalha(marcos);
    const cheio = await comEntradas(base, (z) => {
      for (let i = 0; i < 250; i++) z.file(`xl/media/n${i}.bin`, "x");
    });
    await expect(lerPlanilhaMalha(cheio)).rejects.toThrow(ErroPlanilha);
    expect(eventosDeZip()).toHaveLength(1);
  });

  it("continua aceitando a planilha válida do exportador real", async () => {
    const { cabecalho, linhas } = await lerPlanilhaMalha(await gerarPlanilhaMalha(marcos));
    expect(cabecalho[0]).toBe("Rodovia");
    expect(linhas).toHaveLength(3);
    expect(eventosDeZip()).toHaveLength(0);
  });

  it("aceita malha grande real: 10.000 marcos (3,8 MB inflados, ~40% do teto por entrada)", async () => {
    const muitos = Array.from({ length: 10_000 }, (_, i) => ({ ...marcos[0], km: 100 + i / 10 }));
    const { linhas } = await lerPlanilhaMalha(await gerarPlanilhaMalha(muitos));
    expect(linhas).toHaveLength(10_000);
    expect(eventosDeZip()).toHaveLength(0);
  }, 60_000);
});
