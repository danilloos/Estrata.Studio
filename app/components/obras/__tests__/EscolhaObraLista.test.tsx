import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { EscolhaObraLista, type EscolhaObraListaProps } from "../EscolhaObraLista";
import type { ObraEscolha } from "@/lib/domain/obra/escolha";

const obra = (p: Partial<ObraEscolha> & { id: string }): ObraEscolha => ({
  nome: `Obra ${p.id}`, codigo: null, role: "operador", situacao: "ativo",
  projeto_id: "p1", projeto_nome: "Concessão Exemplo", ponto: null, faixas: [], tipo_rotulo: null, tipo_chave: null, ...p,
});
const faixa = (rodovia: string, km_inicial: number, km_final: number, linha: [number, number][] | null = null) => ({
  id: `${rodovia}-${km_inicial}`, rodovia, km_inicial, km_final, sentido: null, linha,
});
const LINHA: [number, number][] = [[-40, -10], [-40.1, -10.1]];

function setup(p: Partial<EscolhaObraListaProps> = {}) {
  const fns = { onDestacar: vi.fn(), onEntrar: vi.fn(), onLimpar: vi.fn() };
  render(
    <EscolhaObraLista
      obras={[obra({ id: "a" }), obra({ id: "b" })]}
      total={5}
      destacada={null}
      entrando={null}
      erro={null}
      {...fns}
      {...p}
    />,
  );
  return fns;
}

describe("EscolhaObraLista", () => {
  it("T-282: o texto 'Acesso sem obra principal' não existe mais; só a localização provisória ganha etiqueta", () => {
    setup({ obras: [
      obra({ id: "orf", nome: "Acesso órfão", tipo_chave: "acessos", principal_id: null }),
      obra({ id: "prov", nome: "Acesso provisório", tipo_chave: "acessos", localizacao: "provisoria" }),
      obra({ id: "conf", nome: "Acesso confirmado", tipo_chave: "acessos", localizacao: "confirmada" }),
      obra({ id: "ok", nome: "Obra comum" }),
    ] });
    expect(screen.queryByText("Acesso sem obra principal")).not.toBeInTheDocument();
    expect(screen.getAllByText("Localização provisória")).toHaveLength(1);
    const item = document.querySelector('[data-obra-item="prov"]')!;
    expect(within(item as HTMLElement).getByText("Localização provisória")).toBeInTheDocument();
  });

  it("T-282: substantivo troca o cabeçalho ('2 de 3 acessos'); singular com total 1", () => {
    setup({ total: 3, substantivo: ["acesso", "acessos"] });
    expect(screen.getByRole("heading", { name: "2 de 3 acessos" })).toBeInTheDocument();
  });
  it("T-282: total 1 usa o singular", () => {
    setup({ obras: [obra({ id: "a" })], total: 1 });
    expect(screen.getByRole("heading", { name: "1 de 1 obra" })).toBeInTheDocument();
  });

  it("T-282: linha do pacote depois das obras — título, resumo e 'Ver acessos' de 44 px", () => {
    const onVer = vi.fn();
    setup({ pacote: { titulo: "Acessos do TH20", resumo: "3 acessos · 2 com localização provisória", onVer } });
    const itens = screen.getAllByRole("listitem");
    expect(itens).toHaveLength(3);
    const linha = itens[2];
    expect(linha).toHaveTextContent("Acessos do TH20");
    expect(linha).toHaveTextContent("3 acessos · 2 com localização provisória");
    const botao = within(linha).getByRole("button", { name: "Ver acessos" });
    expect(botao.className).toContain("min-h-[44px]");
    fireEvent.click(botao);
    expect(onVer).toHaveBeenCalledTimes(1);
  });
  it("T-282: sem pacote não há linha extra nem botão 'Ver acessos'", () => {
    setup();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Ver acessos" })).not.toBeInTheDocument();
  });

  it("cabeçalho mostra 'N de total obras'", () => {
    setup();
    expect(screen.getByText("2 de 5 obras")).toBeInTheDocument();
  });

  it("item sem geometria mostra 'sem localização'", () => {
    setup({ obras: [obra({ id: "a" })] });
    expect(screen.getByText("sem localização")).toBeInTheDocument();
  });

  it("item de nome manual mostra o subtítulo com tipo, km e sentido", () => {
    const f = { ...faixa("BR-116/BA", 231.89, 235.1, LINHA), sentido: "Norte" };
    setup({ obras: [obra({ id: "a", tipo_rotulo: "Acostamento", faixas: [f] })] });
    expect(screen.getByText("Acostamento · BR-116/BA km 231,89–235,10 · sentido Norte")).toBeInTheDocument();
  });

  it("o subtítulo quebra linha em vez de truncar o km final", () => {
    const f = { ...faixa("BR-116/BA", 231.89, 270, LINHA), sentido: "Norte" };
    setup({ obras: [obra({ id: "a", tipo_rotulo: "Acostamento", faixas: [f] })] });
    const el = screen.getByText(/Acostamento · BR-116\/BA km 231,89–270,00/);
    expect(el.className).not.toMatch(/truncate/);
    expect(el.className).toMatch(/wrap-break-word/);
  });

  it("título automático (T-211): km fica no título, que quebra linha; subtítulo traz rodovia e principal do TH", () => {
    const f = { ...faixa("BR-116/BA", 288.23, 288.23, LINHA) };
    const nome = "TH20 · Passarela · km 288,23";
    setup({ obras: [obra({ id: "a", nome, tipo_rotulo: "Passarela", th_principal: "Duplicação", faixas: [f] })] });
    const titulo = screen.getByText(nome);
    expect(titulo.className).not.toMatch(/truncate/);
    expect(titulo.className).toMatch(/wrap-break-word/);
    expect(screen.getByText("BR-116/BA · principal do TH: Duplicação")).toBeInTheDocument();
  });

  it("clicar Entrar chama onEntrar com o id", () => {
    const { onEntrar } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Entrar na obra Obra b" }));
    expect(onEntrar).toHaveBeenCalledWith("b");
  });

  it("entrando desabilita todos os botões Entrar", () => {
    setup({ entrando: "a" });
    for (const b of screen.getAllByRole("button", { name: /^Entrar na obra/ })) expect(b).toBeDisabled();
  });

  it("erro aparece em role=alert", () => {
    setup({ erro: "Falha ao selecionar obra." });
    expect(screen.getByRole("alert")).toHaveTextContent("Falha ao selecionar obra.");
  });

  it("lista vazia mostra a mensagem e Limpar filtros chama onLimpar", () => {
    const { onLimpar } = setup({ obras: [] });
    expect(screen.getByText("Nenhuma obra com esses filtros")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(onLimpar).toHaveBeenCalled();
  });

  it("foco e blur no botão chamam onDestacar(id) e onDestacar(null)", () => {
    const { onDestacar } = setup();
    const btn = screen.getByRole("button", { name: "Entrar na obra Obra a" });
    fireEvent.focus(btn);
    expect(onDestacar).toHaveBeenCalledWith("a");
    fireEvent.blur(btn);
    expect(onDestacar).toHaveBeenCalledWith(null);
  });

  it("item destacado recebe data-destacada e mostra papel, situação, código e concessão", () => {
    setup({
      destacada: "a",
      obras: [obra({ id: "a", codigo: "OB-1", role: "gestor", situacao: "pausado" })],
    });
    const li = screen.getByRole("listitem");
    expect(li).toHaveAttribute("data-destacada", "true");
    expect(within(li).getByText(/Gestor/)).toBeInTheDocument();
    expect(within(li).getByText(/Pausada/)).toBeInTheDocument();
    expect(within(li).getByText(/OB-1/)).toBeInTheDocument();
    expect(within(li).getByText(/Concessão Exemplo/)).toBeInTheDocument();
  });

  it("T-281: mostra '+N acessos' (singular com 1) só nas obras que têm acessos", () => {
    setup({ acessos: { a: 3, b: 1 } });
    expect(screen.getByText("+3 acessos")).toBeInTheDocument();
    expect(screen.getByText("+1 acesso")).toBeInTheDocument();
    setup({ obras: [obra({ id: "z" })], acessos: { a: 3 } });
    expect(screen.getAllByText(/^\+\d+ acessos?$/)).toHaveLength(2);
  });

  it("T-281: contexto do nível aparece acima do cabeçalho; cabeçalho aceita foco", () => {
    setup({ contexto: "TH01 · BR-116/BA km 0,0–10,0" });
    expect(screen.getByText("TH01 · BR-116/BA km 0,0–10,0")).toBeInTheDocument();
    const h = screen.getByRole("heading", { name: "2 de 5 obras" });
    h.focus();
    expect(document.activeElement).toBe(h);
  });

  it("T-281: texto de vazio do nível, com Limpar filtros", () => {
    const fns = setup({ obras: [], vazio: "Nenhuma obra desta zona passa nos filtros." });
    expect(screen.getByText("Nenhuma obra desta zona passa nos filtros.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(fns.onLimpar).toHaveBeenCalled();
  });
});
