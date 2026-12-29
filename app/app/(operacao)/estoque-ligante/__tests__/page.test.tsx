import { expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ ir: vi.fn() }));
vi.mock("next/navigation", () => ({ permanentRedirect: h.ir }));

import EstoqueLigantePage from "../page";

it("o endereço antigo do estoque leva às contas de ligante", () => {
  EstoqueLigantePage();
  expect(h.ir).toHaveBeenCalledWith("/ligantes");
});
