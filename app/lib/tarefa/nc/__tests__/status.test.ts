import { describe, it, expect } from "vitest";
import { literaisDaRestricao } from "@/lib/__tests__/base_sql";
import {
  ETAPAS_NC,
  ETAPAS_NC_ATIVAS,
  ETAPA_NC_STATUS,
  ORIGENS_NC,
  ORIGEM_NC_LABEL,
  ORIGENS_NC_MANUAIS,
  DISPOSICOES_NC,
  transicaoNcPermitida,
  validarMovimentoNc,
  type DadosNc,
} from "../status";

const vazio: DadosNc = {
  disposicao: null,
  disposicao_justificativa: null,
  causa_raiz: null,
  acao_corretiva: null,
  evidencia_eficacia: null,
  motivo_cancelamento: null,
  migrada: false,
};

describe("transicaoNcPermitida", () => {
  it("avança uma etapa por vez", () => {
    expect(transicaoNcPermitida("aberta", "disposicao")).toBe(true);
    expect(transicaoNcPermitida("disposicao", "analise_causa")).toBe(true);
    expect(transicaoNcPermitida("analise_causa", "acao_corretiva")).toBe(true);
    expect(transicaoNcPermitida("acao_corretiva", "verificacao_eficacia")).toBe(true);
    expect(transicaoNcPermitida("verificacao_eficacia", "encerrada")).toBe(true);
  });
  it("não pula etapa", () => {
    expect(transicaoNcPermitida("aberta", "analise_causa")).toBe(false);
    expect(transicaoNcPermitida("disposicao", "encerrada")).toBe(false);
    expect(transicaoNcPermitida("acao_corretiva", "encerrada")).toBe(false);
  });
  it("volta para qualquer etapa anterior", () => {
    expect(transicaoNcPermitida("verificacao_eficacia", "acao_corretiva")).toBe(true);
    expect(transicaoNcPermitida("verificacao_eficacia", "aberta")).toBe(true);
    expect(transicaoNcPermitida("analise_causa", "disposicao")).toBe(true);
  });
  it("cancela de qualquer etapa não final", () => {
    for (const e of ETAPAS_NC_ATIVAS.filter((x) => x !== "encerrada")) {
      expect(transicaoNcPermitida(e, "cancelada")).toBe(true);
    }
  });
  it("etapas finais são terminais e mesma etapa não é movimento", () => {
    expect(transicaoNcPermitida("encerrada", "verificacao_eficacia")).toBe(false);
    expect(transicaoNcPermitida("encerrada", "cancelada")).toBe(false);
    expect(transicaoNcPermitida("cancelada", "aberta")).toBe(false);
    expect(transicaoNcPermitida("aberta", "aberta")).toBe(false);
  });
});

describe("validarMovimentoNc (gates de campo)", () => {
  it("sair da disposição exige destino", () => {
    const r = validarMovimentoNc("disposicao", "analise_causa", vazio);
    expect(r).toEqual({ ok: false, campo: "disposicao", error: expect.any(String) });
  });
  it("usar como está exige justificativa", () => {
    const r = validarMovimentoNc("disposicao", "analise_causa", { ...vazio, disposicao: "usar_como_esta" });
    expect(r).toMatchObject({ ok: false, campo: "disposicao_justificativa" });
    const ok = validarMovimentoNc("disposicao", "analise_causa", {
      ...vazio,
      disposicao: "usar_como_esta",
      disposicao_justificativa: "Dentro da tolerância da norma.",
    });
    expect(ok).toEqual({ ok: true });
  });
  it("sair de análise de causa exige causa raiz; de ação corretiva, a ação", () => {
    expect(validarMovimentoNc("analise_causa", "acao_corretiva", vazio)).toMatchObject({ ok: false, campo: "causa_raiz" });
    expect(validarMovimentoNc("acao_corretiva", "verificacao_eficacia", vazio)).toMatchObject({ ok: false, campo: "acao_corretiva" });
    expect(validarMovimentoNc("analise_causa", "acao_corretiva", { ...vazio, causa_raiz: "x" })).toEqual({ ok: true });
  });
  it("encerrar exige evidência, exceto NC migrada", () => {
    expect(validarMovimentoNc("verificacao_eficacia", "encerrada", vazio)).toMatchObject({ ok: false, campo: "evidencia_eficacia" });
    expect(validarMovimentoNc("verificacao_eficacia", "encerrada", { ...vazio, evidencia_eficacia: "Ensaio ok" })).toEqual({ ok: true });
    expect(validarMovimentoNc("verificacao_eficacia", "encerrada", { ...vazio, migrada: true })).toEqual({ ok: true });
  });
  it("cancelar exige motivo", () => {
    expect(validarMovimentoNc("aberta", "cancelada", vazio)).toMatchObject({ ok: false, campo: "motivo_cancelamento" });
    expect(validarMovimentoNc("aberta", "cancelada", { ...vazio, motivo_cancelamento: "Duplicada" })).toEqual({ ok: true });
  });
  it("voltar não exige campo", () => {
    expect(validarMovimentoNc("verificacao_eficacia", "disposicao", vazio)).toEqual({ ok: true });
  });
  it("texto só de espaços não vale", () => {
    expect(validarMovimentoNc("analise_causa", "acao_corretiva", { ...vazio, causa_raiz: "   " })).toMatchObject({ ok: false });
  });
  it("transição inválida é recusada antes dos campos", () => {
    expect(validarMovimentoNc("aberta", "encerrada", vazio)).toMatchObject({ ok: false, campo: "etapa" });
  });
});

describe("derivação de status", () => {
  it("mapeia cada etapa para o status da tarefa", () => {
    expect(ETAPA_NC_STATUS).toEqual({
      aberta: "aberta",
      disposicao: "em_andamento",
      analise_causa: "em_andamento",
      acao_corretiva: "em_andamento",
      verificacao_eficacia: "em_andamento",
      encerrada: "concluida",
      cancelada: "cancelada",
    });
  });
  it("colunas ativas = as 6 sem cancelada", () => {
    expect(ETAPAS_NC_ATIVAS).toEqual(ETAPAS_NC.filter((e) => e !== "cancelada"));
  });
});

// Paridade com o banco (SEC-5 item 5): a lista do CHECK é a da constante.
describe("paridade TypeScript × banco (não conformidade)", () => {
  it("etapa_nc", () => expect(literaisDaRestricao("tarefa_etapa_nc_check").sort()).toEqual([...ETAPAS_NC].sort()));
  it("6b: origem 'descarga' é automática (recusa na pista e localização da descarga): fora do formulário manual", () => {
    expect(ORIGENS_NC).toContain("descarga");
    expect(ORIGENS_NC_MANUAIS).not.toContain("descarga");
    expect(ORIGEM_NC_LABEL.descarga).toBe("Descarga");
  });
  it("origem_nc", () =>
    expect(literaisDaRestricao("tarefa_nc_origem_check").sort()).toEqual([...ORIGENS_NC].sort()));
  it("origem 'usina' é automática (carga retida): fora do formulário manual", () => {
    expect(ORIGENS_NC).toContain("usina");
    expect(ORIGENS_NC_MANUAIS).not.toContain("usina");
  });
  it("disposicao", () => expect(literaisDaRestricao("tarefa_nc_disposicao_check").sort()).toEqual([...DISPOSICOES_NC].sort()));
});

describe("rótulo da origem Usina (passe visual 4b, D1)", () => {
  it("serve para carga retida e para localização: não cita só a retida", () =>
    expect(ORIGEM_NC_LABEL.usina).toBe("Usina"));
});
