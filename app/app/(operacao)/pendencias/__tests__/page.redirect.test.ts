import { describe, it, expect, vi, beforeEach } from "vitest";

const permanentRedirect = vi.fn();
vi.mock("next/navigation", () => ({ permanentRedirect: (url: string) => permanentRedirect(url) }));

import PendenciasPage from "../page";

describe("/pendencias — redirect para a aba (T-275 M2)", () => {
  beforeEach(() => permanentRedirect.mockClear());

  it("308 para /minhas-tarefas?aba=pendencias", async () => {
    await PendenciasPage({ searchParams: Promise.resolve({}) });
    expect(permanentRedirect).toHaveBeenCalledWith("/minhas-tarefas?aba=pendencias");
  });

  it("preserva a query string (inclusive valores repetidos)", async () => {
    await PendenciasPage({ searchParams: Promise.resolve({ origem: "nfe", x: ["1", "2"] }) });
    expect(permanentRedirect).toHaveBeenCalledWith("/minhas-tarefas?aba=pendencias&origem=nfe&x=1&x=2");
  });
});
