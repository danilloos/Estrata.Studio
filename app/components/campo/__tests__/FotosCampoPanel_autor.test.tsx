import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { FotosCampoPanel } from "../FotosCampoPanel";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";

/**
 * Fotos da aplicação (0189): quem anexa é decidido por `podeAnexarFotoAplicacao` (passado como `podeAnexar`), não só pelo
 * contexto `podeEscrever`. Apontador e fiscal anexam nas aplicações que registraram; nas dos outros veem uma frase.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/offline/useOfflineQueue", () => ({ useOfflineQueue: () => ({ online: true }) }));

const FRASE = "As fotos desta aplicação são anexadas por quem a registrou, pelo gestor ou pelo operador.";
const action = vi.fn(async () => null);

function painel(props: { podeAnexar?: boolean }, podeEscrever: boolean) {
  return render(
    <PodeEscreverProvider podeEscrever={podeEscrever}>
      <FotosCampoPanel entidadeId="a1" fieldName="aplicacao_id" fotos={[]} action={action} semPermissao={FRASE} {...props} />
    </PodeEscreverProvider>,
  );
}

describe("FotosCampoPanel — quem anexa (0189)", () => {
  it("apontador no registro próprio (podeAnexar sim, podeEscrever não): tem o lugar de enviar e nenhuma frase", () => {
    painel({ podeAnexar: true }, false);
    expect(screen.getByTestId("fotos-campo-panel").querySelector("input[type=file]")).not.toBeNull();
    expect(screen.queryByTestId("fotos-sem-permissao")).toBeNull();
  });

  it("apontador no registro de outro (podeAnexar não): sem lugar de enviar, com a frase da regra", () => {
    painel({ podeAnexar: false }, false);
    expect(screen.getByTestId("fotos-campo-panel").querySelector("input[type=file]")).toBeNull();
    expect(screen.getByTestId("fotos-sem-permissao")).toHaveTextContent(FRASE);
  });

  it("gestor (podeAnexar sim e podeEscrever sim): tem o lugar de enviar", () => {
    painel({ podeAnexar: true }, true);
    expect(screen.getByTestId("fotos-campo-panel").querySelector("input[type=file]")).not.toBeNull();
  });

  it("sem a prop podeAnexar o painel segue o contexto de sempre (pilha de RAP e demais): leitor sem envio e sem frase", () => {
    painel({}, false);
    expect(screen.getByTestId("fotos-campo-panel").querySelector("input[type=file]")).toBeNull();
    expect(screen.queryByTestId("fotos-sem-permissao")).toBeNull();
  });
});
