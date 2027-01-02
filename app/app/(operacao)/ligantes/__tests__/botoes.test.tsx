import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("next/link", () => ({ default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => <a href={href} {...r}>{children}</a> }));
vi.mock("../actions", () => ({
  abrirContaAction: vi.fn(),
  criarPedidoAction: vi.fn(),
  marcarACaminhoAction: vi.fn(),
  confirmarChegadaAction: vi.fn(),
  corrigirChegadaAction: vi.fn(),
  encerrarPedidoAction: vi.fn(),
  cancelarEntregaAction: vi.fn(),
  definirMinimoAction: vi.fn(),
  registrarMedicaoAction: vi.fn(),
  calcularMedicaoAction: vi.fn(),
  registrarSaidaDiretaAction: vi.fn(),
  anularSaidaDiretaAction: vi.fn(),
  decidirMedicaoAction: vi.fn(),
  anularMedicaoAction: vi.fn(),
}));

import { confirmarChegadaAction } from "../actions";
import type { ContaVista, EntregaVista, OpcoesPedido, PedidoVista, PodeLigante } from "@/lib/ligante_conta/schema";
import { opcoesDeChegada } from "@/lib/ligante_conta/status";
import { ContaDetalhe } from "../ContaDetalhe";
import { PainelLigantes } from "../PainelLigantes";

const recebimento = { numero: 1, pesoT: 29.6, anulado: false, notaNumero: "131", notaSerie: "1", tanqueId: null, chegouEm: "2026-12-16T12:20:00Z", densidade20: 1010.5 };
const entrega = (id: string, extra: Partial<EntregaVista> = {}): EntregaVista => ({
  id, previstaT: 30, situacao: "a_caminho", recebimento: null, comNota: false, ...extra,
});
const pedido = (numero: number, extra: Partial<PedidoVista> = {}): PedidoVista => ({
  id: `p${numero}`, numero, obraId: "o1", obraNome: "Obra Norte", fornecedorNome: "Fornecedor Exemplo", quantidadeT: 120, previstoPara: null, observacao: null,
  criadoEm: "2026-12-02T10:00:00Z", encerradoEm: null, encerradoMotivo: null, situacao: "a_caminho", recebidoT: 29.6, aCaminhoT: 30, faltaT: 60.4,
  entregas: [entrega("e1", { situacao: "recebida", recebimento }), entrega("e2")], ...extra,
});
const conta = (pedidos: PedidoVista[] = [pedido(12)]): ContaVista => ({
  id: "c1", usinaId: "u1", usinaNome: "Usina Exemplo", liganteId: "l1", liganteNome: "CAP 50/70", digitaToneladas: false, minimoT: 40, aCaminhoT: 30, tanques: [{ id: "t1", codigo: "T1" }], pedidos, saldo: null,
});
const opcoesPedido: OpcoesPedido = {
  usinas: [{ id: "u1", nome: "Usina Exemplo", obras: [{ id: "o1", nome: "Obra Norte" }] }],
  ligantes: [{ id: "l1", nome: "CAP 50/70" }],
  fornecedores: [{ id: "f1", nome: "Fornecedor Exemplo" }],
};

const GESTOR: PodeLigante = { gerir: true, marcar: true, receber: true };
const OPERADOR: PodeLigante = { gerir: false, marcar: true, receber: true };
const FISCAL: PodeLigante = { gerir: false, marcar: false, receber: true };
const LEITOR: PodeLigante = { gerir: false, marcar: false, receber: false };

const botao = (nome: string | RegExp) => screen.queryByRole("button", { name: nome });

describe("painel: botões por papel", () => {
  const contas = [conta()];
  it("o gestor vê Novo pedido e Confirmar chegada", () => {
    render(<PainelLigantes contas={contas} opcoesPedido={opcoesPedido} opcoesChegada={opcoesDeChegada(contas)} podeReceber />);
    expect(botao("Novo pedido")).not.toBeNull();
    expect(botao("Confirmar chegada")).not.toBeNull();
  });

  it("o gestor abre conta sem pedido, escolhendo usina e ligante", () => {
    render(<PainelLigantes contas={contas} opcoesPedido={opcoesPedido} opcoesChegada={[]} podeReceber />);
    fireEvent.click(botao("Abrir conta sem pedido")!);
    expect((screen.getByLabelText("Usina") as HTMLSelectElement).value).toBe("u1");
    expect(within(screen.getByLabelText("Ligante")).getByText("CAP 50/70")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("registre a primeira medição do tanque");
  });

  it("falha ao ler as opções: a frase aparece no lugar dos botões", () => {
    render(<PainelLigantes contas={contas} opcoesPedido="falha" opcoesChegada={[]} podeReceber />);
    expect(botao("Novo pedido")).toBeNull();
    expect(botao("Abrir conta sem pedido")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Não foi possível ler as opções de novo pedido. Atualize a página.");
  });

  it("o fiscal confirma chegada, mas não faz pedido", () => {
    render(<PainelLigantes contas={contas} opcoesPedido={null} opcoesChegada={opcoesDeChegada(contas)} podeReceber />);
    expect(botao("Confirmar chegada")).not.toBeNull();
    expect(botao("Novo pedido")).toBeNull();
    expect(botao("Abrir conta sem pedido")).toBeNull();
  });

  it("o visualizador só lê: nenhum botão de ação", () => {
    render(<PainelLigantes contas={contas} opcoesPedido={null} opcoesChegada={[]} podeReceber={false} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("mostra uma linha por conta, conta não aberta sem saldo, a caminho e mínimo", () => {
    render(<PainelLigantes contas={contas} opcoesPedido={null} opcoesChegada={[]} podeReceber={false} />);
    const linha = screen.getByRole("link", { name: "Usina Exemplo, CAP 50/70" }).closest("tr")!;
    expect(linha).toHaveAttribute("data-row-key", "c1");
    expect(within(linha).getByText("Sem saldo")).toBeInTheDocument();
    expect(within(linha).getByText("30 t")).toBeInTheDocument();
    expect(within(linha).getByText("40 t")).toBeInTheDocument();
    expect(within(linha).getByText("Nenhuma")).toBeInTheDocument();
    expect(within(linha).getByText("Conta não aberta")).toBeInTheDocument();
  });

  it("sem conta: texto de vazio, sem tabela", () => {
    render(<PainelLigantes contas={[]} opcoesPedido={opcoesPedido} opcoesChegada={[]} podeReceber={false} />);
    expect(screen.getByText("Nenhuma conta de ligante ainda")).toBeInTheDocument();
    expect(botao("Novo pedido")).not.toBeNull();
  });
});

describe("confirmar chegada", () => {
  it("sem pedido aberto: manda falar com o gestor e não oferece gravar", () => {
    render(<PainelLigantes contas={[conta([])]} opcoesPedido={null} opcoesChegada={[]} podeReceber />);
    fireEvent.click(botao("Confirmar chegada")!);
    expect(screen.getByText("Nenhum pedido espera chegada aqui. Fale com o gestor da obra: ele cria o pedido, marca o caminhão a mais ou corrige a chegada anulada.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Número da nota")).toBeNull();
  });

  it("entregas a caminho primeiro; campos de 56 px e 16 px; nota e hora; conta não aberta não fala em saldo", () => {
    const contas = [conta([pedido(15, { situacao: "pedido", entregas: [] }), pedido(12)])];
    render(<PainelLigantes contas={contas} opcoesPedido={null} opcoesChegada={opcoesDeChegada(contas)} podeReceber />);
    fireEvent.click(botao("Confirmar chegada")!);
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(2);
    expect(radios[0].closest("label")).toHaveTextContent("Pedido 12, CAP 50/70");
    expect(radios[0].closest("label")).toHaveTextContent("30 t a caminho");
    expect(radios[1].closest("label")).toHaveTextContent("Aberto, sem caminhão marcado");
    for (const nome of ["Peso na balança (t)", "Número da nota", "Série da nota", "Tanque (opcional)", "Chegou em", "Densidade a 20 °C (kg/m³, opcional)"]) {
      const campo = screen.getByLabelText(nome);
      expect(campo.className, nome).toMatch(/min-h-14/);
      expect(campo.className, nome).toMatch(/text-base/);
    }
    expect((screen.getByLabelText("Chegou em") as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(within(screen.getByRole("dialog")).queryByText(/saldo/i)).toBeNull();
  });
});

describe("confirmar chegada: entrega com nota", () => {
  it("chegada de entrega com nota mostra o aviso de conferência; sem nota não mostra", () => {
    const contas = [conta([pedido(12, { entregas: [entrega("e1", { comNota: true }), entrega("e2")] })])];
    render(<PainelLigantes contas={contas} opcoesPedido={null} opcoesChegada={opcoesDeChegada(contas)} podeReceber />);
    fireEvent.click(botao("Confirmar chegada")!);
    const radios = screen.getAllByRole("radio");
    expect(screen.getByTestId("chegada-com-nota")).toHaveTextContent("Esta entrega tem nota fiscal ligada. Digite o número e a série do papel: o sistema confere com a nota.");
    fireEvent.click(radios[1]);
    expect(screen.queryByTestId("chegada-com-nota")).toBeNull();
  });
});

describe("novo pedido: fornecedor homologado", () => {
  it("sem fornecedor homologado o pedido mostra a frase", () => {
    render(<PainelLigantes contas={[conta()]} opcoesPedido={{ ...opcoesPedido, fornecedores: [] }} opcoesChegada={[]} podeReceber />);
    fireEvent.click(botao("Novo pedido")!);
    expect(screen.getByRole("dialog")).toHaveTextContent("Nenhum fornecedor homologado para ligante. Peça ao administrador da empresa para homologar em Fornecedores.");
  });

  it("com fornecedor homologado a frase não aparece", () => {
    render(<PainelLigantes contas={[conta()]} opcoesPedido={opcoesPedido} opcoesChegada={[]} podeReceber />);
    fireEvent.click(botao("Novo pedido")!);
    expect(screen.getByRole("dialog")).not.toHaveTextContent("Nenhum fornecedor homologado");
  });
});

describe("confirmar chegada: falhas", () => {
  it("queda de rede: o formulário fica aberto, com o que foi digitado e a frase", async () => {
    vi.mocked(confirmarChegadaAction).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const contas = [conta()];
    render(<PainelLigantes contas={contas} opcoesPedido={null} opcoesChegada={opcoesDeChegada(contas)} podeReceber />);
    fireEvent.click(botao("Confirmar chegada")!);
    fireEvent.change(screen.getByLabelText("Peso na balança (t)"), { target: { value: "29,6" } });
    fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Sem resposta do servidor. Confira a lista antes de tentar de novo."));
    expect((screen.getByLabelText("Peso na balança (t)") as HTMLInputElement).value).toBe("29,6");
  });

  it("a lista muda com o painel aberto: a escolha não pula para outra entrega", () => {
    const [a, b] = [entrega("e1"), entrega("e2")];
    const antes = [conta([pedido(12, { entregas: [a, b] })])];
    const depois = [conta([pedido(12, { entregas: [a] })])];
    const { rerender } = render(<PainelLigantes contas={antes} opcoesPedido={null} opcoesChegada={opcoesDeChegada(antes)} podeReceber />);
    fireEvent.click(botao("Confirmar chegada")!);
    fireEvent.click(screen.getAllByRole("radio")[1]);
    const idEnviado = () => screen.getByRole("dialog").querySelector<HTMLInputElement>('input[name="id"]')!.value;
    expect(idEnviado()).toBe("e2");
    rerender(<PainelLigantes contas={depois} opcoesPedido={null} opcoesChegada={opcoesDeChegada(depois)} podeReceber />);
    expect(idEnviado()).toBe("");
    expect(screen.getAllByRole("radio")[0]).not.toBeChecked();
  });
});

describe("conta: botões por papel", () => {
  const ver = (pode: PodeLigante, c = conta()) =>
    render(<ContaDetalhe conta={c} pode={pode} opcoesPedido={pode.gerir ? opcoesPedido : null} opcoesChegada={opcoesDeChegada(pode.receber ? [c] : [])} obrasSaida={[]} extrato={null} hoje="2026-12-29" />);

  it("o gestor vê tudo: mínimo, a caminho, encerrar, corrigir, anular e cancelar", () => {
    ver(GESTOR);
    for (const nome of ["Definir mínimo", "Registrar medição", "Confirmar chegada", "Novo pedido", "Marcar caminhão a caminho", "Encerrar pedido", "Corrigir chegada", "Anular chegada", "Cancelar entrega"]) {
      expect(botao(nome), nome).not.toBeNull();
    }
  });

  it("o operador marca a caminho e confirma chegada, mas não corrige, anula, cancela, encerra nem define mínimo", () => {
    ver(OPERADOR);
    expect(botao("Marcar caminhão a caminho")).not.toBeNull();
    expect(botao("Confirmar chegada")).not.toBeNull();
    for (const nome of ["Definir mínimo", "Registrar medição", "Saída direta", "Novo pedido", "Encerrar pedido", "Corrigir chegada", "Anular chegada", "Cancelar entrega"]) {
      expect(botao(nome), nome).toBeNull();
    }
  });

  it("o fiscal da usina só confirma chegada: não marca a caminho", () => {
    ver(FISCAL);
    expect(botao("Confirmar chegada")).not.toBeNull();
    expect(botao("Marcar caminhão a caminho")).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("o visualizador não vê botão nenhum, mas vê o pedido e a situação das entregas", () => {
    ver(LEITOR);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByText(/Pedido 12, /)).toBeInTheDocument();
    expect(screen.getByText("Recebido: 29,6 t. A caminho: 30 t. Falta embarcar: 60,4 t.")).toBeInTheDocument();
    expect(screen.getByText("Recebida")).toBeInTheDocument();
  });

  it("pedido encerrado perde marcar e encerrar, para todos", () => {
    ver(GESTOR, conta([pedido(7, { situacao: "encerrado", encerradoEm: "2026-12-20T10:00:00Z", encerradoMotivo: "fornecedor cancelou", entregas: [] })]));
    expect(botao("Marcar caminhão a caminho")).toBeNull();
    expect(botao("Encerrar pedido")).toBeNull();
    expect(screen.getByText(/Motivo: fornecedor cancelou/)).toBeInTheDocument();
  });

  it("chegada anulada: o gestor corrige (sem peso preenchido) ou cancela a entrega; não anula de novo", () => {
    const anulada = entrega("e3", { recebimento: { ...recebimento, numero: 2, pesoT: 0, anulado: true } });
    ver(GESTOR, conta([pedido(9, { entregas: [anulada] })]));
    expect(screen.getByText("Chegada anulada")).toBeInTheDocument();
    expect(botao("Cancelar entrega")).not.toBeNull();
    expect(botao("Anular chegada")).toBeNull();
    fireEvent.click(botao("Corrigir chegada")!);
    expect((screen.getByLabelText("Peso na balança (t)") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Densidade a 20 °C (kg/m³, opcional)") as HTMLInputElement).value).toBe("1010,5");
    expect((screen.getByLabelText("Número da nota") as HTMLInputElement).value).toBe("131");
    expect((screen.getByLabelText("Série da nota") as HTMLInputElement).value).toBe("1");
  });

  it("a coluna Nota mostra a série; nota antiga, sem série, diz não informada", () => {
    const antiga = entrega("e4", { situacao: "recebida", recebimento: { ...recebimento, notaNumero: "77", notaSerie: null } });
    ver(LEITOR, conta([pedido(12, { entregas: [entrega("e1", { situacao: "recebida", recebimento }), antiga, entrega("e2")] })]));
    expect(screen.getByText("131, série 1")).toBeInTheDocument();
    expect(screen.getByText("77, série não informada")).toBeInTheDocument();
    expect(screen.getByText("Sem nota")).toBeInTheDocument();
  });

  it("corrigir mantém o tanque que saiu da lista (desativado ou de outra obra)", () => {
    const e = entrega("e1", { situacao: "recebida", recebimento: { ...recebimento, tanqueId: "t9" } });
    ver(GESTOR, conta([pedido(12, { entregas: [e] })]));
    fireEvent.click(botao("Corrigir chegada")!);
    const tanque = screen.getByLabelText("Tanque (opcional)") as HTMLSelectElement;
    expect(tanque.value).toBe("t9");
    expect(within(tanque).getByText("Tanque atual, fora da lista")).toBeInTheDocument();
  });

  it("pedido feito à noite mostra o dia de Brasília; obra fora do alcance não deixa o nome em branco", () => {
    ver(LEITOR, conta([pedido(12, { criadoEm: "2026-12-30T00:30:00+00:00", obraNome: "" })]));
    expect(screen.getByText(/Pedido por outra obra da usina em 29\/12\/2026/)).toBeInTheDocument();
  });

  it("novo pedido de dentro da conta já vem com a usina e o ligante dela", () => {
    ver(GESTOR);
    fireEvent.click(botao("Novo pedido")!);
    expect((screen.getByLabelText("Usina") as HTMLSelectElement).value).toBe("u1");
    expect((screen.getByLabelText("Ligante") as HTMLSelectElement).value).toBe("l1");
    expect(screen.getByLabelText("Obra que pede")).toBeEnabled();
  });
});
