import { describe, it, expect } from "vitest";
import { agruparGemeas } from "@/lib/admin/auditoria_gemeas";
import type { AuditoriaRow } from "@/lib/admin/schema";

/**
 * Auditoria, duas linhas para a mesma ação: com o ato atômico (0190/0191) o evento legível e a linha técnica do gatilho
 * nascem na MESMA transação (mesmo instante, mesmo autor, mesmo alvo). A tela junta as duas: a linha técnica vira detalhe do
 * evento ("ver registro técnico") e deixa de aparecer sozinha. Nada é apagado nem escondido do banco; sem gêmea segura, a
 * linha técnica continua aparecendo.
 */
const T = "2026-12-15T20:24:10.123456+00:00";
const AUTOR = "a0000000-0000-0000-0000-000000000001";
const ALVO = "b0000000-0000-0000-0000-000000000002";
const PROJ = "c0000000-0000-0000-0000-000000000003";

let n = 0;
function linha(p: Partial<AuditoriaRow>): AuditoriaRow {
  n += 1;
  return {
    id: `l${n}`,
    ts: T,
    acao: "UPDATE",
    entidade_tipo: "x",
    entidade_id: null,
    user_id: AUTOR,
    autor_nome: "Ana Admin",
    antes: null,
    depois: null,
    capturado_lat: null,
    capturado_lng: null,
    ...p,
  };
}
const evento = (tipo: string, extra: Record<string, unknown> = {}, p: Partial<AuditoriaRow> = {}) =>
  linha({ acao: "EVENTO", entidade_tipo: "app_user", entidade_id: ALVO, depois: { evento: tipo, alvo_nome: "Vera", ...extra }, ...p });
const tecnicaVinculo = (acao: "INSERT" | "UPDATE" | "DELETE", p: Partial<AuditoriaRow> = {}) =>
  linha({
    acao,
    entidade_tipo: "projeto_membership",
    antes: acao === "INSERT" ? null : { user_id: ALVO, projeto_id: PROJ, role: "leitor" },
    depois: acao === "DELETE" ? null : { user_id: ALVO, projeto_id: PROJ, role: "gestor" },
    ...p,
  });

describe("agruparGemeas — vínculo de projeto", () => {
  it("a linha técnica do mesmo instante, autor, alvo e projeto vira detalhe do evento e some da lista", () => {
    const ev = evento("vinculo_projeto_incluido", { projeto_id: PROJ, papel: "gestor" });
    const tec = tecnicaVinculo("INSERT");
    const outra = linha({ entidade_tipo: "tarefa", ts: "2026-12-15T20:30:00+00:00" });
    const r = agruparGemeas([ev, tec, outra]);
    expect(r.map((x) => x.linha.id)).toEqual([ev.id, outra.id]);
    expect(r[0].tecnicas.map((t) => t.id)).toEqual([tec.id]);
    expect(r[1].tecnicas).toEqual([]);
  });

  it("vale para o laboratório do usuário (0245)", () => {
    const ev = evento("laboratorio_do_usuario_alterado", { projeto_id: PROJ, laboratorio: "Laboratório A" });
    const tec = tecnicaVinculo("UPDATE");
    expect(agruparGemeas([ev, tec]).map((x) => x.linha.id)).toEqual([ev.id]);
  });

  it("vale para alterar e retirar", () => {
    const evA = evento("vinculo_projeto_papel_alterado", { projeto_id: PROJ, papel_antes: "leitor", papel: "gestor" });
    const tecA = tecnicaVinculo("UPDATE");
    const r = agruparGemeas([tecA, evA]);
    expect(r).toHaveLength(1);
    expect(r[0].linha.id).toBe(evA.id);
    const evR = evento("vinculo_projeto_removido", { projeto_id: PROJ, papel_antes: "leitor" });
    const tecR = tecnicaVinculo("DELETE");
    expect(agruparGemeas([evR, tecR])).toHaveLength(1);
  });

  it("instante diferente, autor diferente, alvo diferente ou projeto diferente: NÃO casa (a linha técnica continua na lista)", () => {
    const ev = evento("vinculo_projeto_incluido", { projeto_id: PROJ, papel: "gestor" });
    const variantes = [
      tecnicaVinculo("INSERT", { ts: "2026-12-15T20:24:10.123457+00:00" }),
      tecnicaVinculo("INSERT", { user_id: "d0000000-0000-0000-0000-000000000004" }),
      tecnicaVinculo("INSERT", { depois: { user_id: "e0000000-0000-0000-0000-000000000005", projeto_id: PROJ, role: "gestor" } }),
      tecnicaVinculo("INSERT", { depois: { user_id: ALVO, projeto_id: "f0000000-0000-0000-0000-000000000006", role: "gestor" } }),
      tecnicaVinculo("INSERT", { user_id: null }),
    ];
    for (const v of variantes) {
      const r = agruparGemeas([ev, v]);
      expect(r.map((x) => x.linha.id)).toEqual([ev.id, v.id]);
      expect(r[0].tecnicas).toEqual([]);
    }
  });

  it("uma linha técnica serve a UM evento só (dois eventos iguais no mesmo instante não dividem a mesma gêmea)", () => {
    const ev1 = evento("vinculo_projeto_incluido", { projeto_id: PROJ, papel: "gestor" });
    const ev2 = evento("vinculo_projeto_incluido", { projeto_id: PROJ, papel: "gestor" });
    const tec = tecnicaVinculo("INSERT");
    const r = agruparGemeas([ev1, ev2, tec]);
    expect(r.map((x) => x.linha.id)).toEqual([ev1.id, ev2.id]);
    expect(r[0].tecnicas).toHaveLength(1);
    expect(r[1].tecnicas).toHaveLength(0);
  });
});

describe("agruparGemeas — administrador do cliente", () => {
  const tecAdmin = (p: Partial<AuditoriaRow> = {}) =>
    linha({ acao: "UPDATE", entidade_tipo: "app_user", entidade_id: ALVO, antes: { is_tenant_admin: false, nome: "Vera" }, depois: { is_tenant_admin: true, nome: "Vera" }, ...p });

  it("a linha técnica de app_user que só mudou a marca de administrador, no mesmo instante e autor, vira detalhe do evento", () => {
    const ev = evento("administrador_promovido");
    const tec = tecAdmin();
    const r = agruparGemeas([ev, tec]);
    expect(r.map((x) => x.linha.id)).toEqual([ev.id]);
    expect(r[0].tecnicas.map((t) => t.id)).toEqual([tec.id]);
  });

  it("outra alteração de app_user (sem mudar a marca), ainda que no mesmo instante, NÃO é absorvida", () => {
    const ev = evento("administrador_promovido");
    const soNome = tecAdmin({ antes: { is_tenant_admin: true, nome: "Vera" }, depois: { is_tenant_admin: true, nome: "Vera Maria" } });
    const r = agruparGemeas([ev, soNome]);
    expect(r.map((x) => x.linha.id)).toEqual([ev.id, soNome.id]);
  });
});

describe("agruparGemeas — outros eventos e ordem", () => {
  it("eventos de acesso do login (bloqueio etc.) e linhas comuns passam como estão, na ordem", () => {
    const a = evento("usuario_bloqueado");
    const b = linha({ entidade_tipo: "obra" });
    const r = agruparGemeas([a, b]);
    expect(r.map((x) => x.linha.id)).toEqual([a.id, b.id]);
    expect(r.every((x) => x.tecnicas.length === 0)).toBe(true);
  });

  it("lista vazia", () => {
    expect(agruparGemeas([])).toEqual([]);
  });
});
