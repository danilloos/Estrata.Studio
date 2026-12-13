import { describe, it, expect, vi, beforeEach } from "vitest";
import { segmentoWizardFormSchema } from "../schema";
import {
  criarSegmentoWizardAction,
  removerSegmentoWizardAction,
} from "../obra/segmento_actions";

const getUserMock = vi.fn();
const isAdminMock = vi.fn();
const obraSelectMock = vi.fn();
const trechoSelectMock = vi.fn();
const trechoSelectMaybeMock = vi.fn();
const geometriaMock = vi.fn();
const trechoInsertMock = vi.fn();
const trechoUpdateEqMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: getUserMock },
      rpc: () => Promise.resolve({ data: false, error: null }),
      from: (table: string) => {
        if (table === "app_user") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => isAdminMock() }) }) };
        }
        if (table === "tenant") {
          return { select: () => ({ maybeSingle: () => Promise.resolve({ data: { id: TENANT_ID } }) }) };
        }
        if (table === "obra") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => obraSelectMock() }) }) };
        }
        if (table === "trecho") {
          return {
            select: () => ({
              eq: () => {
                // criarSegmentoWizardAction aguarda direto (lista de ordens);
                // removerSegmentoWizardAction encadeia .maybeSingle().
                const prom = trechoSelectMock() as Promise<unknown> & {
                  maybeSingle?: typeof trechoSelectMaybeMock;
                };
                prom.maybeSingle = trechoSelectMaybeMock;
                return prom;
              },
            }),
          };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "trecho") {
        return { insert: trechoInsertMock, update: () => ({ eq: trechoUpdateEqMock }) };
      }
      throw new Error(`tabela admin inesperada: ${table}`);
    },
  }),
}));

vi.mock("@/lib/malha/geometria", () => ({
  derivarGeometriaFaixa: (...a: unknown[]) => geometriaMock(...a),
}));

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const PROJETO_ID = "33333333-3333-3333-3333-333333333333";
const OBRA_ID = "44444444-4444-4444-4444-444444444444";
const TRECHO_ID = "55555555-5555-5555-5555-555555555555";
// Tenant da OBRA ≠ tenant da sessão: prova que o insert usa o da obra.
const OBRA_TENANT_ID = "66666666-6666-6666-6666-666666666666";

const valido = {
  obra_id: OBRA_ID,
  rodovia: "BR-116/BA",
  km_inicial: "10+000",
  km_final: "20+000",
  sentido: "crescente",
  pista: "principal",
  faixa: "faixa_a",
};

describe("T-169 f7 segmentoWizardFormSchema", () => {
  it("aceita estaca e os 3 enums do trecho linear", () => {
    const r = segmentoWizardFormSchema.safeParse(valido);
    expect(r.success && [r.data.km_inicial, r.data.km_final, r.data.sentido, r.data.pista, r.data.faixa]).toEqual([
      10, 20, "crescente", "principal", "faixa_a",
    ]);
  });

  // CHECK `trecho_linear_completo` (mig 0046) exige sentido/pista/faixa NOT NULL
  // em trecho linear — pego na verificação ao vivo, invisível ao mock do insert.
  it.each(["sentido", "pista", "faixa"] as const)("recusa %s ausente ou fora do enum", (campo) => {
    expect(segmentoWizardFormSchema.safeParse({ ...valido, [campo]: "" }).success).toBe(false);
    expect(segmentoWizardFormSchema.safeParse({ ...valido, [campo]: "Norte–Sul" }).success).toBe(false);
  });

  it("recusa km final antes do inicial", () => {
    expect(
      segmentoWizardFormSchema.safeParse({ ...valido, km_final: "5+000" }).success
    ).toBe(false);
  });
});

describe("T-169 f7 criarSegmentoWizardAction — geometria derivada da malha (§5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: true } });
    obraSelectMock.mockResolvedValue({ data: { id: OBRA_ID, projeto_id: PROJETO_ID, tenant_id: OBRA_TENANT_ID } });
    trechoSelectMock.mockResolvedValue({ data: [{ ordem: 2 }], error: null });
    geometriaMock.mockResolvedValue({
      linha: { type: "LineString", coordinates: [[-39, -9], [-39, -8]] },
      ponto: { type: "Point", coordinates: [-39, -9] },
      latitude: -9,
      longitude: -39,
    });
    trechoInsertMock.mockResolvedValue({ error: null });
    trechoUpdateEqMock.mockResolvedValue({ error: null });
  });

  it("grava `trecho` linear com coordenadas DERIVADAS (nunca do formulário)", async () => {
    const r = await criarSegmentoWizardAction(valido);
    expect(r).toEqual({ ok: true });
    expect(trechoInsertMock).toHaveBeenCalledWith({
      tenant_id: OBRA_TENANT_ID,
      obra_id: OBRA_ID,
      tipo: "linear",
      rodovia: "BR-116/BA",
      km_inicial: 10,
      km_final: 20,
      sentido: "crescente",
      pista: "principal",
      faixa: "faixa_a",
      latitude: -9,
      longitude: -39,
      // T-246: a conexão direta (postgres.js) manda objeto como '[object Object]';
      // GeoJSON vai como texto, que o PostGIS lê com SRID 4326.
      geom: JSON.stringify({ type: "Point", coordinates: [-39, -9] }),
      geom_trecho: JSON.stringify({ type: "LineString", coordinates: [[-39, -9], [-39, -8]] }),
      criado_por: USER_ID,
    });
    // A derivação usa a rodovia/km informados e a concessão da OBRA.
    expect(geometriaMock).toHaveBeenCalledWith(
      expect.anything(),
      PROJETO_ID,
      "BR-116/BA",
      10,
      20
    );
  });

  it("intervalo sem marcos → erro de campo 'Não há malha cadastrada neste intervalo.'", async () => {
    geometriaMock.mockResolvedValue({ linha: null, ponto: null, latitude: null, longitude: null });
    const r = await criarSegmentoWizardAction(valido);
    expect(r).toMatchObject({
      ok: false,
      error: "Não há malha cadastrada neste intervalo.",
      fieldErrors: { km_inicial: expect.any(String) },
    });
    expect(trechoInsertMock).not.toHaveBeenCalled();
  });

  it("não-admin é negado; obra invisível é negada", async () => {
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: false } });
    expect((await criarSegmentoWizardAction(valido)).ok).toBe(false);

    obraSelectMock.mockResolvedValue({ data: null });
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: true } });
    expect((await criarSegmentoWizardAction(valido)).ok).toBe(false);
    expect(trechoInsertMock).not.toHaveBeenCalled();
  });

  it("remover: soft-delete (excluido_em), nunca DELETE físico", async () => {
    trechoSelectMaybeMock.mockResolvedValue({ data: { id: TRECHO_ID } });
    const r = await removerSegmentoWizardAction(TRECHO_ID);
    expect(r).toEqual({ ok: true });
    expect(trechoUpdateEqMock).toHaveBeenCalled();

    trechoSelectMaybeMock.mockResolvedValue({ data: null });
    expect((await removerSegmentoWizardAction(TRECHO_ID)).ok).toBe(false);
  });

  // Soft-delete não passa pelo FK: sem esta guarda, arquivar esconderia
  // aplicações/ensaios já lançados no trecho.
  it.each(["aplicacao_cbuq", "ensaio_campo", "segmento"])(
    "remover: bloqueia segmento com %s lançado",
    async (tabela) => {
      trechoSelectMaybeMock.mockResolvedValue({ data: { id: TRECHO_ID, [tabela]: [{ count: 1 }] } });
      const r = await removerSegmentoWizardAction(TRECHO_ID);
      expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/não pode ser removido/) });
      expect(trechoUpdateEqMock).not.toHaveBeenCalled();
    }
  );
});
