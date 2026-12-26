import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0227: laboratório nas telas de ficha. A obra do laboratório vem da ficha (ele não tem obra ativa), e o descarte
 * do rascunho próprio passa por uma função só (botão e action). A regra em banco é provada na suíte de acesso (C1342 a C1349).
 */
const { rpcMock, maybeSingleMock, redirectMock, cookieValor } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  maybeSingleMock: vi.fn(),
  redirectMock: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
  cookieValor: vi.fn<() => string | undefined>(() => undefined),
}));

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: rpcMock,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: maybeSingleMock }) }) }),
  }),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (cookieValor() ? { value: cookieValor() } : undefined), set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: redirectMock }));

import {
  ehSoLaboratorio,
  podeDescartarFicha,
  podeLigarEquipamentoLote,
  podeTransitarFicha,
  requireObraDaFicha,
} from "../auth";

/** Banco simulado: cada RPC devolve o que o teste manda. */
function banco(regras: Record<string, boolean>) {
  rpcMock.mockImplementation(async (nome: string) => ({ data: regras[nome] ?? false, error: null }));
}

describe("ehSoLaboratorio", () => {
  beforeEach(() => vi.clearAllMocks());

  it("pergunta ao banco e devolve a resposta", async () => {
    banco({ eh_so_laboratorio: true });
    expect(await ehSoLaboratorio()).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("eh_so_laboratorio");
    banco({ eh_so_laboratorio: false });
    expect(await ehSoLaboratorio()).toBe(false);
  });

  it("erro do banco nega (cai no caminho dos outros papéis, que o banco já guarda)", async () => {
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await ehSoLaboratorio()).toBe(false);
  });
});

describe("requireObraDaFicha", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieValor.mockReturnValue(undefined);
  });

  it("laboratório: a obra é a da ficha, sem olhar o cookie", async () => {
    banco({ eh_so_laboratorio: true });
    maybeSingleMock.mockResolvedValue({ data: { obra_id: "obra-lab" }, error: null });
    expect(await requireObraDaFicha("f-1")).toBe("obra-lab");
  });

  it("laboratório com ficha que ele não enxerga: volta para a lista", async () => {
    banco({ eh_so_laboratorio: true });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    await expect(requireObraDaFicha("f-x")).rejects.toThrow("REDIRECT:/fichas");
  });

  it("outros papéis: segue a obra ativa do cookie, como antes", async () => {
    banco({ eh_so_laboratorio: false, user_has_obra: true });
    cookieValor.mockReturnValue("obra-ativa");
    expect(await requireObraDaFicha("f-1")).toBe("obra-ativa");
    expect(maybeSingleMock).not.toHaveBeenCalled();
  });

  it("outros papéis sem obra ativa: escolha de obra", async () => {
    banco({ eh_so_laboratorio: false });
    await expect(requireObraDaFicha("f-1")).rejects.toThrow("REDIRECT:/obras");
  });
});

describe("podeDescartarFicha", () => {
  beforeEach(() => vi.clearAllMocks());

  it("quem escreve na obra descarta ficha em qualquer status que a tela deixar (igual a antes)", async () => {
    banco({ pode_escrever_obra: true, pode_preencher_ficha: true });
    expect(await podeDescartarFicha("o-1", { status: "em_coleta", criado_por: "outro" }, "eu")).toBe(true);
  });

  it("laboratório: só o próprio rascunho", async () => {
    banco({ pode_escrever_obra: false, pode_preencher_ficha: true });
    expect(await podeDescartarFicha("o-1", { status: "rascunho", criado_por: "eu" }, "eu")).toBe(true);
    expect(await podeDescartarFicha("o-1", { status: "rascunho", criado_por: "outro" }, "eu")).toBe(false);
    expect(await podeDescartarFicha("o-1", { status: "rascunho", criado_por: null }, "eu")).toBe(false);
    expect(await podeDescartarFicha("o-1", { status: "em_coleta", criado_por: "eu" }, "eu")).toBe(false);
    expect(await podeDescartarFicha("o-1", { status: "em_ensaio", criado_por: "eu" }, "eu")).toBe(false);
  });

  it("quem não escreve nem preenche (leitor) não descarta", async () => {
    banco({ pode_escrever_obra: false, pode_preencher_ficha: false });
    expect(await podeDescartarFicha("o-1", { status: "rascunho", criado_por: "eu" }, "eu")).toBe(false);
  });
});

// DECISÃO-373: equipamento e lote só na ficha que o próprio laboratório abriu (espelha a política e o gatilho da 0227).
describe("podeLigarEquipamentoLote", () => {
  beforeEach(() => vi.clearAllMocks());

  it("quem escreve na obra liga em qualquer ficha", async () => {
    banco({ pode_escrever_obra: true, pode_preencher_ficha: true });
    expect(await podeLigarEquipamentoLote("o-1", { criado_por: "outro" }, "eu")).toBe(true);
  });

  it("laboratório: só na ficha que ele abriu", async () => {
    banco({ pode_escrever_obra: false, pode_preencher_ficha: true });
    expect(await podeLigarEquipamentoLote("o-1", { criado_por: "eu" }, "eu")).toBe(true);
    expect(await podeLigarEquipamentoLote("o-1", { criado_por: "colega" }, "eu")).toBe(false);
    expect(await podeLigarEquipamentoLote("o-1", { criado_por: null }, "eu")).toBe(false);
  });

  it("quem só consulta não liga", async () => {
    banco({ pode_escrever_obra: false, pode_preencher_ficha: false });
    expect(await podeLigarEquipamentoLote("o-1", { criado_por: "eu" }, "eu")).toBe(false);
  });
});

// M2: o laboratório move a ficha entre rascunho, em coleta e em ensaio (nos dois sentidos) e descarta o próprio rascunho.
describe("podeTransitarFicha", () => {
  beforeEach(() => vi.clearAllMocks());
  const lab = () => banco({ pode_escrever_obra: false, pode_preencher_ficha: true });

  it("laboratório: anda entre os três estados de preenchimento, em ficha própria ou de colega", async () => {
    lab();
    for (const autor of ["eu", "colega"]) {
      expect(await podeTransitarFicha("o-1", { status: "rascunho", criado_por: autor }, "em_coleta", "eu")).toBe(true);
      expect(await podeTransitarFicha("o-1", { status: "em_coleta", criado_por: autor }, "em_ensaio", "eu")).toBe(true);
      expect(await podeTransitarFicha("o-1", { status: "em_ensaio", criado_por: autor }, "rascunho", "eu")).toBe(true);
      expect(await podeTransitarFicha("o-1", { status: "em_coleta", criado_por: autor }, "rascunho", "eu")).toBe(true);
    }
  });

  it("laboratório: não valida, reprova, repete nem reabre ficha decidida", async () => {
    lab();
    for (const destino of ["validado", "reprovado", "repetido"] as const) {
      expect(await podeTransitarFicha("o-1", { status: "em_ensaio", criado_por: "eu" }, destino, "eu")).toBe(false);
    }
    expect(await podeTransitarFicha("o-1", { status: "validado", criado_por: "eu" }, "em_ensaio", "eu")).toBe(false);
    expect(await podeTransitarFicha("o-1", { status: "repetido", criado_por: "eu" }, "em_ensaio", "eu")).toBe(false);
    expect(await podeTransitarFicha("o-1", { status: "descartado", criado_por: "eu" }, "rascunho", "eu")).toBe(false);
  });

  it("laboratório: descarta só o próprio rascunho", async () => {
    lab();
    expect(await podeTransitarFicha("o-1", { status: "rascunho", criado_por: "eu" }, "descartado", "eu")).toBe(true);
    expect(await podeTransitarFicha("o-1", { status: "rascunho", criado_por: "colega" }, "descartado", "eu")).toBe(false);
    expect(await podeTransitarFicha("o-1", { status: "em_coleta", criado_por: "eu" }, "descartado", "eu")).toBe(false);
  });

  it("quem escreve na obra segue pela máquina de estados de sempre (a action e o banco decidem o resto)", async () => {
    banco({ pode_escrever_obra: true, pode_preencher_ficha: true });
    expect(await podeTransitarFicha("o-1", { status: "em_ensaio", criado_por: "colega" }, "validado", "eu")).toBe(true);
  });

  it("leitor não move a ficha", async () => {
    banco({ pode_escrever_obra: false, pode_preencher_ficha: false });
    expect(await podeTransitarFicha("o-1", { status: "rascunho", criado_por: "eu" }, "em_coleta", "eu")).toBe(false);
  });
});
