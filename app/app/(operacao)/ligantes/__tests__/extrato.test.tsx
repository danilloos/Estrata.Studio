import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push }) }));
vi.mock("next/link", () => ({ default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => <a href={href} {...r}>{children}</a> }));
vi.mock("../actions", () => ({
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

import { anularMedicaoAction, calcularMedicaoAction, decidirMedicaoAction, registrarMedicaoAction, registrarSaidaDiretaAction } from "../actions";
import type { ContaVista, MovimentoVista, PodeLigante, SaldoVista } from "@/lib/ligante_conta/schema";
import { opcoesDeChegada } from "@/lib/ligante_conta/status";
import { ContaDetalhe, type ContaDetalheProps } from "../ContaDetalhe";
import type { ExtratoVista } from "../Extrato";
import { PainelLigantes } from "../PainelLigantes";

const saldo = (extra: Partial<SaldoVista> = {}): SaldoVista => ({
  abertaEm: "2026-12-01T10:00:00Z", saldoT: 96.2, massaSemDescontoT: 0,
  ultima: { id: "m2", em: "2026-12-10T10:00:00Z", t: 108, teoricoT: 110.1, diferencaT: -2.1, decisao: null, decididoEm: null }, ...extra,
});
const conta = (extra: Partial<ContaVista> = {}): ContaVista => ({
  id: "c1", usinaId: "u1", usinaNome: "Usina Exemplo", liganteId: "l1", liganteNome: "CAP 50/70", digitaToneladas: false, minimoT: 40, aCaminhoT: 30,
  tanques: [{ id: "t1", codigo: "T1" }, { id: "t2", codigo: "T2" }], saldo: saldo(),
  pedidos: [{
    id: "p12", numero: 12, obraId: "o1", obraNome: "Obra Norte", fornecedorNome: "Fornecedor Exemplo", quantidadeT: 120, previstoPara: null, observacao: null,
    criadoEm: "2026-12-02T10:00:00Z", encerradoEm: null, encerradoMotivo: null, situacao: "a_caminho", recebidoT: 0, aCaminhoT: 30, faltaT: 90,
    entregas: [{ id: "e2", previstaT: 30, criadaEm: "2026-12-10T10:00:00Z", canceladaEm: null, canceladaMotivo: null, situacao: "a_caminho", recebimento: null }],
  }],
  ...extra,
});
const mov = (tipo: MovimentoVista["tipo"], refId: string, extra: Partial<MovimentoVista> = {}): MovimentoVista => ({
  quando: "2026-12-15T12:00:00Z", tipo, refId, t: null, saldoT: 0, obraId: null, obraNome: null, outraConcessao: false, loteCodigo: null, massaT: null, teorPct: null,
  laboratorio: null, laboratorioT: null, notaNumero: null, pedidoNumero: null, tanqueCodigo: null, medidoT: null, teoricoT: null, decisao: null, detalhe: null, ...extra,
});
const LOTE = mov("consumo", "l44", { t: -41.6, saldoT: 96.2, obraId: "o1", obraNome: "Obra Norte", loteCodigo: "EX1-044", massaT: 800, teorPct: 5.2, laboratorio: "ok", laboratorioT: -41.2 });
const LOTE_SUL = mov("consumo", "l42", { t: -10.4, saldoT: 114.1, obraId: "o2", obraNome: "Obra Sul", outraConcessao: true, loteCodigo: "EX1-042", massaT: 200, teorPct: 5.2, laboratorio: "restrito" });
const LOTE_SEM = mov("consumo", "l43", { t: -4, saldoT: 110.1, obraId: "o1", obraNome: "Obra Norte", loteCodigo: "EX1-043", massaT: 100, teorPct: 4, laboratorio: "sem_ensaio" });
const SAIDA = mov("saida_direta", "s1", { t: -5, saldoT: 105.1, obraId: "o1", obraNome: "Obra Norte", detalhe: "Pintura de ligação" });
const MEDICAO = mov("medicao", "m2", { quando: "2026-12-10T10:00:00Z", t: 0, saldoT: 110.1, medidoT: 108, teoricoT: 110.1 });
const ABERTURA = mov("abertura", "m1", { quando: "2026-12-01T10:00:00Z", t: 120, saldoT: 120 });

const extrato = (movimentos: MovimentoVista[] = [LOTE, SAIDA, LOTE_SEM, MEDICAO, LOTE_SUL, ABERTURA], extra: Partial<ExtratoVista> = {}): ExtratoVista => ({
  periodo: { de: null, ate: null }, pagina: 1, leitura: { ok: true, movimentos, total: movimentos.length },
  consumo: { ok: true, obras: [{ obraId: "o1", obraNome: "Obra Norte", outraConcessao: false, t: 71.6 }, { obraId: "o2", obraNome: "Obra Sul", outraConcessao: true, t: 10.4 }] }, ...extra,
});

const GESTOR: PodeLigante = { gerir: true, marcar: true, receber: true };
const FISCAL: PodeLigante = { gerir: false, marcar: false, receber: true };
const LEITOR: PodeLigante = { gerir: false, marcar: false, receber: false };
const OBRAS = [{ id: "o1", nome: "Obra Norte" }];

const ver = (pode: PodeLigante, props: Partial<ContaDetalheProps> = {}) => {
  const c = props.conta ?? conta();
  return render(<ContaDetalhe conta={c} pode={pode} opcoesPedido={null} opcoesChegada={opcoesDeChegada(pode.receber ? [c] : [])} obrasSaida={OBRAS} extrato={extrato()} hoje="2026-12-29" {...props} />);
};
const botao = (nome: string | RegExp) => screen.queryByRole("button", { name: nome });
const linha = (texto: string) => screen.getByText(texto).closest("tr")!;

beforeEach(() => vi.resetAllMocks());

describe("falha de leitura na conta", () => {
  it("sem as obras ou sem as opções de pedido, a tela diz e não some com o botão em silêncio", () => {
    ver(GESTOR, { obrasSaida: null, opcoesPedido: "falha" });
    expect(botao("Saída direta")).toBeNull();
    const avisos = screen.getAllByRole("status").map((a) => a.textContent);
    expect(avisos).toContain("Não foi possível ler as obras que recebem saída direta. Atualize a página.");
    expect(avisos).toContain("Não foi possível ler as opções de novo pedido. Atualize a página.");
  });

  it("quem não gere nem recebe não vê os avisos", () => {
    ver(LEITOR, { obrasSaida: null, opcoesPedido: "falha" });
    expect(screen.queryAllByRole("status")).toHaveLength(0);
  });
});

describe("painel com saldo", () => {
  const painel = (c: ContaVista) => render(<PainelLigantes contas={[c]} opcoesPedido={null} opcoesChegada={[]} podeReceber={false} />);

  it("mostra saldo, última medição e situação", () => {
    painel(conta());
    const l = screen.getByRole("link", { name: "Usina Exemplo, CAP 50/70" }).closest("tr")!;
    expect(l).toHaveTextContent("96,2 t");
    expect(l).toHaveTextContent("10/12, 108 t");
    expect(l).toHaveTextContent("Em dia");
  });

  it("saldo abaixo do mínimo e saldo negativo avisam", () => {
    const { unmount } = painel(conta({ saldo: saldo({ saldoT: 6 }) }));
    expect(screen.getByText("Saldo baixo")).toBeInTheDocument();
    unmount();
    painel(conta({ saldo: saldo({ saldoT: -3.2 }) }));
    expect(screen.getByText("Divergência a explicar")).toBeInTheDocument();
    expect(screen.getByText("−3,2 t").className).toMatch(/text-status-block-text/);
    expect(screen.getByText("Saldo baixo ou negativo só avisa. A usina continua produzindo.")).toBeInTheDocument();
  });
});

describe("conta aberta: números e botões", () => {
  it("três números: saldo com mínimo, a caminho fora do saldo e diferença da última medição", () => {
    ver(LEITOR);
    const numeros = screen.getByTestId("numeros-da-conta");
    expect(numeros).toHaveTextContent("Saldo teórico96,2 tMínimo de 40 t");
    expect(numeros).toHaveTextContent("A caminho, fora do saldo30 t1 caminhão");
    expect(numeros).toHaveTextContent("Diferença na última medição−2,1 t−1,9%, medida em 10/12");
  });

  it("só a medição que abriu: ainda não há diferença", () => {
    ver(LEITOR, { conta: conta({ saldo: saldo({ ultima: { id: "m1", em: "2026-12-01T10:00:00Z", t: 120, teoricoT: null, diferencaT: null, decisao: null, decididoEm: null } }) }) });
    expect(screen.getByTestId("numeros-da-conta")).toHaveTextContent("Diferença na última mediçãoSem diferençaConta aberta em 01/12");
  });

  it("medição sem toneladas: não vira zero, não pede decisão e aparece no painel", () => {
    const semT = conta({ saldo: saldo({ ultima: { id: "m2", em: "2026-12-10T10:00:00Z", t: null, teoricoT: 110.1, diferencaT: null, decisao: null, decididoEm: null } }) });
    const { unmount } = ver(GESTOR, { conta: semT });
    expect(screen.getByTestId("numeros-da-conta")).toHaveTextContent("Diferença na última mediçãoSem toneladasMedida em 10/12, sem densidade ou fora da tabela");
    expect(botao("Decidir a diferença")).toBeNull();
    unmount();
    render(<PainelLigantes contas={[semT]} opcoesPedido={null} opcoesChegada={[]} podeReceber={false} />);
    expect(screen.getByText("10/12, sem toneladas")).toBeInTheDocument();
  });

  it("o fiscal mede, registra saída direta e confirma chegada; não anula saída", () => {
    ver(FISCAL);
    for (const nome of ["Registrar medição", "Saída direta", "Confirmar chegada"]) expect(botao(nome), nome).not.toBeNull();
    expect(botao("Anular saída")).toBeNull();
  });

  it("o gestor anula a saída direta pelo extrato", () => {
    ver(GESTOR);
    expect(screen.getAllByRole("button", { name: "Anular saída" })).toHaveLength(1);
    expect(within(linha("Saída direta para a pista")).getByRole("button", { name: "Anular saída" })).toBeInTheDocument();
  });

  it("o visualizador não vê botão de ação, só o extrato", () => {
    ver(LEITOR);
    for (const nome of ["Registrar medição", "Saída direta", "Confirmar chegada", "Anular saída", "Definir mínimo"]) expect(botao(nome), nome).toBeNull();
    expect(screen.getByText("Lote EX1-044")).toBeInTheDocument();
  });

  it("sem obra ao alcance, não oferece saída direta", () => {
    ver(FISCAL, { obrasSaida: [] });
    expect(botao("Saída direta")).toBeNull();
  });

  it("conta não aberta: abre em Pedidos; o fiscal não mede e o gestor sim; o extrato explica como abrir", () => {
    const fechada = conta({ saldo: null });
    const { unmount } = ver(FISCAL, { conta: fechada, extrato: null });
    expect(botao("Registrar medição")).toBeNull();
    expect(botao("Saída direta")).toBeNull();
    expect(screen.getByRole("tab", { name: "Pedidos" })).toHaveAttribute("aria-selected", "true");
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Extrato" }));
    expect(screen.getByText("A conta ainda não abriu")).toBeInTheDocument();
    unmount();
    ver(GESTOR, { conta: fechada, extrato: null });
    expect(botao("Registrar medição")).not.toBeNull();
  });
});

describe("extrato", () => {
  it("consumo pela receita e pelo laboratório, abertura sem sinal, medição sem ajuste e obra de outra concessão", () => {
    ver(GESTOR);
    expect(linha("Lote EX1-044")).toHaveTextContent("15/12/2026Lote EX1-044800 t de massa com 5,2% de liganteObra Norte−41,6 t−41,2 t96,2 t");
    expect(linha("Lote EX1-043")).toHaveTextContent("Sem ensaio");
    expect(linha("Lote EX1-042")).toHaveTextContent("Obra SulOutra concessão−10,4 tNão disponível114,1 t");
    expect(linha("Abertura por medição")).toHaveTextContent("Abertura por medição120 t120 t");
    expect(linha("Medição do tanque")).toHaveTextContent("Sem ajuste");
  });

  it("quem não vê ensaio de nenhuma obra não vê a coluna do laboratório", () => {
    ver(FISCAL, { extrato: extrato([{ ...LOTE, laboratorio: "restrito", laboratorioT: null }, LOTE_SUL, ABERTURA]) });
    expect(screen.queryByRole("columnheader", { name: "Pelo laboratório" })).toBeNull();
    expect(screen.queryByText("Não disponível")).toBeNull();
  });

  it("consumo por obra com total", () => {
    ver(LEITOR);
    const tabela = screen.getByRole("table", { name: "Consumo por obra no período" });
    expect(tabela).toHaveTextContent("Obra Norte71,6 t");
    expect(tabela).toHaveTextContent("Total82 t");
  });

  it("avisa a massa que saiu com receita sem ligante", () => {
    ver(LEITOR, { conta: conta({ saldo: saldo({ massaSemDescontoT: 250 }) }) });
    expect(screen.getByText("250 t de massa saíram com receita sem ligante e não descontaram. Confira a receita.")).toBeInTheDocument();
  });

  it("período e página vão para o endereço", () => {
    ver(LEITOR, { extrato: extrato(undefined, { periodo: { de: "2026-12-01", ate: null }, leitura: { ok: true, movimentos: [LOTE], total: 120 } }) });
    fireEvent.change(screen.getByLabelText("Até"), { target: { value: "2026-12-15" } });
    expect(push).toHaveBeenLastCalledWith("/ligantes/c1?de=2026-12-01&ate=2026-12-15", { scroll: false });
    fireEvent.click(botao(/próxima/)!);
    expect(push).toHaveBeenLastCalledWith("/ligantes/c1?de=2026-12-01&pagina=2", { scroll: false });
  });

  it("falha de leitura diz a frase, sem tabela vazia que parece extrato zerado", () => {
    ver(LEITOR, { extrato: extrato([], { leitura: { ok: false, error: "Não foi possível carregar o extrato. Atualize a página." } }) });
    expect(screen.getByText("Não foi possível carregar o extrato. Atualize a página.")).toBeInTheDocument();
    expect(screen.queryByText("Nenhum movimento no período")).toBeNull();
  });
});

describe("decidir a diferença da medição", () => {
  const ultima = (extra: object) => conta({ saldo: saldo({ ultima: { ...saldo().ultima!, ...extra } }) });

  it("mostra teórico, medido e diferença; ajustar vem marcado; o saldo depois segue a escolha; envia decisão e motivo", async () => {
    vi.mocked(decidirMedicaoAction).mockResolvedValueOnce({ ok: false, error: "Verifique os campos.", fieldErrors: { motivo: "Escreva o motivo da decisão." } });
    ver(GESTOR);
    fireEvent.click(botao("Decidir a diferença")!);
    const d = screen.getByRole("dialog");
    expect(d).toHaveTextContent("Saldo teórico110,1 tMedido em 10/12, 7h108 tDiferença−2,1 t (−1,9%)");
    expect(within(d).getByRole("radio", { name: /Ajustar o saldo para o medido/ })).toBeChecked();
    // O saldo de hoje (96,2 t) já tem lotes depois da medição: o ajuste soma a diferença nele.
    expect(d).toHaveTextContent("Saldo hoje96,2 tSaldo depois94,1 t");
    fireEvent.click(within(d).getByRole("radio", { name: /Manter o saldo teórico/ }));
    expect(d).toHaveTextContent("Saldo depois96,2 t");
    fireEvent.change(within(d).getByLabelText("Motivo"), { target: { value: "erro de régua" } });
    fireEvent.submit(d.querySelector("form")!);
    await waitFor(() => expect(within(d).getByText("Escreva o motivo da decisão.")).toBeInTheDocument());
    expect(decidirMedicaoAction).toHaveBeenCalledWith({ medicaoId: "m2", decisao: "manter", diferencaT: -2.1, motivo: "erro de régua" });
  });

  it("só a gestão vê o botão, e só com diferença ainda sem decisão", () => {
    for (const pode of [FISCAL, LEITOR]) {
      const { unmount } = ver(pode);
      expect(botao("Decidir a diferença")).toBeNull();
      expect(botao("Anular medição")).toBeNull();
      unmount();
    }
    for (const extra of [{ decisao: "manter", decididoEm: "2026-12-11T10:00:00Z" }, { diferencaT: 0 }, { diferencaT: null, teoricoT: null }]) {
      const { unmount } = ver(GESTOR, { conta: ultima(extra) });
      expect(botao("Decidir a diferença")).toBeNull();
      unmount();
    }
  });

  it("depois da decisão, o número diz o que foi feito e quando", () => {
    const { unmount } = ver(LEITOR, { conta: ultima({ decisao: "ajustar", decididoEm: "2026-12-11T10:00:00Z" }) });
    expect(screen.getByTestId("numeros-da-conta")).toHaveTextContent("−1,9%, ajustada em 11/12");
    unmount();
    ver(LEITOR, { conta: ultima({ decisao: "manter", decididoEm: "2026-12-11T10:00:00Z" }) });
    expect(screen.getByTestId("numeros-da-conta")).toHaveTextContent("−1,9%, mantida em 11/12");
  });

  it("o gestor anula só a última medição, com motivo", async () => {
    vi.mocked(anularMedicaoAction).mockResolvedValueOnce({ ok: true });
    ver(GESTOR);
    expect(screen.getAllByRole("button", { name: "Anular medição" })).toHaveLength(1);
    fireEvent.click(within(linha("Medição do tanque")).getByRole("button", { name: "Anular medição" }));
    const d = screen.getByRole("dialog");
    fireEvent.change(within(d).getByLabelText("Motivo da anulação"), { target: { value: "régua errada" } });
    fireEvent.submit(d.querySelector("form")!);
    await waitFor(() => expect(anularMedicaoAction).toHaveBeenCalledWith({ medicaoId: "m2", motivo: "régua errada" }));
  });

  it("anular a única medição avisa que a conta fecha", () => {
    ver(GESTOR, { conta: ultima({ id: "m1", teoricoT: null, diferencaT: null }) });
    fireEvent.click(within(linha("Abertura por medição")).getByRole("button", { name: "Anular medição" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("A conta volta a ficar sem saldo até o gestor medir de novo.");
  });

  it("ajuste com lançamento de antes dele mudado avisa na linha", () => {
    const ajuste = { ...MEDICAO, t: -2.1, saldoT: 107, decisao: "ajustar" as const, detalhe: "perda" };
    const { unmount } = ver(LEITOR, { extrato: extrato([{ ...ajuste, teoricoT: 109.1 }, ABERTURA]) });
    expect(linha("Ajuste por medição")).toHaveTextContent("Os lançamentos mudaram depois do ajuste.");
    unmount();
    ver(LEITOR, { extrato: extrato([ajuste, ABERTURA]) });
    expect(linha("Ajuste por medição")).not.toHaveTextContent("Os lançamentos mudaram");
  });
});

describe("registrar medição", () => {
  const enviar = () => fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);

  const CALC = { fator: 0.9151, volume20M3: 36.604, densidade20: 1010, origem: "certificado", tabela: "anp", motivoSemT: null } as const;
  const SEM = { t: null, fator: null, volume20M3: null, densidade20: null, origem: null, tabela: "anp", motivoSemT: "sem_densidade" } as const;
  const grupo = (t: string) => within(screen.getByRole("group", { name: `Tanque ${t}` }));
  const digitar = (t: string, volume: string, temperatura: string) => {
    fireEvent.change(grupo(t).getByLabelText("Volume (m³)"), { target: { value: volume } });
    fireEvent.change(grupo(t).getByLabelText("Temperatura (°C)"), { target: { value: temperatura } });
  };

  it("o sistema calcula as toneladas e mostra a conta; o campo não existe; o erro cai no campo do tanque", async () => {
    vi.mocked(calcularMedicaoAction).mockResolvedValue({ ok: true, tanques: [{ tanqueId: "t1", t: 36.97, ...CALC }, { tanqueId: "t2", t: 20, ...CALC, origem: "tanque" }] });
    vi.mocked(registrarMedicaoAction).mockResolvedValueOnce({ ok: false, error: "Verifique os campos.", fieldErrors: { "tanques.1.temperatura": "Informe a temperatura do tanque." } });
    ver(FISCAL);
    fireEvent.click(botao("Registrar medição")!);
    expect(screen.queryByLabelText("Toneladas")).toBeNull();
    const d = screen.getByRole("dialog");
    expect(d).toHaveTextContent("Total medidoA calcular");
    digitar("T1", "40", "160");
    digitar("T2", "22", "150");
    await waitFor(() => expect(d).toHaveTextContent("Total medido56,97 t"));
    expect(grupo("T1").getByText("36,97 t")).toBeInTheDocument();
    expect(grupo("T1").getByText(/40 m³ × 0,9151 = 36,604 m³ a 20 °C/)).toHaveTextContent("Densidade de 1.010 kg/m³, do certificado da última carga. Tabela da ANP, Resolução 894/2022.");
    expect(grupo("T2").getByText(/Densidade de/)).toHaveTextContent("do cadastro do tanque");
    expect(calcularMedicaoAction).toHaveBeenLastCalledWith({
      contaId: "c1", medidoEm: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
      tanques: [{ tanqueId: "t1", volume: "40", temperatura: "160" }, { tanqueId: "t2", volume: "22", temperatura: "150" }],
    });
    expect(within(d).queryByText(/96,2/)).toBeNull();
    enviar();
    await waitFor(() => expect(grupo("T2").getByText("Informe a temperatura do tanque.")).toBeInTheDocument());
    expect(registrarMedicaoAction).toHaveBeenCalledWith({
      contaId: "c1", medidoEm: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/), total: "", observacao: "",
      tanques: [{ tanqueId: "t1", volume: "40", temperatura: "160", toneladas: "" }, { tanqueId: "t2", volume: "22", temperatura: "150", toneladas: "" }],
    });
  });

  it("sem densidade: diz o que falta e não inventa total; a emulsão avisa que a tabela é de fora", async () => {
    vi.mocked(calcularMedicaoAction).mockResolvedValue({ ok: true, tanques: [{ tanqueId: "t1", ...SEM }, { tanqueId: "t2", t: 20, ...CALC, tabela: "mississippi" }] });
    ver(FISCAL);
    fireEvent.click(botao("Registrar medição")!);
    digitar("T1", "40", "160");
    digitar("T2", "22", "60");
    await waitFor(() => expect(grupo("T1").getByText("Falta a densidade a 20 °C. Registre-a na chegada da carga ou no cadastro do tanque.")).toBeInTheDocument());
    expect(grupo("T1").getByText("Sem toneladas")).toBeInTheDocument();
    expect(grupo("T2").getByText(/Mississippi/)).toHaveTextContent("Não é norma brasileira.");
    expect(screen.getByRole("dialog")).toHaveTextContent("Total medidoSem toneladas");
  });

  it("resposta de uma conta antiga não aparece depois que o volume mudou", async () => {
    let soltar: (v: Awaited<ReturnType<typeof calcularMedicaoAction>>) => void = () => {};
    vi.mocked(calcularMedicaoAction).mockImplementationOnce(() => new Promise((r) => { soltar = r; }));
    vi.mocked(calcularMedicaoAction).mockResolvedValue({ ok: true, tanques: [{ tanqueId: "t1", t: 18.5, ...CALC }] });
    ver(FISCAL, { conta: conta({ tanques: [{ id: "t1", codigo: "T1" }] }) });
    fireEvent.click(botao("Registrar medição")!);
    digitar("T1", "40", "160");
    await waitFor(() => expect(calcularMedicaoAction).toHaveBeenCalledTimes(1));
    digitar("T1", "20", "160");
    soltar({ ok: true, tanques: [{ tanqueId: "t1", t: 36.97, ...CALC }] });
    await waitFor(() => expect(grupo("T1").getByText("18,5 t")).toBeInTheDocument());
    expect(screen.queryByText("36,97 t")).toBeNull();
  });

  it("cálculo recusado ou sem rede: mostra a frase e não trava a gravação", async () => {
    vi.mocked(calcularMedicaoAction).mockRejectedValue(new TypeError("Failed to fetch"));
    ver(FISCAL, { conta: conta({ tanques: [{ id: "t1", codigo: "T1" }] }) });
    fireEvent.click(botao("Registrar medição")!);
    digitar("T1", "40", "160");
    await waitFor(() => expect(screen.getByText("Não foi possível calcular agora. O sistema calcula de novo ao gravar.")).toBeInTheDocument());
    expect(botao("Gravar medição")).toBeEnabled();
  });

  it("asfalto diluído não tem tabela: as toneladas são digitadas e somadas", () => {
    ver(FISCAL, { conta: conta({ digitaToneladas: true }) });
    fireEvent.click(botao("Registrar medição")!);
    fireEvent.change(grupo("T1").getByLabelText("Toneladas"), { target: { value: "58,3" } });
    fireEvent.change(grupo("T2").getByLabelText("Toneladas"), { target: { value: "36,3" } });
    expect(screen.getByRole("dialog")).toHaveTextContent("Total medido94,6 t");
    expect(calcularMedicaoAction).not.toHaveBeenCalled();
  });

  it("usina sem tanque cadastrado mede só o total", async () => {
    vi.mocked(registrarMedicaoAction).mockResolvedValueOnce({ ok: true });
    ver(FISCAL, { conta: conta({ tanques: [] }) });
    fireEvent.click(botao("Registrar medição")!);
    expect(screen.getByText("Sem tanque cadastrado, só vale zero. Cadastre o tanque na página da usina para o sistema calcular as toneladas.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Total medido (t)"), { target: { value: "94,6" } });
    enviar();
    await waitFor(() => expect(registrarMedicaoAction).toHaveBeenCalledWith(expect.objectContaining({ total: "94,6", tanques: [] })));
  });
});

describe("saldo ao vivo nos formulários", () => {
  it("saída direta: saldo antes e depois; envia a conta e a obra", async () => {
    vi.mocked(registrarSaidaDiretaAction).mockResolvedValueOnce({ ok: true });
    ver(FISCAL);
    fireEvent.click(botao("Saída direta")!);
    const d = screen.getByRole("dialog");
    expect(d).toHaveTextContent("Saída direta0 t");
    fireEvent.change(within(d).getByLabelText("Toneladas"), { target: { value: "6,2" } });
    // O leitor de tela anuncia só o resultado, não as três linhas a cada tecla.
    expect(d.querySelector("[aria-live]")).toHaveTextContent(/^Saldo depois90 t$/);
    expect(d).toHaveTextContent("Saldo antes96,2 t");
    expect(d).toHaveTextContent("Saldo depois90 t");
    fireEvent.submit(d.querySelector("form")!);
    await waitFor(() => expect(registrarSaidaDiretaAction).toHaveBeenCalledWith(expect.objectContaining({ contaId: "c1", obraId: "o1", toneladas: "6,2" })));
  });

  it("chegada: saldo antes e depois só com a conta aberta", () => {
    ver(FISCAL);
    fireEvent.click(botao("Confirmar chegada")!);
    const d = screen.getByRole("dialog");
    fireEvent.change(within(d).getByLabelText("Peso na balança (t)"), { target: { value: "29,8" } });
    expect(d).toHaveTextContent("Saldo depois126 t");
  });
});
