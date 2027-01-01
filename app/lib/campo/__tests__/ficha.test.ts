// @vitest-environment node
/** Ficha de ensaio enviada pelo aplicativo: o que vira rascunho, o que repete, o que é recusa e o que o aparelho tenta de novo. */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Resp = { data: unknown; error: unknown };
const h = vi.hoisted(() => ({
  fila: {} as Record<string, Resp[]>,
  rpc: { data: true, error: null } as Resp,
  criar: vi.fn(),
  ligar: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/ficha/queries", () => ({ createFicha: h.criar }));
vi.mock("@/lib/ficha/laboratorio", () => ({ ligarEquipamentoFicha: h.ligar }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: async () => h.rpc,
    from: (tabela: string) => {
      const c: Record<string, unknown> = {};
      for (const k of ["select", "eq", "is", "maybeSingle"]) c[k] = () => c;
      c.then = (ok: (r: Resp) => unknown) => Promise.resolve(h.fila[tabela]?.shift() ?? { data: null, error: null }).then(ok);
      return c;
    },
  }),
}));

import { gravarFicha } from "../ficha";
import { CAMPO_OP_SCHEMA, type CampoOp } from "../protocolo";

const G = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
type OpFicha = Extract<CampoOp, { kind: "ficha_dados" }>;
const ficha = (extra: object = {}) =>
  CAMPO_OP_SCHEMA.parse({
    kind: "ficha_dados", fichaId: G(1), registradoEm: "2026-12-26T01:30:00.000Z", codigoProvisorio: "F-7K2MQP", obraId: G(2), feCode: "FE04",
    atributos: { camada: "sub_base", dens_seca_max_ref: 2.05, umidade_otima_ref: 8.2, dens_areia_g_cm3: 1.42, massa_areia_funil_g: 480 },
    resultadoBruto: { furos: [{ estaca: "120+10", profundidade_cm: 15, frasco_antes_g: 7000, frasco_depois_g: 3000, solo_umido_g: 5400 }] },
    ...extra,
  }) as OpFicha;
const densimetro = (extra: object = {}) =>
  ficha({
    feCode: "FE33", projetoDosagemId: G(4), equipamentoId: G(5),
    atributos: { estaca_referencia: "121+00", equipamento_id: "EQ-000001", gmm_ref_origem_id: G(9) },
    resultadoBruto: { leituras_tabela: { values: { ponto: { l1: 2.31, l2: 2.33 } } }, gmb_projeto: 2.38 },
    ...extra,
  });
const falha = (code: string) => ({ data: null, error: { code, message: "x" } });

beforeEach(() => {
  vi.clearAllMocks();
  h.rpc = { data: true, error: null };
  h.fila = { ficha_en_saio: [{ data: null, error: null }, { data: { codigo_exibicao: "PCS-000012" }, error: null }], obra: [{ data: { nome: "Obra Um", contrato: " CT-01 " }, error: null }] };
  h.criar.mockResolvedValue({ id: G(1), unique_id: "U" });
  h.ligar.mockResolvedValue({});
});

describe("ficha de ensaio do aplicativo", () => {
  it("nasce com o id do aparelho, dia de Brasília e obra lida no servidor; sem umidade também entra", async () => {
    expect(await gravarFicha(ficha())).toEqual({ status: 200, corpo: { ok: true, fichaId: G(1), codigo: "PCS-000012", inserted: true, replay: false } });
    const [obraId, p] = h.criar.mock.calls[0]!;
    expect(obraId).toBe(G(2));
    expect(p).toMatchObject({
      id: G(1), fe_code: "FE04", obra: "Obra Um", contrato: "CT-01", registro_num: "F-7K2MQP", estaca_km: "A definir", unidade: "A definir",
      data_coleta: "2026-12-25", data_ensaio: "2026-12-25", hora_ensaio: "22:30",
    });
    expect(p.atributos).toMatchObject({ obra: "Obra Um", data_coleta: "2026-12-25", contrato: "CT-01", camada: "sub_base" });
  });

  it("reenvio devolve o código gravado e não cria outra", async () => {
    h.fila.ficha_en_saio = [{ data: { codigo_exibicao: "PCS-000012" }, error: null }];
    expect((await gravarFicha(ficha())).corpo).toEqual({ ok: true, fichaId: G(1), codigo: "PCS-000012", inserted: false, replay: true });
    expect(h.criar).not.toHaveBeenCalled();
  });

  it("dois envios juntos: quem perde a corrida lê a ficha do outro; id de ficha que a pessoa não vê é conflito", async () => {
    h.criar.mockResolvedValue({ error: "x", falha: "duplicado" });
    expect((await gravarFicha(ficha())).corpo).toMatchObject({ ok: true, replay: true, codigo: "PCS-000012" });
    h.fila = { obra: [{ data: { nome: "Obra Um", contrato: null }, error: null }] };
    expect(await gravarFicha(ficha())).toMatchObject({ status: 409, corpo: { code: "stale" } });
  });

  it("densímetro: leva o traço, liga o equipamento, usa a estaca do ponto e não aceita origem da densidade vinda do aparelho", async () => {
    await gravarFicha(densimetro());
    const p = h.criar.mock.calls[0]![1];
    expect(p).toMatchObject({ projeto_dosagem_id: G(4), estaca_km: "121+00" });
    expect(p.atributos).not.toHaveProperty("gmm_ref_origem_id");
    expect(h.ligar).toHaveBeenCalledWith(G(1), G(5));
    h.ligar.mockResolvedValue({ error: "x" });
    h.fila = { obra: [{ data: { nome: "Obra Um", contrato: null }, error: null }] };
    expect((await gravarFicha(densimetro())).corpo).toMatchObject({ ok: true, avisos: [expect.stringContaining("equipamento")] });
  });

  it("laboratório não lê a tabela de obras: usa a lista mínima dele", async () => {
    h.fila.obra = [];
    h.fila.vw_laboratorio_obra = [{ data: { nome: "Obra do Laboratório" }, error: null }];
    await gravarFicha(ficha());
    expect(h.criar.mock.calls[0]![1]).toMatchObject({ obra: "Obra do Laboratório", contrato: "A definir" });
    expect(h.criar.mock.calls[0]![1].atributos).not.toHaveProperty("contrato");
  });

  it.each([
    ["valor impossível", { resultadoBruto: { furos: [{ profundidade_cm: 9000 }] } }],
    ["coluna que a ficha não tem", { resultadoBruto: { furos: [{ inventada: 1 }] } }],
    ["hora no futuro", { registradoEm: "2999-01-01T00:00:00.000Z" }],
    ["furos demais", { resultadoBruto: { furos: Array.from({ length: 11 }, () => ({ estaca: "1" })) } }],
  ])("%s é recusa definitiva, sem gravar", async (_n, extra) => {
    expect(await gravarFicha(ficha(extra))).toMatchObject({ status: 400, corpo: { code: "validation" } });
    expect(h.criar).not.toHaveBeenCalled();
  });

  it("sem permissão é 403; falha passageira em qualquer leitura é 503", async () => {
    h.rpc = { data: false, error: null };
    expect(await gravarFicha(ficha())).toMatchObject({ status: 403 });
    h.rpc = falha("57014");
    h.fila = {};
    expect(await gravarFicha(ficha())).toMatchObject({ status: 503 });
    h.rpc = { data: true, error: null };
    h.fila = { ficha_en_saio: [falha("57014")] };
    expect(await gravarFicha(ficha())).toMatchObject({ status: 503 });
    h.fila = { obra: [falha("57014")] };
    expect(await gravarFicha(ficha())).toMatchObject({ status: 503 });
    expect(h.criar).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, 400, "validation"],
    ["checagem", 400, "validation"],
    ["obra_parada", 400, "validation"],
    ["rls", 403, "forbidden"],
    ["sessao", 503, "server_error"],
    ["outro", 503, "server_error"],
  ])("falha %s ao gravar vira %i %s", async (classe, status, code) => {
    h.criar.mockResolvedValue({ error: "frase", falha: classe });
    expect(await gravarFicha(ficha())).toMatchObject({ status, corpo: { ok: false, code } });
  });
});
