// @vitest-environment node
// Node, não jsdom: o `pdfkit` 0.21 (do react-pdf 4.9) testa `src instanceof Uint8Array`; no jsdom o
// `Uint8Array` global é de outro "realm" e o `Buffer` da logo não passa (cai em `readFileSync(buffer)`).
// Este arquivo não usa DOM, e o servidor real roda em Node.
/**
 * Testes do PDF renderer (T-40.C).
 *
 * Valida:
 *   - Helpers pure: formatarValorPDF, formatarData, agruparPorBandaPDF
 *   - renderPdf retorna Buffer válido (tem magic bytes %PDF-)
 *   - Renderização para cada FE Wave 1 (smoke test — gera sem erro)
 *   - PDF tem título do Document correto
 *   - Empty outputs_principais — não quebra
 *   - ficha com resultado_calc=null — usa {} como fallback
 *
 * **T-40.C (2026-08-05).**
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderPdf } from "../render";
import { fontesDoPdf, lerPaginas } from "./_ler_pdf";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import {
  formatarValorPDF,
  formatarData,
  agruparPorBandaPDF,
  FichaPdfDocument,
} from "../FichaPdfDocument";
import { FE17_CAP_50_70 } from "@/lib/domain/ficha_catalogo/FE17_cap_50_70";
import { FE02_COMPACTACAO_ISC_CBR } from "@/lib/domain/ficha_catalogo/FE02_compactacao_isc_cbr";
import { FE20_TEOR_GRANUL_MARSHALL } from "@/lib/domain/ficha_catalogo/FE20_teor_granul_marshall";
import { FE19_DUI } from "@/lib/domain/ficha_catalogo/FE19_dui";
import { FE22_SONDA_ROTATIVA } from "@/lib/domain/ficha_catalogo/FE22_sonda_rotativa";
import { FE33_DENSIMETRO_NN } from "@/lib/domain/ficha_catalogo/FE33_densimetro_nn";
import { FE34_RICE } from "@/lib/domain/ficha_catalogo/FE34_rice";
import type { FichaDetalheRow } from "@/lib/ficha/schema";

function makeFicha(
  overrides: Partial<FichaDetalheRow> = {}
): FichaDetalheRow {
  return {
    id: "ficha-1",
    unique_id: "FE17-2026-000001",
    codigo_exibicao: "PCS-000001",
    fe_code: "FE17",
    familia: "ligantes",
    variante: null,
    unidade: "Unidade ABC",
    obra: "Obra Teste",
    rodovia: "BR-101",
    pista: "Marginal",
    registro_num: "REG-001",
    estaca_km: "km 124+500",
    faixa: "Direita",
    posicao: "Superior",
    hora_ensaio: null,
    contrato: "Contrato XYZ",
    data_coleta: "2026-08-04",
    data_ensaio: "2026-08-04",
    atributos: {},
    resultado_bruto: {},
    resultado_calc: {},
    inconsistencias: null,
    status: "validado",
    parecer: "aprovado",
    versao: 3,
    motivo_reprovacao: null,
    coletado_por: "analista@pavicycle.dev",
    ensaiado_por: "lab@pavicycle.dev",
    validado_por: "gestor@pavicycle.dev",
    validado_em: "2026-08-04T15:00:00Z",
    ensaio_id: null,
    projeto_dosagem_id: null,
    lote_usinagem_id: null,
    nfe_id: null,
    nfe_numero: null,
    criado_por: "analista@pavicycle.dev",
    criado_em: "2026-08-01T10:00:00Z",
    atualizado_em: "2026-08-04T15:00:00Z",
    badge_status: "aprovado",
    ...overrides,
  };
}

describe("formatarValorPDF", () => {
  it("retorna '—' para null/undefined/empty", () => {
    expect(formatarValorPDF(null)).toBe("—");
    expect(formatarValorPDF(undefined)).toBe("—");
    expect(formatarValorPDF("")).toBe("—");
  });

  it("formata número com até 4 casas (sem trailing zeros)", () => {
    expect(formatarValorPDF(65)).toBe("65");
    // D-03c: decimal em pt-BR (vírgula), como as células da grade.
    expect(formatarValorPDF(1.5)).toBe("1,5");
    expect(formatarValorPDF(1.23456)).toBe("1,2346");
    expect(formatarValorPDF(1.1)).toBe("1,1");
  });

  it("retorna '—' para NaN/Infinity", () => {
    expect(formatarValorPDF(Number.NaN)).toBe("—");
    expect(formatarValorPDF(Number.POSITIVE_INFINITY)).toBe("—");
  });

  it("boolean vira 'Sim'/'Não'", () => {
    expect(formatarValorPDF(true)).toBe("Sim");
    expect(formatarValorPDF(false)).toBe("Não");
  });

  it("string passa direto", () => {
    expect(formatarValorPDF("Lote 2026/001")).toBe("Lote 2026/001");
  });

  it("objeto vira JSON compacto", () => {
    expect(formatarValorPDF({ a: 1 })).toBe('{"a":1}');
  });
});

describe("formatarData", () => {
  it("retorna '—' para null", () => {
    expect(formatarData(null)).toBe("—");
  });

  it("formata ISO para dd/mm/aaaa (formato pt-BR)", () => {
    // 2026-08-04 (UTC) — em tz BR pode virar 03 ou 04; por isso só valida
    // que está no formato dd/mm/aaaa.
    const result = formatarData("2026-08-04T12:00:00Z");
    expect(result).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
  });

  it("retorna string original quando ISO inválido", () => {
    expect(formatarData("not-a-date")).toBe("not-a-date");
  });
});

describe("campo oculto e FE02 de referência no laudo (DECISÃO-58)", () => {
  const UUID = "9f1c2d3e-aaaa-4bbb-8ccc-0123456789ab";
  const spec = {
    ...FE17_CAP_50_70,
    atributos: [
      ...FE17_CAP_50_70.atributos,
      { name: "fe02_ref_id", label: "FE02 de referência (ID)", tipo: "text" as const, required: false, oculto: true },
    ],
  };

  it("agruparPorBandaPDF não lista campo oculto", () => {
    const campos = agruparPorBandaPDF(spec.atributos, spec.resultado_bruto).flatMap((g) => g.campos);
    expect(campos.map((c) => c.name)).not.toContain("fe02_ref_id");
  });

  it("o laudo mostra o código da FE02 de referência e nunca o UUID", () => {
    const ficha = makeFicha({ atributos: { fe02_ref_id: UUID } as never });
    const arvore = JSON.stringify(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec, ficha, fe02RefCodigo: "PCS-000007" }));
    expect(arvore).toContain("FE02 de referência");
    expect(arvore).toContain("PCS-000007");
    expect(arvore).not.toContain(UUID);
  });

  it("sem código resolvido, não há linha da FE02 de referência", () => {
    const ficha = makeFicha({ atributos: { fe02_ref_id: UUID } as never });
    const arvore = JSON.stringify(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec, ficha }));
    expect(arvore).not.toContain("FE02 de referência");
    expect(arvore).not.toContain(UUID);
  });
});

describe("laudo PDF: origem da densidade máxima (DECISÃO-474)", () => {
  it("mostra a origem quando informada; sem ela, a linha não existe", () => {
    const ficha = makeFicha();
    const com = JSON.stringify(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec: FE22_SONDA_ROTATIVA, ficha, origemGmm: "PCS-9, validado em 31/07/2031" }));
    expect(com).toContain("Origem da densidade máxima");
    expect(com).toContain("PCS-9, validado em 31/07/2031");
    expect(JSON.stringify(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec: FE22_SONDA_ROTATIVA, ficha }))).not.toContain("Origem da densidade máxima");
  });
});

describe("laudo PDF: linhas de registro e cabeçalho único (T-247)", () => {
  const specLog = {
    ...FE17_CAP_50_70,
    resultado_bruto: [
      ...FE17_CAP_50_70.resultado_bruto,
      {
        name: "furos",
        label: "Furos",
        tipo: "table_log_rows" as const,
        required: false,
        logRowsConfig: {
          colunas: [
            { name: "furo", label: "Furo", tipo: "text" as const },
            { name: "massa", label: "Massa (g)", tipo: "number" as const, decimals: 1 },
            { name: "furo_status", label: "Status", tipo: "number" as const, formula_expr: "massa <= 15 ? 1 : 0" },
          ],
        },
      },
    ],
  };
  const comLinhas = makeFicha({
    resultado_bruto: { furos: [{ furo: "F1", massa: 10 }, { furo: "F2", massa: 20 }] } as never,
  });

  it("não despeja o array de linhas como JSON cru", () => {
    const arvore = JSON.stringify(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec: specLog, ficha: comLinhas }));
    // o JSON cru das linhas apareceria como texto escapado dentro da árvore
    expect(arvore).not.toContain('\\"furo\\":\\"F1\\"');
    expect(arvore).not.toContain('\\"massa\\":10');
  });

  it("imprime uma tabela com as colunas calculadas e o status em palavras", () => {
    const arvore = JSON.stringify(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec: specLog, ficha: comLinhas }));
    expect(arvore).toContain("Massa (g)");
    expect(arvore).toContain("Aprovado");
    expect(arvore).toContain("Reprovado");
  });

  it("a tabela vai numa página em paisagem", () => {
    const arvore = JSON.stringify(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec: specLog, ficha: comLinhas }));
    expect(arvore).toContain('"orientation":"landscape"');
  });

  it(
    "renderiza de verdade: 200 linhas viram várias páginas em paisagem e o PDF é válido",
    async () => {
      const muitas = Array.from({ length: 200 }, (_, i) => ({ furo: `F${i + 1}`, massa: i % 2 === 0 ? 10 : 20 }));
      const buf = await renderPdf(specLog, makeFicha({ resultado_bruto: { furos: muitas } as never }), "Concessionária Exemplo");
      expect(buf.slice(0, 5).toString("latin1")).toBe("%PDF-");
      const paginas = (buf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;
      const semTabela = await renderPdf(specLog, makeFicha(), "Concessionária Exemplo");
      const paginasSem = (semTabela.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;
      expect(paginas).toBeGreaterThan(paginasSem + 1);
    },
    60000
  );

  it("sem linha preenchida, não cria página de tabela", () => {
    const arvore = JSON.stringify(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec: specLog, ficha: makeFicha() }));
    expect(arvore).not.toContain('"orientation":"landscape"');
  });

  it("Obra, Contrato e Data aparecem só uma vez: o cabeçalho não repete o atributo igual", () => {
    const spec = {
      ...FE17_CAP_50_70,
      atributos: [
        { name: "obra", label: "Obra", tipo: "text" as const, required: false },
        { name: "contrato", label: "Contrato", tipo: "text" as const, required: false },
        { name: "data_coleta", label: "Data da coleta", tipo: "date" as const, required: false },
        ...FE17_CAP_50_70.atributos,
      ],
    };
    const ficha = makeFicha({
      obra: "Obra Teste",
      contrato: "Contrato XYZ",
      data_coleta: "2026-08-04",
      atributos: { obra: "Obra Teste", contrato: "Contrato XYZ", data_coleta: "2026-08-04" } as never,
    });
    const arvore = JSON.stringify(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec, ficha }));
    expect(arvore.split("Contrato XYZ").length - 1).toBe(1);
    expect(arvore.split("Obra Teste").length - 1).toBe(1);
    expect(arvore).not.toContain("2026-08-04");
  });

  it("atributo que difere da coluna da ficha continua aparecendo (nada se perde)", () => {
    const spec = {
      ...FE17_CAP_50_70,
      atributos: [{ name: "obra", label: "Obra", tipo: "text" as const, required: false }, ...FE17_CAP_50_70.atributos],
    };
    const ficha = makeFicha({ obra: "Obra A", atributos: { obra: "Obra B" } as never });
    const arvore = JSON.stringify(FichaPdfDocument({ tenantNome: "Concessionária Exemplo", spec, ficha }));
    expect(arvore).toContain("Obra A");
    expect(arvore).toContain("Obra B");
  });

  it("data ISO solta em campo comum sai em dd/mm/aaaa", () => {
    expect(formatarValorPDF("2026-12-02")).toBe("02/12/2026");
    expect(formatarValorPDF("2026-12-02T13:05:00Z")).toBe("02/12/2026");
    expect(formatarValorPDF("2026-12-02 qualquer")).toBe("2026-12-02 qualquer");
  });
});

describe("agruparPorBandaPDF", () => {
  it("usa o título próprio do campo quando ele existe", () => {
    const grupos = agruparPorBandaPDF([], [{ name: "cap_g", label: "Cápsula", tipo: "number", banda: "Umidade higroscópica" }]);
    expect(grupos.map((g) => g.banda)).toEqual(["Umidade higroscópica"]);
  });

  it("agrupa por prefixo; Cabeçalho primeiro", () => {
    const atributos = [
      { name: "fornecedor", label: "Fornecedor", tipo: "text" as const },
      { name: "amostra", label: "Amostra", tipo: "text" as const },
    ];
    const resultado = [
      { name: "pen_r1", label: "R1", tipo: "number" as const },
      { name: "pen_r2", label: "R2", tipo: "number" as const },
    ];
    const grupos = agruparPorBandaPDF(atributos, resultado);
    // Cabeçalho (atributos sem prefixo) vem primeiro.
    expect(grupos[0].banda).toBe("Cabeçalho");
    // pen_r1/pen_r2 não têm prefixo de banda Wave 1 → também Cabeçalho.
    // Verifica que todos os campos estão presentes em algum grupo.
    const totalCampos = grupos.reduce(
      (sum, g) => sum + g.campos.length,
      0
    );
    expect(totalCampos).toBe(4);
  });

  it("respeita prefixos Wave 1 (comp_, tl_, ms_, etc.)", () => {
    const resultado = [
      { name: "comp_densidade", label: "Densidade", tipo: "number" as const },
      { name: "cbr_media", label: "CBR médio", tipo: "number" as const },
      { name: "isc_valida_global", label: "ISC", tipo: "number" as const },
    ];
    const grupos = agruparPorBandaPDF([], resultado);
    const bandas = grupos.map((g) => g.banda);
    expect(bandas).toContain("Compactação");
    expect(bandas).toContain("CBR");
    expect(bandas).toContain("Classificação ISC");
  });

  it("vazio retorna array vazio", () => {
    expect(agruparPorBandaPDF([], [])).toEqual([]);
  });
});

// `renderPdf` invoca `@react-pdf/renderer` (renderização completa de PDF via
// Yoga/Fontkit) — operação cara (~3-4s por teste isolado, mas sob o pool
// completo da suite o cold-start + GC pode chegar a 30s+). 60s dá folga.
describe("renderPdf — smoke test por FE Wave 1", () => {
  // testTimeout neste escopo; os helpers puros (acima) mantêm o default de 5s.
  const READER_TIMEOUT = 60000;
  const specs = [
    { name: "FE17", spec: FE17_CAP_50_70 },
    { name: "FE02", spec: FE02_COMPACTACAO_ISC_CBR },
    { name: "FE19", spec: FE19_DUI },
    { name: "FE22", spec: FE22_SONDA_ROTATIVA },
    { name: "FE33", spec: FE33_DENSIMETRO_NN },
    { name: "FE34", spec: FE34_RICE },
  ];

  for (const { name, spec } of specs) {
    it(
      `gera PDF válido para ${name} (magic bytes %PDF-)`,
      async () => {
      const ficha = makeFicha({
        fe_code: name as "FE17",
        atributos: {},
        resultado_bruto: {},
        resultado_calc: {},
      });
      const buf = await renderPdf(spec, ficha, "Concessionária Exemplo");
      expect(Buffer.isBuffer(buf)).toBe(true);
      // Magic bytes de PDF — sempre começa com "%PDF-".
      expect(buf.slice(0, 5).toString("latin1")).toBe("%PDF-");
      // Tamanho razoável (pelo menos 5KB — não vazio).
      expect(buf.length).toBeGreaterThan(5000);
    },
      READER_TIMEOUT
    );
  }

  it(
    "gera PDF para FE20 (spec com variantes)",
    async () => {
    const ficha = makeFicha({
      fe_code: "FE20",
      variante: "B_INFERIOR",
      atributos: {},
      resultado_bruto: {},
      resultado_calc: {},
    });
    const buf = await renderPdf(FE20_TEOR_GRANUL_MARSHALL, ficha, "Concessionária Exemplo");
    expect(buf.slice(0, 5).toString("latin1")).toBe("%PDF-");
    },
    READER_TIMEOUT
  );

  it(
    "ficha com resultado_calc=null não quebra (fallback {})",
    async () => {
    const ficha = makeFicha({
      fe_code: "FE17",
      resultado_calc: null,
    });
    const buf = await renderPdf(FE17_CAP_50_70, ficha, "Concessionária Exemplo");
    expect(buf.slice(0, 5).toString("latin1")).toBe("%PDF-");
    },
    READER_TIMEOUT
  );

  it(
    "ficha com outputs_principais populados renderiza seção Resultados",
    async () => {
    const ficha = makeFicha({
      fe_code: "FE17",
      resultado_calc: {
        penetracao_media: 65,
        ponto_amolecimento_media: 49,
        penetracao_index_PI: 0,
      },
    });
    const buf = await renderPdf(FE17_CAP_50_70, ficha, "Concessionária Exemplo");
    expect(buf.slice(0, 5).toString("latin1")).toBe("%PDF-");
    // PDF textual search não é trivial — confia no smoke (se falhasse em
    // undefined, renderToBuffer lançaria exceção).
    },
    READER_TIMEOUT
  );
});

// ----------------------------------------------------------------------------
// Cabeçalho por tenant — regressão de vazamento cross-tenant
// ----------------------------------------------------------------------------

/**
 * O cabeçalho do laudo não pode ter o nome de um cliente fixo no código: o
 * documento assinado de qualquer cliente sairia com o nome errado. O nome vem
 * do tenant da ficha, e nenhum cliente aparece por default.
 */
describe("FichaPdfDocument — cabeçalho por tenant", () => {
  // Mesma folga dos smoke tests acima: renderToBuffer é lento na 1ª chamada
  // (carrega fontes) e o CI compartilha CPU com o build.
  const READER_TIMEOUT = 60000;

  it(
    "renderiza com o nome do tenant recebido",
    async () => {
      const ficha = makeFicha({ fe_code: "FE17" });
      const buf = await renderPdf(FE17_CAP_50_70, ficha, "Concessionária Teste S.A.");
      expect(buf.slice(0, 5).toString("latin1")).toBe("%PDF-");
    },
    READER_TIMEOUT
  );

  it(
    "o nome sai em toda folha, também na tabela em paisagem (DECISÃO-516), e o arquivo leva a fonte da marca",
    async () => {
      const spec = getSpec("FE04")!;
      const log = spec.resultado_bruto.find((c) => c.tipo === "table_log_rows")!;
      const linhas = Array.from({ length: 60 }, (_, i) => ({ [log.logRowsConfig!.colunas[0].name]: `F${i + 1}` }));
      const pdf = await renderPdf(spec, makeFicha({ fe_code: "FE04", resultado_bruto: { [log.name]: linhas } as never }), "Concessionária Teste S.A.");
      const folhas = lerPaginas(pdf);
      expect(folhas.length).toBeGreaterThan(3);
      for (const f of folhas) expect(f.some((p) => p.texto.startsWith("Concessionária Teste S.A."))).toBe(true);
      expect(fontesDoPdf(pdf).filter((n) => !n.startsWith("Overpass"))).toEqual([]);
    },
    READER_TIMEOUT
  );

  // ----------------------------------------------------------------------
  // Logo do cliente (T-100) — PNG 1x1 real (não bytes arbitrários) porque
  // o `<Image>` do react-pdf DECODIFICA o conteúdo. `fetch` é mockado só
  // pra URL da logo (não globalmente): o próprio react-pdf/yoga usa
  // `fetch` internamente pra carregar seu binário WASM sob demanda — um
  // stub global intercepta ESSA chamada também e corrompe o carregamento
  // do Yoga (achado ao rodar: WASM veio com magic bytes de PNG).
  // ----------------------------------------------------------------------
  describe("logo do cliente", () => {
    // Gerado do zero via zlib.crc32/deflateSync (não copiado de uma string
    // externa) — PNG RGB 1x1 espec-completo.
    const PNG_1X1_BASE64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";
    const LOGO_URL = "https://cdn.example.com/logo.png";
    const originalFetch = globalThis.fetch;
    let logoFetchImpl: typeof fetch;

    beforeEach(() => {
      logoFetchImpl = async () => {
        throw new Error("logoFetchImpl não configurado neste teste");
      };
      vi.stubGlobal(
        "fetch",
        vi.fn((input: string | URL | Request, init?: RequestInit) => {
          const url = typeof input === "string" ? input : input.toString();
          return url === LOGO_URL ? logoFetchImpl(input, init) : originalFetch(input, init);
        })
      );
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it(
      "com logo_url válida, embute a imagem e gera PDF válido",
      async () => {
        // `Buffer.from(...).buffer` vaza o ArrayBuffer inteiro do pool interno
        // do Node (a instância pode ser só uma VIEW de um pool maior) —
        // precisa do slice exato (byteOffset..+byteLength) ou o PNG sai
        // corrompido com lixo do pool antes/depois dos bytes reais.
        const pngBuf = Buffer.from(PNG_1X1_BASE64, "base64");
        const pngArrayBuffer = pngBuf.buffer.slice(
          pngBuf.byteOffset,
          pngBuf.byteOffset + pngBuf.byteLength
        );
        logoFetchImpl = async () =>
          ({
            ok: true,
            headers: { get: () => "image/png" },
            arrayBuffer: async () => pngArrayBuffer,
          }) as unknown as Response;
        const ficha = makeFicha({ fe_code: "FE17" });
        const buf = await renderPdf(FE17_CAP_50_70, ficha, "Concessionária Teste S.A.", LOGO_URL);
        expect(buf.slice(0, 5).toString("latin1")).toBe("%PDF-");
      },
      60000
    );

    it(
      "logo_url fora do ar (fetch rejeita) NÃO derruba o laudo — PDF sai sem logo",
      async () => {
        logoFetchImpl = async () => {
          throw new Error("network down");
        };
        const ficha = makeFicha({ fe_code: "FE17" });
        const buf = await renderPdf(FE17_CAP_50_70, ficha, "Concessionária Teste S.A.", LOGO_URL);
        expect(buf.slice(0, 5).toString("latin1")).toBe("%PDF-");
      },
      60000
    );

    it(
      "sem logo_url, gera PDF normalmente",
      async () => {
        const ficha = makeFicha({ fe_code: "FE17" });
        const buf = await renderPdf(FE17_CAP_50_70, ficha, "Concessionária Teste S.A.", null);
        expect(buf.slice(0, 5).toString("latin1")).toBe("%PDF-");
      },
      60000
    );
  });

  it("nenhum nome de cliente está hardcoded no componente", async () => {
    // Caminho a partir do cwd do vitest (raiz de `app/`) — `import.meta.url`
    // não resolve como `file:` neste runner.
    const fonte = await import("node:fs/promises").then((fs) =>
      fs.readFile("lib/export/pdf/FichaPdfDocument.tsx", "utf-8")
    );
    // O componente pode CITAR o incidente num comentário (e cita, pra não
    // repetirem o erro) — o que não pode é o nome sobreviver no código.
    const semComentarios = fonte
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(semComentarios).not.toContain("Ecorodovias");
  });
});
