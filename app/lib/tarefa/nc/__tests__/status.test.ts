import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { literaisDaRestricao, literais, MIGRATIONS_DIR } from "@/lib/__tests__/base_sql";
import {
  CATEGORIAS_CANCELAMENTO_NC,
  CATEGORIA_CANCELAMENTO_NC_LABEL,
  isCategoriaCancelamentoNc,
  validarPedidoCancelamentoNc,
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
  it("0230: cancelar não é movimento direto, mesmo com motivo: é pedido que outra pessoa confere", () => {
    const r = validarMovimentoNc("aberta", "cancelada", { ...vazio, motivo_cancelamento: "Duplicada" });
    expect(r).toMatchObject({ ok: false, campo: "etapa" });
    expect(r.ok ? "" : r.error).toMatch(/pedido de cancelamento/i);
  });
  it("0230: voltar exige o motivo escrito; avançar não", () => {
    expect(validarMovimentoNc("verificacao_eficacia", "disposicao", vazio)).toMatchObject({ ok: false, campo: "motivo_retorno" });
    expect(validarMovimentoNc("verificacao_eficacia", "disposicao", { ...vazio, motivo_retorno: "   " })).toMatchObject({ ok: false, campo: "motivo_retorno" });
    expect(validarMovimentoNc("verificacao_eficacia", "disposicao", { ...vazio, motivo_retorno: "Disposição errada." })).toEqual({ ok: true });
    expect(validarMovimentoNc("aberta", "disposicao", vazio)).toEqual({ ok: true });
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

// 0230: a lista fechada de categorias do pedido de cancelamento é a mesma no código, no CHECK e na função de rótulo da migration.
describe("categorias do pedido de cancelamento (0230)", () => {
  const sql = readFileSync(join(MIGRATIONS_DIR, "0230_nc_segunda_entrega.sql"), "utf8");

  it("são as quatro do dono, nesta ordem", () => {
    expect([...CATEGORIAS_CANCELAMENTO_NC]).toEqual(["erro_digitacao", "duplicada", "ensaio_invalido", "limite_errado"]);
  });
  it("paridade com o CHECK nc_pedido_categoria_check", () => {
    const linha = sql.split("\n").find((l) => l.includes("nc_pedido_categoria_check check"));
    expect(linha).toBeTruthy();
    expect(literais(linha as string).filter((v) => v !== "nc_pedido_categoria_check").sort()).toEqual([...CATEGORIAS_CANCELAMENTO_NC].sort());
  });
  it("paridade com o rótulo que o banco grava no motivo do cancelamento", () => {
    const corpo = sql.slice(sql.indexOf("create function public.nc_categoria_rotulo"), sql.indexOf("create function public.nc_cancelamento_pedir"));
    const pares = [...corpo.matchAll(/when '([a-z_]+)' then '([^']+)'/g)].map((m) => [m[1], m[2]]);
    expect(Object.fromEntries(pares)).toEqual(CATEGORIA_CANCELAMENTO_NC_LABEL);
  });
  it("isCategoriaCancelamentoNc", () => {
    expect(isCategoriaCancelamentoNc("duplicada")).toBe(true);
    expect(isCategoriaCancelamentoNc("outra")).toBe(false);
    expect(isCategoriaCancelamentoNc(null)).toBe(false);
  });
});

describe("validarPedidoCancelamentoNc (0230)", () => {
  const ok = { categoria: "erro_digitacao", motivo: "Digitei errado.", evidencia: "Planilha 4.", duplicadaId: "" };
  it("aceita o pedido completo", () => expect(validarPedidoCancelamentoNc(ok)).toEqual({ ok: true }));
  it("categoria fora da lista é recusada", () =>
    expect(validarPedidoCancelamentoNc({ ...ok, categoria: "tanto faz" })).toMatchObject({ ok: false, campo: "categoria" }));
  it("motivo e evidência em branco são recusados", () => {
    expect(validarPedidoCancelamentoNc({ ...ok, motivo: "  " })).toMatchObject({ ok: false, campo: "motivo" });
    expect(validarPedidoCancelamentoNc({ ...ok, evidencia: "" })).toMatchObject({ ok: false, campo: "evidencia" });
  });
  it("motivo e evidência passam de 2000 caracteres: recusados com a frase do limite (o banco tem o mesmo teto)", () => {
    expect(validarPedidoCancelamentoNc({ ...ok, motivo: "a".repeat(2000) })).toEqual({ ok: true });
    expect(validarPedidoCancelamentoNc({ ...ok, motivo: "a".repeat(2001) })).toMatchObject({
      ok: false,
      campo: "motivo",
      error: expect.stringMatching(/2000/),
    });
    expect(validarPedidoCancelamentoNc({ ...ok, evidencia: "a".repeat(2001) })).toMatchObject({ ok: false, campo: "evidencia" });
  });
  it("duplicada exige dizer qual NC; as outras categorias não aceitam NC", () => {
    expect(validarPedidoCancelamentoNc({ ...ok, categoria: "duplicada" })).toMatchObject({ ok: false, campo: "duplicadaId" });
    expect(validarPedidoCancelamentoNc({ ...ok, categoria: "duplicada", duplicadaId: "b3b6d1a0-0000-4000-8000-000000000001" })).toEqual({ ok: true });
    expect(validarPedidoCancelamentoNc({ ...ok, duplicadaId: "b3b6d1a0-0000-4000-8000-000000000001" })).toMatchObject({ ok: false, campo: "duplicadaId" });
  });
});

describe("rótulo da origem Usina (passe visual 4b, D1)", () => {
  it("serve para carga retida e para localização: não cita só a retida", () =>
    expect(ORIGEM_NC_LABEL.usina).toBe("Usina"));
});
