/**
 * Testes de `updateFichaBodyAction` — foco no gate de campo TRAVADO (T-80).
 *
 * Motivo do arquivo existir: o `travado` desabilita o input na grade, mas a
 * trava real precisa estar no servidor (senão bastaria um POST direto pra
 * contornar). Mesma exigência de defense in depth que
 * `isFichaStatusTerminal` já cumpria — achado do code-audit 2026-08-20.
 *
 * O catálogo real ainda não tem nenhum campo `travado`, então a spec é
 * mockada aqui: o que está sob teste é o GATE, não o catálogo.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { revalidatePath } from "next/cache";
import { updateFichaBodyAction, type UpdateFichaBodyState } from "../actions";
import type { FichaSpec } from "@/lib/domain/ficha_catalogo/_types";
import { FE19_DUI } from "@/lib/domain/ficha_catalogo/FE19_dui";
import { FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";

const requireUserMock = vi.fn();
const requireActiveObraMock = vi.fn();
vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  podePreencherFicha: vi.fn().mockResolvedValue(true),
  requireObraDaFicha: () => requireActiveObraMock(),
  requireUser: () => requireUserMock(),
  requireActiveObra: () => requireActiveObraMock(),
}));

const updateFichaBodyMock = vi.fn();
// Ficha já salva (corpo anterior), lida para distinguir valor alterado de valor intocado.
const getFichaByIdMock = vi.fn().mockResolvedValue(null);
vi.mock("@/lib/ficha/queries", () => ({
  updateFichaBody: (...args: unknown[]) => updateFichaBodyMock(...args),
  getFichaById: (...args: unknown[]) => getFichaByIdMock(...args),
}));

const getSpecMock = vi.fn();
vi.mock("@/lib/domain/ficha_catalogo/_helpers", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/domain/ficha_catalogo/_helpers")
  >();
  return { ...actual, getSpec: (...args: unknown[]) => getSpecMock(...args) };
});

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const contextoGmmMock = vi.fn();
vi.mock("@/lib/ficha/gmm_leitura", () => ({ contextoGmm: (...a: unknown[]) => contextoGmmMock(...a) }));
vi.mock("@/lib/ficha/traco", () => ({ updateFichaTraco: vi.fn() }));

// T-182: a action resolve limites pelo dispatcher por ficha (`ficha_gates`),
// não mais direto nos leitores por ficha (apagados na T-227) — mockar o módulo que a action importa,
// senão o mock para de interceptar em silêncio (lição 2026-09-14).
const getLimitesFichaFlatValuesMock = vi.fn();
vi.mock("@/lib/limite_aceite/ficha_gates", () => ({
  getLimitesFichaFlatValues: (...args: unknown[]) =>
    getLimitesFichaFlatValuesMock(...args),
}));

// S3a.4: valores de projeto vindos do traço (mock — o módulo real lê o banco).
const valoresDeProjetoDaFichaMock = vi.fn();
const brutoDeProjetoDaFichaMock = vi.fn();
const valoresDaFe02RefMock = vi.fn();
vi.mock("@/lib/ficha/valores_projeto", () => ({
  valoresDeProjetoDaFicha: (...args: unknown[]) => valoresDeProjetoDaFichaMock(...args),
  brutoDeProjetoDaFicha: (...args: unknown[]) => brutoDeProjetoDaFichaMock(...args),
  resolverFe02Ref: (...args: unknown[]) => valoresDaFe02RefMock(...args),
}));

const FICHA_ID = "11111111-1111-1111-1111-111111111111";

const SPEC_COM_TRAVADO: FichaSpec = {
  fe_code: "FE_TESTE",
  familia: "ligantes",
  titulo: "Spec de teste",
  norma_principal: "TEST",
  descricao_brief: "",
  regras_r: [],
  atributos: [],
  // `required: false` — este teste exercita o gate de travado, não a
  // validação de obrigatoriedade (que `buildZodSchema` já cobre à parte).
  resultado_bruto: [
    { name: "livre", label: "Campo livre", tipo: "number", required: false },
    {
      name: "constante",
      label: "Constante da norma",
      tipo: "number",
      required: false,
      travado: true,
    },
    {
      name: "depende",
      label: "Depende do livre",
      tipo: "number",
      required: false,
      travado: { ateExistir: "livre" },
    },
  ],
  formulas: [],
};

function buildFormData(resultadoBruto: Record<string, unknown>): FormData {
  const fd = new FormData();
  fd.set("fichaId", FICHA_ID);
  fd.set("feCode", "FE_TESTE");
  fd.set("status", "rascunho");
  fd.set("atributos", JSON.stringify({}));
  fd.set("resultado_bruto", JSON.stringify(resultadoBruto));
  return fd;
}

function expectFailure(state: UpdateFichaBodyState): string {
  if (state === null || state.ok) {
    throw new Error(`esperado falha, recebido: ${JSON.stringify(state)}`);
  }
  return state.error ?? "";
}

describe("updateFichaBodyAction — gate de campo travado (T-80)", () => {
  beforeEach(() => {
    requireUserMock.mockReset().mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockReset().mockResolvedValue("obra-1");
    updateFichaBodyMock.mockReset().mockResolvedValue({ id: FICHA_ID, versao: 2 });
    getSpecMock.mockReset().mockReturnValue(SPEC_COM_TRAVADO);
    getLimitesFichaFlatValuesMock.mockReset().mockResolvedValue({});
    valoresDeProjetoDaFichaMock.mockReset().mockResolvedValue({});
    valoresDaFe02RefMock.mockReset().mockResolvedValue({ valores: {}, invalida: false });
  });

  it("rejeita escrita em campo `travado: true`", async () => {
    const state = await updateFichaBodyAction(null, buildFormData({ constante: 99 }));
    expect(expectFailure(state)).toContain("Constante da norma");
    expect(updateFichaBodyMock).not.toHaveBeenCalled();
  });

  it("S4.11: ficha com lote revalida o detalhe do lote (resultado_calc muda a média)", async () => {
    const LOTE = "22222222-2222-2222-2222-222222222222";
    updateFichaBodyMock.mockResolvedValue({ id: FICHA_ID, versao: 2, loteId: LOTE });
    await updateFichaBodyAction(null, buildFormData({ livre: 12 }));
    expect(vi.mocked(revalidatePath)).toHaveBeenCalledWith(`/lotes/${LOTE}`);
  });

  it("aceita escrita em campo livre", async () => {
    const state = await updateFichaBodyAction(null, buildFormData({ livre: 12 }));
    expect(state?.ok).toBe(true);
    expect(updateFichaBodyMock).toHaveBeenCalledTimes(1);
  });

  it("rejeita `travado: {ateExistir}` enquanto o pré-requisito está vazio", async () => {
    const state = await updateFichaBodyAction(null, buildFormData({ depende: 5 }));
    expect(expectFailure(state)).toContain("Depende do livre");
    expect(updateFichaBodyMock).not.toHaveBeenCalled();
  });

  it("aceita `travado: {ateExistir}` quando o pré-requisito veio junto", async () => {
    const state = await updateFichaBodyAction(
      null,
      buildFormData({ livre: 10, depende: 5 })
    );
    expect(state?.ok).toBe(true);
  });

  it("estado terminal continua bloqueado antes mesmo do gate de travado", async () => {
    const fd = buildFormData({ livre: 1 });
    fd.set("status", "validado");
    const state = await updateFichaBodyAction(null, fd);
    expect(expectFailure(state)).toContain("terminal");
    expect(updateFichaBodyMock).not.toHaveBeenCalled();
  });

  it("delega ao dispatcher por ficha com o feCode recebido (FE sem gate → {})", async () => {
    const state = await updateFichaBodyAction(null, buildFormData({ livre: 1 }));
    expect(getLimitesFichaFlatValuesMock).toHaveBeenCalledWith("FE_TESTE", "obra-1", undefined);
    expect(state?.ok).toBe(true);
  });
});

// ----------------------------------------------------------------------------
// T-91 — limites configuráveis do FE20 injetados server-side antes do calcular
// ----------------------------------------------------------------------------

const SPEC_FE20_MINIMA: FichaSpec = {
  fe_code: "FE20",
  familia: "misturas_asfalticas",
  titulo: "FE20 minimal (teste T-91)",
  norma_principal: "TEST",
  descricao_brief: "",
  regras_r: [],
  atributos: [],
  resultado_bruto: [
    { name: "entrada", label: "Entrada", tipo: "number", required: false },
  ],
  formulas: [
    {
      id: "TESTE_soma_limite",
      output: "saida_teste",
      formula_expr: "entrada + lim_teste_gate",
      vars: [
        { campo: "entrada", descricao: "Entrada" },
        { campo: "lim_teste_gate", descricao: "Limite configurável (mock)" },
      ],
      norma: "teste",
    },
  ],
};

function buildFormDataFE20(resultadoBruto: Record<string, unknown>): FormData {
  const fd = new FormData();
  fd.set("fichaId", FICHA_ID);
  fd.set("feCode", "FE20");
  fd.set("status", "rascunho");
  fd.set("atributos", JSON.stringify({}));
  fd.set("resultado_bruto", JSON.stringify(resultadoBruto));
  return fd;
}

describe("updateFichaBodyAction — T-91 wiring de limites configuráveis (FE20)", () => {
  beforeEach(() => {
    requireUserMock.mockReset().mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockReset().mockResolvedValue("obra-1");
    updateFichaBodyMock.mockReset().mockResolvedValue({ id: FICHA_ID, versao: 1 });
    getSpecMock.mockReset().mockReturnValue(SPEC_FE20_MINIMA);
    getLimitesFichaFlatValuesMock.mockReset().mockResolvedValue({ lim_teste_gate: 42 });
  });

  it("resolve getLimitesFichaFlatValues(feCode, obraId) e mescla no calcular server-side", async () => {
    const state = await updateFichaBodyAction(null, buildFormDataFE20({ entrada: 8 }));

    expect(getLimitesFichaFlatValuesMock).toHaveBeenCalledWith("FE20", "obra-1", undefined);
    expect(state?.ok).toBe(true);
    const [, , payload] = updateFichaBodyMock.mock.calls[0] as [
      unknown,
      unknown,
      { resultado_calc: Record<string, unknown> },
    ];
    expect(payload.resultado_calc.saida_teste).toBe(50); // 8 + 42
  });
});

// ----------------------------------------------------------------------------
// T-182 revisão final — limite configurado vence valor `lim_*` vindo do cliente
// ----------------------------------------------------------------------------
//
// Spec mínima com a fórmula REAL do status do FE19 (`dui_pct >= lim_dui_rrt_min`)
// e `dui_pct` como entrada direta: o que está sob teste é a ordem do merge na
// action, não a cadeia de médias do FE19 (coberta em FE19_dui.test.ts).

const FORMULA_DUI_STATUS = FE19_DUI.formulas.find((f) => f.output === "dui_status");
if (!FORMULA_DUI_STATUS) throw new Error("FE19 sem fórmula dui_status");

const SPEC_FE19_STATUS: FichaSpec = {
  fe_code: "FE19",
  familia: "misturas_asfalticas",
  titulo: "FE19 minimal (teste limites vencem cliente)",
  norma_principal: "TEST",
  descricao_brief: "",
  regras_r: [],
  atributos: [],
  resultado_bruto: [
    { name: "dui_pct", label: "RRT", tipo: "number", required: false },
  ],
  formulas: [FORMULA_DUI_STATUS],
};

describe("updateFichaBodyAction — limites configurados vencem o cliente (T-182)", () => {
  beforeEach(() => {
    requireUserMock.mockReset().mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockReset().mockResolvedValue("obra-1");
    updateFichaBodyMock.mockReset().mockResolvedValue({ id: FICHA_ID, versao: 3 });
    getSpecMock.mockReset().mockReturnValue(SPEC_FE19_STATUS);
    getLimitesFichaFlatValuesMock.mockReset().mockResolvedValue({ lim_dui_rrt_min: 70 });
  });

  it("lim_dui_rrt_min forjado em atributos/resultado_bruto não aprova RRT 60", async () => {
    const fd = new FormData();
    fd.set("fichaId", FICHA_ID);
    fd.set("feCode", "FE19");
    fd.set("status", "rascunho");
    fd.set("atributos", JSON.stringify({ lim_dui_rrt_min: 0 }));
    fd.set("resultado_bruto", JSON.stringify({ dui_pct: 60, lim_dui_rrt_min: 0 }));

    const state = await updateFichaBodyAction(null, fd);

    expect(getLimitesFichaFlatValuesMock).toHaveBeenCalledWith("FE19", "obra-1", undefined);
    expect(state?.ok).toBe(true);
    const [, , payload] = updateFichaBodyMock.mock.calls[0] as [
      unknown,
      unknown,
      { resultado_calc: Record<string, unknown> },
    ];
    // Com o limite do servidor (70): 60 < 70 → reprovado. Se o valor do
    // cliente (0) vencesse o merge, daria 1 — aprovação forjada.
    expect(payload.resultado_calc.dui_status).toBe(0);
  });
});

// T-204: toda ficha nasce com `resultado_bruto: {}` (wizard) e a grade salva
// a cada célula — exigir os obrigatórios no auto-save travava a 1ª digitação.
const SPEC_OBRIGATORIOS: FichaSpec = {
  ...SPEC_COM_TRAVADO,
  resultado_bruto: [
    { name: "massa_a", label: "Massa A", tipo: "number", min: 0 },
    { name: "massa_b", label: "Massa B", tipo: "number", min: 0 },
    { name: "obs", label: "Observação", tipo: "text" },
  ],
};

describe("updateFichaBodyAction — rascunho parcial salva (T-204)", () => {
  beforeEach(() => {
    requireUserMock.mockReset().mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockReset().mockResolvedValue("obra-1");
    updateFichaBodyMock.mockReset().mockResolvedValue({ id: FICHA_ID, versao: 2 });
    getSpecMock.mockReset().mockReturnValue(SPEC_OBRIGATORIOS);
    getLimitesFichaFlatValuesMock.mockReset().mockResolvedValue({});
  });

  it("salva com só uma célula preenchida, sem inventar valor nas vazias", async () => {
    const state = await updateFichaBodyAction(null, buildFormData({ massa_a: 12.5 }));
    expect(state?.ok).toBe(true);
    expect(updateFichaBodyMock.mock.calls[0][2].resultado_bruto).toEqual({ massa_a: 12.5 });
  });

  it("célula apagada (null ou texto vazio) não vira zero", async () => {
    const state = await updateFichaBodyAction(
      null,
      buildFormData({ massa_a: 3, massa_b: null, obs: "" })
    );
    expect(state?.ok).toBe(true);
    expect(updateFichaBodyMock.mock.calls[0][2].resultado_bruto).toEqual({ massa_a: 3 });
  });

  it("valor preenchido fora da faixa continua recusado", async () => {
    const state = await updateFichaBodyAction(null, buildFormData({ massa_a: -1 }));
    // P-16: a mensagem traz o rótulo do campo, não o código interno.
    const erro = expectFailure(state);
    expect(erro).toContain("Massa A");
    expect(erro).not.toContain("massa_a");
    expect(updateFichaBodyMock).not.toHaveBeenCalled();
  });

  it("texto em campo numérico continua recusado", async () => {
    const state = await updateFichaBodyAction(null, buildFormData({ massa_a: "abc" }));
    const erro = expectFailure(state);
    expect(erro).toContain("Massa A");
    expect(erro).not.toContain("massa_a");
  });
});

describe("updateFichaBodyAction — versão esperada (T-196)", () => {
  beforeEach(() => {
    requireUserMock.mockReset().mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockReset().mockResolvedValue("obra-1");
    getSpecMock.mockReset().mockReturnValue(SPEC_COM_TRAVADO);
    getLimitesFichaFlatValuesMock.mockReset().mockResolvedValue({});
  });

  it("repassa a versão do cliente e devolve o conflito", async () => {
    updateFichaBodyMock.mockReset().mockResolvedValue({ error: "Ficha alterada por outra pessoa.", conflito: true });
    const fd = buildFormData({ livre: 1 });
    fd.set("versao", "4");
    const state = await updateFichaBodyAction(null, fd);
    expect(updateFichaBodyMock.mock.calls[0][3]).toBe(4);
    expect(state).toEqual({ ok: false, error: "Ficha alterada por outra pessoa.", conflito: true });
  });

  it("sem versão no FormData não filtra (compatibilidade)", async () => {
    updateFichaBodyMock.mockReset().mockResolvedValue({ id: FICHA_ID, versao: 2 });
    await updateFichaBodyAction(null, buildFormData({ livre: 1 }));
    expect(updateFichaBodyMock.mock.calls[0][3]).toBeUndefined();
  });
});

// ----------------------------------------------------------------------------
// T-192b — variante removida do catálogo é recusada; defaults de select semeados
// ----------------------------------------------------------------------------

describe("updateFichaBodyAction — variante removida do catálogo (T-192b)", () => {
  beforeEach(async () => {
    // Catálogo REAL: o que está sob teste é o fallback silencioso do `getSpec`
    // para a base quando o código da variante não existe mais.
    const actual = await vi.importActual<
      typeof import("@/lib/domain/ficha_catalogo/_helpers")
    >("@/lib/domain/ficha_catalogo/_helpers");
    requireUserMock.mockReset().mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockReset().mockResolvedValue("obra-1");
    updateFichaBodyMock.mockReset().mockResolvedValue({ id: FICHA_ID, versao: 4 });
    getSpecMock
      .mockReset()
      .mockImplementation((...args: unknown[]) =>
        actual.getSpec(...(args as Parameters<typeof actual.getSpec>))
      );
    getLimitesFichaFlatValuesMock.mockReset().mockResolvedValue({});
  });

  it("FE20 com variante antiga `b_dnit` é recusada e nada é persistido", async () => {
    const fd = buildFormDataFE20({});
    fd.set("variante", "b_dnit");

    const state = await updateFichaBodyAction(null, fd);

    const erro = expectFailure(state);
    expect(erro).toMatch(/variante/i);
    expect(erro).toContain("b_dnit");
    expect(updateFichaBodyMock).not.toHaveBeenCalled();
  });
});

const SPEC_FE20_SELECT_DEFAULT: FichaSpec = {
  fe_code: "FE20",
  familia: "misturas_asfalticas",
  titulo: "FE20 minimal (teste T-192b defaults de select)",
  norma_principal: "TEST",
  descricao_brief: "",
  regras_r: [],
  atributos: [
    {
      name: "faixa_teste",
      label: "Faixa",
      tipo: "select",
      required: false,
      default: "B_19",
      options: [
        { value: "A_25", label: "A" },
        { value: "B_19", label: "B" },
      ],
    },
  ],
  resultado_bruto: [
    {
      name: "metodo_teste",
      label: "Método",
      tipo: "select",
      required: false,
      default: "SOXHLET",
      options: [
        { value: "SOXHLET", label: "Soxhlet" },
        { value: "MUFLA", label: "Mufla" },
      ],
    },
  ],
  formulas: [
    {
      id: "TESTE_default_select",
      output: "saida_default",
      formula_expr:
        "faixa_teste == \"B_19\" && metodo_teste == \"SOXHLET\" ? lim_teste_gate : 0",
      vars: [
        { campo: "faixa_teste", descricao: "Select em atributos" },
        { campo: "metodo_teste", descricao: "Select em resultado_bruto" },
        { campo: "lim_teste_gate", descricao: "Limite configurável (mock)" },
      ],
      norma: "teste",
    },
  ],
};

describe("updateFichaBodyAction — defaults de select no recálculo (T-192b)", () => {
  beforeEach(() => {
    requireUserMock.mockReset().mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockReset().mockResolvedValue("obra-1");
    updateFichaBodyMock.mockReset().mockResolvedValue({ id: FICHA_ID, versao: 5 });
    getSpecMock.mockReset().mockReturnValue(SPEC_FE20_SELECT_DEFAULT);
    getLimitesFichaFlatValuesMock.mockReset().mockResolvedValue({ lim_teste_gate: 42 });
  });

  it("body sem os selects chega ao calcular com os defaults semeados", async () => {
    const state = await updateFichaBodyAction(null, buildFormDataFE20({}));

    expect(state?.ok).toBe(true);
    const [, , payload] = updateFichaBodyMock.mock.calls[0] as [
      unknown,
      unknown,
      { resultado_calc: Record<string, unknown> },
    ];
    expect(payload.resultado_calc.saida_default).toBe(42);
  });
});

// ----------------------------------------------------------------------------
// T-227 S1.5 (C29) — a ficha guarda os limites aplicados no cálculo
// ----------------------------------------------------------------------------

describe("updateFichaBodyAction — grava limites_aplicados (T-227 C29)", () => {
  beforeEach(() => {
    requireUserMock.mockReset().mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockReset().mockResolvedValue("obra-1");
    updateFichaBodyMock.mockReset().mockResolvedValue({ id: FICHA_ID, versao: 2 });
    getSpecMock.mockReset().mockReturnValue(SPEC_FE20_MINIMA);
  });

  it("o patch leva os lim_* resolvidos no servidor", async () => {
    getLimitesFichaFlatValuesMock.mockReset().mockResolvedValue({ lim_teste: 1 });
    await updateFichaBodyAction(null, buildFormDataFE20({ entrada: 8 }));
    const [, , payload] = updateFichaBodyMock.mock.calls[0] as [
      unknown,
      unknown,
      { limites_aplicados?: Record<string, number> },
    ];
    expect(payload.limites_aplicados).toEqual({ lim_teste: 1 });
  });

  it("ficha sem limites grava {} (null é só de ficha anterior à T-227)", async () => {
    getLimitesFichaFlatValuesMock.mockReset().mockResolvedValue({});
    await updateFichaBodyAction(null, buildFormDataFE20({ entrada: 8 }));
    const [, , payload] = updateFichaBodyMock.mock.calls[0] as [
      unknown,
      unknown,
      { limites_aplicados?: Record<string, number> },
    ];
    expect(payload.limites_aplicados).toEqual({});
  });
});

// ----------------------------------------------------------------------------
// S3a.4 — valor de projeto do traço entra nos atributos antes do cálculo
// ----------------------------------------------------------------------------

const SPEC_COM_PROJETO: FichaSpec = {
  fe_code: "FE_PROJ",
  familia: "misturas_asfalticas",
  titulo: "Spec de teste S3a.4",
  norma_principal: "TEST",
  descricao_brief: "",
  regras_r: [],
  atributos: [
    { name: "temp_proj", label: "Temp. projeto", tipo: "number", required: false },
    // Atributo de sistema que a grade devolve (ligação com a FE02): precisa estar declarado na spec.
    { name: "fe02_ref_id", label: "FE02 de referência", tipo: "text", required: false, oculto: true },
  ],
  resultado_bruto: [{ name: "temp", label: "Temp.", tipo: "number", required: false }],
  formulas: [
    {
      id: "TESTE_delta",
      output: "delta",
      formula_expr: "temp - temp_proj",
      vars: [
        { campo: "temp", descricao: "t" },
        { campo: "temp_proj", descricao: "p" },
      ],
      norma: "teste",
    },
  ],
};

describe("updateFichaBodyAction — S3a.4 valor de projeto do traço", () => {
  beforeEach(() => {
    requireUserMock.mockReset().mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockReset().mockResolvedValue("obra-1");
    updateFichaBodyMock.mockReset().mockResolvedValue({ id: FICHA_ID, versao: 1 });
    getSpecMock.mockReset().mockReturnValue(SPEC_COM_PROJETO);
    getLimitesFichaFlatValuesMock.mockReset().mockResolvedValue({});
    valoresDeProjetoDaFichaMock.mockReset().mockResolvedValue({});
    brutoDeProjetoDaFichaMock.mockReset().mockResolvedValue({});
    valoresDaFe02RefMock.mockReset().mockResolvedValue({ valores: {}, invalida: false });
  });

  function fd(atributos: Record<string, unknown>) {
    const f = new FormData();
    f.set("fichaId", FICHA_ID);
    f.set("feCode", "FE_PROJ");
    f.set("status", "rascunho");
    f.set("atributos", JSON.stringify(atributos));
    f.set("resultado_bruto", JSON.stringify({ temp: 165 }));
    return f;
  }

  it("com traço, o valor do traço vence o digitado — no cálculo e no gravado", async () => {
    valoresDeProjetoDaFichaMock.mockResolvedValue({ temp_proj: 160 });
    const state = await updateFichaBodyAction(null, fd({ temp_proj: 100 }));
    expect(state?.ok).toBe(true);
    expect(valoresDeProjetoDaFichaMock).toHaveBeenCalledWith(FICHA_ID, "FE_PROJ");
    const [, , payload] = updateFichaBodyMock.mock.calls[0] as [
      string, string, { atributos: Record<string, unknown>; resultado_calc: Record<string, unknown> },
    ];
    expect(payload.resultado_calc.delta).toBe(5);
    expect(payload.atributos.temp_proj).toBe(160);
  });

  it("T-245: a curva do traço vence o bruto digitado — no cálculo e no gravado", async () => {
    brutoDeProjetoDaFichaMock.mockResolvedValue({ temp: 170 });
    const state = await updateFichaBodyAction(null, fd({ temp_proj: 160 }));
    expect(state?.ok).toBe(true);
    expect(brutoDeProjetoDaFichaMock).toHaveBeenCalledWith(FICHA_ID, "FE_PROJ");
    const [, , payload] = updateFichaBodyMock.mock.calls[0] as [
      string, string, { resultado_bruto: Record<string, unknown>; resultado_calc: Record<string, unknown> },
    ];
    expect(payload.resultado_bruto.temp).toBe(170);
    expect(payload.resultado_calc.delta).toBe(10);
  });

  it("sem traço, segue o valor digitado", async () => {
    valoresDeProjetoDaFichaMock.mockResolvedValue({});
    await updateFichaBodyAction(null, fd({ temp_proj: 150 }));
    const [, , payload] = updateFichaBodyMock.mock.calls[0] as [
      string, string, { atributos: Record<string, unknown>; resultado_calc: Record<string, unknown> },
    ];
    expect(payload.resultado_calc.delta).toBe(15);
    expect(payload.atributos.temp_proj).toBe(150);
  });

  it("S3b.3: FE02 de referência vence o digitado — no cálculo e no gravado", async () => {
    valoresDaFe02RefMock.mockResolvedValue({ valores: { temp_proj: 160 }, invalida: false });
    const state = await updateFichaBodyAction(null, fd({ temp_proj: 100, fe02_ref_id: "r1" }));
    expect(state?.ok).toBe(true);
    expect(valoresDaFe02RefMock).toHaveBeenCalledWith("FE_PROJ", "r1", "obra-1");
    const [, , payload] = updateFichaBodyMock.mock.calls[0] as [
      string, string, { atributos: Record<string, unknown>; resultado_calc: Record<string, unknown> },
    ];
    expect(payload.resultado_calc.delta).toBe(5);
    expect(payload.atributos.temp_proj).toBe(160);
  });
});

const SPEC_FUROS: FichaSpec = {
  fe_code: "FE04",
  familia: "solos_agregados",
  titulo: "FE04 teste",
  norma_principal: "teste",
  descricao_brief: "teste",
  regras_r: [],
  // Atributos que os testes abaixo enviam: o servidor só aceita chave declarada para a parte.
  atributos: [
    { name: "fe02_ref_id", label: "FE02 de referência", tipo: "text", required: false, oculto: true },
    { name: "dens_seca_max_ref", label: "Densidade seca máxima", tipo: "number", required: false },
    { name: "umidade_otima_ref", label: "Umidade ótima", tipo: "number", required: false },
  ],
  resultado_bruto: [
    {
      name: "furos",
      label: "Furos",
      tipo: "table_log_rows",
      required: false,
      logRowsConfig: { maxLinhas: 10, colunas: [{ name: "estaca", label: "Estaca", tipo: "text" }] },
    },
  ],
  formulas: [],
};

describe("updateFichaBodyAction — FE04 (DECISÃO-58)", () => {
  beforeEach(() => {
    requireUserMock.mockReset().mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockReset().mockResolvedValue("obra-1");
    updateFichaBodyMock.mockReset().mockResolvedValue({ id: FICHA_ID, versao: 1 });
    getSpecMock.mockReset().mockReturnValue(SPEC_FUROS);
    getLimitesFichaFlatValuesMock.mockReset().mockResolvedValue({});
    valoresDeProjetoDaFichaMock.mockReset().mockResolvedValue({});
    valoresDaFe02RefMock.mockReset().mockResolvedValue({ valores: {}, invalida: false });
  });

  function fd(atributos: Record<string, unknown>, bruto: Record<string, unknown> = {}) {
    const f = new FormData();
    f.set("fichaId", FICHA_ID);
    f.set("feCode", "FE04");
    f.set("status", "rascunho");
    f.set("atributos", JSON.stringify(atributos));
    f.set("resultado_bruto", JSON.stringify(bruto));
    return f;
  }
  const gravado = () =>
    (updateFichaBodyMock.mock.calls[0] as [string, string, { atributos: Record<string, unknown> }])[2];

  it("FE02 de referência que não vale mais: solta a ligação e mantém os valores digitados", async () => {
    valoresDaFe02RefMock.mockResolvedValue({ valores: {}, invalida: true });
    const state = await updateFichaBodyAction(
      null,
      fd({ fe02_ref_id: "r1", dens_seca_max_ref: 1.9, umidade_otima_ref: 10 })
    );
    expect(state?.ok).toBe(true);
    expect(gravado().atributos).toMatchObject({ fe02_ref_id: null, dens_seca_max_ref: 1.9, umidade_otima_ref: 10 });
  });

  it("FE02 válida mantém a ligação", async () => {
    valoresDaFe02RefMock.mockResolvedValue({ valores: { dens_seca_max_ref: 2 }, invalida: false });
    await updateFichaBodyAction(null, fd({ fe02_ref_id: "r1" }));
    expect(gravado().atributos).toMatchObject({ fe02_ref_id: "r1", dens_seca_max_ref: 2 });
  });

  it("recusa gravar mais linhas que maxLinhas em table_log_rows", async () => {
    const linhas = Array.from({ length: 11 }, (_, i) => ({ estaca: `${i}` }));
    const state = await updateFichaBodyAction(null, fd({}, { furos: linhas }));
    expect(state).toMatchObject({ ok: false });
    expect((state as { error: string }).error).toMatch(/no máximo 10 linhas/);
    expect(updateFichaBodyMock).not.toHaveBeenCalled();
  });

  it("aceita exatamente maxLinhas", async () => {
    const linhas = Array.from({ length: 10 }, (_, i) => ({ estaca: `${i}` }));
    const state = await updateFichaBodyAction(null, fd({}, { furos: linhas }));
    expect(state?.ok).toBe(true);
  });
});

describe("updateFichaBodyAction — faixas de plausibilidade (bloqueio × aviso)", () => {
  const spec = (fe: string) => FICHA_CATALOG[fe];
  const corpo = (fe: string, atributos: Record<string, unknown>, bruto: Record<string, unknown>) => {
    const f = new FormData();
    f.set("fichaId", FICHA_ID);
    f.set("feCode", fe);
    f.set("status", "rascunho");
    f.set("atributos", JSON.stringify(atributos));
    f.set("resultado_bruto", JSON.stringify(bruto));
    return f;
  };

  beforeEach(() => {
    requireUserMock.mockReset().mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockReset().mockResolvedValue("obra-1");
    updateFichaBodyMock.mockReset().mockResolvedValue({ id: FICHA_ID, versao: 2 });
    getFichaByIdMock.mockReset().mockResolvedValue(null);
    getLimitesFichaFlatValuesMock.mockReset().mockResolvedValue({});
    valoresDeProjetoDaFichaMock.mockReset().mockResolvedValue({});
    brutoDeProjetoDaFichaMock.mockReset().mockResolvedValue({});
    valoresDaFe02RefMock.mockReset().mockResolvedValue({ valores: {}, invalida: false });
  });

  it("atributo com massa -5 ou 1e+23 é recusado e nada é gravado", async () => {
    getSpecMock.mockReturnValue(spec("FE04"));
    for (const v of [-5, 1e23]) {
      const state = await updateFichaBodyAction(null, corpo("FE04", { massa_areia_funil_g: v }, {}));
      expect(expectFailure(state)).toContain("Valor impossível para massa");
    }
    expect(updateFichaBodyMock).not.toHaveBeenCalled();
  });

  it("coluna de registro com massa absurda é recusada", async () => {
    getSpecMock.mockReturnValue(spec("FE04"));
    const state = await updateFichaBodyAction(
      null,
      corpo("FE04", {}, { furos: [{ frasco_antes_g: 1e23 }] })
    );
    expect(expectFailure(state)).toContain("Valor impossível para massa");
  });

  it("CP de 72 mm de altura GRAVA (só avisa na tela)", async () => {
    getSpecMock.mockReturnValue(spec("FE19"));
    const state = await updateFichaBodyAction(null, corpo("FE19", {}, { altura_cp_1: 72 }));
    expect(state?.ok).toBe(true);
    expect(updateFichaBodyMock).toHaveBeenCalledTimes(1);
  });

  it("campo de resultado enviado dentro de atributos é recusado (chamada forjada) e nada é gravado", async () => {
    getSpecMock.mockReturnValue(spec("FE19"));
    const state = await updateFichaBodyAction(null, corpo("FE19", { diametro_cp: 1100 }, {}));
    expect(expectFailure(state)).toContain("Diâmetro dos corpos de prova");
    expect(updateFichaBodyMock).not.toHaveBeenCalled();
  });

  it("chave inventada no resultado é recusada em vez de descartada em silêncio", async () => {
    getSpecMock.mockReturnValue(spec("FE19"));
    const state = await updateFichaBodyAction(null, corpo("FE19", {}, { inventado: 1 }));
    expect(expectFailure(state)).toContain("inventado");
    expect(updateFichaBodyMock).not.toHaveBeenCalled();
  });

  it("edição de ficha antiga: valor ruim que não mudou não impede salvar outro campo", async () => {
    getSpecMock.mockReturnValue(spec("FE04"));
    getFichaByIdMock.mockResolvedValue({
      atributos: { massa_areia_funil_g: 1e23 },
      resultado_bruto: {},
    });
    const ok = await updateFichaBodyAction(
      null,
      corpo("FE04", { massa_areia_funil_g: 1e23, umidade_otima_ref: 12 }, {})
    );
    expect(ok?.ok).toBe(true);
    updateFichaBodyMock.mockClear();
    const ruim = await updateFichaBodyAction(
      null,
      corpo("FE04", { massa_areia_funil_g: 2e23 }, {})
    );
    expect(expectFailure(ruim)).toContain("Valor impossível para massa");
    expect(updateFichaBodyMock).not.toHaveBeenCalled();
  });
});

describe("updateFichaBodyAction: densidade máxima que vem de um ensaio (DECISÃO-474)", () => {
  const opcoes = [{ id: "e1", codigo: "PCS-1", gmm: 2.47, validadoEm: "2031-08-10T10:00:00Z", tracoId: "T1" }];
  const enviar = (atributos: Record<string, unknown>, bruto: Record<string, unknown>) => {
    const fd = buildFormData(bruto);
    fd.set("feCode", "FE22");
    fd.set("atributos", JSON.stringify(atributos));
    return updateFichaBodyAction(null, fd);
  };
  beforeEach(() => {
    requireUserMock.mockReset().mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockReset().mockResolvedValue("obra-1");
    updateFichaBodyMock.mockReset().mockResolvedValue({ id: FICHA_ID, versao: 2 });
    getSpecMock.mockReset().mockReturnValue(FICHA_CATALOG.FE22);
    getLimitesFichaFlatValuesMock.mockReset().mockResolvedValue({});
    valoresDeProjetoDaFichaMock.mockReset().mockResolvedValue({});
    brutoDeProjetoDaFichaMock.mockReset().mockResolvedValue({});
    getFichaByIdMock.mockResolvedValue({ projeto_dosagem_id: "T1", atributos: {}, resultado_bruto: {} });
    contextoGmmMock.mockReset().mockResolvedValue({ tracoId: "T1", opcoes });
  });
  afterEach(() => getFichaByIdMock.mockResolvedValue(null));

  it("grava o valor do ensaio do mesmo traço, não o que a tela mandou", async () => {
    expect(await enviar({}, { densidade_maxima_teorica_gmm: 2.3 })).toMatchObject({ ok: true });
    expect(contextoGmmMock).toHaveBeenCalledWith("FE22", "obra-1", "T1");
    expect(updateFichaBodyMock.mock.calls[0][2]).toMatchObject({
      resultado_bruto: { densidade_maxima_teorica_gmm: 2.47 },
      atributos: { gmm_ref_origem_id: "e1" },
    });
  });
  it("digitar no lugar do ensaio sem motivo: recusa; com motivo: vale o digitado", async () => {
    expect(expectFailure(await enviar({ gmm_ref_id: "manual" }, { densidade_maxima_teorica_gmm: 2.4 }))).toContain("motivo");
    expect(updateFichaBodyMock).not.toHaveBeenCalled();
    await enviar({ gmm_ref_id: "manual", gmm_ref_motivo: "Mistura com agregado de outra jazida." }, { densidade_maxima_teorica_gmm: 2.4 });
    expect(updateFichaBodyMock.mock.calls[0][2]).toMatchObject({
      resultado_bruto: { densidade_maxima_teorica_gmm: 2.4 },
      atributos: { gmm_ref_id: "manual", gmm_ref_origem_id: null },
    });
  });
});
