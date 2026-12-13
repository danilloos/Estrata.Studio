import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ENV_FIXTURE } from "@/lib/instalacao/__tests__/fixture";
import { render, screen } from "@testing-library/react";

const m = vi.hoisted(() => ({ politica: null as unknown }));
vi.mock("@/lib/lgpd/politica_queries", () => ({ getPoliticaPublicaPorSlug: async () => m.politica }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import PrivacidadePage from "../page";
import PoliticaClientePage from "../[slug]/page";
import TermosPage from "../../termos/page";
import { TERMOS_VERSAO } from "@/lib/lgpd/termos";

const base = { cliente: "Acme Rodovias", slug: "acme" };
const versao = (o: object) => ({
  versao: 3, tipo: "texto", url: null, texto: "Texto próprio da Acme sobre privacidade e dados.",
  canal_email: "lgpd@acme.com", encarregado_nome: "Maria Souza", criado_em: "2026-12-05T12:00:00Z", ...o,
});

beforeEach(() => {
  m.politica = null;
  for (const [k, v] of Object.entries(ENV_FIXTURE)) vi.stubEnv(k, v);
});
afterEach(() => vi.unstubAllEnvs());

describe("páginas públicas de privacidade e Termos (T-259, T-269)", () => {
  it("/privacidade: nota curta do operador, com a identificação dele", () => {
    const { container } = render(<PrivacidadePage />);
    expect(screen.getByRole("heading", { level: 1, name: "Privacidade na plataforma" })).toBeInTheDocument();
    expect(container.textContent).toContain("00.000.000/0001-91");
    expect(container.textContent).toMatch(/operadora/);
    expect(container.textContent).toMatch(/política de privacidade que vale para você é a dela/);
  });

  it("/termos: versão, vigência e o Anexo DPA", () => {
    const { container } = render(<TermosPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Termos de Serviço" })).toBeInTheDocument();
    expect(container.querySelector("[data-versao]")).toHaveTextContent(`Versão ${TERMOS_VERSAO}`);
    expect(container.querySelector("h2#dpa")).not.toBeNull();
  });

  it("/privacidade/<slug> sem cadastro: modelo padrão com o nome do cliente e a âncora do motorista", async () => {
    m.politica = { ...base, politica: null };
    const { container } = render(await PoliticaClientePage({ params: Promise.resolve({ slug: "acme" }) }));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Acme Rodovias");
    expect(container.querySelector("[data-versao]")).toHaveTextContent("Modelo padrão v1");
    expect(container.textContent).toContain("**Controladora**".replace(/\*/g, "") + ": Acme Rodovias");
    expect(container.querySelector("h2#motorista")).not.toBeNull();
  });

  it("/privacidade/<slug> com texto: mostra o texto do cliente, a versão, o Encarregado e o canal", async () => {
    m.politica = { ...base, politica: versao({ texto: "Texto próprio da Acme sobre **privacidade** e dados." }) };
    const { container } = render(await PoliticaClientePage({ params: Promise.resolve({ slug: "acme" }) }));
    expect(container.querySelector("[data-politica-texto]")).toHaveTextContent("Texto próprio da Acme");
    // T-270: marcação simples vira formatação, sem os símbolos na tela.
    expect(container.querySelector("[data-politica-texto]")?.textContent).not.toContain("**");
    expect(container.querySelector("[data-versao]")).toHaveTextContent(/Versão 3 · vigente desde/);
    expect(container.querySelector("[data-contato-privacidade]")).toHaveTextContent("Maria Souza");
    expect(container.querySelector("[data-contato-privacidade]")).toHaveTextContent("lgpd@acme.com");
  });

  it("/privacidade/<slug> com link: botão para o site do cliente, sem redirecionar", async () => {
    m.politica = { ...base, politica: versao({ tipo: "link", texto: null, url: "https://acme.com/privacidade" }) };
    render(await PoliticaClientePage({ params: Promise.resolve({ slug: "acme" }) }));
    const a = screen.getByRole("link", { name: /abrir a política de acme rodovias/i });
    expect(a).toHaveAttribute("href", "https://acme.com/privacidade");
    expect(a).toHaveAttribute("rel", "noopener noreferrer");
  });

  describe("operador não configurado (nenhuma variável INSTALACAO_*)", () => {
    beforeEach(() => {
      for (const k of Object.keys(ENV_FIXTURE)) vi.stubEnv(k, "");
    });

    it("/termos e /privacidade dizem que o operador não está configurado e não mostram texto legal nem nome", () => {
      for (const Pagina of [TermosPage, PrivacidadePage]) {
        const { container, unmount } = render(<Pagina />);
        expect(container.querySelector("[data-operador-nao-configurado]")).toHaveTextContent("Operador não configurado nesta instalação");
        expect(container.textContent).toContain("INSTALACAO_OPERADOR_NOME");
        expect(container.querySelector("h2#dpa")).toBeNull();
        unmount();
      }
    });

    it("/privacidade/<slug> sem política própria mostra o aviso no lugar do modelo; com política própria segue normal", async () => {
      m.politica = { ...base, politica: null };
      const a = render(await PoliticaClientePage({ params: Promise.resolve({ slug: "acme" }) }));
      expect(a.container.querySelector("[data-operador-nao-configurado]")).not.toBeNull();
      a.unmount();
      m.politica = { ...base, politica: versao({}) };
      const b = render(await PoliticaClientePage({ params: Promise.resolve({ slug: "acme" }) }));
      expect(b.container.querySelector("[data-operador-nao-configurado]")).toBeNull();
      expect(b.container.querySelector("[data-politica-texto]")).toHaveTextContent("Texto próprio da Acme");
    });
  });

  it("/privacidade/<slug> de cliente inexistente: 404", async () => {
    m.politica = null;
    await expect(PoliticaClientePage({ params: Promise.resolve({ slug: "nao-existe" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
