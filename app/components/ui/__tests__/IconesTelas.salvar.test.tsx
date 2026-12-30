import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/home",
}));
vi.mock("@/lib/admin/obra/actions", () => ({
  criarProjetoAction: vi.fn(),
  renomearProjetoAction: vi.fn(),
}));
vi.mock("@/lib/admin/tenant/actions", () => ({ criarTenantAction: vi.fn() }));
vi.mock("@/lib/admin/usuario/actions", () => ({ convidarUsuarioAction: vi.fn() }));
vi.mock("@/lib/caminhao/actions", () => ({ trocarMotoristaAction: vi.fn() }));
vi.mock("@/lib/usina/actions", () => ({ definirLocalizacaoUsinaAction: vi.fn() }));
vi.mock("@/lib/neon/auth-actions", () => ({ trocarSenhaAction: vi.fn() }));
vi.mock("@/components/mapas/MapsLinkInput", () => ({ MapsLinkInput: () => null }));
vi.mock("@/components/sondagem/useResumoFuro", () => ({
  useResumoFuro: () => ({ estado: "erro", resumo: null, tentarDeNovo: vi.fn() }),
}));
vi.mock("@/components/sondagem/PerfilIndividual", () => ({ PerfilIndividual: () => null }));

import { NovoProjetoPanel } from "@/app/(admin)/admin/projetos/NovoProjetoPanel";
import { NovoTenantPanel } from "@/app/(admin)/admin/clientes/NovoTenantPanel";
import { RenomearProjetoPanel } from "@/app/(admin)/admin/projetos/RenomearProjetoPanel";
import { ConvidarUsuarioPanel } from "@/app/(admin)/admin/usuarios/ConvidarUsuarioPanel";
import { TrocarSenhaPanel } from "@/app/(operacao)/perfil/TrocarSenhaPanel";
import { DefinirLocalizacaoUsina } from "@/app/(operacao)/usinas/[id]/DefinirLocalizacaoUsina";
import { MotoristaCampo } from "@/components/caminhao/MotoristaCampo";
import { CartaoFuro } from "@/components/sondagem/CartaoFuro";

/** Ícone da biblioteca de ação: um `svg` escondido do leitor de tela dentro do botão. */
function temIcone(el: HTMLElement) {
  const svg = el.querySelector("svg");
  expect(svg).not.toBeNull();
  expect(svg?.getAttribute("aria-hidden")).toBe("true");
}

describe("ícones de ação nos botões de gravar (Salvar / Cadastrar / Criar / Tentar de novo)", () => {
  it("NovoProjetoPanel: 'Criar projeto' leva o ícone", () => {
    render(<NovoProjetoPanel />);
    fireEvent.click(screen.getByRole("button", { name: "+ Novo projeto" }));
    temIcone(screen.getByRole("button", { name: "Criar projeto" }));
  });

  it("NovoTenantPanel: 'Criar cliente e enviar convite' leva o ícone", () => {
    render(<NovoTenantPanel />);
    fireEvent.click(screen.getByRole("button", { name: "+ Nova concessão" }));
    temIcone(screen.getByRole("button", { name: "Criar cliente e enviar convite" }));
  });

  it("RenomearProjetoPanel: 'Salvar nome' leva o ícone de salvar", () => {
    render(<RenomearProjetoPanel projetoId="33333333-3333-4333-8333-333333333333" nomeAtual="Rodovias Modelo" pode />);
    fireEvent.click(screen.getByRole("button", { name: "Renomear" }));
    temIcone(screen.getByRole("button", { name: "Salvar nome" }));
  });

  it("ConvidarUsuarioPanel: 'Enviar convite' leva o ícone de enviar", () => {
    render(<ConvidarUsuarioPanel projetos={[{ id: "44444444-4444-4444-4444-444444444444", nome: "Concessão" }]} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Convidar usuário" }));
    temIcone(screen.getByRole("button", { name: "Enviar convite" }));
  });

  it("TrocarSenhaPanel: 'Salvar nova senha' leva o ícone de salvar", () => {
    render(<TrocarSenhaPanel />);
    temIcone(screen.getByRole("button", { name: "Salvar nova senha" }));
  });

  it("DefinirLocalizacaoUsina: 'Salvar' leva o ícone de salvar", () => {
    render(<DefinirLocalizacaoUsina usinaId="u-1" latitude={null} longitude={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Definir localização" }));
    temIcone(screen.getByRole("button", { name: "Salvar" }));
  });

  it("MotoristaCampo: 'Salvar motorista' leva o ícone de salvar", () => {
    render(<MotoristaCampo caminhaoId="c1" motorista={null} podeTrocar />);
    temIcone(screen.getByRole("button", { name: "Salvar motorista" }));
  });

  it("CartaoFuro: 'Tentar de novo' leva o ícone de tentar de novo", () => {
    render(<CartaoFuro id="a" fixado={false} />);
    temIcone(screen.getByRole("button", { name: "Tentar de novo" }));
  });
});
