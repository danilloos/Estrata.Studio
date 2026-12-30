import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mocks das deps de IO — zod/catálogo/builders puros rodam de verdade.
vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  podePreencherFicha: vi.fn().mockResolvedValue(true),
  requireUser: vi.fn(async () => ({ id: "user-1" })),
  listAccessibleObras: vi.fn(async () => [
    // id = UUIDS.obra (literal aqui por causa do hoisting do vi.mock)
    { id: "22222222-2222-2222-2222-222222222222", nome: "Obra Alfa", codigo: "OA", role: "operador", projeto_id: "p1", projeto_nome: "Concessão Alfa" },
  ]),
}));

const getEquipamentoById = vi.fn();
const linkEquipamentosToFicha = vi.fn();
vi.mock("@/lib/equipamento/queries", () => ({
  getEquipamentoById: (...a: unknown[]) => getEquipamentoById(...a),
  getEquipamentoByIdentifier: vi.fn(),
  linkEquipamentosToFicha: (...a: unknown[]) => linkEquipamentosToFicha(...a),
}));

const createFicha = vi.fn();
vi.mock("@/lib/ficha/queries", () => ({
  createFicha: (...a: unknown[]) => createFicha(...a),
  listEquipamentosDaFicha: vi.fn(),
}));

const trechoMaybeSingle = vi.fn();
const etapaMaybeSingle = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: vi.fn(async () => ({
    from: (table: string) => {
      if (table === "etapa_obra") {
        return { select: () => ({ eq: () => ({ maybeSingle: etapaMaybeSingle }) }) };
      }
      return { select: () => ({ eq: () => ({ is: () => ({ maybeSingle: trechoMaybeSingle }) }) }) };
    },
  })),
}));

vi.mock("@/lib/ficha/laboratorio", () => ({
  listObrasLaboratorio: async () => [{ id: "22222222-2222-2222-2222-222222222222", nome: "Obra Alfa" }],
  listEquipamentosLaboratorio: async () => [],
  ligarEquipamentoFicha: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { abrirFichaAction, abrirFichaLaboratorioAction, consultarEquipamentoAction } from "../actions";

const EQ_ATIVO = {
  id: "11111111-1111-1111-1111-111111111111",
  codigo: "EQ-000001",
  descricao: "Balança de precisão",
  marca: "Mars",
  numero_certificado: null,
  data_calibracao: null,
  data_validade: "2099-01-01",
  observacao: null,
  ativo: true,
  criado_em: "2026-01-01",
  tipos_ensaio: ["granulometria"] as string[],
};

const UUIDS = {
  eq: "11111111-1111-1111-1111-111111111111",
  obra: "22222222-2222-2222-2222-222222222222",
  trecho: "33333333-3333-3333-3333-333333333333",
  etapa: "66666666-6666-6666-6666-666666666666",
  obraInacessivel: "44444444-4444-4444-4444-444444444444",
  trechoOutraObra: "55555555-5555-5555-5555-555555555555",
  etapaOutraObra: "77777777-7777-7777-7777-777777777777",
};

const TRECHO_OK = {
  id: UUIDS.trecho,
  obra_id: UUIDS.obra,
  tipo: "linear",
  rodovia: "BR-116",
  km_inicial: 100,
  km_final: 105.5,
  sentido: "N",
  pista: "1",
  faixa: "direita",
};

const ETAPA_OK = { id: UUIDS.etapa, nome: "Terraplenagem", obra_id: UUIDS.obra };

beforeEach(() => {
  vi.clearAllMocks();
  trechoMaybeSingle.mockResolvedValue({ data: TRECHO_OK, error: null });
  etapaMaybeSingle.mockResolvedValue({ data: ETAPA_OK, error: null });
});

describe("consultarEquipamentoAction", () => {
  it("retorna equipamento null quando o identificador não resolve no tenant", async () => {
    const { getEquipamentoByIdentifier } = await import("@/lib/equipamento/queries");
    (getEquipamentoByIdentifier as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    const r = await consultarEquipamentoAction("EQ-999999");
    expect(r.ok).toBe(true);
    expect(!r.ok || r.equipamento === null).toBe(true);
  });
});

describe("abrirFichaAction", () => {
  it("recusa FE não catalogada", async () => {
    const r = await abrirFichaAction({
      obraId: UUIDS.obra,
      trechoId: UUIDS.trecho,
      etapaObraId: UUIDS.etapa,
      feCode: "FE99",
    });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/não catalogada/i);
    expect(createFicha).not.toHaveBeenCalled();
  });

  it("recusa obra fora das acessíveis do usuário", async () => {
    const r = await abrirFichaAction({
      obraId: UUIDS.obraInacessivel,
      trechoId: UUIDS.trecho,
      etapaObraId: UUIDS.etapa,
      feCode: "FE02",
    });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/obra/i);
  });

  it("recusa trecho de outra obra", async () => {
    trechoMaybeSingle.mockResolvedValue({
      data: { ...TRECHO_OK, id: UUIDS.trechoOutraObra, obra_id: "outra-obra" },
      error: null,
    });
    const r = await abrirFichaAction({
      obraId: UUIDS.obra,
      trechoId: UUIDS.trechoOutraObra,
      etapaObraId: UUIDS.etapa,
      feCode: "FE02",
    });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/não pertence/i);
  });

  it("recusa etapa de outra obra", async () => {
    etapaMaybeSingle.mockResolvedValue({
      data: { ...ETAPA_OK, id: UUIDS.etapaOutraObra, obra_id: "outra-obra" },
      error: null,
    });
    const r = await abrirFichaAction({
      obraId: UUIDS.obra,
      trechoId: UUIDS.trecho,
      etapaObraId: UUIDS.etapaOutraObra,
      feCode: "FE02",
    });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/não pertence/i);
  });

  it("recusa equipamento inativo quando informado", async () => {
    getEquipamentoById.mockResolvedValue({ ...EQ_ATIVO, ativo: false });
    const r = await abrirFichaAction({
      obraId: UUIDS.obra,
      trechoId: UUIDS.trecho,
      etapaObraId: UUIDS.etapa,
      feCode: "FE02",
      equipamentoId: UUIDS.eq,
    });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/inativo/i);
    expect(createFicha).not.toHaveBeenCalled();
  });

  it("mistura: segue só na ficha de mistura asfáltica; id malformado é recusado", async () => {
    createFicha.mockResolvedValue({ id: "ficha-9", unique_id: null });
    const base = { obraId: UUIDS.obra, trechoId: UUIDS.trecho, etapaObraId: UUIDS.etapa, tracoId: UUIDS.eq };
    await abrirFichaAction({ ...base, feCode: "FE20" });
    expect(createFicha.mock.calls[0][1].projeto_dosagem_id).toBe(UUIDS.eq);
    await abrirFichaAction({ ...base, feCode: "FE02" });
    expect(createFicha.mock.calls[1][1].projeto_dosagem_id ?? null).toBeNull();
    const r = await abrirFichaAction({ ...base, feCode: "FE20", tracoId: "x" });
    expect(!r.ok && r.error).toBe("Mistura inválida");
  });

  it("laboratório: a mistura escolhida segue para a ficha", async () => {
    createFicha.mockResolvedValue({ id: "ficha-10", unique_id: null });
    const r = await abrirFichaLaboratorioAction({ obraId: UUIDS.obra, feCode: "FE34", tracoId: UUIDS.eq });
    expect(r.ok).toBe(true);
    expect(createFicha.mock.calls[0][1].projeto_dosagem_id).toBe(UUIDS.eq);
  });

  it("cria rascunho com header do trecho, etapa e comentário — sem equipamento", async () => {
    createFicha.mockResolvedValue({ id: "ficha-2", unique_id: "FE02-2026-000002" });
    const r = await abrirFichaAction({
      obraId: UUIDS.obra,
      trechoId: UUIDS.trecho,
      etapaObraId: UUIDS.etapa,
      comentarioEtapa: "Base compactada ontem",
      feCode: "FE02",
    });
    expect(r.ok).toBe(true);
    const [obraIdArg, payload] = createFicha.mock.calls[0];
    expect(obraIdArg).toBe(UUIDS.obra);
    expect(payload.rodovia).toBe("BR-116");
    expect(payload.estaca_km).toBe("km 100 a 105.5");
    expect(payload.etapa_obra_id).toBe(UUIDS.etapa);
    expect(payload.comentario_etapa).toBe("Base compactada ontem");
    expect(payload.familia).toBe("solos_agregados");
    expect(linkEquipamentosToFicha).not.toHaveBeenCalled();
  });

  it("ficha com atributo 'obra' (FE36) abre com o nome da obra corrente preenchido", async () => {
    createFicha.mockResolvedValue({ id: "ficha-36", unique_id: "FE36-2026-000001" });
    const r = await abrirFichaAction({
      obraId: UUIDS.obra,
      trechoId: UUIDS.trecho,
      etapaObraId: UUIDS.etapa,
      feCode: "FE36",
    });
    expect(r.ok).toBe(true);
    const [, payload] = createFicha.mock.calls[0];
    expect(payload.obra).toBe("Obra Alfa");
    expect(payload.atributos.obra).toBe("Obra Alfa");
  });

  it("ficha sem atributo 'obra' (FE02) não ganha chave obra em atributos", async () => {
    createFicha.mockResolvedValue({ id: "ficha-2b", unique_id: "FE02-2026-000003" });
    await abrirFichaAction({
      obraId: UUIDS.obra,
      trechoId: UUIDS.trecho,
      etapaObraId: UUIDS.etapa,
      feCode: "FE02",
    });
    const [, payload] = createFicha.mock.calls[0];
    expect(payload.atributos).toEqual({});
  });

  describe("data da coleta nasce com hoje no fuso da operação", () => {
    const abrir = (feCode: string) =>
      abrirFichaAction({
        obraId: UUIDS.obra,
        trechoId: UUIDS.trecho,
        etapaObraId: UUIDS.etapa,
        feCode,
      });
    const agoraEm = (iso: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });
    afterEach(() => vi.useRealTimers());

    it("ficha com atributo 'data_coleta' (FE36) recebe a data de hoje", async () => {
      agoraEm("2026-12-16T15:00:00Z");
      createFicha.mockResolvedValue({ id: "f", unique_id: null });
      await abrir("FE36");
      const [, payload] = createFicha.mock.calls[0];
      expect(payload.atributos.data_coleta).toBe("2026-12-16");
      expect(payload.data_coleta).toBe("2026-12-16");
    });

    it("às 23:59 em Brasília (02:59 UTC do dia seguinte) ainda é o dia local", async () => {
      agoraEm("2026-12-17T02:59:00Z");
      createFicha.mockResolvedValue({ id: "f", unique_id: null });
      await abrir("FE36");
      const [, payload] = createFicha.mock.calls[0];
      expect(payload.atributos.data_coleta).toBe("2026-12-16");
    });

    it("à 00:00 em Brasília (03:00 UTC) vira o dia seguinte", async () => {
      agoraEm("2026-12-17T03:00:00Z");
      createFicha.mockResolvedValue({ id: "f", unique_id: null });
      await abrir("FE36");
      const [, payload] = createFicha.mock.calls[0];
      expect(payload.atributos.data_coleta).toBe("2026-12-17");
    });

    it("ficha sem atributo 'data_coleta' (FE02) não ganha a chave", async () => {
      agoraEm("2026-12-16T15:00:00Z");
      createFicha.mockResolvedValue({ id: "f", unique_id: null });
      await abrir("FE02");
      const [, payload] = createFicha.mock.calls[0];
      expect(payload.atributos).toEqual({});
    });
  });

  it("contrato: a obra não tem contrato cadastrado, então segue 'A definir' e o atributo não é inventado", async () => {
    createFicha.mockResolvedValue({ id: "f", unique_id: null });
    await abrirFichaAction({
      obraId: UUIDS.obra,
      trechoId: UUIDS.trecho,
      etapaObraId: UUIDS.etapa,
      feCode: "FE36",
    });
    const [, payload] = createFicha.mock.calls[0];
    expect(payload.contrato).toBe("A definir");
    expect(payload.atributos).not.toHaveProperty("contrato");
  });

  describe("contrato da obra (mig 0198)", () => {
    const abrir = (feCode: string) =>
      abrirFichaAction({ obraId: UUIDS.obra, trechoId: UUIDS.trecho, etapaObraId: UUIDS.etapa, feCode });
    const obraComContrato = (contrato: string | null | undefined) => ({
      id: UUIDS.obra, nome: "Obra Alfa", codigo: "OA", role: "operador", projeto_id: "p1", projeto_nome: "Concessão Alfa", contrato,
    });
    const obrasDevolve = async (contrato: string | null | undefined) => {
      const { listAccessibleObras } = await import("@/lib/auth");
      (listAccessibleObras as ReturnType<typeof vi.fn>).mockResolvedValueOnce([obraComContrato(contrato)]);
    };

    it("obra com contrato vazio ou só espaços conta como sem contrato", async () => {
      await obrasDevolve("   ");
      createFicha.mockResolvedValue({ id: "f", unique_id: null });
      await abrir("FE36");
      expect(createFicha.mock.calls[0][1].contrato).toBe("A definir");
    });

    it("obra COM contrato: a ficha nasce com ele na coluna e no atributo 'contrato' da spec", async () => {
      await obrasDevolve("  CT-123/2026 ");
      createFicha.mockResolvedValue({ id: "f", unique_id: null });
      await abrir("FE36");
      const [, payload] = createFicha.mock.calls[0];
      expect(payload.contrato).toBe("CT-123/2026");
      expect(payload.atributos.contrato).toBe("CT-123/2026");
    });

    it("ficha sem o atributo 'contrato' na spec leva o contrato só na coluna", async () => {
      await obrasDevolve("CT-123/2026");
      createFicha.mockResolvedValue({ id: "f", unique_id: null });
      await abrir("FE02");
      const [, payload] = createFicha.mock.calls[0];
      expect(payload.contrato).toBe("CT-123/2026");
      expect(payload.atributos).not.toHaveProperty("contrato");
    });
  });

  it("cria rascunho e vincula o equipamento quando identificado", async () => {
    getEquipamentoById.mockResolvedValue(EQ_ATIVO);
    createFicha.mockResolvedValue({ id: "ficha-1", unique_id: "FE02-2026-000001" });
    const r = await abrirFichaAction({
      obraId: UUIDS.obra,
      trechoId: UUIDS.trecho,
      etapaObraId: UUIDS.etapa,
      feCode: "FE02",
      equipamentoId: UUIDS.eq,
    });
    expect(r.ok).toBe(true);
    expect(linkEquipamentosToFicha).toHaveBeenCalledWith("ficha-1", [UUIDS.eq]);
    expect(r.ok ? r.uniqueId : null).toBeTruthy();
  });

  it("trecho pontual: estaca_km usa formato '(pontual)'", async () => {
    trechoMaybeSingle.mockResolvedValue({
      data: { ...TRECHO_OK, tipo: "pontual", km_final: null, sentido: null, pista: null, faixa: null },
      error: null,
    });
    createFicha.mockResolvedValue({ id: "ficha-3", unique_id: null });
    const r = await abrirFichaAction({
      obraId: UUIDS.obra,
      trechoId: UUIDS.trecho,
      etapaObraId: UUIDS.etapa,
      feCode: "FE17",
    });
    expect(r.ok).toBe(true);
    const payload = createFicha.mock.calls[0][1];
    expect(payload.estaca_km).toBe("km 100 (pontual)");
  });
});
