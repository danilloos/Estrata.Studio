import { describe, expect, it } from "vitest";
import { filtroDeAuditoria, queryDeAuditoria } from "../auditoria_filtro";

const U = "3f1c2d4e-1111-4222-8333-444455556666";

describe("filtroDeAuditoria", () => {
  it("período vira intervalo inclusivo no fuso de Brasília", () => {
    const f = filtroDeAuditoria({ de: "2026-12-01", ate: "2026-12-15" });
    expect(f.desde).toBe("2026-12-01T00:00:00-03:00");
    expect(f.ate).toBe("2026-12-15T23:59:59.999-03:00");
  });

  it("ignora data malformada e usuário que não é uuid", () => {
    const f = filtroDeAuditoria({ de: "ontem", ate: "2026-13-99x", usuario: "x'; drop" });
    expect(f).toEqual({ entidade: undefined, acao: undefined, userId: undefined, desde: undefined, ate: undefined });
  });

  it("repassa usuário válido, entidade e ação conhecida", () => {
    const f = filtroDeAuditoria({ usuario: U, entidade: "tarefa", acao: "UPDATE" });
    expect(f.userId).toBe(U);
    expect(f.entidade).toBe("tarefa");
    expect(f.acao).toBe("UPDATE");
    expect(filtroDeAuditoria({ acao: "QUALQUER" }).acao).toBeUndefined();
  });
});

describe("queryDeAuditoria", () => {
  it("monta a URL compartilhável e zera a página ao mudar filtro", () => {
    expect(queryDeAuditoria({ usuario: U, de: "2026-12-01", ate: "2026-12-15", pagina: "3" })).toBe(
      `/admin/auditoria?usuario=${U}&de=2026-12-01&ate=2026-12-15&pagina=3`
    );
    expect(queryDeAuditoria({})).toBe("/admin/auditoria");
    expect(queryDeAuditoria({ pagina: "1" })).toBe("/admin/auditoria");
  });
});
