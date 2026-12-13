import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { TrechosTabela } from "../TrechosTabela";
import { RecalcularTrechos } from "../RecalcularTrechos";
import { ObrasQueAtravessam } from "../ObrasQueAtravessam";
import { AcessosPrincipal } from "../AcessosPrincipal";
import { DuplicacoesSemLado } from "../DuplicacoesSemLado";
import type { AcessoLinha, DuplicacaoSemLado, ObraPrevia, ThLinha } from "@/lib/admin/trecho/schema";

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: refreshMock }) }));

const recalcularMock = vi.fn();
const dividirMock = vi.fn();
const definirMock = vi.fn();
const voltarMock = vi.fn();
const confirmarMock = vi.fn();
const provisoriaMock = vi.fn();
vi.mock("@/lib/admin/trecho/actions", () => ({
  recalcularTrechosAction: (...a: unknown[]) => recalcularMock(...a),
  dividirObraAction: (...a: unknown[]) => dividirMock(...a),
  definirObraPrincipalAction: (...a: unknown[]) => definirMock(...a),
  voltarAoAutomaticoAction: (...a: unknown[]) => voltarMock(...a),
  confirmarLocalizacaoAction: (...a: unknown[]) => confirmarMock(...a),
  voltarParaProvisoriaAction: (...a: unknown[]) => provisoriaMock(...a),
}));

const PROJETO = "p1";

beforeEach(() => vi.clearAllMocks());

const th = (over: Partial<ThLinha> = {}): ThLinha => ({
  id: "t1",
  codigo: "TH20",
  lote_codigo: "Z01",
  ordem: 1,
  extensao_km: 5,
  na_malha: true,
  faixas: [{ rodovia: "BR-116/BA", km_inicial: 10, km_final: 15 }],
  n_obras: 3,
  ...over,
});

describe("TrechosTabela", () => {
  it("mostra código, lote com a palavra do cliente, rodovia e km, extensão e número de obras", () => {
    render(<TrechosTabela ths={[th()]} rotuloLote="Zona" />);
    expect(screen.getByRole("heading", { name: "Trechos homogêneos da concessão" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Zona" })).toBeInTheDocument();
    const linha = screen.getByRole("row", { name: /TH20/ });
    expect(within(linha).getByText("Z01")).toBeInTheDocument();
    expect(within(linha).getByText(/BR-116\/BA/)).toBeInTheDocument();
    expect(within(linha).getByText(/10\+000 — 15\+000/)).toBeInTheDocument();
    expect(within(linha).getByText("5,0 km")).toBeInTheDocument();
    expect(within(linha).getByText("3")).toBeInTheDocument();
  });

  it("estado vazio explica o que fazer", () => {
    render(<TrechosTabela ths={[]} rotuloLote="Lote" />);
    expect(screen.getByText("Nenhum trecho homogêneo cadastrado.")).toBeInTheDocument();
  });

  it("trecho que saiu da malha é sinalizado", () => {
    render(<TrechosTabela ths={[th({ na_malha: false, extensao_km: 0 })]} rotuloLote="Lote" />);
    expect(screen.getByText("fora da malha")).toBeInTheDocument();
  });
});

describe("RecalcularTrechos", () => {
  it("mostra as contagens devolvidas e atualiza a página", async () => {
    recalcularMock.mockResolvedValue({ ok: true, trechos: 41, acessos: 50 });
    render(<RecalcularTrechos projetoId={PROJETO} />);
    fireEvent.click(screen.getByRole("button", { name: "Recalcular a partir da malha" }));
    expect(await screen.findByRole("status")).toHaveTextContent("41 trechos homogêneos na malha e 50 acessos com obra principal.");
    expect(recalcularMock).toHaveBeenCalledWith(PROJETO);
    expect(refreshMock).toHaveBeenCalled();
  });

  it("erro aparece em alerta", async () => {
    recalcularMock.mockResolvedValue({ ok: false, error: "Não foi possível recalcular agora." });
    render(<RecalcularTrechos projetoId={PROJETO} />);
    fireEvent.click(screen.getByRole("button", { name: "Recalcular a partir da malha" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível recalcular agora.");
  });
});

const previaDividir: ObraPrevia = {
  obra_id: "o1",
  nome: "Duplicação km 10–20",
  codigo: "D-012",
  situacao: {
    tipo: "dividir",
    pedacos: [
      { th_codigo: "TH20", faixas: [{ rodovia: "BR-116/BA", sentido: "Norte", km_inicial: 10, km_final: 15 }] },
      { th_codigo: "TH21", faixas: [{ rodovia: "BR-116/BA", sentido: "Norte", km_inicial: 15, km_final: 20 }] },
    ],
  },
};

describe("ObrasQueAtravessam", () => {
  it("estado vazio", () => {
    render(<ObrasQueAtravessam obras={[]} podeEditar />);
    expect(screen.getByText("Nenhuma obra atravessa mais de um trecho homogêneo.")).toBeInTheDocument();
  });

  it("lista os pedaços e confirma antes de dividir, dizendo o que acontece", async () => {
    dividirMock.mockResolvedValue({ ok: true, pedacos: 2 });
    render(<ObrasQueAtravessam obras={[previaDividir]} podeEditar />);
    expect(screen.getByText(/TH20/)).toBeInTheDocument();
    expect(screen.getByText(/TH21/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dividir" }));
    expect(
      await screen.findByText("A obra será dividida em 2 obras, uma por trecho. A obra original fica guardada como item do contrato.")
    ).toBeInTheDocument();
    expect(dividirMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Dividir obra" }));
    expect(await screen.findByText("Obra dividida em 2 obras.")).toBeInTheDocument();
    expect(dividirMock).toHaveBeenCalledWith("o1");
    expect(refreshMock).toHaveBeenCalled();
  });

  it("recusa do banco aparece na confirmação", async () => {
    dividirMock.mockResolvedValue({ ok: false, error: "A obra tem dados lançados." });
    render(<ObrasQueAtravessam obras={[previaDividir]} podeEditar />);
    fireEvent.click(screen.getByRole("button", { name: "Dividir" }));
    fireEvent.click(await screen.findByRole("button", { name: "Dividir obra" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A obra tem dados lançados.");
  });

  it("obra bloqueada mostra os motivos e nunca oferece o botão", () => {
    render(
      <ObrasQueAtravessam
        podeEditar
        obras={[
          {
            obra_id: "o2",
            nome: "Marginal km 5–9",
            codigo: null,
            situacao: { tipo: "bloqueada", motivos: ["Tem dados lançados: 2 etapas da obra."] },
          },
        ]}
      />
    );
    expect(screen.getByText("Tem dados lançados: 2 etapas da obra.")).toBeInTheDocument();
    expect(screen.getByText(/Não pode ser dividida automaticamente/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Dividir" })).not.toBeInTheDocument();
  });

  it("obra do sistema inteiro fica inteira por regra, sem botão", () => {
    render(
      <ObrasQueAtravessam
        podeEditar
        obras={[{ obra_id: "o3", nome: "Conservação", codigo: null, situacao: { tipo: "inteira_por_regra" } }]}
      />
    );
    expect(screen.getByText(/Fica inteira por regra/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Dividir" })).not.toBeInTheDocument();
  });

  it("sem permissão de editar, não há botão", () => {
    render(<ObrasQueAtravessam obras={[previaDividir]} podeEditar={false} />);
    expect(screen.queryByRole("button", { name: "Dividir" })).not.toBeInTheDocument();
  });
});

const PROVISORIA = {
  estado: "provisoria",
  estudo_data: null,
  estudo_ref: null,
  confirmada_por_nome: null,
  confirmada_em: null,
} as const;

const acessos: AcessoLinha[] = [
  {
    id: "a1",
    nome: "Acesso km 12",
    codigo: null,
    km: [{ rodovia: "BR-116/BA", km_inicial: 12, km_final: 12 }],
    th_codigo: "TH20",
    principal_id: "o1",
    principal_nome: "Duplicação km 10–15",
    manual: false,
    criterio: "ampliacao",
    distancia_km: 0,
    pacote: null,
    localizacao: PROVISORIA,
    candidatas: [
      { id: "o1", nome: "Duplicação km 10–15" },
      { id: "o2", nome: "Marginal km 11–14" },
    ],
  },
  {
    id: "a2",
    nome: "Acesso km 30",
    codigo: null,
    km: [{ rodovia: "BR-116/BA", km_inicial: 30, km_final: 30 }],
    th_codigo: "TH22",
    principal_id: null,
    principal_nome: null,
    manual: false,
    criterio: null,
    distancia_km: null,
    pacote: "Acessos do TH22",
    localizacao: PROVISORIA,
    candidatas: [{ id: "o9", nome: "Faixa adicional km 28–32" }],
  },
  {
    id: "a3",
    nome: "Acesso km 14",
    codigo: null,
    km: [{ rodovia: "BR-116/BA", km_inicial: 14, km_final: 14 }],
    th_codigo: "TH20",
    principal_id: "o2",
    principal_nome: "Marginal km 11–14",
    manual: true,
    criterio: null,
    distancia_km: null,
    pacote: null,
    localizacao: {
      estado: "confirmada",
      estudo_data: "2027-03-12",
      estudo_ref: "RT-045",
      confirmada_por_nome: "Ana Souza",
      confirmada_em: "2027-03-14T15:00:00Z",
    },
    candidatas: [{ id: "o2", nome: "Marginal km 11–14" }],
  },
];

describe("AcessosPrincipal", () => {
  it("estado vazio", () => {
    render(<AcessosPrincipal acessos={[]} podeEditar />);
    expect(screen.getByText("Nenhum acesso cadastrado nesta concessão.")).toBeInTheDocument();
  });

  it("mostra como cada obra principal foi escolhida e a distância", () => {
    render(<AcessosPrincipal acessos={acessos} podeEditar />);
    expect(screen.getByText("Automática: ampliação a até 2 km")).toBeInTheDocument();
    expect(screen.getByText("Correção manual")).toBeInTheDocument();
    expect(screen.getByText("Pacote de acessos do trecho")).toBeInTheDocument();
    expect(screen.getByText("0,0 km")).toBeInTheDocument();
  });

  it("T-282: acesso do pacote mostra o rótulo do pacote no lugar da obra principal", () => {
    render(<AcessosPrincipal acessos={acessos} podeEditar />);
    const linha = screen.getByRole("row", { name: /Acesso km 30/ });
    expect(within(linha).getByText("Acessos do TH22")).toBeInTheDocument();
  });

  it("T-282: coluna Localização — provisória e confirmada por extenso", () => {
    render(<AcessosPrincipal acessos={acessos} podeEditar />);
    expect(screen.getByRole("columnheader", { name: "Localização" })).toBeInTheDocument();
    const a1 = screen.getByRole("row", { name: /Acesso km 12/ });
    expect(within(a1).getByText("Provisória")).toBeInTheDocument();
    const a3 = screen.getByRole("row", { name: /Acesso km 14/ });
    expect(
      within(a3).getByText("Confirmada · estudo de 12/03/2027 · RT-045 · por Ana Souza em 14/03/2027")
    ).toBeInTheDocument();
  });

  it("filtro 'Só os do pacote' esconde os ligados", () => {
    render(<AcessosPrincipal acessos={acessos} podeEditar />);
    fireEvent.click(screen.getByLabelText("Só os do pacote"));
    expect(screen.queryByText("Acesso km 12")).not.toBeInTheDocument();
    expect(screen.getByText("Acesso km 30")).toBeInTheDocument();
  });

  it("filtro 'Só os provisórios' esconde os confirmados", () => {
    render(<AcessosPrincipal acessos={acessos} podeEditar />);
    fireEvent.click(screen.getByLabelText("Só os provisórios"));
    expect(screen.queryByText("Acesso km 14")).not.toBeInTheDocument();
    expect(screen.getByText("Acesso km 12")).toBeInTheDocument();
  });

  it("filtro sem nenhum resultado diz que nenhum acesso atende", () => {
    render(<AcessosPrincipal acessos={[acessos[0]]} podeEditar />);
    fireEvent.click(screen.getByLabelText("Só os do pacote"));
    expect(screen.getByText("Nenhum acesso neste filtro.")).toBeInTheDocument();
  });

  it("T-282: confirmar a localização envia data e referência; quem e quando não vão", async () => {
    confirmarMock.mockResolvedValue({ ok: true });
    render(<AcessosPrincipal acessos={acessos} podeEditar />);
    const linha = screen.getByRole("row", { name: /Acesso km 30/ });
    fireEvent.change(within(linha).getByLabelText("Data do estudo de tráfego"), { target: { value: "2020-03-12" } });
    const ref = within(linha).getByLabelText("Referência do estudo de tráfego");
    expect(ref).toHaveAttribute("placeholder", "Ex.: Relatório RT-045, rodada 2");
    fireEvent.change(ref, { target: { value: "RT-045" } });
    fireEvent.click(within(linha).getByRole("button", { name: "Confirmar localização" }));
    await vi.waitFor(() =>
      expect(confirmarMock).toHaveBeenCalledWith("a2", { estudo_data: "2020-03-12", estudo_ref: "RT-045" })
    );
    await vi.waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("T-282: recusa da confirmação aparece em alerta e não atualiza a página", async () => {
    confirmarMock.mockResolvedValue({ ok: false, error: "Sem permissão para confirmar a localização deste acesso." });
    render(<AcessosPrincipal acessos={acessos} podeEditar />);
    const linha = screen.getByRole("row", { name: /Acesso km 30/ });
    fireEvent.change(within(linha).getByLabelText("Data do estudo de tráfego"), { target: { value: "2020-03-12" } });
    fireEvent.change(within(linha).getByLabelText("Referência do estudo de tráfego"), { target: { value: "RT-045" } });
    fireEvent.click(within(linha).getByRole("button", { name: "Confirmar localização" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sem permissão para confirmar a localização deste acesso.");
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("T-282: 'Voltar para provisória' só nos confirmados, com diálogo de confirmação", async () => {
    provisoriaMock.mockResolvedValue({ ok: true });
    render(<AcessosPrincipal acessos={acessos} podeEditar />);
    const botoes = screen.getAllByRole("button", { name: "Voltar para provisória" });
    expect(botoes).toHaveLength(1);
    expect(within(screen.getByRole("row", { name: /Acesso km 14/ })).getByRole("button", { name: "Voltar para provisória" })).toBeTruthy();
    fireEvent.click(botoes[0]);
    expect(provisoriaMock).not.toHaveBeenCalled();
    const dialogo = await screen.findByRole("dialog");
    expect(dialogo).toHaveTextContent("Voltar a localização para provisória?");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Voltar para provisória" }));
    await vi.waitFor(() => expect(provisoriaMock).toHaveBeenCalledWith("a3"));
    await vi.waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("T-282 N4: confirmar é botão cheio e voltar é botão contornado, ambos com 44 px de altura mínima", () => {
    render(<AcessosPrincipal acessos={acessos} podeEditar />);
    const confirmar = within(screen.getByRole("row", { name: /Acesso km 30/ })).getByRole("button", { name: "Confirmar localização" });
    expect(confirmar).toHaveClass("btn", "btn-fill", "min-h-[44px]");
    const voltar = within(screen.getByRole("row", { name: /Acesso km 14/ })).getByRole("button", { name: "Voltar para provisória" });
    expect(voltar).toHaveClass("btn", "btn-outline", "min-h-[44px]");
  });

  it("T-282: sem permissão, não há formulário de confirmação nem botão de voltar", () => {
    render(<AcessosPrincipal acessos={acessos} podeEditar={false} />);
    expect(screen.queryByRole("button", { name: "Confirmar localização" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Voltar para provisória" })).not.toBeInTheDocument();
  });

  it("trocar a obra principal chama a action e atualiza a página", async () => {
    definirMock.mockResolvedValue({ ok: true });
    render(<AcessosPrincipal acessos={acessos} podeEditar />);
    fireEvent.change(screen.getByLabelText("Obra principal de Acesso km 12"), { target: { value: "o2" } });
    await vi.waitFor(() => expect(definirMock).toHaveBeenCalledWith("a1", "o2"));
    await vi.waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("recusa da trava do banco aparece em alerta", async () => {
    definirMock.mockResolvedValue({ ok: false, error: "A obra principal precisa ser uma obra ativa que não seja acesso." });
    render(<AcessosPrincipal acessos={acessos} podeEditar />);
    fireEvent.change(screen.getByLabelText("Obra principal de Acesso km 12"), { target: { value: "o2" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("A obra principal precisa ser uma obra ativa que não seja acesso.");
  });

  it("'Voltar ao automático' só aparece na correção manual e chama a action", async () => {
    voltarMock.mockResolvedValue({ ok: true });
    render(<AcessosPrincipal acessos={acessos} podeEditar />);
    const botoes = screen.getAllByRole("button", { name: "Voltar ao automático" });
    expect(botoes).toHaveLength(1);
    fireEvent.click(botoes[0]);
    await vi.waitFor(() => expect(voltarMock).toHaveBeenCalledWith("a3"));
  });

  it("sem permissão, não há select nem botão", () => {
    render(<AcessosPrincipal acessos={acessos} podeEditar={false} />);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Voltar ao automático" })).not.toBeInTheDocument();
  });
});

describe("DuplicacoesSemLado", () => {
  it("estado vazio", () => {
    render(<DuplicacoesSemLado itens={[]} />);
    expect(screen.getByText("Todas as duplicações têm o lado da pista nova informado.")).toBeInTheDocument();
  });

  it("cada duplicação leva ao formulário da obra", () => {
    const itens: DuplicacaoSemLado[] = [{ id: "d1", nome: "Duplicação km 10–20", codigo: "D-012" }];
    render(<DuplicacoesSemLado itens={itens} />);
    expect(screen.getByRole("link", { name: "Informar o lado" })).toHaveAttribute("href", "/admin/obras/d1");
    expect(screen.getByText("Duplicação km 10–20")).toBeInTheDocument();
  });
});
