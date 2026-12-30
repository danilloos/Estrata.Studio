import { describe, it, expect, vi } from "vitest";

const redirect = vi.fn();
vi.mock("next/navigation", () => ({ redirect: (...a: unknown[]) => redirect(...a) }));

import ConcretoPage from "../page";

describe("/concreto (lista)", () => {
  it("redireciona para a categoria Concreto da lista de fichas", () => {
    ConcretoPage();
    expect(redirect).toHaveBeenCalledWith("/fichas?categoria=concreto");
  });
});
