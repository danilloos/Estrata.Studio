/**
 * Paridade SQL ↔ TS dos status finais da ficha.
 *
 * `fn_ficha_trava_final` lista os status em que só gestor/admin mexe; a lista do app é
 * `FICHA_STATUS_TERMINAIS`. Status final novo exige mudar as duas.
 */
import { describe, it, expect } from "vitest";
import { FICHA_STATUS_TERMINAIS } from "../status";
import { corpoDaFuncao, literais } from "@/lib/__tests__/base_sql";

describe("ficha — status finais: gatilho e FICHA_STATUS_TERMINAIS", () => {
  it("a lista do gatilho é a mesma lista do app", () => {
    const lista = /old\.status not in \(([^)]*)\)/.exec(corpoDaFuncao("fn_ficha_trava_final"));
    expect(lista).not.toBeNull();
    expect(literais(lista![1]).sort()).toEqual([...FICHA_STATUS_TERMINAIS].sort());
  });

  it("o gatilho do vínculo ficha-equipamento usa a mesma lista", () => {
    const lista = /v_status in \(([^)]*)\)/.exec(corpoDaFuncao("fn_ficha_equipamento_trava_final"));
    expect(lista).not.toBeNull();
    expect(literais(lista![1]).sort()).toEqual([...FICHA_STATUS_TERMINAIS].sort());
  });
});
