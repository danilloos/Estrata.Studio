import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ upload: vi.fn(), ler: vi.fn() }));
vi.mock("@/lib/admin/tenant/actions", () => ({ uploadLogoAction: h.upload }));
vi.mock("@/lib/admin/projeto/actions", () => ({ uploadProjetoLogoAction: vi.fn() }));
vi.mock("@/lib/theme/coresDaLogo", () => ({ lerLogo: h.ler }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { LogoUploadPanel } from "../[id]/LogoUploadPanel";

const enviar = (container: HTMLElement) => {
  fireEvent.change(container.querySelector('input[type="file"]')!, {
    target: { files: [new File(["x"], "l.png", { type: "image/png" })] },
  });
  fireEvent.click(screen.getByRole("button", { name: "Enviar logo" }));
};

beforeEach(() => {
  h.upload.mockReset().mockResolvedValue({ ok: true });
  h.ler.mockReset().mockResolvedValue({ transparente: true, clara: false, cores: ["#064B63", "#FFC400"] });
});

describe("envio das logos do cliente", () => {
  it("logo padrão: a cor principal lida dela vai junto e volta ao cadastro", async () => {
    const onCor = vi.fn();
    const { container } = render(<LogoUploadPanel tenantId="t1" logoUrl={null} onCor={onCor} />);
    enviar(container);
    expect(await screen.findByRole("status")).toHaveTextContent("#064B63");
    const fd = h.upload.mock.calls[0][1] as FormData;
    expect([fd.get("versao"), fd.get("cor")]).toEqual(["padrao", "#064B63"]);
    expect(onCor).toHaveBeenCalledWith("#064B63");
  });

  it("logo branca não mexe na cor do cliente", async () => {
    h.ler.mockResolvedValue({ transparente: true, clara: true, cores: ["#FFC400"] });
    const onCor = vi.fn();
    const { container } = render(<LogoUploadPanel tenantId="t1" versao="branca" logoUrl={null} onCor={onCor} />);
    enviar(container);
    await screen.findByRole("status");
    const fd = h.upload.mock.calls[0][1] as FormData;
    expect([fd.get("versao"), fd.get("cor")]).toEqual(["branca", null]);
    expect(onCor).not.toHaveBeenCalled();
  });

  it("recusa imagem sem fundo transparente e logo escura no lugar da branca", async () => {
    h.ler.mockResolvedValueOnce({ transparente: false, clara: false, cores: [] });
    const { container } = render(<LogoUploadPanel tenantId="t1" versao="branca" logoUrl={null} />);
    enviar(container);
    expect(await screen.findByRole("alert")).toHaveTextContent("fundo transparente");
    fireEvent.click(screen.getByRole("button", { name: "Enviar logo" }));
    expect(await screen.findByText(/versão branca/)).toBeInTheDocument();
    expect(h.upload).not.toHaveBeenCalled();
  });
});
