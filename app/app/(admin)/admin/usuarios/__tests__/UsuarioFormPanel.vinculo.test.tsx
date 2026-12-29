import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

/**
 * Acesso por projeto na tela de usuários. Defeito antigo (r16): o seletor "Projeto" começava no PRIMEIRO projeto do cliente
 * (estado interno) mas listava só os projetos em que a pessoa ainda NÃO está; clicar "Adicionar" sem mexer no seletor agia
 * sobre o projeto onde ela JÁ está, enquanto a tela mostrava outro. Agora: o seletor começa vazio (exige escolha), "Adicionar"
 * só age sobre o projeto que a tela mostra, e mudar o papel de um vínculo existente tem controle próprio na linha do vínculo.
 */
const salvarMembershipMock = vi.fn();
const removerMembershipMock = vi.fn();
const definirLaboratorioMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/admin/usuario/actions", () => ({
  gerarLinkSenhaUsuarioAction: vi.fn(),
  definirBloqueioUsuarioAction: vi.fn(),
  removerMembershipAction: (...a: unknown[]) => removerMembershipMock(...a),
  salvarMembershipAction: (...a: unknown[]) => salvarMembershipMock(...a),
  definirLaboratorioUsuarioAction: (...a: unknown[]) => definirLaboratorioMock(...a),
  salvarUsuarioAction: vi.fn(),
  reenviarConviteAction: vi.fn(),
  revogarConviteAction: vi.fn(),
}));

import { UsuarioFormPanel } from "../[id]/UsuarioFormPanel";
import type { UsuarioRow } from "@/lib/admin/schema";

const UM = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const DOIS = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const TRES = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const PROJETOS = [
  { id: UM, nome: "Projeto Alfa Um" },
  { id: DOIS, nome: "Projeto Alfa Dois" },
  { id: TRES, nome: "Projeto Alfa Três" },
];

function usuario(memberships: UsuarioRow["memberships"]): UsuarioRow {
  return {
    id: "u",
    nome: "Vera",
    email: "vera@x.test",
    is_tenant_admin: false,
    criado_em: "2026-09-01",
    bloqueado: false,
    ultimo_acesso: null,
    convite_pendente: false,
    convite_enviado_em: null,
    memberships,
  };
}

beforeEach(() => {
  salvarMembershipMock.mockReset().mockResolvedValue({ ok: true });
  removerMembershipMock.mockReset().mockResolvedValue({ ok: true });
  definirLaboratorioMock.mockReset().mockResolvedValue({ ok: true });
});

describe("laboratório de quem tem o papel Laboratório (0245)", () => {
  const LABS = [
    { id: "l1", nome: "Laboratório A", ativo: true },
    { id: "l2", nome: "Laboratório B", ativo: true },
    { id: "l3", nome: "Laboratório Velho", ativo: false },
  ];
  const abrir = (laboratorio_id: string | null, role: "laboratorio" | "operador" = "laboratorio") =>
    render(<UsuarioFormPanel usuario={usuario([{ projeto_id: UM, projeto_nome: "Projeto Alfa Um", role, laboratorio_id }])} projetos={PROJETOS} laboratorios={LABS} ehVoceMesmo={false} />);
  const seletor = () => screen.getByLabelText("Laboratório em Projeto Alfa Um") as HTMLSelectElement;

  it("só aparece para o papel Laboratório", () => {
    abrir(null, "operador");
    expect(screen.queryByLabelText("Laboratório em Projeto Alfa Um")).toBeNull();
  });

  it("sem laboratório, avisa que a pessoa não vê envios; a lista só tem os ativos", () => {
    abrir(null);
    expect(screen.getByText(/não vê nenhum envio/)).toBeInTheDocument();
    expect([...seletor().options].map((o) => o.textContent)).toEqual(["Sem laboratório", "Laboratório A", "Laboratório B"]);
    expect(screen.queryByRole("button", { name: "Salvar laboratório em Projeto Alfa Um" })).toBeNull();
  });

  it("escolher e salvar age só sobre o projeto da linha; voltar para vazio desliga", async () => {
    abrir("l1");
    expect(screen.queryByText(/não vê nenhum envio/)).toBeNull();
    fireEvent.change(seletor(), { target: { value: "l2" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar laboratório em Projeto Alfa Um" }));
    await waitFor(() => expect(definirLaboratorioMock).toHaveBeenCalledWith("u", { projeto_id: UM, laboratorio_id: "l2" }));
    fireEvent.change(seletor(), { target: { value: "" } });
    fireEvent.click(await screen.findByRole("button", { name: "Salvar laboratório em Projeto Alfa Um" }));
    await waitFor(() => expect(definirLaboratorioMock).toHaveBeenLastCalledWith("u", { projeto_id: UM, laboratorio_id: null }));
  });

  it("laboratório ligado que foi desativado continua aparecendo, marcado", () => {
    abrir("l3");
    expect(seletor().value).toBe("l3");
    expect(seletor().selectedOptions[0]).toHaveTextContent("Laboratório Velho (inativo)");
  });

  it("recusa do banco aparece na tela", async () => {
    definirLaboratorioMock.mockResolvedValue({ ok: false, error: "Escolha um laboratório ativo do cadastro." });
    abrir(null);
    fireEvent.change(seletor(), { target: { value: "l1" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar laboratório em Projeto Alfa Um" }));
    expect(await screen.findByText("Escolha um laboratório ativo do cadastro.")).toBeInTheDocument();
  });
});

describe("seletor de projeto ao adicionar", () => {
  it("a pessoa já está no PRIMEIRO projeto: clicar 'Adicionar' sem escolher não faz nada (o acidente da r16)", () => {
    render(<UsuarioFormPanel usuario={usuario([{ projeto_id: UM, projeto_nome: "Projeto Alfa Um", role: "leitor", laboratorio_id: null }])} projetos={PROJETOS} ehVoceMesmo={false} />);
    const botao = screen.getByRole("button", { name: "Adicionar" });
    expect(botao).toBeDisabled();
    fireEvent.click(botao);
    expect(salvarMembershipMock).not.toHaveBeenCalled();
  });

  it("o seletor começa vazio e só lista os projetos que a pessoa AINDA NÃO tem", () => {
    render(<UsuarioFormPanel usuario={usuario([{ projeto_id: UM, projeto_nome: "Projeto Alfa Um", role: "leitor", laboratorio_id: null }])} projetos={PROJETOS} ehVoceMesmo={false} />);
    const seletor = screen.getByLabelText("Projeto") as HTMLSelectElement;
    expect(seletor.value).toBe("");
    expect([...seletor.options].map((o) => o.textContent)).toEqual(["Escolha um projeto…", "Projeto Alfa Dois", "Projeto Alfa Três"]);
  });

  it("depois de escolher, 'Adicionar' age exatamente sobre o projeto mostrado, com o papel escolhido", async () => {
    render(<UsuarioFormPanel usuario={usuario([{ projeto_id: UM, projeto_nome: "Projeto Alfa Um", role: "leitor", laboratorio_id: null }])} projetos={PROJETOS} ehVoceMesmo={false} />);
    fireEvent.change(screen.getByLabelText("Projeto"), { target: { value: TRES } });
    fireEvent.change(screen.getByLabelText("Papel"), { target: { value: "gestor" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    await waitFor(() => expect(salvarMembershipMock).toHaveBeenCalledTimes(1));
    expect(salvarMembershipMock).toHaveBeenCalledWith("u", { projeto_id: TRES, role: "gestor" });
  });

  it("sem nenhum vínculo: também exige escolher o projeto", () => {
    render(<UsuarioFormPanel usuario={usuario([])} projetos={PROJETOS} ehVoceMesmo={false} />);
    expect(screen.getByLabelText("Projeto")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Adicionar" })).toBeDisabled();
  });

  it("projeto escolhido que deixa de estar disponível (a pessoa passou a ter o vínculo): volta a exigir escolha", () => {
    const { rerender } = render(<UsuarioFormPanel usuario={usuario([])} projetos={PROJETOS} ehVoceMesmo={false} />);
    fireEvent.change(screen.getByLabelText("Projeto"), { target: { value: DOIS } });
    expect(screen.getByRole("button", { name: "Adicionar" })).toBeEnabled();
    rerender(<UsuarioFormPanel usuario={usuario([{ projeto_id: DOIS, projeto_nome: "Projeto Alfa Dois", role: "operador", laboratorio_id: null }])} projetos={PROJETOS} ehVoceMesmo={false} />);
    expect(screen.getByRole("button", { name: "Adicionar" })).toBeDisabled();
  });
});

describe("papel de um vínculo que já existe", () => {
  const vinculos = [
    { projeto_id: UM, projeto_nome: "Projeto Alfa Um", role: "leitor" as const, laboratorio_id: null },
    { projeto_id: DOIS, projeto_nome: "Projeto Alfa Dois", role: "operador" as const, laboratorio_id: null },
  ];

  it("cada linha tem o seu seletor de papel, com o papel atual, e o botão de salvar só aparece quando o papel muda", () => {
    render(<UsuarioFormPanel usuario={usuario(vinculos)} projetos={PROJETOS} ehVoceMesmo={false} />);
    const seletor = screen.getByLabelText("Papel em Projeto Alfa Um") as HTMLSelectElement;
    expect(seletor.value).toBe("leitor");
    expect(screen.queryByRole("button", { name: "Salvar papel em Projeto Alfa Um" })).toBeNull();
    fireEvent.change(seletor, { target: { value: "gestor" } });
    expect(screen.getByRole("button", { name: "Salvar papel em Projeto Alfa Um" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Salvar papel em Projeto Alfa Dois" })).toBeNull();
  });

  it("salvar o papel age só sobre o projeto da linha", async () => {
    render(<UsuarioFormPanel usuario={usuario(vinculos)} projetos={PROJETOS} ehVoceMesmo={false} />);
    fireEvent.change(screen.getByLabelText("Papel em Projeto Alfa Dois"), { target: { value: "admin" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar papel em Projeto Alfa Dois" }));
    await waitFor(() => expect(salvarMembershipMock).toHaveBeenCalledTimes(1));
    expect(salvarMembershipMock).toHaveBeenCalledWith("u", { projeto_id: DOIS, role: "admin" });
  });

  it("voltar ao papel atual esconde o botão de salvar", () => {
    render(<UsuarioFormPanel usuario={usuario(vinculos)} projetos={PROJETOS} ehVoceMesmo={false} />);
    const seletor = screen.getByLabelText("Papel em Projeto Alfa Um");
    fireEvent.change(seletor, { target: { value: "gestor" } });
    fireEvent.change(seletor, { target: { value: "leitor" } });
    expect(screen.queryByRole("button", { name: "Salvar papel em Projeto Alfa Um" })).toBeNull();
  });

  it("remover continua na linha e age só sobre o projeto dela", async () => {
    render(<UsuarioFormPanel usuario={usuario(vinculos)} projetos={PROJETOS} ehVoceMesmo={false} />);
    const linha = screen.getByText("Projeto Alfa Dois").closest("[data-vinculo]") as HTMLElement;
    fireEvent.click(within(linha).getByRole("button", { name: "Remover" }));
    await waitFor(() => expect(removerMembershipMock).toHaveBeenCalledWith("u", DOIS));
  });
});
