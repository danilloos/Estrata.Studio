/**
 * Testes do GradeSidebar (T-40.B Phase 2b).
 *
 * Valida:
 *   - Renderização vazia quando outputs_principais undefined
 *   - Lista de outputs principais em ordem do catálogo
 *   - StatusBadge por severidade (erro/alerta/aprovado/rascunho)
 *   - Valor null exibe "—" e badge rascunho
 *   - Fallback de erros limitado a 5 itens
 *   - Botão Validar hidden quando status !== "em_ensaio"
 *   - Botão Validar disabled quando há erros bloqueantes
 *   - Botão Validar hidden quando podeValidar=false (role gate)
 *   - Action chamada via FormData
 *   - Erro inline exibido quando action retorna !ok
 *   - formatValue para tipos variados
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { GradeSidebar } from "../GradeSidebar";
import type {
  FichaSpec,
  Inconsistencia,
  Severidade,
} from "@/lib/domain/ficha_catalogo/_types";
import type { FichaStatus } from "@/lib/ficha/status";

// Mock da action server-side.
vi.mock("@/app/(operacao)/fichas/actions", () => ({
  updateFichaStatusAction: vi.fn(async (_prev: unknown, _formData: FormData) => {
    return { ok: true as const, fichaId: "ficha-1" };
  }),
}));

import { updateFichaStatusAction } from "@/app/(operacao)/fichas/actions";

const baseSpec: FichaSpec = {
  fe_code: "FE02",
  familia: "solos_agregados",
  titulo: "Compactação + ISC/CBR",
  norma_principal: "DNIT 164/2013-ME",
  descricao_brief: "Test spec",
  regras_r: [],
  atributos: [],
  resultado_bruto: [
    { name: "isc_cbr_classificacao", label: "Classificação ISC", tipo: "text" },
    { name: "comp_densidade_otima", label: "Densidade ótima", tipo: "number" },
    { name: "sem_label", label: "Sem valor", tipo: "number" },
  ],
  formulas: [
    {
      id: "f1",
      output: "isc_cbr_classificacao",
      formula_expr: "'A'",
      vars: [],
    },
    {
      id: "f2",
      output: "comp_densidade_otima",
      formula_expr: "1.85",
      vars: [],
    },
    {
      id: "f3",
      output: "outro_output_nao_principal",
      formula_expr: "100",
      vars: [],
    },
  ],
  outputs_principais: [
    "isc_cbr_classificacao",
    "comp_densidade_otima",
    "sem_label",
  ],
};

function makeInconsistencia(
  campo: string,
  severidade: Severidade,
  mensagem = "msg"
): Inconsistencia {
  return { campo, severidade, mensagem };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GradeSidebar — renderização vazia", () => {
  it("retorna null quando spec.outputs_principais undefined E sem inconsistencias", () => {
    const specSemOutputs: FichaSpec = { ...baseSpec, outputs_principais: undefined };
    const { container } = render(
      <GradeSidebar
        spec={specSemOutputs}
        resultadoCalc={{}}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it("retorna null quando outputs_principais é array vazio E sem fallback erros", () => {
    const specVazio: FichaSpec = { ...baseSpec, outputs_principais: [] };
    const { container } = render(
      <GradeSidebar
        spec={specVazio}
        resultadoCalc={{}}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it("renderiza quando outputs_principais vazio MAS há fallback erros", () => {
    const specVazio: FichaSpec = { ...baseSpec, outputs_principais: [] };
    const { container } = render(
      <GradeSidebar
        spec={specVazio}
        resultadoCalc={{}}
        inconsistencias={[
          makeInconsistencia("outro_output_nao_principal", "erro"),
        ]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    expect(container.querySelector("[data-grade-sidebar]")).toBeTruthy();
  });
});

describe("GradeSidebar — lista de outputs principais", () => {
  it("renderiza items em ordem do catálogo", () => {
    render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{
          isc_cbr_classificacao: "A",
          comp_densidade_otima: 1.85,
        }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const items = screen.getAllByText(/Classificação|Densidade|Sem valor/);
    expect(items).toHaveLength(3);
    // Ordem: classificação, densidade, sem_label
    expect(items[0].textContent).toMatch(/Classificação/);
    expect(items[1].textContent).toMatch(/Densidade/);
    expect(items[2].textContent).toMatch(/Sem valor/);
  });

  it("usa label do campo (resultado_bruto) quando disponível", () => {
    render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{ isc_cbr_classificacao: "A" }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    expect(screen.getByText("Classificação ISC")).toBeInTheDocument();
  });

  it("fallback de label: usa formula.output quando campo não existe", () => {
    const spec: FichaSpec = {
      ...baseSpec,
      resultado_bruto: [], // sem campo com nome `outro_output`
      outputs_principais: ["outro_output_nao_principal"],
    };
    render(
      <GradeSidebar
        spec={spec}
        resultadoCalc={{ outro_output_nao_principal: 42 }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    // T-283 F8: último recurso = nome sem "_", igual ao Excel e ao laudo (`rotuloDaSaida`).
    expect(screen.getByText("outro output nao principal")).toBeInTheDocument();
  });

  it("fallback de label: usa nome direto quando não há campo nem formula", () => {
    const spec: FichaSpec = {
      ...baseSpec,
      outputs_principais: ["campo_desconhecido"],
    };
    render(
      <GradeSidebar
        spec={spec}
        resultadoCalc={{ campo_desconhecido: 42 }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    expect(screen.getByText("campo desconhecido")).toBeInTheDocument();
  });
});

describe("GradeSidebar — StatusBadge por severidade", () => {
  // T-283 F8 (D-C), mudança de propósito: valor comum (texto ou número) não ganha mais selo "Aprovado";
  // só veredito (`*_status`) ganha. Antes, um "0" que significava "não atende" saía com selo verde.
  it("valor comum presente E sem inconsistencias: sem selo de aprovação", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{ isc_cbr_classificacao: "A" }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const item = container.querySelector('[data-output-name="isc_cbr_classificacao"]');
    expect(item?.querySelector('[data-status="aprovado"]')).toBeNull();
    expect(item?.querySelector("[data-status]")).toBeNull();
  });

  it("T-227 S3d: output *_status com 0 = badge reprovado; com 1 = aprovado", () => {
    const spec: FichaSpec = { ...baseSpec, outputs_principais: ["fe17_status", "pen_status"] };
    const { container } = render(
      <GradeSidebar
        spec={spec}
        resultadoCalc={{ fe17_status: 0, pen_status: 1 }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const reprovado = container.querySelector('[data-output-name="fe17_status"]');
    expect(reprovado?.querySelector('[data-status="reprovado"]')).toBeTruthy();
    const aprovado = container.querySelector('[data-output-name="pen_status"]');
    expect(aprovado?.querySelector('[data-status="aprovado"]')).toBeTruthy();
  });

  it("T-227 S3d.5: output *_avaliados (contagem) não ganha selo", () => {
    const spec: FichaSpec = { ...baseSpec, outputs_principais: ["fe17_avaliados", "fe17_status"] };
    const { container } = render(
      <GradeSidebar
        spec={spec}
        resultadoCalc={{ fe17_avaliados: 7, fe17_status: 1 }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const contagem = container.querySelector('[data-output-name="fe17_avaliados"]');
    expect(contagem?.textContent).toContain("7");
    expect(contagem?.querySelector("[data-status]")).toBeNull();
    expect(container.querySelector('[data-output-name="fe17_status"] [data-status="aprovado"]')).toBeTruthy();
  });

  it("badge rascunho quando valor null", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{ isc_cbr_classificacao: null }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const item = container.querySelector('[data-output-name="isc_cbr_classificacao"]');
    expect(item?.querySelector('[data-status="rascunho"]')).toBeTruthy();
  });

  it("badge rascunho quando valor undefined", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{}}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const item = container.querySelector('[data-output-name="isc_cbr_classificacao"]');
    expect(item?.querySelector('[data-status="rascunho"]')).toBeTruthy();
  });

  it("badge bloqueado quando há inconsistencia erro no campo", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{ isc_cbr_classificacao: "A" }}
        inconsistencias={[
          makeInconsistencia("isc_cbr_classificacao", "erro"),
        ]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const item = container.querySelector('[data-output-name="isc_cbr_classificacao"]');
    expect(item?.querySelector('[data-status="bloqueado"]')).toBeTruthy();
  });

  it("badge atencao quando há inconsistencia alerta no campo", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{ isc_cbr_classificacao: "A" }}
        inconsistencias={[
          makeInconsistencia("isc_cbr_classificacao", "alerta"),
        ]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const item = container.querySelector('[data-output-name="isc_cbr_classificacao"]');
    expect(item?.querySelector('[data-status="atencao"]')).toBeTruthy();
  });

  it("valor null exibe '—'", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{}}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const values = container.querySelectorAll("[data-output-value]");
    expect(values[0].textContent).toBe("—");
  });
});

describe("GradeSidebar — fallback de erros", () => {
  it("filtra inconsistencias em formula_output não listados em outputs_principais", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{}}
        inconsistencias={[
          makeInconsistencia("outro_output_nao_principal", "erro", "Fora do range"),
        ]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const fallback = container.querySelector("[data-sidebar-fallback-erros]");
    expect(fallback).toBeTruthy();
    expect(fallback?.textContent).toMatch(/outro_output_nao_principal/);
    expect(fallback?.textContent).toMatch(/Fora do range/);
  });

  it("limita fallback a 5 itens (com indicação '+')", () => {
    const spec: FichaSpec = {
      ...baseSpec,
      outputs_principais: [],
      formulas: Array.from({ length: 7 }, (_, i) => ({
        id: `f${i}`,
        output: `output_${i}`,
        formula_expr: "1",
        vars: [],
      })),
    };
    const inconsistencias: Inconsistencia[] = Array.from({ length: 7 }, (_, i) =>
      makeInconsistencia(`output_${i}`, "erro", `err${i}`)
    );
    const { container } = render(
      <GradeSidebar
        spec={spec}
        resultadoCalc={{}}
        inconsistencias={inconsistencias}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const fallback = container.querySelector("[data-sidebar-fallback-erros]");
    // Indica "5+" (limite + indicador)
    expect(fallback?.textContent).toMatch(/Outros erros \(5\+\)/);
    // Apenas 5 itens listados
    const items = fallback?.querySelectorAll("li");
    expect(items?.length).toBe(5);
  });

  it("não inclui inconsistencias de campos que NÃO são formula_output", () => {
    const spec: FichaSpec = {
      ...baseSpec,
      outputs_principais: [],
    };
    const { container } = render(
      <GradeSidebar
        spec={spec}
        resultadoCalc={{}}
        inconsistencias={[
          makeInconsistencia("campo_input_qualquer", "erro"), // NÃO é formula_output
        ]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    // Sem items E sem fallback → sidebar não renderiza
    expect(container.firstChild).toBeNull();
  });
});

describe("GradeSidebar — botão Validar", () => {
  it("renderiza botão Validar quando status=em_ensaio E podeValidar=true", () => {
    render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{}}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    expect(screen.getByText("Validar ficha")).toBeInTheDocument();
  });

  it("não renderiza botão quando status !== em_ensaio (mesmo se podeValidar)", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{}}
        inconsistencias={[]}
        status="rascunho"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    expect(container.querySelector("[data-validar-form]")).toBeNull();
  });

  it("não renderiza botão quando status=em_ensaio mas podeValidar=false (role gate)", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{}}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={false}
        fichaId="ficha-1"
      />
    );
    expect(container.querySelector("[data-validar-form]")).toBeNull();
  });

  it("botão disabled quando há erros bloqueantes", () => {
    render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{}}
        inconsistencias={[
          makeInconsistencia("isc_cbr_classificacao", "erro"),
        ]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const btn = screen.getByText("Validar ficha") as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.title).toMatch(/1 erro/);
  });

  it("botão habilitado quando há apenas alertas (não bloqueantes)", () => {
    render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{}}
        inconsistencias={[
          makeInconsistencia("isc_cbr_classificacao", "alerta"),
        ]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const btn = screen.getByText("Validar ficha") as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
  });

  it("hidden inputs fichaId e novoStatus=validado estão no form", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{}}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-abc"
      />
    );
    const form = container.querySelector("[data-validar-form]") as HTMLFormElement;
    expect(form.querySelector('input[name="fichaId"]')?.getAttribute("value")).toBe(
      "ficha-abc"
    );
    expect(
      form.querySelector('input[name="novoStatus"]')?.getAttribute("value")
    ).toBe("validado");
  });

  // 2026-08-29: justificativa técnica (≥20 chars) entrou como obrigatória
  // (DS §6.3 "validar ficha" é ação irreversível).
  it("textarea de justificativa tem required + minLength=20", () => {
    render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{}}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-xyz"
      />
    );
    const ta = document.querySelector(
      "[data-validar-justificativa]"
    ) as HTMLTextAreaElement;
    expect(ta.required).toBe(true);
    expect(ta.minLength).toBe(20);
  });

  it("submit do form invoca updateFichaStatusAction com FormData (incluindo justificativa)", async () => {
    render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{}}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-xyz"
      />
    );
    fireEvent.change(
      document.querySelector("[data-validar-justificativa]")!,
      { target: { value: "Todos os parâmetros dentro da faixa de aceitação." } }
    );
    const btn = screen.getByText("Validar ficha");
    fireEvent.click(btn);
    await waitFor(() => {
      expect(updateFichaStatusAction).toHaveBeenCalled();
    });
    const call = (updateFichaStatusAction as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0];
    const formData: FormData = call[1];
    expect(formData.get("fichaId")).toBe("ficha-xyz");
    expect(formData.get("novoStatus")).toBe("validado");
    expect(String(formData.get("justificativa") ?? "").length).toBeGreaterThanOrEqual(
      20
    );
  });

  it("exibe erro inline quando action retorna !ok", async () => {
    (updateFichaStatusAction as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: false,
      error: "Role insuficiente",
    });
    render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{}}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    fireEvent.change(
      document.querySelector("[data-validar-justificativa]")!,
      { target: { value: "Todos os parâmetros dentro da faixa de aceitação." } }
    );
    fireEvent.click(screen.getByText("Validar ficha"));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByRole("alert").textContent).toMatch(/Role insuficiente/);
  });
});

describe("GradeSidebar — formatValue", () => {
  it("número com casas decimais é formatado (sem trailing zeros)", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{ isc_cbr_classificacao: 1.85 }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const value = container.querySelector(
      '[data-output-name="isc_cbr_classificacao"] [data-output-value]'
    );
    // D-03c: decimal em pt-BR (vírgula).
    expect(value?.textContent).toBe("1,85");
  });

  it("número inteiro mantém formato", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{ isc_cbr_classificacao: 42 }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const value = container.querySelector(
      '[data-output-name="isc_cbr_classificacao"] [data-output-value]'
    );
    expect(value?.textContent).toBe("42");
  });

  it("NaN exibe '—'", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{ isc_cbr_classificacao: NaN }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const value = container.querySelector(
      '[data-output-name="isc_cbr_classificacao"] [data-output-value]'
    );
    expect(value?.textContent).toBe("—");
  });

  it("Infinity exibe '—'", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{ isc_cbr_classificacao: Infinity }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const value = container.querySelector(
      '[data-output-name="isc_cbr_classificacao"] [data-output-value]'
    );
    expect(value?.textContent).toBe("—");
  });

  it("string é exibida diretamente", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{ isc_cbr_classificacao: "A" }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const value = container.querySelector(
      '[data-output-name="isc_cbr_classificacao"] [data-output-value]'
    );
    expect(value?.textContent).toBe("A");
  });

  it("boolean exibe 'Sim'/'Não'", () => {
    const { container } = render(
      <GradeSidebar
        spec={baseSpec}
        resultadoCalc={{ isc_cbr_classificacao: true }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const value = container.querySelector(
      '[data-output-name="isc_cbr_classificacao"] [data-output-value]'
    );
    expect(value?.textContent).toBe("Sim");
  });
});

// Proveniência normativa (revisão 2026-08-29). O sidebar é ONDE os valores
// calculados aparecem — o auditor via o número mas não a origem. Agora o
// tooltip carrega fórmula + fonte + nota, direto do `FichaSpec`.
describe("GradeSidebar — proveniência para auditoria", () => {
  const specComProveniencia: FichaSpec = {
    ...baseSpec,
    formulas: [
      {
        id: "f1",
        output: "isc_cbr_classificacao",
        formula_expr: "isc_cbr_media >= 80 ? 1 : 2",
        vars: [],
        norma: "DNIT 172/2016-ME §7",
        nota: "ISC adotado é o maior entre 0,1\" e 0,2\".",
      },
      { id: "f2", output: "comp_densidade_otima", formula_expr: "1.85", vars: [] },
    ],
  };

  it("output calculado expõe fórmula, fonte e nota no title", () => {
    const { container } = render(
      <GradeSidebar
        spec={specComProveniencia}
        resultadoCalc={{ isc_cbr_classificacao: 1 }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const li = container.querySelector(
      '[data-output-name="isc_cbr_classificacao"]'
    );
    const title = li?.getAttribute("title") ?? "";
    expect(title).toContain("isc_cbr_media >= 80");
    expect(title).toContain("DNIT 172/2016-ME §7");
    expect(title).toContain("maior entre");
  });

  it("fórmula sem norma/nota ainda expõe a expressão", () => {
    const { container } = render(
      <GradeSidebar
        spec={specComProveniencia}
        resultadoCalc={{ comp_densidade_otima: 1.85 }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const li = container.querySelector(
      '[data-output-name="comp_densidade_otima"]'
    );
    expect(li?.getAttribute("title")).toContain("= 1.85");
  });

  it("tooltip do campo de entrada tem precedência sobre o da fórmula", () => {
    const specComTooltipDeCampo: FichaSpec = {
      ...specComProveniencia,
      resultado_bruto: [
        {
          name: "isc_cbr_classificacao",
          label: "Classificação ISC",
          tipo: "text",
          tooltip: "Tooltip do campo vence",
        },
      ],
    };
    const { container } = render(
      <GradeSidebar
        spec={specComTooltipDeCampo}
        resultadoCalc={{ isc_cbr_classificacao: 1 }}
        inconsistencias={[]}
        status="em_ensaio"
        podeValidar={true}
        fichaId="ficha-1"
      />
    );
    const li = container.querySelector(
      '[data-output-name="isc_cbr_classificacao"]'
    );
    expect(li?.getAttribute("title")).toBe("Tooltip do campo vence");
  });
});
