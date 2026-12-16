import { describe, it, expect } from "vitest";
import {
  exigirOutroAdministradorQueEntra,
  fraseUltimoAdministrador,
  FRASE_LOGIN_INDISPONIVEL,
  LoginIndisponivelError,
  restaAdministradorQueEntra,
  UltimoAdminError,
} from "../ultimo_administrador";

/**
 * Regra única do "último administrador que consegue entrar" (migration 0195): rebaixar, bloquear e cancelar a conta usam a
 * mesma função do banco, a mesma frase e a mesma tradução de erro. A regra em si (e a trava por cliente) mora no banco e é
 * provada em db/tests/rls_isolation_test.sql (C860 a C863) e em db/tests/vinculo_concorrencia_test.sh.
 */

type Chamada = { text: string; values: unknown[] };

function fakeConexao(resposta: unknown[] | Error) {
  const chamadas: Chamada[] = [];
  const db = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    chamadas.push({ text: strings.join("$").replace(/\s+/g, " ").trim(), values });
    return resposta instanceof Error ? Promise.reject(resposta) : Promise.resolve(resposta);
  }) as unknown as Parameters<typeof exigirOutroAdministradorQueEntra>[0];
  return { db, chamadas };
}

const ID = "11111111-1111-1111-1111-111111111111";
const erroPg = (code: string) => Object.assign(new Error("pg"), { code });

describe("fraseUltimoAdministrador", () => {
  it("uma frase só para os três atos: diz o que fazer e que nada mudou", () => {
    for (const ato of ["rebaixar", "bloquear", "cancelar"] as const) {
      const f = fraseUltimoAdministrador(ato);
      expect(f).toContain("Este é o último administrador que consegue entrar neste cliente.");
      expect(f).toContain("Promova outra pessoa a administrador, ou libere/reenvie o convite de quem já é, antes de ");
      expect(f).toMatch(/Nada foi alterado\.$/);
      expect(f).not.toMatch(/atualize a página/i);
    }
  });

  it("só o ato muda no meio da frase", () => {
    const sem = (ato: "rebaixar" | "bloquear" | "cancelar") =>
      fraseUltimoAdministrador(ato).replace(/antes de .*\. Nada foi alterado\.$/, "");
    expect(sem("bloquear")).toBe(sem("cancelar"));
    expect(sem("rebaixar")).toBe(sem("cancelar"));
    expect(fraseUltimoAdministrador("bloquear")).toContain("bloquear o acesso");
    expect(fraseUltimoAdministrador("cancelar")).toContain("cancelar a conta");
    expect(fraseUltimoAdministrador("rebaixar")).toContain("retirar o papel de administrador");
  });

  it("frase do login indisponível vale para os três atos (não fala só de papel)", () => {
    expect(FRASE_LOGIN_INDISPONIVEL).toMatch(/serviço de login/);
    expect(FRASE_LOGIN_INDISPONIVEL).toMatch(/nada foi alterado/i);
  });
});

describe("exigirOutroAdministradorQueEntra", () => {
  it("chama a função do banco com o alvo (a regra e a trava moram lá)", async () => {
    const { db, chamadas } = fakeConexao([]);
    await exigirOutroAdministradorQueEntra(db, ID);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].text).toContain("public.exigir_outro_administrador_que_entra(");
    expect(chamadas[0].values).toEqual([ID]);
  });

  it("22023 vira UltimoAdminError (codigo ultimo_admin_que_entra)", async () => {
    const { db } = fakeConexao(erroPg("22023"));
    const err = await exigirOutroAdministradorQueEntra(db, ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UltimoAdminError);
    expect((err as UltimoAdminError).codigo).toBe("ultimo_admin_que_entra");
  });

  it("55000 vira LoginIndisponivelError (codigo login_indisponivel)", async () => {
    const { db } = fakeConexao(erroPg("55000"));
    const err = await exigirOutroAdministradorQueEntra(db, ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LoginIndisponivelError);
    expect((err as LoginIndisponivelError).codigo).toBe("login_indisponivel");
  });

  it("qualquer outro erro sobe como estava", async () => {
    const original = erroPg("XX000");
    const { db } = fakeConexao(original);
    await expect(exigirOutroAdministradorQueEntra(db, ID)).rejects.toBe(original);
  });
});

describe("restaAdministradorQueEntra", () => {
  it("devolve o que a função do banco responde, com cliente e usuário", async () => {
    const { db, chamadas } = fakeConexao([{ resta: true }]);
    expect(await restaAdministradorQueEntra(db, "t1", ID)).toBe(true);
    expect(chamadas[0].text).toContain("public.resta_administrador_que_entra(");
    expect(chamadas[0].values).toEqual(["t1", ID]);
    expect(await restaAdministradorQueEntra(fakeConexao([{ resta: false }]).db, "t1", ID)).toBe(false);
    expect(await restaAdministradorQueEntra(fakeConexao([]).db, "t1", ID)).toBe(false);
  });

  it("55000 vira LoginIndisponivelError", async () => {
    await expect(restaAdministradorQueEntra(fakeConexao(erroPg("55000")).db, "t1", ID)).rejects.toBeInstanceOf(LoginIndisponivelError);
  });
});
