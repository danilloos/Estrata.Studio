import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { EscolhaObraFiltros, type EscolhaObraFiltrosProps } from "../EscolhaObraFiltros";
import { FILTRO_PADRAO } from "@/lib/domain/obra/escolha";

const TIPOS = [
  { token: "duplicacao", rotulo: "Duplicação", n: 2, icone: "duplicacao" },
  { token: "oae", rotulo: "Obra de arte especial", n: 1, icone: "oae" },
  { token: "cliente:Drenagem", rotulo: "Drenagem", n: 1, icone: "obra" },
  { token: "sem_tipo", rotulo: "Sem tipo", n: 1, icone: "obra" },
];

function setup(p: Partial<EscolhaObraFiltrosProps> = {}) {
  const onChange = vi.fn();
  render(
    <EscolhaObraFiltros
      filtro={FILTRO_PADRAO}
      onChange={onChange}
      concessoes={[{ id: "p1", nome: "Concessão Exemplo" }]}
      rodovias={["BR-116", "BR-324"]}
      contagem={{ ativo: 3, pausado: 2, encerrado: 1 }}
      tipos={TIPOS}
      {...p}
    />,
  );
  return onChange;
}

describe("EscolhaObraFiltros", () => {
  it("desmarcar Ativa chama onChange sem 'ativo'", () => {
    const onChange = setup();
    fireEvent.click(screen.getByRole("checkbox", { name: "Ativa (3)" }));
    expect(onChange).toHaveBeenCalledWith({ ...FILTRO_PADRAO, situacoes: ["pausado"] });
  });

  it("marcar tipo de outra família mantém o tipo já marcado", () => {
    const onChange = setup({ filtro: { ...FILTRO_PADRAO, tipos: ["duplicacao"] } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Drenagem (1)" }));
    const tipos = onChange.mock.calls[0][0].tipos;
    expect(tipos).toEqual(expect.arrayContaining(["duplicacao", "cliente:Drenagem"]));
    expect(tipos).toHaveLength(2);
  });

  it("rótulos das situações mostram a contagem", () => {
    setup();
    expect(screen.getByRole("checkbox", { name: "Ativa (3)" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Pausada (2)" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Encerrada (1)" })).not.toBeChecked();
  });

  it("bloco de concessão some com 1 concessão", () => {
    setup();
    expect(screen.queryByLabelText("Concessão")).not.toBeInTheDocument();
  });

  it("bloco de concessão aparece com 2 concessões", () => {
    setup({ concessoes: [{ id: "p1", nome: "A" }, { id: "p2", nome: "B" }] });
    expect(screen.getByLabelText("Concessão")).toBeInTheDocument();
  });

  it("digitar 12,5 em Km de e sair chama onChange com kmDe 12.5", () => {
    const onChange = setup();
    const input = screen.getByLabelText("Km de");
    fireEvent.change(input, { target: { value: "12,5" } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledWith({ ...FILTRO_PADRAO, kmDe: 12.5 });
  });

  it("texto inválido não chama onChange e marca aria-invalid", () => {
    const onChange = setup();
    const input = screen.getByLabelText("Km de");
    fireEvent.change(input, { target: { value: "abc" } });
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    expect(input).toHaveAttribute("aria-invalid", "true");
  });

  it("apagar o campo chama onChange com km null", () => {
    const onChange = setup({ filtro: { ...FILTRO_PADRAO, kmAte: 30 } });
    const input = screen.getByLabelText("Km até");
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledWith({ ...FILTRO_PADRAO, kmAte: null });
  });

  it("Limpar filtros chama onChange com FILTRO_PADRAO", () => {
    const onChange = setup({ filtro: { ...FILTRO_PADRAO, q: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(onChange).toHaveBeenCalledWith(FILTRO_PADRAO);
  });

  it("Limpar filtros descarta rascunho inválido de km mesmo com valor confirmado null", () => {
    setup();
    const input = screen.getByLabelText("Km de");
    fireEvent.change(input, { target: { value: "abc" } });
    fireEvent.blur(input);
    expect(input).toHaveAttribute("aria-invalid", "true");
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    const depois = screen.getByLabelText("Km de");
    expect(depois).toHaveValue("");
    expect(depois).toHaveAttribute("aria-invalid", "false");
  });

  it("busca chama onChange com q", () => {
    const onChange = setup();
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar por nome ou código" }), {
      target: { value: "rec" },
    });
    expect(onChange).toHaveBeenCalledWith({ ...FILTRO_PADRAO, q: "rec" });
  });

  it("rodovia é select dentro do aside e muda o filtro", () => {
    const onChange = setup();
    expect(screen.getByRole("complementary", { name: "Filtros de obras" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Rodovia"), { target: { value: "BR-324" } });
    expect(onChange).toHaveBeenCalledWith({ ...FILTRO_PADRAO, rodovia: "BR-324" });
  });

  describe("tipo de obra e seções (T-212)", () => {
    it("tipos agrupados por família; Outros reúne cliente e sem tipo", () => {
      setup();
      const amp = screen.getByRole("group", { name: "Ampliação de capacidade" });
      expect(amp).toHaveTextContent("Duplicação (2)");
      const outros = screen.getByRole("group", { name: "Outros" });
      expect(outros).toHaveTextContent("Drenagem (1)");
      expect(outros).toHaveTextContent("Sem tipo (1)");
      expect(screen.queryByRole("group", { name: "Operacional" })).not.toBeInTheDocument();
    });
    it("marcar e desmarcar tipo", () => {
      const onChange = setup();
      fireEvent.click(screen.getByRole("checkbox", { name: "Duplicação (2)" }));
      expect(onChange).toHaveBeenCalledWith({ ...FILTRO_PADRAO, tipos: ["duplicacao"] });
      const onChange2 = vi.fn();
      setup({ filtro: { ...FILTRO_PADRAO, tipos: ["duplicacao"] }, onChange: onChange2 });
      fireEvent.click(screen.getAllByRole("checkbox", { name: "Duplicação (2)" })[1]);
      expect(onChange2).toHaveBeenCalledWith({ ...FILTRO_PADRAO, tipos: [] });
    });
    it("esconderSituacao tira o bloco de situação", () => {
      setup({ esconderSituacao: true });
      expect(screen.queryByRole("checkbox", { name: "Ativa (3)" })).not.toBeInTheDocument();
    });
    it("cabeçalho da seção alterna aria-expanded", () => {
      setup();
      const geral = screen.getByRole("button", { name: "Geral" });
      expect(geral).toHaveAttribute("aria-expanded", "true");
      fireEvent.click(geral);
      expect(geral).toHaveAttribute("aria-expanded", "false");
    });
    it("onLimpar substitui o onChange(FILTRO_PADRAO)", () => {
      const onLimpar = vi.fn();
      const onChange = setup({ onLimpar, filtro: { ...FILTRO_PADRAO, q: "x" } });
      fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
      expect(onLimpar).toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
    });
  });
});
