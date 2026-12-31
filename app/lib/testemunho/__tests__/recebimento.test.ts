import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  assinar: vi.fn(),
  validar: vi.fn(),
  tenant: vi.fn(),
  respostas: {} as Record<string, { data: unknown; error: unknown }>,
  filtros: [] as { tabela: string; op: string; col: string; val: unknown }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: h.tenant }));
vi.mock("@/lib/sondagem/anexo", () => ({ BUCKET_SONDAGEM_ANEXOS: "sondagem-anexos", validarArquivoAnexo: h.validar }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: h.rpc,
    storage: { from: () => ({ upload: h.upload, remove: h.remove, createSignedUrls: h.assinar }) },
    from: (tabela: string) => {
      const c: Record<string, unknown> = {};
      const resp = () => h.respostas[tabela] ?? { data: [], error: null };
      for (const op of ["eq", "in", "is", "not", "neq"]) {
        c[op] = (col: string, val: unknown) => {
          h.filtros.push({ tabela, op, col, val });
          return c;
        };
      }
      for (const m of ["select", "order", "limit"]) c[m] = () => c;
      c.range = async (de: number) => (resp().error ? resp() : { data: de === 0 ? resp().data : [], error: null });
      c.maybeSingle = async () => {
        const r = resp();
        return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error };
      };
      c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resp()).then(ok, ko);
      return c;
    },
  }),
}));

import { avisosDeRecebimento, darCiencia, laboratorioLigado, lerRecebimento, registrarRecebimento } from "../recebimento";

const ENVIO = "00000000-0000-4000-8000-0000000000e1";
const PECA = "00000000-0000-4000-8000-000000000051";
const dados = (extra = {}) => ({ envioId: ENVIO, sondagemId: PECA, situacao: "integra" as const, porQr: true, observacao: "", motivo: "", ...extra });
const foto = () => new File([new Uint8Array([0xff, 0xd8, 0xff])], "peça.jpg", { type: "image/jpeg" });
const erro = (code: string | undefined, message = "x") => h.rpc.mockResolvedValue({ data: null, error: { code, message } });

beforeEach(() => {
  vi.clearAllMocks();
  h.respostas = {};
  h.filtros.length = 0;
  h.rpc.mockResolvedValue({ data: "r1", error: null });
  h.upload.mockResolvedValue({ data: {}, error: null });
  h.remove.mockResolvedValue({ data: [], error: null });
  h.assinar.mockImplementation(async (ks: string[]) => ({ data: ks.map((path) => ({ path, signedUrl: `https://foto/${path}`, error: null })), error: null }));
  h.validar.mockResolvedValue({ ok: true, mime: "image/jpeg" });
  h.tenant.mockResolvedValue("t1");
});

describe("registrarRecebimento", () => {
  it("sem foto chama só a função do banco", async () => {
    expect(await registrarRecebimento("u1", dados(), null)).toEqual({ ok: true });
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.rpc).toHaveBeenCalledWith("testemunho_receber", {
      p_remessa: ENVIO, p_sondagem: PECA, p_situacao: "integra", p_por_qr: true, p_observacao: "", p_foto: null, p_motivo: "",
    });
  });

  it("com foto: confere que a peça é recebível antes de gravar o arquivo, no caminho que o banco aceita", async () => {
    h.respostas.vw_laboratorio_peca = { data: [{ sondagem_id: PECA }], error: null };
    expect(await registrarRecebimento("u1", dados({ situacao: "quebrada" }), foto())).toEqual({ ok: true });
    const caminho = h.upload.mock.calls[0][0] as string;
    expect(caminho).toMatch(new RegExp(`^t1/${PECA}/recebimento-[0-9a-f-]{36}-`));
    expect(h.rpc).toHaveBeenCalledWith("testemunho_receber", expect.objectContaining({ p_foto: caminho }));
    expect(h.filtros).toEqual(expect.arrayContaining([
      { tabela: "vw_laboratorio_peca", op: "eq", col: "remessa_id", val: ENVIO },
      { tabela: "vw_laboratorio_peca", op: "eq", col: "sondagem_id", val: PECA },
    ]));
  });

  it("peça que a sessão não recebe: não grava arquivo nem registro", async () => {
    const r = await registrarRecebimento("u1", dados({ situacao: "quebrada" }), foto());
    expect(r.ok).toBe(false);
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("arquivo que não é imagem é recusado", async () => {
    h.respostas.vw_laboratorio_peca = { data: [{ sondagem_id: PECA }], error: null };
    h.validar.mockResolvedValue({ ok: true, mime: "application/pdf" });
    expect(await registrarRecebimento("u1", dados({ situacao: "quebrada" }), foto())).toEqual({ ok: false, error: expect.stringMatching(/imagem/i) });
    expect(h.upload).not.toHaveBeenCalled();
  });

  it("banco recusou: a foto enviada é apagada; sem resposta do banco ela fica, porque o registro pode ter sido gravado", async () => {
    h.respostas.vw_laboratorio_peca = { data: [{ sondagem_id: PECA }], error: null };
    erro("23514", "Este envio foi cancelado.");
    expect(await registrarRecebimento("u1", dados({ situacao: "quebrada" }), foto())).toEqual({ ok: false, error: expect.stringMatching(/cancelado/i) });
    expect(h.remove).toHaveBeenCalledWith([h.upload.mock.calls[0][0]]);
    h.remove.mockClear();
    erro(undefined, "fetch failed");
    expect((await registrarRecebimento("u1", dados({ situacao: "quebrada" }), foto())).ok).toBe(false);
    expect(h.remove).not.toHaveBeenCalled();
  });

  it("recusas do banco têm frase própria", async () => {
    erro("23505");
    expect(await registrarRecebimento("u1", dados(), null)).toEqual({ ok: false, error: expect.stringMatching(/já foi conferido/i) });
    erro("42501");
    expect(await registrarRecebimento("u1", dados(), null)).toEqual({ ok: false, error: expect.stringMatching(/só consulta/i) });
    erro("P0002");
    expect(await registrarRecebimento("u1", dados(), null)).toEqual({ ok: false, error: expect.stringMatching(/atualize a página/i) });
    erro("23514", "Tire a foto da peça: ela é obrigatória quando a peça não chega íntegra.");
    expect(await registrarRecebimento("u1", dados(), null)).toEqual({ ok: false, error: expect.stringMatching(/foto/i) });
  });
});

describe("lerRecebimento", () => {
  const REMESSA = { id: ENVIO, projeto_id: "p1", codigo: "G-0001", data_envio: "2026-01-20", transportado_por: "João", observacao: null, cancelada_em: null };
  const item = (sufixo: string) => ({ item_id: `i${sufixo}`, sondagem_id: PECA, camada_id: `c${sufixo}`, codigo_testemunho: "CPA-0001", codigo_provisorio: "T-7K2M9Q", sufixo, caixa: "Caixa 1", km: 410.05, sentido: "crescente", faixa: "faixa_1" });
  const registro = (numero: number, extra = {}) => ({
    id: `r${numero}`, numero, sondagem_id: PECA, situacao: "integra", por_qr: true, observacao: null, foto_key: null, motivo_correcao: null,
    registrado_por: "u1", registrado_em: "2026-01-21T12:00:00Z", visto_por: null, visto_em: null, ...extra,
  });

  it("junta as camadas por testemunho e traz os registros do mais novo ao mais antigo, com a foto assinada", async () => {
    h.respostas.testemunho_remessa = { data: [REMESSA], error: null };
    h.respostas.vw_laboratorio_peca = { data: [item("B"), item("A")], error: null };
    h.respostas.testemunho_recebimento = {
      data: [registro(1), registro(2, { situacao: "quebrada", foto_key: "t1/x/recebimento-1.jpg", motivo_correcao: "marquei errado" })],
      error: null,
    };
    h.respostas.app_user = { data: [{ id: "u1", nome: "Ana" }], error: null };
    const r = await lerRecebimento(ENVIO);
    expect(r).toMatchObject({
      ok: true,
      envio: {
        codigo: "G-0001",
        projetoId: "p1",
        cancelado: false,
        pecas: [{
          sondagemId: PECA, codigo: "CPA-0001", codigoProvisorio: "T-7K2M9Q", caixa: "Caixa 1", letras: ["A", "B"], local: "km 410+050, crescente, faixa 1",
          registros: [
            { id: "r2", situacao: "quebrada", fotoUrl: "https://foto/t1/x/recebimento-1.jpg", motivoCorrecao: "marquei errado", por: "Ana" },
            { id: "r1", situacao: "integra", fotoUrl: null },
          ],
        }],
      },
    });
  });

  it("traz a última decisão do gestor sobre cada registro danificado e as camadas que não serão ensaiadas", async () => {
    const evento = (numero: number, tipo: string, extra = {}) => ({
      id: `v${numero}`, numero, sondagem_id: PECA, tipo, recebimento_id: null, camada_id: null, sufixo: null, motivo: `m${numero}`,
      de_antes: null, ate_antes: null, de_depois: null, ate_depois: null, por: "u1", em: "2026-01-22T12:00:00Z", ...extra,
    });
    h.respostas.testemunho_remessa = { data: [REMESSA], error: null };
    h.respostas.vw_laboratorio_peca = { data: [item("A"), item("B")], error: null };
    h.respostas.testemunho_recebimento = { data: [registro(1, { situacao: "quebrada" }), registro(2, { situacao: "trincada" })], error: null };
    h.respostas.testemunho_evento = {
      data: [
        // Camada apagada depois da marca; a letra A voltou em outra camada, que ninguém marcou.
        evento(5, "dispensar", { camada_id: "apagada", sufixo: "A" }),
        evento(4, "dispensar", { camada_id: "cB", sufixo: "B" }),
        evento(3, "nova_extracao", { recebimento_id: "r2" }),
        evento(1, "ensaiar", { recebimento_id: "r1" }),
        evento(2, "ensaiar", { recebimento_id: "r2" }),
      ],
      error: null,
    };
    const r = await lerRecebimento(ENVIO);
    const peca = r.ok ? r.envio!.pecas[0] : null;
    expect(peca?.registros.map((x) => x.decisao?.tipo)).toEqual(["nova_extracao", "ensaiar"]);
    expect(peca?.registros[0].decisao).toEqual({ tipo: "nova_extracao", motivo: "m3", por: null, em: "2026-01-22T12:00:00Z" });
    expect(peca?.naoEnsaiar).toEqual([{ letra: "B", motivo: "m4" }]);
    h.respostas.testemunho_evento = { data: null, error: { message: "boom" } };
    expect((await lerRecebimento(ENVIO)).ok).toBe(false);
  });

  it("nome que a sessão não lê (laboratório) vem nulo; envio que não vê é nulo; leitura que falha é erro", async () => {
    h.respostas.testemunho_remessa = { data: [REMESSA], error: null };
    h.respostas.vw_laboratorio_peca = { data: [item("A")], error: null };
    h.respostas.testemunho_recebimento = { data: [registro(1)], error: null };
    const r = await lerRecebimento(ENVIO);
    expect(r.ok && r.envio?.pecas[0].registros[0].por).toBeNull();
    h.respostas.testemunho_recebimento = { data: null, error: { message: "boom" } };
    expect((await lerRecebimento(ENVIO)).ok).toBe(false);
    h.respostas.testemunho_remessa = { data: [], error: null };
    expect(await lerRecebimento(ENVIO)).toEqual({ ok: true, envio: null });
  });
});

describe("avisos ao gestor", () => {
  it("conta danificada e não chegou sem ciência, na concessão; erro não vira aviso falso", async () => {
    h.respostas.vw_testemunho_recebimento_atual = { data: [{ id: "a" }, { id: "b" }], error: null };
    expect(await avisosDeRecebimento("p1")).toBe(2);
    expect(h.filtros).toEqual(expect.arrayContaining([
      { tabela: "vw_testemunho_recebimento_atual", op: "eq", col: "projeto_id", val: "p1" },
      { tabela: "vw_testemunho_recebimento_atual", op: "neq", col: "situacao", val: "integra" },
      { tabela: "vw_testemunho_recebimento_atual", op: "is", col: "visto_em", val: null },
    ]));
    h.respostas.vw_testemunho_recebimento_atual = { data: null, error: { message: "boom" } };
    expect(await avisosDeRecebimento("p1")).toBe(0);
  });

  it("ciência chama a função do banco e traduz a recusa", async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    expect(await darCiencia("r1")).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("testemunho_recebimento_ciente", { p_recebimento: "r1" });
    erro("42501");
    expect(await darCiencia("r1")).toEqual({ ok: false, error: expect.stringMatching(/gestor ou o administrador/i) });
  });
});

describe("laboratorioLigado", () => {
  it("lê só o vínculo da própria pessoa com o papel laboratório", async () => {
    h.respostas.projeto_membership = { data: [{ laboratorio_id: null }], error: null };
    expect(await laboratorioLigado("u1")).toBe(false);
    h.respostas.projeto_membership = { data: [{ laboratorio_id: null }, { laboratorio_id: "l1" }], error: null };
    expect(await laboratorioLigado("u1")).toBe(true);
    expect(h.filtros).toEqual(expect.arrayContaining([
      { tabela: "projeto_membership", op: "eq", col: "user_id", val: "u1" },
      { tabela: "projeto_membership", op: "eq", col: "role", val: "laboratorio" },
    ]));
  });

  it("leitura que falha não acusa falta de ligação", async () => {
    h.respostas.projeto_membership = { data: null, error: { message: "boom" } };
    expect(await laboratorioLigado("u1")).toBe(true);
  });
});
