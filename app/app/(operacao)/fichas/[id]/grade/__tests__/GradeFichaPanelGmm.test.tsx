/**
 * Mistura e densidade máxima na grade (DECISÃO-474): o valor do ensaio aparece com a origem, trava o campo e só muda com motivo.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { FichaDetalheRow } from "@/lib/ficha/schema";
import type { GmmOpcao } from "@/lib/ficha/gmm_ref";

type Grade = { spec: { resultado_bruto: { name: string; travado?: unknown }[] }; values: Record<string, unknown>; isReadOnly: boolean };
const h = vi.hoisted(() => ({ grade: null as unknown, salvo: null as unknown, traco: vi.fn(), flush: vi.fn() }));
vi.mock("../GradeFicha", () => ({ GradeFicha: (p: unknown) => ((h.grade = p), null) }));
vi.mock("../actions", () => ({
  updateFichaBodyAction: vi.fn(),
  updateFichaLoteAction: vi.fn(),
  updateFichaTracoAction: (...a: unknown[]) => h.traco(...a),
}));
vi.mock("@/components/fichas/GradeSidebar", () => ({ GradeSidebar: () => null }));
vi.mock("@/components/fichas/GradeActionBar", () => ({ GradeActionBar: () => null }));
vi.mock("../../EquipamentosDaFicha", () => ({ EquipamentosDaFicha: () => null }));
vi.mock("@/lib/hooks/useFichaAutoSave", () => ({
  useFichaAutoSave: (o: { watchedValues: unknown }) => {
    h.salvo = o.watchedValues;
    return { status: "idle", lastSavedAt: null, lastError: null, versao: null, flush: h.flush };
  },
}));

import { GradeFichaPanel } from "../GradeFichaPanel";

const CAMPO = "densidade_maxima_teorica_gmm";
const op = (id: string, o: Partial<GmmOpcao> = {}): GmmOpcao => ({ id, codigo: `PCS-${id}`, gmm: 2.47, validadoEm: "2031-08-10T15:00:00Z", tracoId: "T1", ...o });
const OPCOES = [op("1"), op("2", { gmm: 2.5, tracoId: "T2" })];
const TRACOS = [{ id: "T1", rotulo: "PD-1, faixa C, teor de projeto 5,2%" }, { id: "T2", rotulo: "PD-2" }];
const ficha = (o: Record<string, unknown> = {}) =>
  ({ id: "f1", fe_code: "FE22", variante: null, status: "rascunho", obra: "Obra", atributos: {}, resultado_bruto: {}, projeto_dosagem_id: "T1", ...o }) as unknown as FichaDetalheRow;
const montar = (o: Record<string, unknown> = {}, props: Record<string, unknown> = {}) =>
  render(<GradeFichaPanel ficha={ficha(o)} gmmOpcoes={OPCOES} tracosOpcoes={TRACOS} {...props} />);
const grade = () => h.grade as Grade;
const travado = () => Boolean(grade().spec.resultado_bruto.find((c) => c.name === CAMPO)?.travado);
const caixa = () => screen.getByRole("region", { name: "Densidade máxima da mistura" });
const MOTIVO = "Mistura com agregado de outra jazida.";

beforeEach(() => {
  h.traco.mockReset().mockResolvedValue({ ok: true });
  h.flush.mockReset().mockResolvedValue(true);
});

describe("densidade máxima na grade", () => {
  it("mesmo traço: valor do ensaio na conta e no que é gravado, campo travado, origem com código e data", () => {
    montar();
    expect(grade().values[CAMPO]).toBe(2.47);
    expect((h.salvo as { resultado_bruto: Record<string, unknown> }).resultado_bruto[CAMPO]).toBe(2.47);
    expect(travado()).toBe(true);
    expect(caixa()).toHaveTextContent("2,470");
    expect(caixa()).toHaveTextContent("PCS-1");
    expect(caixa()).toHaveTextContent("10/08/2031");
  });

  it("digitar o valor pede motivo de 20 letras; depois o campo abre já com o valor que estava", () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Trocar" }));
    fireEvent.change(screen.getByLabelText("De onde vem o valor"), { target: { value: "manual" } });
    fireEvent.click(screen.getByRole("button", { name: "Usar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("20");
    expect(travado()).toBe(true);
    fireEvent.change(screen.getByLabelText(/Motivo da troca/), { target: { value: MOTIVO } });
    fireEvent.click(screen.getByRole("button", { name: "Usar" }));
    expect(travado()).toBe(false);
    expect(grade().values[CAMPO]).toBe(2.47);
    expect((h.salvo as { atributos: Record<string, unknown> }).atributos).toMatchObject({ gmm_ref_id: "manual", gmm_ref_motivo: MOTIVO });
    expect(caixa()).toHaveTextContent(MOTIVO);
  });

  it("escolher outro ensaio troca o valor; ficha sem mistura escolhe sem motivo", () => {
    montar({ projeto_dosagem_id: null });
    expect(travado()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Escolher ensaio" }));
    expect(screen.queryByLabelText(/Motivo da troca/)).toBeNull();
    fireEvent.change(screen.getByLabelText("De onde vem o valor"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Usar" }));
    expect(grade().values[CAMPO]).toBe(2.5);
    expect(travado()).toBe(true);
  });

  it("obra sem ensaio validado: diz o que fazer e deixa digitar", () => {
    montar({}, { gmmOpcoes: [] });
    expect(caixa()).toHaveTextContent("ainda não tem ensaio de densidade máxima (FE34) validado");
    expect(travado()).toBe(false);
    expect(screen.queryByRole("button", { name: /Trocar|Escolher/ })).toBeNull();
  });

  it("ensaio escolhido deixou de valer: avisa e destrava", () => {
    montar({ atributos: { gmm_ref_id: "sumiu", gmm_ref_origem_id: "sumiu" }, resultado_bruto: { [CAMPO]: 2.4 } });
    expect(screen.getByRole("alert")).toHaveTextContent("não vale mais");
    expect(travado()).toBe(false);
  });

  it("ensaio que chegou sozinho deixou de valer: avisa enquanto o valor é o dele", () => {
    const veio = { atributos: { gmm_ref_origem_id: "sumiu" }, resultado_bruto: { [CAMPO]: 2.4 } };
    const { unmount } = montar({ projeto_dosagem_id: "T9", ...veio });
    expect(screen.getByRole("alert")).toHaveTextContent("não vale mais");
    expect(caixa()).toHaveTextContent("2,400");
    expect(caixa()).not.toHaveTextContent("Nenhum ensaio validado");
    unmount();
    const { unmount: fim } = montar(veio, { gmmOpcoes: [] });
    expect(screen.getByRole("alert")).toHaveTextContent("não vale mais");
    expect(caixa()).not.toHaveTextContent("ainda não tem ensaio");
    fim();
    montar(veio); // há outro validado da mesma mistura: ele assume
    expect(screen.queryByRole("alert")).toBeNull();
    expect(grade().values[CAMPO]).toBe(2.47);
  });

  it("caixa de troca: o foco entra na lista, volta ao botão, e o erro fica ligado ao campo", () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Trocar" }));
    const lista = screen.getByLabelText("De onde vem o valor");
    expect(lista).toHaveFocus();
    fireEvent.change(lista, { target: { value: "manual" } });
    fireEvent.click(screen.getByRole("button", { name: "Usar" }));
    const motivo = screen.getByLabelText(/Motivo da troca/);
    expect(motivo).toHaveFocus();
    expect(motivo).toBeInvalid();
    expect(motivo).toHaveAccessibleDescription(/motivo da troca/i);
    expect(lista).toBeValid();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByRole("button", { name: "Trocar" })).toHaveFocus();
  });

  it("lista não lida: valor que veio de ensaio continua travado", () => {
    montar({ atributos: { gmm_ref_origem_id: "1" }, resultado_bruto: { [CAMPO]: 2.47 } }, { gmmOpcoes: null });
    expect(caixa()).toHaveTextContent("Não foi possível ler");
    expect(travado()).toBe(true);
  });

  it("ficha validada fica com o valor dela e avisa que o ensaio mudou", () => {
    montar({ status: "validado", atributos: { gmm_ref_origem_id: "1" }, resultado_bruto: { [CAMPO]: 2.4 } });
    expect(grade().values[CAMPO]).toBe(2.4);
    expect(caixa()).toHaveTextContent("2,400");
    expect(caixa()).toHaveTextContent("2,470");
    expect(caixa()).toHaveTextContent("Esta ficha não muda sozinha");
    expect(caixa()).toHaveTextContent("PCS-1");
    expect(caixa()).not.toHaveTextContent("10/08/2031"); // a data é da correção, não do valor desta ficha
    expect(screen.queryByRole("button", { name: "Trocar" })).toBeNull();
  });

  it("ficha que não usa densidade máxima: nada", () => {
    montar({ fe_code: "FE17" }, { gmmOpcoes: undefined, tracosOpcoes: undefined });
    expect(screen.queryByRole("region", { name: "Densidade máxima da mistura" })).toBeNull();
    expect(screen.queryByLabelText(/Mistura/)).toBeNull();
  });
});

describe("mistura (traço) da ficha", () => {
  const seletor = () => screen.getByLabelText(/Mistura \(traço de projeto\)/) as HTMLSelectElement;
  it("opcional, com os traços recebidos; grava antes o que está na tela", async () => {
    montar();
    expect([...seletor().options].map((o) => o.text)).toEqual(["Sem mistura", TRACOS[0].rotulo, "PD-2"]);
    fireEvent.change(seletor(), { target: { value: "T2" } });
    await waitFor(() => expect(h.traco).toHaveBeenCalledWith("f1", "T2"));
    expect(h.flush.mock.invocationCallOrder[0]).toBeLessThan(h.traco.mock.invocationCallOrder[0]);
    await waitFor(() => expect(seletor()).not.toBeDisabled());
  });
  it("tela não gravada: não troca", async () => {
    h.flush.mockResolvedValue(false);
    montar();
    fireEvent.change(seletor(), { target: { value: "T2" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("ainda não foi gravada");
    expect(h.traco).not.toHaveBeenCalled();
    expect(seletor().value).toBe("T1");
  });
  it("recusa do servidor: mostra a frase e volta", async () => {
    h.traco.mockResolvedValue({ ok: false, error: "Mistura não encontrada." });
    montar();
    fireEvent.change(seletor(), { target: { value: "" } });
    expect(await screen.findByText("Mistura não encontrada.")).toBeInTheDocument();
    expect(seletor().value).toBe("T1");
  });
  it("quem não pode ligar o lote também não troca a mistura; ficha encerrada idem", () => {
    const { unmount } = montar({}, { loteEditavel: false });
    expect(seletor()).toBeDisabled();
    unmount();
    montar({ status: "validado" });
    expect(seletor()).toBeDisabled();
  });
});
