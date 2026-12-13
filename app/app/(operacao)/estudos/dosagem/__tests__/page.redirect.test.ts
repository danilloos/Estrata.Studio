import { describe, it, expect, vi, beforeEach } from "vitest";

const permanentRedirect = vi.fn();
vi.mock("next/navigation", () => ({ permanentRedirect: (url: string) => permanentRedirect(url) }));

import DosagemIndexPage from "../page";

describe("/estudos/dosagem (sem id) — redirect para a lista em /estudos", () => {
  beforeEach(() => permanentRedirect.mockClear());

  it("308 para /estudos", async () => {
    await DosagemIndexPage({ searchParams: Promise.resolve({}) });
    expect(permanentRedirect).toHaveBeenCalledWith("/estudos");
  });

  it("preserva a query string", async () => {
    await DosagemIndexPage({ searchParams: Promise.resolve({ cadastro: "1", x: ["1", "2"] }) });
    expect(permanentRedirect).toHaveBeenCalledWith("/estudos?cadastro=1&x=1&x=2");
  });
});
