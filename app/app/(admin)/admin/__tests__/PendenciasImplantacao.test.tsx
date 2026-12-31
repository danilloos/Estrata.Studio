import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { PendenciasImplantacao } from "../PendenciasImplantacao";
import type { PendenciasConcessao } from "@/lib/malha/queries";

function blocoDe(id: string) {
  return screen
    .getAllByTestId("pendencias-concessao")
    .find((el) => el.getAttribute("data-concessao-id") === id)!;
}

describe("PendenciasImplantacao (T-168b)", () => {
  it("sem concessões, orienta a começar a implantação", () => {
    render(<PendenciasImplantacao concessoes={[]} />);
    expect(screen.getByRole("region", { name: "Pendências de configuração" })).toBeTruthy();
    expect(screen.getByText("Nenhuma concessão cadastrada.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Começar a implantação" }).getAttribute("href")).toBe(
      "/admin/implantacao"
    );
    expect(screen.queryAllByTestId("pendencias-concessao")).toHaveLength(0);
  });

  it("T-192a: falha de leitura (null) avisa e não diz 'nenhuma concessão'", () => {
    render(<PendenciasImplantacao concessoes={null} />);
    const aviso = screen.getByText("Não foi possível verificar as pendências agora.");
    expect(aviso.className).toContain("text-app-body text-status-warn-text");
    expect(screen.queryByText("Nenhuma concessão cadastrada.")).toBeNull();
    expect(screen.queryAllByTestId("pendencias-concessao")).toHaveLength(0);
  });

  it("concessão sem pendências mostra 'Configuração completa.'", () => {
    const c: PendenciasConcessao[] = [{ id: "c1", nome: "Alfa", verificado: true, pendencias: [] }];
    render(<PendenciasImplantacao concessoes={c} />);
    const bloco = blocoDe("c1");
    expect(within(bloco).getByText("Alfa")).toBeTruthy();
    expect(within(bloco).getByText("Configuração completa.")).toBeTruthy();
    expect(within(bloco).queryByRole("link")).toBeNull();
  });

  it("concessão não verificada avisa e liga à implantação sem etapa", () => {
    const c: PendenciasConcessao[] = [{ id: "c2", nome: "Beta", verificado: false }];
    render(<PendenciasImplantacao concessoes={c} />);
    const bloco = blocoDe("c2");
    expect(within(bloco).getByText("Não foi possível verificar esta concessão agora.")).toBeTruthy();
    expect(within(bloco).getByRole("link", { name: "Abrir implantação" }).getAttribute("href")).toBe(
      "/admin/implantacao?concessao=c2"
    );
    expect(within(bloco).queryByText("Configuração completa.")).toBeNull();
  });

  it("cada pendência vira um item com o texto do motor e link para a etapa", () => {
    const c: PendenciasConcessao[] = [
      {
        id: "c3",
        nome: "Gama",
        verificado: true,
        pendencias: [
          { tipo: "sem_malha", etapa: "malha" },
          { tipo: "lote_sem_faixa", etapa: "lotes", lotes: ["L1", "L2"] },
          { tipo: "sem_obras", etapa: "obras" },
          { tipo: "obra_sem_segmento", etapa: "segmentos", obras: ["Obra A"] },
        ],
      },
    ];
    render(<PendenciasImplantacao concessoes={c} />);
    const itens = within(blocoDe("c3")).getAllByRole("listitem");
    expect(itens.map((li) => li.getAttribute("data-pendencia"))).toEqual([
      "sem_malha",
      "lote_sem_faixa",
      "sem_obras",
      "obra_sem_segmento",
    ]);
    expect(within(itens[0]).getByText("Malha rodoviária não importada.")).toBeTruthy();
    expect(within(itens[1]).getByText("2 lotes sem faixa de malha.")).toBeTruthy();
    const hrefs = itens.map((li) => within(li).getByRole("link", { name: "Resolver" }).getAttribute("href"));
    expect(hrefs).toEqual([
      "/admin/implantacao?concessao=c3&etapa=malha",
      "/admin/implantacao?concessao=c3&etapa=lotes",
      "/admin/implantacao?concessao=c3&etapa=obras",
      "/admin/implantacao?concessao=c3&etapa=segmentos",
    ]);
    expect(within(itens[1]).getByText("L1, L2")).toBeTruthy();
    expect(within(itens[3]).getByText("Obra A")).toBeTruthy();
    expect(within(itens[0]).queryByText(/,/)).toBeNull();
  });

  it("0259: o que falta para assinar o laudo leva a Laboratórios, e cada laboratório ao próprio cadastro", () => {
    const laboratorios = Array.from({ length: 6 }, (_, i) => ({ id: `l${i}`, nome: `Lab ${i}` }));
    const c: PendenciasConcessao[] = [
      {
        id: "c5",
        nome: "Épsilon",
        verificado: true,
        pendencias: [
          { tipo: "obra_sem_laboratorio", etapa: null, quantidade: 3 },
          { tipo: "laboratorio_sem_responsavel", etapa: null, laboratorios },
        ],
      },
    ];
    render(<PendenciasImplantacao concessoes={c} />);
    const bloco = within(blocoDe("c5"));
    expect(bloco.getByText(/^3 obras sem laboratório ligado/)).toBeTruthy();
    expect(bloco.getByText(/^6 laboratórios sem laboratorista responsável/)).toBeTruthy();
    expect(bloco.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Resolver", "/laboratorios"],
      ...laboratorios.slice(0, 5).map((l) => [`Marcar em ${l.nome}`, `/laboratorios/${l.id}`]),
      ["Ver mais 1", "/laboratorios"],
    ]);
  });

  it("lista no máximo 5 nomes e resume o resto", () => {
    const c: PendenciasConcessao[] = [
      {
        id: "c4",
        nome: "Delta",
        verificado: true,
        pendencias: [
          { tipo: "obra_sem_lote", etapa: "obras", obras: ["O1", "O2", "O3", "O4", "O5", "O6", "O7"] },
          { tipo: "lote_sem_faixa", etapa: "lotes", lotes: ["L1", "L2", "L3", "L4", "L5"] },
        ],
      },
    ];
    render(<PendenciasImplantacao concessoes={c} />);
    const [obras, lotes] = within(blocoDe("c4")).getAllByRole("listitem");
    expect(within(obras).getByText("O1, O2, O3, O4, O5 e mais 2")).toBeTruthy();
    expect(within(lotes).getByText("L1, L2, L3, L4, L5")).toBeTruthy();
  });

  it("renderiza um bloco por concessão, na ordem recebida", () => {
    const c: PendenciasConcessao[] = [
      { id: "a", nome: "A", verificado: true, pendencias: [] },
      { id: "b", nome: "B", verificado: false },
    ];
    render(<PendenciasImplantacao concessoes={c} />);
    expect(screen.getAllByTestId("pendencias-concessao").map((e) => e.getAttribute("data-concessao-id"))).toEqual([
      "a",
      "b",
    ]);
  });
});
