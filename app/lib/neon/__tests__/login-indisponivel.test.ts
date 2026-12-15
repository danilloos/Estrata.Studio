import { describe, expect, it } from "vitest";
import { COOKIE_LOGIN_INDISPONIVEL, loginIndisponivelRecente } from "../login-indisponivel";

const AGORA = 1_800_000_000_000;

describe("loginIndisponivelRecente", () => {
  it("cookie de 5 s atrás: indisponível", () => {
    expect(loginIndisponivelRecente(`a=1; ${COOKIE_LOGIN_INDISPONIVEL}=${AGORA - 5000}; b=2`, AGORA)).toBe(true);
  });
  it("cookie de 31 s atrás: já vale como sessão expirada", () => {
    expect(loginIndisponivelRecente(`${COOKIE_LOGIN_INDISPONIVEL}=${AGORA - 31_000}`, AGORA)).toBe(false);
  });
  it("sem o cookie, valor que não é número ou instante no futuro: não", () => {
    expect(loginIndisponivelRecente("a=1", AGORA)).toBe(false);
    expect(loginIndisponivelRecente(`${COOKIE_LOGIN_INDISPONIVEL}=abc`, AGORA)).toBe(false);
    expect(loginIndisponivelRecente(`${COOKIE_LOGIN_INDISPONIVEL}=${AGORA + 600_000}`, AGORA)).toBe(false);
    expect(loginIndisponivelRecente("", AGORA)).toBe(false);
  });
  it("outro cookie com nome parecido não conta", () => {
    expect(loginIndisponivelRecente(`x${COOKIE_LOGIN_INDISPONIVEL}=${AGORA}`, AGORA)).toBe(false);
  });
});
