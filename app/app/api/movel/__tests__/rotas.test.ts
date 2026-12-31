// @vitest-environment node
/**
 * Rotas do aplicativo de campo: entrar, sair e pacote do turno. O aplicativo não usa cookie: manda o token de sessão no
 * cabeçalho `Authorization`. As leituras correm com o cliente de dados DESSE token (RLS do usuário).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const TOKEN = "tok-de-sessao-inventado.abc%2Bdef%3D";
const m = vi.hoisted(() => ({
  bloqueada: vi.fn(),
  restante: vi.fn(),
  falha: vi.fn(),
  sucesso: vi.fn(),
  signInEmail: vi.fn(),
  signOut: vi.fn(),
  jwtDaSessao: vi.fn(),
  verificar: vi.fn(),
  cookies: vi.fn(),
  limite: vi.fn(),
  rpc: vi.fn(),
  tabelas: {} as Record<string, { data: unknown; error: unknown }>,
  autorizacoes: [] as string[],
  tabelasLidas: [] as string[],
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: m.cookies, headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/rate-limit", () => ({ estourouLimite: m.limite }));
vi.mock("@/lib/neon/tentativas", () => ({ tentativaBloqueada: m.bloqueada, ipDoCliente: async () => "200.1.1.1" }));
vi.mock("@/lib/neon/espera-login", () => ({
  esperaLoginRestanteS: m.restante,
  registrarFalhaDeSenha: m.falha,
  registrarSucessoDeLogin: m.sucesso,
  fraseDeEspera: (s: number) => `Tente de novo em ${s} segundos.`,
}));
vi.mock("@/lib/neon/auth-client", () => ({ signInEmail: m.signInEmail, signOut: m.signOut }));
vi.mock("@/lib/neon/session", () => ({
  APP_SESSION_COOKIE: "pc_session",
  APP_JWT_COOKIE: "pc_jwt",
  jwtDaSessao: m.jwtDaSessao,
  verificarJwtDetalhado: m.verificar,
}));
vi.mock("@/lib/neon/storage", () => ({ criarStorage: () => ({}) }));
vi.mock("@/lib/instalacao/servicos", () => ({ enderecoDataApi: () => "https://dados.exemplo.invalid" }));
vi.mock("@/lib/instalacao/servidor", () => ({ operadorConfigurado: () => true }));
vi.mock("@/lib/supabase-admin", () => ({ adminSql: () => async () => [] }));
vi.mock("@neondatabase/postgrest-js", () => ({
  NeonPostgrestClient: class {
    constructor(o: { options: { global: { headers: Record<string, string> } } }) {
      m.autorizacoes.push(o.options.global.headers.Authorization ?? "");
    }
    rpc(nome: string, args: unknown) {
      return m.rpc(nome, args);
    }
    schema() {}
    from(tabela: string) {
      const r = m.tabelas[tabela] ?? { data: null, error: null };
      const elo: Record<string, unknown> = {
        then: (ok: (v: unknown) => unknown, nao: (e: unknown) => unknown) => Promise.resolve(r).then(ok, nao),
      };
      for (const k of ["select", "is", "eq", "in", "order", "limit", "range", "maybeSingle"]) elo[k] = () => elo;
      m.tabelasLidas.push(tabela);
      return elo;
    }
  },
}));

import { PacoteSchema } from "@/lib/campo/acesso";
import { POST as entrar } from "../entrar/route";
import { GET as pacote } from "../pacote/route";
import { POST as sair } from "../sair/route";

const post = (rota: string, corpo?: unknown, cab: Record<string, string> = {}) =>
  new Request(`https://app.exemplo.invalid/api/movel/${rota}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...cab },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
const pedirPacote = (cab: Record<string, string> = { Authorization: `Bearer ${TOKEN}` }) =>
  pacote(new Request("https://app.exemplo.invalid/api/movel/pacote", { headers: cab }));

const P1 = "00000000-0000-4000-8000-000000000001";
const P2 = "00000000-0000-4000-8000-000000000002";
const USUARIO = { id: "00000000-0000-4000-8000-0000000000aa", email: "fiscal@exemplo.invalid", name: null, emailVerified: true };

beforeEach(() => {
  vi.clearAllMocks();
  m.autorizacoes.length = m.tabelasLidas.length = 0;
  m.cookies.mockRejectedValue(new Error("rota do aplicativo não pode ler nem gravar cookie"));
  m.bloqueada.mockResolvedValue(false);
  m.restante.mockResolvedValue(0);
  m.falha.mockResolvedValue(0);
  m.limite.mockReturnValue(false);
  m.signOut.mockResolvedValue(true);
  m.signInEmail.mockResolvedValue({ ok: true, sessionToken: TOKEN, user: { id: USUARIO.id, email: USUARIO.email } });
  m.jwtDaSessao.mockResolvedValue({ jwt: "jwt-novo", renovado: true });
  m.verificar.mockResolvedValue({ estado: "ok", user: USUARIO });
  m.tabelas = {
    app_user: { data: { nome: "Fiscal de Teste" }, error: null },
    tenant: { data: { nome: "Cliente Exemplo", logo_url: "/api/arquivos/publico/tenant-logos/x.png" }, error: null },
    projeto: {
      data: [
        { id: P1, nome: "Concessão Um", codigo: "C1", rodovias: ["BR-000"], logo_url: null },
        { id: P2, nome: "Concessão Dois", codigo: null, rodovias: null, logo_url: null },
      ],
      error: null,
    },
  };
  m.rpc.mockImplementation(async (nome: string, args: { p_projeto?: string }) => {
    if (nome === "usuario_aceitou_politica_vigente") return { data: true, error: null };
    if (nome === "pode_escrever_projeto") return { data: args.p_projeto === P1, error: null };
    return { data: false, error: null };
  });
});

describe("POST /api/movel/entrar", () => {
  it("senha certa devolve o token no corpo, sem cookie", async () => {
    const r = await entrar(post("entrar", { email: "Fiscal@exemplo.invalid", senha: "segredo-de-teste" }));
    expect(r.status).toBe(200);
    expect(r.headers.get("set-cookie")).toBeNull();
    expect(r.headers.get("cache-control")).toBe("no-store");
    const corpo = await r.json();
    expect(corpo).toEqual({ ok: true, token: TOKEN, serverNow: expect.any(String) });
    expect(m.sucesso).toHaveBeenCalledWith("fiscal@exemplo.invalid", "200.1.1.1");
  });

  it("senha errada: 401 e soma falha, como no site", async () => {
    m.signInEmail.mockResolvedValue({ ok: false, status: 401, code: "X", message: "x" });
    m.falha.mockResolvedValue(15);
    const r = await entrar(post("entrar", { email: "a@exemplo.invalid", senha: "x" }));
    expect(r.status).toBe(401);
    expect(await r.json()).toMatchObject({ ok: false, code: "unauthorized", esperaS: 15 });
    expect(m.falha).toHaveBeenCalledWith("a@exemplo.invalid", "200.1.1.1");
  });

  it("usuário bloqueado: 403", async () => {
    m.signInEmail.mockResolvedValue({ ok: false, status: 403, code: "BANNED", message: "x" });
    const r = await entrar(post("entrar", { email: "a@exemplo.invalid", senha: "x" }));
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ ok: false, code: "forbidden", error: expect.stringContaining("bloqueado") });
  });

  it("limite de tentativas e espera crescente: 429 sem conferir a senha", async () => {
    m.bloqueada.mockResolvedValueOnce(true);
    expect((await entrar(post("entrar", { email: "a@exemplo.invalid", senha: "x" }))).status).toBe(429);
    m.restante.mockResolvedValue(30);
    const r = await entrar(post("entrar", { email: "a@exemplo.invalid", senha: "x" }));
    expect(r.status).toBe(429);
    expect(await r.json()).toMatchObject({ esperaS: 30, code: "server_error" });
    expect(m.signInEmail).not.toHaveBeenCalled();
  });

  it("serviço de login fora do ar: 503 e não soma falha", async () => {
    m.signInEmail.mockRejectedValue(new Error("rede"));
    const r = await entrar(post("entrar", { email: "a@exemplo.invalid", senha: "x" }));
    expect(r.status).toBe(503);
    expect(m.falha).not.toHaveBeenCalled();
  });

  it("corpo sem senha: 400; de outro site: 403; corpo grande: 413", async () => {
    expect((await entrar(post("entrar", { email: "a@exemplo.invalid" }))).status).toBe(400);
    expect((await entrar(post("entrar", { email: "a@b.invalid", senha: "x" }, { Origin: "https://outro.invalid" }))).status).toBe(403);
    expect((await entrar(post("entrar", { email: "a@b.invalid", senha: "x".repeat(5000) }))).status).toBe(413);
    expect(m.signInEmail).not.toHaveBeenCalled();
  });
});

describe("GET /api/movel/pacote", () => {
  it("traz usuário, cliente e concessões com o direito de gravar, lidos com a sessão do token", async () => {
    const r = await pedirPacote();
    expect(r.status).toBe(200);
    const corpo = await r.json();
    expect(PacoteSchema.safeParse(corpo).success).toBe(true);
    expect(corpo).toEqual({
      ok: true,
      serverNow: expect.any(String),
      usuario: { id: USUARIO.id, nome: "Fiscal de Teste" },
      cliente: { nome: "Cliente Exemplo", logoUrl: "/api/arquivos/publico/tenant-logos/x.png" },
      concessoes: [
        { id: P1, nome: "Concessão Um", codigo: "C1", logoUrl: null, rodovias: ["BR-000"], podeGravar: true },
        { id: P2, nome: "Concessão Dois", codigo: null, logoUrl: null, rodovias: [], podeGravar: false },
      ],
      obras: [],
      equipamentos: [],
    });
    expect(m.jwtDaSessao).toHaveBeenCalledWith(TOKEN, null);
    expect(new Set(m.autorizacoes)).toEqual(new Set(["Bearer jwt-novo"]));
  });

  it("sem token, com token malformado ou recusado pelo login: 401", async () => {
    expect((await pedirPacote({})).status).toBe(401);
    for (const ruim of ["Bearer a;b=cccccccccccccccccc", "Bearer", "Basic abcdefghijklmnopqrst"]) {
      expect((await pedirPacote({ Authorization: ruim })).status).toBe(401);
    }
    expect(m.jwtDaSessao).not.toHaveBeenCalled();
    m.jwtDaSessao.mockResolvedValue(null);
    expect((await pedirPacote()).status).toBe(401);
    m.jwtDaSessao.mockResolvedValue({ jwt: "ruim", renovado: true });
    m.verificar.mockResolvedValue({ estado: "invalido" });
    expect((await pedirPacote()).status).toBe(401);
  });

  it("login fora do ar não é sessão vencida: 503", async () => {
    m.jwtDaSessao.mockResolvedValue({ indisponivel: true });
    expect((await pedirPacote()).status).toBe(503);
    m.jwtDaSessao.mockResolvedValue({ jwt: "j", renovado: true });
    m.verificar.mockResolvedValue({ estado: "indisponivel" });
    expect((await pedirPacote()).status).toBe(503);
  });

  it("sem o aceite da política vigente: 403 com código próprio e nenhum dado", async () => {
    m.rpc.mockImplementation(async (nome: string) => ({ data: nome === "is_platform_admin" ? false : false, error: null }));
    const r = await pedirPacote();
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ ok: false, code: "aceite", error: expect.any(String), serverNow: expect.any(String) });
  });

  it("fichas: obras em que a pessoa preenche, com ensaios, limites, mistura e referência; o laboratório lê as visões dele", async () => {
    const O1 = "00000000-0000-4000-8000-000000000011";
    const O2 = "00000000-0000-4000-8000-000000000012";
    const T1 = "00000000-0000-4000-8000-000000000021";
    let lab = false;
    m.rpc.mockImplementation(async (nome: string, args: { p_obra?: string }) => ({
      data: nome === "usuario_aceitou_politica_vigente" || (nome === "pode_preencher_ficha" && args.p_obra === O1) || (nome === "eh_so_laboratorio" && lab),
      error: null,
    }));
    const traco = { id: T1, numero: "CBUQ-01", faixa: "C", teor_ligante_alvo: null, ativo: true, status: "aprovado", temperatura_alvo: "165" };
    const linhas = (projeto: object) => ({ data: [{ id: O1, nome: "Obra Um", ...projeto }, { id: O2, nome: "Só consulta", ...projeto }], error: null });
    Object.assign(m.tabelas, {
      ficha_en_saio: { data: [], error: null },
      obra: linhas({ projeto_id: P1 }),
      equipamento: { data: [{ id: O2, codigo: "EQ-000001", descricao: "Densímetro", data_validade: "2027-01-31" }], error: null },
      projeto_dosagem: { data: [traco, { ...traco, id: O2, status: "obsoleto" }], error: null },
      fe_habilitada: { data: [{ obra_id: O1, fe_code: "FE38", habilitada: false }], error: null },
    });
    // A obra é lida em lista e, no traço, pela linha: a mesma resposta serve às duas.
    (m.tabelas.obra!.data as { projeto_id?: string }).projeto_id = P1;
    const r = await pedirPacote();
    const corpo = PacoteSchema.parse(await r.json());
    expect(corpo.obras).toEqual([
      {
        id: O1, nome: "Obra Um", concessaoId: P1, ensaios: ["FE04", "FE33", "FE21"], limites: expect.any(Object), fe02: [],
        tracos: [{ id: T1, rotulo: "CBUQ-01, faixa C", temperaturaAlvo: 165, gmm: null }],
      },
    ]);
    expect(corpo.obras[0]!.limites.FE21).toMatchObject({ lim_temp_mistura_min_c: 145 });
    expect(corpo.equipamentos).toEqual([{ id: O2, codigo: "EQ-000001", descricao: "Densímetro", validade: "2027-01-31" }]);

    lab = true;
    m.tabelasLidas.length = 0;
    Object.assign(m.tabelas, { vw_laboratorio_obra: linhas({}), vw_laboratorio_traco_obra: { data: [traco], error: null } });
    const doLab = PacoteSchema.parse(await (await pedirPacote()).json());
    expect(doLab.obras).toMatchObject([{ id: O1, concessaoId: null }]);
    for (const fechada of ["obra", "equipamento", "projeto_dosagem", "fe_habilitada", "limite_aceite"]) expect(m.tabelasLidas).not.toContain(fechada);
  });

  it("falha ao ler o que a ficha usa também é 503", async () => {
    m.tabelas.equipamento = { data: null, error: { message: "x" } };
    expect((await pedirPacote()).status).toBe(503);
  });

  it("falha de leitura é 503, nunca lista vazia", async () => {
    m.tabelas.projeto = { data: null, error: { message: "x" } };
    expect((await pedirPacote()).status).toBe(503);
  });

  it("acima do limite: 429; o do endereço vale antes de chamar o serviço de login", async () => {
    m.limite.mockImplementation((chave: string) => chave.startsWith("movel:"));
    expect((await pedirPacote()).status).toBe(429);
    m.jwtDaSessao.mockClear();
    m.limite.mockImplementation((chave: string) => chave === "movel-ip:200.1.1.1");
    expect((await pedirPacote()).status).toBe(429);
    expect(m.jwtDaSessao).not.toHaveBeenCalled();
  });

  it("dois pedidos ao mesmo tempo leem cada um com o próprio token", async () => {
    m.jwtDaSessao.mockImplementation(async (t: string) => ({ jwt: `jwt-${t.slice(-1)}`, renovado: true }));
    const usados: string[] = [];
    m.rpc.mockImplementation(async (nome: string) => {
      await new Promise((r) => setTimeout(r, 1));
      usados.push(nome);
      return { data: true, error: null };
    });
    const [a, b] = await Promise.all(
      ["A", "B"].map((x) => pedirPacote({ Authorization: `Bearer token-de-sessao-${x}` })),
    );
    expect([a!.status, b!.status]).toEqual([200, 200]);
    // Um cliente de dados por pedido: nenhum foi criado pelo caminho do cookie nem reaproveitado do outro.
    expect(m.autorizacoes.sort()).toEqual(["Bearer jwt-A", "Bearer jwt-B"]);
  });
});

describe("POST /api/movel/sair", () => {
  it("encerra a sessão do token no serviço de login", async () => {
    const r = await sair(post("sair", undefined, { Authorization: `Bearer ${TOKEN}` }));
    expect(r.status).toBe(200);
    expect(m.signOut).toHaveBeenCalledWith(TOKEN);
  });

  it("serviço de login não confirma: 503, para o aplicativo saber que a sessão continua", async () => {
    m.signOut.mockResolvedValue(false);
    expect((await sair(post("sair", undefined, { Authorization: `Bearer ${TOKEN}` }))).status).toBe(503);
  });

  it("sem token: 401 e nada é chamado; de outro site: 403", async () => {
    expect((await sair(post("sair"))).status).toBe(401);
    expect((await sair(post("sair", undefined, { Authorization: `Bearer ${TOKEN}`, Origin: "https://outro.invalid" }))).status).toBe(403);
    expect(m.signOut).not.toHaveBeenCalled();
  });
});
