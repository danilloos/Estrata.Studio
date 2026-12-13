/**
 * T-274 A-2 — recusa por `Content-Length` ANTES de `request.formData()` carregar o upload na memória.
 */
import { describe, it, expect } from "vitest";
import { MARGEM_MULTIPART_BYTES, contentLengthExcede } from "../corpo";

const req = (cl?: string) => new Request("http://localhost/x", { method: "POST", headers: cl === undefined ? {} : { "content-length": cl } });

describe("contentLengthExcede", () => {
  it("passa quando o tamanho declarado cabe no teto mais a margem do multipart", () => {
    expect(contentLengthExcede(req(String(1000 + MARGEM_MULTIPART_BYTES)), 1000)).toBe(false);
  });
  it("recusa quando passa do teto mais a margem", () => {
    expect(contentLengthExcede(req(String(1001 + MARGEM_MULTIPART_BYTES)), 1000)).toBe(true);
  });
  it("não recusa Content-Length ausente, zero ou ilegível (as checagens após o parse continuam valendo)", () => {
    expect(contentLengthExcede(req(), 1000)).toBe(false);
    expect(contentLengthExcede(req("0"), 1000)).toBe(false);
    expect(contentLengthExcede(req("abc"), 1000)).toBe(false);
  });
});
