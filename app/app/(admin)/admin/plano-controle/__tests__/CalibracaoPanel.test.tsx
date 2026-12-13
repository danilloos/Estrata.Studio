/**
 * CalibracaoPanel — tabela "Calibração de fichas" (T-227 S2.2, DECISÃO-47).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import type { CalibracaoRow } from "@/lib/limite_aceite/queries";
import { CalibracaoPanel } from "../CalibracaoPanel";

const salvarCampo = vi.fn();
const restaurarCampo = vi.fn();
const historico = vi.fn();
const recalcular = vi.fn();
const listar = vi.fn();
const push = vi.fn();
const refresh = vi.fn();

vi.mock("../actions", () => ({
  salvarCampoLimiteAction: (a: unknown) => salvarCampo(a),
  restaurarCampoLimiteAction: (a: unknown) => restaurarCampo(a),
  historicoLimiteAction: (a: unknown) => historico(a),
  recalcularFichasAbertasAction: (a: unknown) => recalcular(a),
  listarRecalculosAction: (a: unknown) => listar(a),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh }),
  usePathname: () => "/admin/plano-controle",
}));

const OBRA = "11111111-1111-4111-8111-111111111111";
const obras = [{ id: OBRA, nome: "Obra Norte" }];

const rows: CalibracaoRow[] = [
  {
    tipo: "meta_gc", campo: "min_percent", fe_code: "FE22", ensaio: "Grau de compactação em pista",
    norma: "DNIT 031/2024-ES", ambito: "campo", unidade: "%", tipo_criterio: "minimo", lim: "lim_meta_gc_min",
    valorNorma: 97, valorEfetivo: 98, nivel: "cliente",
  },
  {
    tipo: "dui_rrt", campo: "rrt_min_percent", fe_code: "FE19", ensaio: "Dano por umidade induzida (RRT)",
    norma: "DNIT 031/2024-ES", ambito: "laboratorio", unidade: "%", tipo_criterio: "minimo", lim: "lim_dui_rrt_min",
    valorNorma: 70, valorEfetivo: 70, nivel: "norma",
  },
  {
    tipo: "volumetria_rbv", campo: "min", fe_code: "FE20", ensaio: "RBV/PBF",
    norma: "DNIT 031/2024-ES", ambito: "laboratorio", unidade: "%", tipo_criterio: "faixa", lim: "lim_vol_pbf_min",
    valorNorma: 75, valorEfetivo: 75, nivel: "norma",
  },
];

function linhaDe(nome: RegExp) {
  return screen.getByRole("row", { name: nome });
}

describe("CalibracaoPanel", () => {
  beforeEach(() => {
    [salvarCampo, restaurarCampo, historico, recalcular, listar, push, refresh].forEach((m) => m.mockReset());
    salvarCampo.mockResolvedValue({ ok: true, id: "l1" });
    restaurarCampo.mockResolvedValue({ ok: true, id: "l1" });
    historico.mockResolvedValue([]);
    recalcular.mockResolvedValue({ ok: true, jobId: "job-1" });
    listar.mockResolvedValue([]);
  });

  it("mostra as colunas da DECISÃO-47 e uma linha por parâmetro", () => {
    render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
    for (const nome of ["Ficha", "Ensaio", "Norma", "Campo/Lab", "Parâmetro", "Unidade", "Valor", "Critério", "Nível"]) {
      expect(screen.getAllByRole("columnheader", { name: new RegExp(`^${nome}`) }).length).toBeGreaterThan(0);
    }
    expect(screen.getAllByRole("row")).toHaveLength(rows.length + 1);
    const gc = linhaDe(/Grau de compactação em pista/);
    expect(within(gc).getByText("98,0")).toBeInTheDocument();
    expect(within(gc).getByText("Cliente")).toBeInTheDocument();
    expect(within(gc).getByText("FE22")).toBeInTheDocument();
  });

  it("PA máx do CAP 50/70 no sentinela 1000 aparece como 'sem teto' (valor e norma)", () => {
    const pa: CalibracaoRow = {
      tipo: "cap_50_70", campo: "pa_max_c", fe_code: "FE17", ensaio: "Ponto de amolecimento CAP 50/70",
      norma: "DNIT 095/2006-EM", ambito: "laboratorio", unidade: "°C", tipo_criterio: "faixa", lim: "lim_cap5070_pa_max_c",
      valorNorma: 1000, valorEfetivo: 1000, nivel: "norma",
    };
    render(<CalibracaoPanel rows={[pa]} obras={obras} obraId={null} />);
    const linha = linhaDe(/Ponto de amolecimento CAP 50\/70/);
    expect(within(linha).getAllByText("sem teto")).toHaveLength(2);
    expect(within(linha).queryByText(/1\.?000/)).toBeNull();
  });

  it("filtra por ficha e por campo/laboratório", () => {
    render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
    fireEvent.change(screen.getByLabelText("Ficha"), { target: { value: "FE19" } });
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByText("Dano por umidade induzida (RRT)")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Ficha"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Campo ou laboratório"), { target: { value: "campo" } });
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByText("Grau de compactação em pista")).toBeInTheDocument();
  });

  it("seletor de escopo navega para ?escopo=<obra> e volta para o cliente", () => {
    render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
    fireEvent.change(screen.getByLabelText("Escopo"), { target: { value: OBRA } });
    expect(push).toHaveBeenCalledWith(`/admin/plano-controle?escopo=${OBRA}`);
    fireEvent.change(screen.getByLabelText("Escopo"), { target: { value: "" } });
    expect(push).toHaveBeenLastCalledWith("/admin/plano-controle");
  });

  it("Restaurar só aparece quando o nível não é norma, e chama a action", async () => {
    render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
    expect(within(linhaDe(/Dano por umidade/)).queryByRole("button", { name: "Restaurar" })).toBeNull();
    fireEvent.click(within(linhaDe(/Grau de compactação em pista/)).getByRole("button", { name: "Restaurar" }));
    await waitFor(() =>
      expect(restaurarCampo).toHaveBeenCalledWith({ obraId: null, tipo: "meta_gc", campo: "min_percent" })
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("Editar abre o painel; justificativa é obrigatória; salva com valor pt-BR", async () => {
    render(<CalibracaoPanel rows={rows} obras={obras} obraId={OBRA} />);
    fireEvent.click(within(linhaDe(/Grau de compactação em pista/)).getByRole("button", { name: "Editar" }));
    const valor = await screen.findByLabelText("Novo valor");
    expect((valor as HTMLInputElement).value).toBe("98");
    fireEvent.change(valor, { target: { value: "98,5" } });
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Justificativa"), { target: { value: " Aditivo 7 " } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() =>
      expect(salvarCampo).toHaveBeenCalledWith({
        obraId: OBRA, tipo: "meta_gc", campo: "min_percent", valor: 98.5, justificativa: "Aditivo 7",
      })
    );
  });

  it("erro da action aparece no painel e não pergunta sobre as fichas", async () => {
    salvarCampo.mockResolvedValue({ ok: false, error: "A obra só pode apertar o limite do cliente." });
    render(<CalibracaoPanel rows={rows} obras={obras} obraId={OBRA} />);
    fireEvent.click(within(linhaDe(/Grau de compactação em pista/)).getByRole("button", { name: "Editar" }));
    fireEvent.change(await screen.findByLabelText("Justificativa"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A obra só pode apertar");
    expect(screen.queryByRole("button", { name: "Vale só para as fichas novas" })).toBeNull();
  });

  async function salvarEPedirRecalculo() {
    fireEvent.click(within(linhaDe(/Grau de compactação em pista/)).getByRole("button", { name: "Editar" }));
    fireEvent.change(await screen.findByLabelText("Justificativa"), { target: { value: "ok" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Recalcular as fichas abertas" }));
  }
  const job = (o: object) => ({ status: "concluido", recalculadas: 0, falhas: 0, erro: null, total: 0, ...o });

  it("depois de salvar pergunta: fichas novas fecha sem recalcular", async () => {
    render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
    fireEvent.click(within(linhaDe(/Grau de compactação em pista/)).getByRole("button", { name: "Editar" }));
    fireEvent.change(await screen.findByLabelText("Justificativa"), { target: { value: "ok" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Vale só para as fichas novas" }));
    expect(recalcular).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Vale só para as fichas novas" })).toBeNull());
  });

  it("recalcular chama a action e mostra a faixa 'Recalculando…' na hora", async () => {
    render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
    await salvarEPedirRecalculo();
    expect(recalcular).toHaveBeenCalledWith({ obraId: null, tipo: "meta_gc" });
    expect(await screen.findByText("Recalculando as fichas abertas…")).toBeInTheDocument();
  });

  it("consulta a cada 5 s enquanto ativo e mostra o fim com as falhas; para de consultar", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<CalibracaoPanel rows={rows} obras={obras} obraId={OBRA} />);
      await salvarEPedirRecalculo();
      await screen.findByText("Recalculando as fichas abertas…");
      listar.mockClear();
      listar.mockResolvedValue([job({ status: "rodando" })]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(listar).toHaveBeenCalledWith({ obraId: OBRA });
      listar.mockResolvedValue([job({ status: "concluido", recalculadas: 5, falhas: 2 })]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(await screen.findByText("5 fichas recalculadas, 2 com falha")).toBeInTheDocument();
      listar.mockClear();
      await vi.advanceTimersByTimeAsync(15000);
      expect(listar).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("limpa o intervalo ao desmontar", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      listar.mockResolvedValue([job({ status: "rodando" })]);
      const { unmount } = render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
      await screen.findByText("Recalculando as fichas abertas…");
      unmount();
      listar.mockClear();
      await vi.advanceTimersByTimeAsync(20000);
      expect(listar).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("ao abrir com job ativo no escopo, a faixa já aparece", async () => {
    listar.mockResolvedValue([job({ status: "pendente" })]);
    render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
    expect(await screen.findByText("Recalculando as fichas abertas…")).toBeInTheDocument();
  });

  it.each([
    [{ status: "interrompido" }, "Recálculo interrompido — peça de novo"],
    [{ status: "falhou", erro: "boom" }, "Falhou: boom"],
    [{ status: "concluido", recalculadas: 1, falhas: 0 }, "1 ficha recalculada, 0 com falha"],
  ])("faixa para %j", async (o, texto) => {
    listar.mockResolvedValue([job(o)]);
    render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
    expect(await screen.findByText(texto)).toBeInTheDocument();
  });

  it("faixa ativa mostra o total: 'Recalculando N fichas…' (singular com 1)", async () => {
    listar.mockResolvedValue([job({ status: "rodando", total: 12 })]);
    const { unmount } = render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
    expect(await screen.findByText("Recalculando 12 fichas…")).toBeInTheDocument();
    unmount();
    listar.mockResolvedValue([job({ status: "rodando", total: 1 })]);
    render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
    expect(await screen.findByText("Recalculando 1 ficha…")).toBeInTheDocument();
  });

  it("resposta velha da listagem não sobrescreve a faixa mais nova", async () => {
    let soltar: (v: unknown[]) => void = () => {};
    listar.mockReturnValueOnce(new Promise((r) => (soltar = r)));
    render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
    await salvarEPedirRecalculo();
    expect(await screen.findByText("Recalculando as fichas abertas…")).toBeInTheDocument();
    soltar([job({ status: "concluido", recalculadas: 9, falhas: 0 })]);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("9 fichas recalculadas, 0 com falha")).toBeNull();
    expect(screen.getByText("Recalculando as fichas abertas…")).toBeInTheDocument();
  });

  it("listagem que rejeita não gera rejeição solta", async () => {
    const soltas: unknown[] = [];
    const ouvir = (e: unknown) => soltas.push(e);
    process.on("unhandledRejection", ouvir);
    try {
      listar.mockRejectedValue(new Error("rede fora"));
      render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
      await new Promise((r) => setTimeout(r, 30));
      expect(soltas).toHaveLength(0);
    } finally {
      process.off("unhandledRejection", ouvir);
    }
  });

  it("action de recálculo que rejeita mostra o erro em vez de ficar solta", async () => {
    const soltas: unknown[] = [];
    const ouvir = (e: unknown) => soltas.push(e);
    process.on("unhandledRejection", ouvir);
    try {
      recalcular.mockRejectedValue(new Error("rede fora"));
      render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
      await salvarEPedirRecalculo();
      expect(await screen.findByText("Não foi possível pedir o recálculo. Tente de novo.")).toBeInTheDocument();
      expect(soltas).toHaveLength(0);
    } finally {
      process.off("unhandledRejection", ouvir);
    }
  });

  it("erro da action aparece como alerta", async () => {
    recalcular.mockResolvedValue({ ok: false, error: "Sem permissão" });
    render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
    await salvarEPedirRecalculo();
    expect(await screen.findByText("Sem permissão")).toBeInTheDocument();
  });

  it("histórico por linha: recolhido, carrega ao abrir e mostra justificativa", async () => {
    historico.mockResolvedValue([
      {
        id: "a1", ts: "2026-11-20T10:00:00Z", acao: "UPDATE", userId: "u1", justificativa: "Aditivo 7",
        valoresAntes: { min_percent: 97 }, valoresDepois: { min_percent: 98 },
      },
    ]);
    render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
    expect(screen.queryByText("Aditivo 7")).toBeNull();
    fireEvent.click(within(linhaDe(/Grau de compactação em pista/)).getByRole("button", { name: "Histórico" }));
    expect(await screen.findByText("Aditivo 7")).toBeInTheDocument();
    expect(historico).toHaveBeenCalledWith({ obraId: null, tipo: "meta_gc" });
    fireEvent.click(within(linhaDe(/Grau de compactação em pista/)).getByRole("button", { name: "Histórico" }));
    expect(screen.queryByText("Aditivo 7")).toBeNull();
  });

  // 390 px: o nome longo da obra dava largura própria ao select e a página
  // rolava na horizontal. O select e o seu bloco podem ser menores que o texto.
  it("filtros cabem na janela do celular (max-w-full no bloco e no select)", () => {
    render(<CalibracaoPanel rows={rows} obras={obras} obraId={null} />);
    const select = screen.getByLabelText("Escopo");
    expect(select.className).toMatch(/\bmax-w-full\b/);
    expect((select.parentElement as HTMLElement).className).toMatch(/\bmax-w-full\b/);
  });
});
