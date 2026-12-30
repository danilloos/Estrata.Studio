import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { ReactNode } from "react";

/**
 * T-281 J2 (DECISÃO-128): a página do furo vale pela concessão do furo e abre sem obra ativa.
 * Escrita (botões e anexos) = `podeEscreverConcessao(projeto do furo)`, nunca a obra do cookie.
 */
const h = vi.hoisted(() => ({
  push: vi.fn(),
  back: vi.fn(),
  cookieObra: vi.fn(),
  projetoDaObra: vi.fn(),
  podeConcessao: vi.fn(),
  furo: null as Record<string, unknown> | null,
  dado: vi.fn(),
  podeReabrir: vi.fn(),
  historico: vi.fn(),
  verRelatorios: vi.fn(),
  ensaios: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ push: h.push, back: h.back, refresh: vi.fn() }),
  usePathname: () => "/sondagens/s1",
}));
vi.mock("@/lib/auth", () => ({
  autorizar: async () => ({ userId: "u1", tenantId: "t1", isTenantAdmin: false, isPlatformAdmin: false }),
  podeAdministrar: () => false,
  getActiveObraId: () => h.cookieObra(),
  podeEscreverConcessao: (p: string) => h.podeConcessao(p),
  podeReabrirTestemunho: (p: string) => h.podeReabrir(p),
  podeVerRelatoriosConcessao: (p: string) => h.verRelatorios(p),
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from() {
      const b = { select: () => b, eq: () => b, maybeSingle: () => h.projetoDaObra() };
      return b;
    },
  }),
}));
vi.mock("@/lib/sondagem/queries", () => ({
  getSondagem: async () => h.furo ?? FURO,
  listSondagens: async () => ({ ok: true, sondagens: [] }),
  listUnidades: async () => [],
}));
vi.mock("@/lib/sondagem/anexo", () => ({ assinarAnexosSondagem: async () => [] }));
vi.mock("@/lib/sondagem/ensaios", async (orig) => ({
  ...(await orig<typeof import("@/lib/sondagem/ensaios")>()),
  listEnsaiosPorCamadas: () => h.ensaios(),
}));
vi.mock("@/app/(operacao)/sondagens/actions", () => ({ conferirSondagemAction: vi.fn(), excluirSondagemAction: vi.fn() }));
vi.mock("@/app/(operacao)/sondagens/anexo_actions", () => ({
  anexarSondagemAction: vi.fn(),
  anexarFotoTestemunhoAction: vi.fn(),
  excluirAnexoSondagemAction: vi.fn(),
}));
vi.mock("@/app/(operacao)/sondagens/testemunho_actions", () => ({
  marcarExtraidoAction: vi.fn(),
  registrarFechamentoAction: vi.fn(),
  salvarProducaoAction: vi.fn(),
  reabrirTestemunhoAction: vi.fn(),
  marcarCamadaEnsaiarAction: vi.fn(),
}));
vi.mock("@/lib/testemunho/dados", () => ({ lerDadoTestemunho: (id: string) => h.dado(id) }));
vi.mock("@/lib/testemunho/historico", () => ({ lerHistorico: (id: string) => h.historico(id) }));
vi.mock("@/app/(operacao)/sondagens/exportar", () => ({ ERRO_PNG: "x", exportarPng: vi.fn(), exportarSvg: vi.fn() }));
vi.mock("../[id]/PerfilExportavel", () => ({ PerfilExportavel: () => null }));
// O painel de edição real esconde o botão para o leitor (FormPanel); o dublê faz o mesmo pelo contexto.
vi.mock("@/app/(operacao)/sondagens/SondagemFormPanel", async () => {
  const { usePodeEscrever } = await import("@/lib/hooks/usePodeEscrever");
  return { SondagemFormPanel: () => (usePodeEscrever() ? <button type="button">Editar</button> : null) };
});

const FURO = {
  id: "s1",
  projeto_id: "p-furo",
  codigo: "SP-01",
  tipo: "spt",
  status: "rascunho",
  km: 10,
  rodovia: "BR-116",
  lado: null,
  executora: null,
  latitude: null,
  longitude: null,
  cota_boca_m: null,
  cota_origem: null,
  origem_dado: "campo",
  prof_final_m: 5,
  data_fim: null,
  dados: {},
  anexos: [],
  camadas: [{ id: "c1", prof_de_m: 0, prof_ate_m: 1, descricao: "Argila" }],
  spt: [],
  na: [],
  manobras: [],
  dcp: [],
};

const HISTORICO = { linha: [] as unknown[], naoEnsaiar: new Map(), envio: null as unknown, recebimento: null as unknown, correcoes: [], extracao: null };

import SondagemDetalhePage from "../[id]/page";
import { proximoCaminhoSeguro } from "@/lib/domain/obra/escolha";

async function abrir(): Promise<ReactNode> {
  return SondagemDetalhePage({ params: Promise.resolve({ id: "s1" }) });
}

beforeEach(() => {
  for (const f of Object.values(h)) if (typeof f === "function") f.mockReset();
  h.cookieObra.mockResolvedValue(null);
  h.projetoDaObra.mockResolvedValue({ data: null, error: null });
  h.podeConcessao.mockResolvedValue(true);
  h.furo = null;
  h.dado.mockResolvedValue({ ok: true, dado: null });
  h.podeReabrir.mockResolvedValue(false);
  h.historico.mockResolvedValue({ ok: true, historico: HISTORICO });
  h.verRelatorios.mockResolvedValue(false);
  h.ensaios.mockResolvedValue({ porCamada: new Map(), falhou: false });
  Object.defineProperty(document, "referrer", { value: "", configurable: true });
});

describe("página do testemunho: extração", () => {
  it("só o testemunho mostra o painel de extração e a etiqueta, lendo os dados do banco", async () => {
    const { unmount } = render(await abrir());
    expect(screen.queryByRole("heading", { name: "Extração do testemunho" })).toBeNull();
    expect(h.dado).not.toHaveBeenCalled();
    unmount();

    h.furo = { ...FURO, tipo: "testemunho", codigo: "CP-0001" };
    render(await abrir());
    expect(h.dado).toHaveBeenCalledWith("s1");
    expect(screen.getByRole("heading", { name: "Extração do testemunho" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /imprimir etiqueta/i })).toHaveAttribute("href", "/etiquetas/testemunho?sondagem=s1");
  });

  it("leitura dos dados que falha vira erro na tela, sem botões de extração", async () => {
    h.furo = { ...FURO, tipo: "testemunho", codigo: "CP-0001" };
    h.dado.mockResolvedValue({ ok: false, error: "Não foi possível carregar os dados da extração. Atualize a página." });
    render(await abrir());
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível carregar os dados da extração");
    expect(screen.queryByRole("button", { name: /marcar como extraído/i })).toBeNull();
  });

  it("leitor da concessão vê o painel, mas sem envio de foto", async () => {
    h.podeConcessao.mockResolvedValue(false);
    h.furo = { ...FURO, tipo: "testemunho", codigo: "CP-0001" };
    render(await abrir());
    expect(screen.getByRole("button", { name: /marcar como extraído/i })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /enviar foto/i })).toBeNull();
  });
});

describe("página do testemunho: reabrir (0232)", () => {
  const EXTRAIDO = { extraidoEm: "2026-12-24T17:30:00+00:00", extraidoLocal: "2026-12-24T14:30", tapadoEm: null, tapadoLocal: null, tapamentoMaterial: null, dataCamada: null, cargaNotaFiscal: null, tracoDosagem: null };

  it("pergunta a permissão pela concessão do furo e mostra o botão a quem pode; outro tipo de furo nem pergunta", async () => {
    h.furo = { ...FURO, tipo: "testemunho", codigo: "CP-0001" };
    h.dado.mockResolvedValue({ ok: true, dado: EXTRAIDO });
    h.podeReabrir.mockResolvedValue(true);
    const { unmount } = render(await abrir());
    expect(h.podeReabrir).toHaveBeenCalledWith("p-furo");
    expect(screen.getByRole("button", { name: /^reabrir testemunho$/i })).toBeEnabled();
    unmount();

    h.podeReabrir.mockClear();
    h.furo = null;
    render(await abrir());
    expect(h.podeReabrir).not.toHaveBeenCalled();
  });

  it("quem não pode reabrir não vê o botão, mesmo com o testemunho extraído", async () => {
    h.furo = { ...FURO, tipo: "testemunho", codigo: "CP-0001" };
    h.dado.mockResolvedValue({ ok: true, dado: EXTRAIDO });
    render(await abrir());
    expect(screen.queryByRole("button", { name: /reabrir testemunho/i })).toBeNull();
  });
});

describe("página do testemunho: histórico e laudo (0246)", () => {
  const CP = { ...FURO, tipo: "testemunho", codigo: "CPA-0001", camadas: [{ id: "c1", sufixo: "A", prof_de_m: 0, prof_ate_m: 0.1, descricao: null }] };
  const PRONTO = {
    ...HISTORICO,
    envio: { id: "e1", codigo: "G-0001" },
    recebimento: { situacao: "integra", decisao: null },
    naoEnsaiar: new Map([["c1", { motivo: "Fina demais", por: "Ana", em: "2026-01-22T12:00:00Z" }]]),
  };

  it("mostra a linha do tempo da peça; outro tipo de furo não lê o histórico nem fala em laudo", async () => {
    h.furo = CP;
    h.historico.mockResolvedValue({ ok: true, historico: { ...HISTORICO, linha: [{ id: "extracao", em: "2026-01-01T12:00:00Z", por: "Ana", titulo: "Extraído", detalhes: [] }] } });
    const { unmount } = render(await abrir());
    const secao = screen.getByRole("region", { name: "Histórico do testemunho" });
    expect(secao).toHaveTextContent("Extraído");
    expect(secao).toHaveTextContent("01/01/2026 09:00 por Ana");
    unmount();
    h.historico.mockClear();
    h.verRelatorios.mockClear();
    h.furo = null;
    render(await abrir());
    expect(h.historico).not.toHaveBeenCalled();
    expect(h.verRelatorios).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: /Laudo|Histórico/ })).toBeNull();
  });

  it("quem vê relatórios baixa o laudo quando nada falta", async () => {
    h.furo = CP;
    h.verRelatorios.mockResolvedValue(true);
    h.historico.mockResolvedValue({ ok: true, historico: PRONTO });
    render(await abrir());
    expect(h.verRelatorios).toHaveBeenCalledWith("p-furo");
    expect(screen.getByRole("link", { name: "Baixar laudo (PDF)" })).toHaveAttribute("href", "/api/sondagens/s1/laudo");
    expect(screen.getByText(/Não será ensaiada: Fina demais/)).toBeInTheDocument();
  });

  it("o que falta aparece em lista, sem o botão; quem não vê relatórios não vê a seção", async () => {
    h.furo = CP;
    h.verRelatorios.mockResolvedValue(true);
    const { unmount } = render(await abrir());
    const secao = screen.getByRole("region", { name: "Laudo do testemunho" });
    expect(secao).toHaveTextContent("O testemunho não está em um envio ao laboratório.");
    expect(secao).toHaveTextContent(/Camada A: falta/);
    expect(screen.queryByRole("link", { name: /Baixar laudo/ })).toBeNull();
    unmount();
    h.verRelatorios.mockResolvedValue(false);
    render(await abrir());
    expect(screen.queryByRole("region", { name: "Laudo do testemunho" })).toBeNull();
  });

  it("histórico ou ensaios que não carregam: aviso, sem laudo e sem marcar camada", async () => {
    h.furo = CP;
    h.verRelatorios.mockResolvedValue(true);
    h.historico.mockResolvedValue({ ok: false, error: "Não foi possível carregar o histórico do testemunho. Atualize a página." });
    const { unmount } = render(await abrir());
    expect(screen.getByRole("region", { name: "Histórico do testemunho" })).toHaveTextContent(/Não foi possível carregar o histórico/);
    expect(screen.getByRole("region", { name: "Laudo do testemunho" })).toHaveTextContent(/Não foi possível conferir/);
    expect(screen.queryByRole("button", { name: /Não ensaiar/ })).toBeNull();
    unmount();
    h.historico.mockResolvedValue({ ok: true, historico: PRONTO });
    h.ensaios.mockResolvedValue({ porCamada: new Map(), falhou: true });
    render(await abrir());
    expect(screen.queryByRole("link", { name: /Baixar laudo/ })).toBeNull();
  });
});

describe("página do furo sem obra ativa", () => {
  it("abre sem cookie de obra; escritor da concessão vê editar, conferir e anexar", async () => {
    render(await abrir());
    expect(h.podeConcessao).toHaveBeenCalledWith("p-furo");
    expect(screen.getByRole("button", { name: "Editar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Marcar como conferida" })).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Anexar arquivo" })).toBeInTheDocument();
  });

  it("leitor da concessão não vê nenhum botão de edição nem o envio de anexo", async () => {
    h.podeConcessao.mockResolvedValue(false);
    render(await abrir());
    expect(screen.queryByRole("button", { name: "Editar" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Marcar como conferida" })).toBeNull();
    expect(screen.queryByRole("form", { name: "Anexar arquivo" })).toBeNull();
  });

  it("obra ativa de OUTRA concessão: a permissão segue a concessão do furo", async () => {
    h.cookieObra.mockResolvedValue("obra-x");
    h.projetoDaObra.mockResolvedValue({ data: { projeto_id: "p-outra" }, error: null });
    render(await abrir());
    expect(h.podeConcessao).toHaveBeenCalledWith("p-furo");
    expect(h.podeConcessao).not.toHaveBeenCalledWith("p-outra");
  });

  it("Voltar sem histórico no app vai ao mapa de materiais com a camada de furos (sem obra)", async () => {
    render(await abrir());
    fireEvent.click(screen.getByRole("button", { name: /Voltar/ }));
    expect(h.push).toHaveBeenCalledWith("/obras?vista=materiais&camadas=furos");
  });

  it("Voltar com obra ativa da mesma concessão cai em /sondagens", async () => {
    h.cookieObra.mockResolvedValue("obra-x");
    h.projetoDaObra.mockResolvedValue({ data: { projeto_id: "p-furo" }, error: null });
    render(await abrir());
    fireEvent.click(screen.getByRole("button", { name: /Voltar/ }));
    expect(h.push).toHaveBeenCalledWith("/sondagens");
  });

  it("obra ativa de outra concessão: Voltar cai no mapa, não em /sondagens", async () => {
    h.cookieObra.mockResolvedValue("obra-x");
    h.projetoDaObra.mockResolvedValue({ data: { projeto_id: "p-outra" }, error: null });
    render(await abrir());
    fireEvent.click(screen.getByRole("button", { name: /Voltar/ }));
    expect(h.push).toHaveBeenCalledWith("/obras?vista=materiais&camadas=furos");
  });

  it("registrar ensaio sem obra da concessão leva à escolha de obra e volta ao /ensaios", async () => {
    render(await abrir());
    const link = screen.getByRole("link", { name: "Registrar ensaio (escolha a obra)" });
    const href = link.getAttribute("href") ?? "";
    expect(href.startsWith("/obras?next=")).toBe(true);
    const next = new URL(href, "http://x").searchParams.get("next");
    expect(next).toMatch(/^\/ensaios\?action=addEnsaio&ref_tipo=sondagem_camada&ref_id=c1/);
    expect(proximoCaminhoSeguro(next)).toBe(next);
  });

  it("registrar ensaio com obra da mesma concessão segue direto para /ensaios", async () => {
    h.cookieObra.mockResolvedValue("obra-x");
    h.projetoDaObra.mockResolvedValue({ data: { projeto_id: "p-furo" }, error: null });
    render(await abrir());
    const link = screen.getByRole("link", { name: "Registrar ensaio" });
    expect(link.getAttribute("href")).toMatch(/^\/ensaios\?action=addEnsaio/);
  });
});

describe("página da janela de pavimento", () => {
  const CAMADAS = [
    { id: "c1", prof_de_m: 0, prof_ate_m: 0.05, descricao: "CBUQ", funcao_pavimento: "revestimento", material_pavimento_cod: "concreto_asfaltico" },
    { id: "c2", prof_de_m: 0.05, prof_ate_m: 0.2, descricao: "Brita", funcao_pavimento: "base", material_pavimento_cod: "outro", material_pavimento: "Escória" },
  ];
  const JANELA = {
    ...FURO, tipo: "pavimento", codigo: "PP-01", prof_final_m: 0.2, camadas: CAMADAS,
    dados: { pav_pista: "principal", pav_tipo_pista: "dupla", pav_faixa: "faixa_1", pav_sentido: "crescente", janela_comprimento_cm: 60, janela_largura_cm: 40, janela_defeitos: ["P"] },
  };

  it("mostra local, tamanho, defeitos, material das camadas e o corte em caixa", async () => {
    h.furo = JANELA;
    render(await abrir());
    expect(screen.getByRole("heading", { name: "Janela de pavimento" })).toBeInTheDocument();
    expect(screen.getByText("60 × 40 cm")).toBeInTheDocument();
    expect(screen.getByText("P: Panelas ou buracos")).toBeInTheDocument();
    expect(screen.getByText("Pista principal · Pista dupla · Faixa 1 · Crescente")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Material" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Escória" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /PP-01.*Espessura total: 20 cm/ })).toBeInTheDocument();
  });

  it("a lista do que falta já vem com o botão bloqueado", async () => {
    h.furo = JANELA;
    render(await abrir());
    expect(screen.getByRole("button", { name: "Marcar como conferida" })).toBeDisabled();
    expect(screen.getByText("Anexe uma foto da janela.")).toBeInTheDocument();
  });

  it("o testemunho mostra função e material; o furo SPT segue como antes", async () => {
    h.furo = { ...JANELA, tipo: "testemunho", codigo: "CP-0002", dados: {} };
    const { unmount } = render(await abrir());
    expect(screen.getByRole("cell", { name: "Concreto asfáltico" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Corte do pavimento" })).toBeInTheDocument();
    unmount();
    h.furo = null;
    render(await abrir());
    expect(screen.queryByRole("columnheader", { name: "Material" })).toBeNull();
    expect(screen.getByRole("button", { name: "Marcar como conferida" })).toBeEnabled();
  });
});
