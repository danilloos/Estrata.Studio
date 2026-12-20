import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

/**
 * Página /cadastro/perfil: a tela "Perfil da rodovia". Todos os usuários da concessão veem; só o administrador edita
 * (`podeAdministrar`, a mesma função da action). A página lê só o primeiro trecho do eixo; os vizinhos a tela busca depois.
 */
const h = vi.hoisted(() => ({
  admin: false,
  concessoes: [{ id: "11111111-1111-1111-1111-111111111111", nome: "Concessão Exemplo" }] as { id: string; nome: string }[],
  eixos: { ok: true, eixos: [] } as unknown,
  trechos: { ok: true, trechos: [] } as unknown,
  dados: vi.fn(),
  virada: null as string | null,
}));

vi.mock("@/lib/auth", () => ({
  autorizar: async () => ({ userId: "u1", tenantId: "t1", isTenantAdmin: h.admin, isPlatformAdmin: false }),
  podeAdministrar: () => h.admin,
}));
vi.mock("@/lib/admin/queries", () => ({ listProjetosOptions: async () => h.concessoes }));
vi.mock("@/lib/cadastro/eixo/queries", () => ({ listarEixos: async () => h.eixos, viradaVigenteEm: async () => h.virada }));
vi.mock("@/lib/cadastro/greide/queries", () => ({
  listarTrechosDoEixo: async () => h.trechos,
  carregarDadosTrecho: h.dados,
}));
vi.mock("@/components/cadastro/PerfilRodovia", () => ({
  PerfilRodovia: (p: { eixoId: string; podeEditar: boolean; indiceInicial: number; inicial: unknown; trechos: unknown[] }) => (
    <div data-testid="perfil-rodovia" data-eixo={p.eixoId} data-pode-editar={String(p.podeEditar)} data-inicial={p.inicial ? "sim" : "nao"} data-trechos={p.trechos.length} />
  ),
}));

import PerfilPagina from "../page";

const C = "11111111-1111-1111-1111-111111111111";
const E1 = "44444444-4444-4444-4444-444444444441";
const E2 = "44444444-4444-4444-4444-444444444442";
const eixo = (id: string, codigo: string, tipo = "PS") => ({
  id,
  codigo,
  rodovia: "BR-999",
  uf: "BA",
  tipo,
  sentido: null,
  cenario: "EXISTENTE",
  vig_ini: "2026-12-16",
  vig_fim: null,
  partes: 2,
});
const TRECHOS = [
  { trecho_snv: "999BBA0010", km_snv_ini: 20, km_snv_fim: 20.4 },
  { trecho_snv: "999BBA0020", km_snv_ini: 0, km_snv_fim: 0.6 },
];

async function abrir(params: { concessao?: string; eixo?: string } = {}) {
  const ui = await PerfilPagina({ searchParams: Promise.resolve(params) });
  return render(ui);
}

beforeEach(() => {
  h.admin = false;
  h.concessoes = [{ id: C, nome: "Concessão Exemplo" }];
  h.eixos = { ok: true, eixos: [eixo(E1, "BR999BA-PS")] };
  h.trechos = { ok: true, trechos: TRECHOS };
  h.dados.mockReset().mockResolvedValue({ ok: true, dados: { trecho: "999BBA0010", terreno: [], greide: {} } });
  h.virada = null;
});

describe("página /cadastro/perfil", () => {
  it("virada nos últimos 30 dias: aviso curto com a data e sem km anterior", async () => {
    h.virada = "2026-12-10T15:00:00+00:00";
    await abrir();
    expect(screen.getByRole("status")).toHaveTextContent(
      "O eixo desta concessão foi atualizado em 10/12/2026. Os km mostrados já são os novos."
    );
  });

  it("sem virada vigente: nenhum aviso", async () => {
    await abrir();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("o seletor só oferece eixo em uso: o encerrado (vig_fim preenchido) fica de fora", async () => {
    h.eixos = { ok: true, eixos: [{ ...eixo(E1, "BR999BA-PS"), vig_fim: "2026-12-10" }, eixo(E2, "BR999BA-PS2")] };
    await abrir();
    expect(screen.getByTestId("perfil-rodovia")).toHaveAttribute("data-eixo", E2);
  });

  it("tem o título Perfil da rodovia e as abas do Cadastro Rodoviário", async () => {
    await abrir();
    expect(screen.getByRole("heading", { level: 1, name: "Perfil da rodovia" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Perfil da rodovia" })).toHaveAttribute("aria-current", "page");
  });

  it("um eixo principal só: abre direto no primeiro trecho e lê só esse trecho", async () => {
    await abrir();
    const tela = screen.getByTestId("perfil-rodovia");
    expect(tela).toHaveAttribute("data-eixo", E1);
    expect(tela).toHaveAttribute("data-trechos", "2");
    expect(tela).toHaveAttribute("data-inicial", "sim");
    expect(h.dados).toHaveBeenCalledTimes(1);
    expect(h.dados).toHaveBeenCalledWith(E1, "999BBA0010");
  });

  it("leitor e contratada veem a tela sem edição; administrador, com", async () => {
    await abrir();
    expect(screen.getByTestId("perfil-rodovia")).toHaveAttribute("data-pode-editar", "false");
  });

  it("administrador abre a tela com edição", async () => {
    h.admin = true;
    await abrir();
    expect(screen.getByTestId("perfil-rodovia")).toHaveAttribute("data-pode-editar", "true");
  });

  it("vários eixos principais: pede para escolher e não lê trecho nenhum; marginal não entra", async () => {
    h.eixos = { ok: true, eixos: [eixo(E1, "BR999BA-PC", "PC"), eixo(E2, "BR999BA-PD", "PD"), eixo("x", "BR999BA-MD", "MD")] };
    await abrir();
    expect(screen.queryByTestId("perfil-rodovia")).toBeNull();
    expect(screen.getByText(/escolha o eixo/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /BR999BA-PC/ })).toHaveAttribute("href", `/cadastro/perfil?concessao=${C}&eixo=${E1}`);
    expect(screen.getByRole("link", { name: /BR999BA-PD/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /BR999BA-MD/ })).toBeNull();
    expect(h.dados).not.toHaveBeenCalled();
  });

  it("?eixo= escolhe o eixo; eixo que não é principal ou não existe volta para a escolha", async () => {
    h.eixos = { ok: true, eixos: [eixo(E1, "BR999BA-PC", "PC"), eixo(E2, "BR999BA-PD", "PD")] };
    await abrir({ eixo: E2 });
    expect(screen.getByTestId("perfil-rodovia")).toHaveAttribute("data-eixo", E2);
    expect(h.dados).toHaveBeenCalledWith(E2, "999BBA0010");
  });

  it("?eixo= desconhecido não abre nada", async () => {
    h.eixos = { ok: true, eixos: [eixo(E1, "BR999BA-PC", "PC"), eixo(E2, "BR999BA-PD", "PD")] };
    await abrir({ eixo: "44444444-4444-4444-4444-444444444449" });
    expect(screen.queryByTestId("perfil-rodovia")).toBeNull();
  });

  it("falha ao ler o trecho de abertura: a tela abre sem dado e carrega sozinha, com tentar de novo", async () => {
    h.dados.mockResolvedValue({ ok: false });
    await abrir();
    expect(screen.getByTestId("perfil-rodovia")).toHaveAttribute("data-inicial", "nao");
  });

  it("eixo sem trecho SNV: estado vazio", async () => {
    h.trechos = { ok: true, trechos: [] };
    await abrir();
    expect(screen.getByText(/sem trecho/i)).toBeInTheDocument();
    expect(screen.queryByTestId("perfil-rodovia")).toBeNull();
  });

  it("falha ao ler os trechos: erro com o que fazer", async () => {
    h.trechos = { ok: false };
    await abrir();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("sem eixo principal: estado vazio que manda gerar os eixos no Cadastro Rodoviário", async () => {
    h.eixos = { ok: true, eixos: [] };
    await abrir();
    expect(screen.getByText(/nenhum eixo principal/i)).toBeInTheDocument();
  });

  it("falha ao ler os eixos: erro", async () => {
    h.eixos = { ok: false };
    await abrir();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("várias concessões e nenhuma escolhida: pede para escolher", async () => {
    h.concessoes = [
      { id: C, nome: "Concessão Exemplo" },
      { id: "22222222-2222-2222-2222-222222222222", nome: "Concessão Modelo" },
    ];
    await abrir();
    expect(screen.getByText("Escolha a concessão.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Concessão Modelo" })).toHaveAttribute(
      "href",
      "/cadastro/perfil?concessao=22222222-2222-2222-2222-222222222222"
    );
  });

  it("sem nenhuma concessão visível: estado vazio próprio", async () => {
    h.concessoes = [];
    await abrir();
    expect(screen.getByText("Nenhuma concessão disponível")).toBeInTheDocument();
  });
});
