import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const m = vi.hoisted(() => ({ descartar: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/admin/superficie/actions", () => ({ descartarArquivoAction: (...a: unknown[]) => m.descartar(...a) }));

import { ResumoSuperficies } from "../ResumoSuperficies";
import { SuperficiesTabela } from "../SuperficiesTabela";
import type { ArquivoLinha, ClienteUso, SuperficieLinha } from "@/lib/admin/superficie/schema";

const arq = (o: Partial<ArquivoLinha>): ArquivoLinha => ({
  id: "a1", nome: "levantamento.xml", dtLevantamento: "2026-01-10", fase: "completo", pontosEsperados: 1_000_000, pontosGravados: 1_000_000,
  blocosGravados: 120, abertoPor: "Ana Teste", criadoEm: "2026-02-01T15:00:00Z", objetoConferidoEm: "2026-02-01T15:30:00Z", ...o,
});
const sup = (o: Partial<SuperficieLinha> = {}): SuperficieLinha => ({
  id: "s1", tipo: "primitivo", nome: "Terreno primitivo", versao: 1, estado: "publicada", anulada: false, anuladaEm: null, anuladaPor: null, anuladaMotivo: null, fuso: "24 S",
  datumVertical: "Altitude de teste", dtLevantamento: "2026-01-10", arquivosCompletos: 1, arquivosEmCarga: 1, pontosGravados: 1_400_000,
  bytesBlocos: 2.5 * 1024 * 1024, arquivos: [arq({}), arq({ id: "a2", nome: "outro.xml", fase: "ladrilhos", pontosGravados: 400_000, objetoConferidoEm: null })], ...o,
});
const cliente = (o: Partial<ClienteUso> = {}): ClienteUso => ({
  pontosEsperados: 15_000_000, pontosGravados: 14_000_000, tetoCliente: 150_000_000, tetoArquivo: 5_000_000, padrao: false, ...o,
});

/** A lista de arquivos abre sob a linha da superfície: o teste abre todas pelo botão da própria linha. */
const abrirListas = () => screen.getAllByRole("button", { name: /^Arquivos de / }).forEach((b) => fireEvent.click(b));

describe("ResumoSuperficies", () => {
  it("quatro cartões: superfícies, pontos, uso do teto e espaço dos blocos", () => {
    render(<ResumoSuperficies nSuperficies={3} cliente={cliente()} bytesBlocos={3 * 1024 ** 3} />);
    const v = (rotulo: string) => document.querySelector(`[data-kpi-card][data-label="${rotulo}"] [data-value]`)?.textContent;
    expect(v("Superfícies")).toBe("3");
    expect(v("Pontos gravados do cliente")).toBe("14.000.000");
    expect(v("Uso do teto de pontos")).toBe("10,00%");
    expect(v("Espaço dos blocos")).toBe("3,00 GB");
    expect(screen.getByText(/teto do cliente: 150\.000\.000 pontos/i)).toBeInTheDocument();
  });

  it("sem linha de teto, diz que vale o padrão", () => {
    render(<ResumoSuperficies nSuperficies={0} cliente={cliente({ padrao: true })} bytesBlocos={0} />);
    expect(screen.getByText(/padrão do banco/i)).toBeInTheDocument();
  });

  it("diz que o uso do teto já inclui as superfícies anuladas e que o espaço não as inclui", () => {
    render(<ResumoSuperficies nSuperficies={0} cliente={cliente()} bytesBlocos={0} />);
    expect(screen.getByText(/inclusive os das superfícies anuladas/i)).toBeInTheDocument();
    expect(screen.getByText(/espaço dos blocos.*não inclui as superfícies anuladas/i)).toBeInTheDocument();
    // O aviso antigo (anulada escondida, uso real maior que o mostrado) não vale mais.
    expect(screen.queryByText(/uso real pode ser maior/i)).toBeNull();
    expect(screen.queryByText(/não as mostra a ninguém/i)).toBeNull();
  });
});

describe("SuperficiesTabela", () => {
  it("estado vazio explica que a carga é por comando", () => {
    render(<SuperficiesTabela superficies={[]} />);
    expect(screen.getByText(/carga é feita por comando/i)).toBeInTheDocument();
    expect(screen.getByText(/operador técnico/i)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("linha da superfície com os campos pedidos, tudo em pt-BR", () => {
    render(<SuperficiesTabela superficies={[sup()]} />);
    const tabela = screen.getByTestId("superficies-tabela");
    const linha = within(tabela).getByRole("row", { name: /^Terreno primitivo/ });
    const t = linha.textContent ?? "";
    for (const trecho of ["Terreno primitivo", "Publicada", "10/01/2026", "Altitude de teste", "24 S", "1.400.000"]) expect(t).toContain(trecho);
    expect(within(tabela).getAllByText("v1").length).toBeGreaterThan(0);
  });

  it("cabeçalhos: arquivos completos, em carga e pontos", () => {
    render(<SuperficiesTabela superficies={[sup()]} />);
    for (const h of ["Nome", "Tipo", "Versão", "Estado", "Levantamento", "Altitude", "Fuso", "Completos", "Em carga", "Pontos"]) {
      expect(screen.getByRole("columnheader", { name: h })).toBeInTheDocument();
    }
  });

  it("superfície anulada mostra o selo Anulada", () => {
    render(<SuperficiesTabela superficies={[sup({ anulada: true })]} />);
    expect(screen.getAllByText("Anulada").length).toBeGreaterThan(0);
  });

  it("superfície anulada mostra quando, por quem e o motivo; a ativa não mostra a faixa", () => {
    render(
      <SuperficiesTabela
        superficies={[
          sup({ id: "s2", nome: "Versão por engano", anulada: true, anuladaEm: "2026-03-01T15:00:00Z", anuladaPor: "Beto Admin", anuladaMotivo: "Datum errado" }),
          sup({ id: "s1" }),
        ]}
      />,
    );
    const faixa = screen.getByTestId("superficie-anulada-s2");
    expect(faixa.textContent).toContain("Anulada em 01/03/2026");
    expect(faixa.textContent).toContain("por Beto Admin");
    expect(faixa.textContent).toContain("Motivo: Datum errado");
    expect(screen.queryByTestId("superficie-anulada-s1")).toBeNull();
  });

  it("anulada sem nome de quem anulou ainda mostra o motivo", () => {
    render(<SuperficiesTabela superficies={[sup({ anulada: true, anuladaEm: "2026-03-01T15:00:00Z", anuladaPor: null, anuladaMotivo: "Datum errado" })]} />);
    const faixa = screen.getByTestId("superficie-anulada-s1");
    expect(faixa.textContent).toContain("Motivo: Datum errado");
    expect(faixa.textContent).not.toContain("por ");
  });

  describe("celular estreito", () => {
    it("a faixa da anulada fica fora da tabela que rola de lado (largura inteira)", () => {
      render(<SuperficiesTabela superficies={[sup({ anulada: true, anuladaEm: "2026-03-01T15:00:00Z", anuladaMotivo: "Datum errado" })]} />);
      const faixa = screen.getByTestId("superficie-anulada-s1");
      expect(faixa.closest("table")).toBeNull();
      expect(faixa.closest(".overflow-x-auto")).toBeNull();
    });

    it("a lista de arquivos vira cartões empilhados abaixo de sm: células com rótulo e linha em bloco", () => {
      render(<SuperficiesTabela superficies={[sup({ arquivos: [arq({ id: "a-bl", fase: "blocos" })] })]} podeDescartar />);
      abrirListas();
      const detalhe = screen.getByTestId("superficie-arquivos-s1");
      const linha = detalhe.querySelector("table > tbody > tr") as HTMLElement;
      expect(linha.className).toContain("max-sm:block");
      const rotulos = Array.from(linha.querySelectorAll("td")).map((td) => td.getAttribute("data-label"));
      expect(rotulos).toContain("Fase");
      expect(rotulos).toContain("Pontos gravados");
      expect(detalhe.querySelector(".overflow-x-auto")).toBeNull();
    });

    it("computador: a coluna Ações fica fixa à direita e os títulos quebram linha, para o botão caber em 1280 px sem rolar de lado", () => {
      render(<SuperficiesTabela superficies={[sup({ arquivos: [arq({ id: "a-bl", fase: "blocos" })] })]} podeDescartar />);
      abrirListas();
      const detalhe = screen.getByTestId("superficie-arquivos-s1");
      const th =within(detalhe).getByRole("columnheader", { name: "Ações" });
      expect(th.className).toContain("sm:sticky");
      expect(th.className).toContain("sm:right-0");
      const td = screen.getByTestId("descartar-a-bl").closest("td") as HTMLElement;
      expect(td.className).toContain("sm:sticky");
      expect(td.className).toContain("sm:right-0");
      // Título longo ("Data do levantamento") não força a largura da coluna.
      expect(within(detalhe).getByRole("columnheader", { name: "Data do levantamento" }).className).not.toContain("whitespace-nowrap");
    });

    it("o botão Descartar tem alvo de toque de 44 px no celular", () => {
      render(<SuperficiesTabela superficies={[sup({ arquivos: [arq({ id: "a-bl", fase: "blocos" })] })]} podeDescartar />);
      abrirListas();
      expect(screen.getByTestId("descartar-a-bl").className).toContain("min-h-11");
    });
  });

  describe("descarte de arquivo", () => {
    const comTres = () =>
      sup({
        arquivos: [
          arq({ id: "a-ok", nome: "completo.xml", fase: "completo" }),
          arq({ id: "a-bl", nome: "em-blocos.xml", fase: "blocos", pontosGravados: 10 }),
          arq({ id: "a-la", nome: "em-ladrilhos.xml", fase: "ladrilhos", objetoConferidoEm: null }),
        ],
      });

    it("o botão Descartar aparece só nos arquivos que não estão completos", () => {
      render(<SuperficiesTabela superficies={[comTres()]} podeDescartar />);
      abrirListas();
      expect(screen.queryByTestId("descartar-a-ok")).toBeNull();
      expect(screen.getByTestId("descartar-a-bl")).toHaveTextContent("Descartar");
      expect(screen.getByTestId("descartar-a-la")).toHaveTextContent("Descartar");
      expect(screen.getAllByRole("button", { name: /Descartar/ })).toHaveLength(2);
    });

    it("quem não administra não vê o botão em arquivo nenhum", () => {
      render(<SuperficiesTabela superficies={[comTres()]} podeDescartar={false} />);
      abrirListas();
      expect(screen.queryByRole("button", { name: /Descartar/ })).toBeNull();
    });

    it("sem a propriedade, nenhum botão (a tela só mostra)", () => {
      render(<SuperficiesTabela superficies={[comTres()]} />);
      abrirListas();
      expect(screen.queryByRole("button", { name: /Descartar/ })).toBeNull();
    });

    it("arquivo parado de superfície anulada também pode ser descartado (libera o teto)", () => {
      render(<SuperficiesTabela superficies={[sup({ anulada: true, anuladaEm: "2026-03-01T15:00:00Z", anuladaMotivo: "x motivo", arquivos: [arq({ id: "a-bl", fase: "blocos" })] })]} podeDescartar />);
      abrirListas();
      expect(screen.getByTestId("descartar-a-bl")).toBeInTheDocument();
    });
  });

  describe("lista de arquivos sob a linha da superfície", () => {
    it("fechada por padrão; o botão da linha tem aria-expanded e aria-controls e abre a lista", () => {
      render(<SuperficiesTabela superficies={[sup()]} />);
      expect(screen.queryByTestId("superficie-arquivos-s1")).toBeNull();
      const botao = screen.getByRole("button", { name: /^Arquivos de Terreno primitivo \(v1\): 2/ });
      expect(botao).toHaveAttribute("aria-expanded", "false");
      const alvo = botao.getAttribute("aria-controls");
      expect(alvo).toBeTruthy();
      fireEvent.click(botao);
      expect(botao).toHaveAttribute("aria-expanded", "true");
      const lista = screen.getByTestId("superficie-arquivos-s1");
      expect(lista.closest(`[id="${alvo}"]`)).not.toBeNull();
      fireEvent.click(botao);
      expect(botao).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByTestId("superficie-arquivos-s1")).toBeNull();
    });

    it("abre dentro da tabela, no corpo da própria superfície, ocupando todas as colunas", () => {
      render(<SuperficiesTabela superficies={[sup({ id: "s1", nome: "Primeira" }), sup({ id: "s2", nome: "Segunda", arquivos: [arq({ id: "b1", nome: "segunda.xml" })] })]} />);
      fireEvent.click(screen.getByRole("button", { name: /^Arquivos de Segunda/ }));
      const tabela = screen.getByTestId("superficies-tabela");
      const lista = screen.getByTestId("superficie-arquivos-s2");
      expect(tabela.contains(lista)).toBe(true);
      const celula = lista.closest("td") as HTMLElement;
      expect(celula.getAttribute("colspan")).toBe("10");
      const corpo = celula.closest("tbody") as HTMLElement;
      expect(within(corpo).getByText("Segunda")).toBeInTheDocument();
      expect(within(corpo).queryByText("Primeira")).toBeNull();
      // A lista da outra superfície continua fechada.
      expect(screen.queryByTestId("superficie-arquivos-s1")).toBeNull();
    });

    it("o aviso 'Arquivo descartado' aparece junto da lista aberta e some sozinho", async () => {
      m.descartar.mockResolvedValue({ ok: true, pontosRemovidos: 1 });
      render(<SuperficiesTabela superficies={[sup({ arquivos: [arq({ id: "a-bl", fase: "blocos" })] })]} podeDescartar />);
      abrirListas();
      const lista = screen.getByTestId("superficie-arquivos-s1");
      const aviso = within(lista.closest("td") as HTMLElement).getByRole("status");
      expect(aviso).toBeEmptyDOMElement();
      fireEvent.click(screen.getByTestId("descartar-a-bl"));
      await screen.findByRole("dialog");
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "Carga parada, arquivo trocado" } });
      fireEvent.click(screen.getByRole("button", { name: "Descartar arquivo" }));
      await waitFor(() => expect(aviso).toHaveTextContent("Arquivo descartado"));
      expect(m.descartar).toHaveBeenCalledWith("a-bl", "Carga parada, arquivo trocado");
    });
  });

  it("detalhe expansível lista os arquivos com fase, pontos, quem abriu e a conferência do original", () => {
    render(<SuperficiesTabela superficies={[sup()]} />);
    abrirListas();
    const detalhe = screen.getByTestId("superficie-arquivos-s1");
    expect(within(detalhe).getByText("levantamento.xml")).toBeInTheDocument();
    expect(within(detalhe).getByText("Completo")).toBeInTheDocument();
    expect(within(detalhe).getByText("Pontos gravados, falta o relevo")).toBeInTheDocument();
    expect(within(detalhe).getByText("1.000.000 de 1.000.000")).toBeInTheDocument();
    expect(within(detalhe).getByText("400.000 de 1.000.000")).toBeInTheDocument();
    expect(within(detalhe).getAllByText("Ana Teste").length).toBe(2);
    expect(within(detalhe).getByText(/conferido em 01\/02\/2026/i)).toBeInTheDocument();
    expect(within(detalhe).getByText("Não conferido")).toBeInTheDocument();
    expect(within(detalhe).getAllByText("120")).toHaveLength(2);
  });

  it("superfície sem arquivo diz que não há arquivo carregado", () => {
    render(<SuperficiesTabela superficies={[sup({ arquivos: [], arquivosCompletos: 0, arquivosEmCarga: 0, pontosGravados: 0, bytesBlocos: 0 })]} />);
    abrirListas();
    expect(screen.getByText(/nenhum arquivo carregado/i)).toBeInTheDocument();
  });

  it("a tabela rola dentro do próprio contêiner (celular)", () => {
    render(<SuperficiesTabela superficies={[sup()]} />);
    expect(screen.getByTestId("superficies-tabela").closest(".overflow-x-auto")).not.toBeNull();
  });
});
