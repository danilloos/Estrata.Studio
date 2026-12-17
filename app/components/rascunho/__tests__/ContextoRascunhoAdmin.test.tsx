import { afterEach, describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { ContextoRascunhoAdmin, OBRA_ADMIN } from "../ContextoRascunhoAdmin";
import { contextoRascunho, definirContextoRascunho } from "@/lib/rascunho/contexto";
import { chaveRascunho } from "@/lib/rascunho/armazenamento";

afterEach(() => definirContextoRascunho(null));

describe("ContextoRascunhoAdmin — rascunho dos formulários de admin (usuário + cliente, sem obra)", () => {
  it("define o contexto com o usuário e o cliente; a 'obra' é a marca fixa da administração", () => {
    render(<ContextoRascunhoAdmin userId="u-ana" clienteId="c-1" />);
    expect(contextoRascunho()).toEqual({ userId: "u-ana", clienteId: "c-1", obraId: OBRA_ADMIN });
  });

  it("sem cliente (Master Admin sem cliente assumido) o rascunho fica desligado", () => {
    render(<ContextoRascunhoAdmin userId="u-ana" clienteId={null} />);
    expect(contextoRascunho()).toBeNull();
  });

  it("cliente diferente = chave diferente (o Master Admin que troca de cliente não vê o rascunho do outro)", () => {
    const a = chaveRascunho({ userId: "u-ana", clienteId: "c-1", obraId: OBRA_ADMIN }, "obra", null);
    const b = chaveRascunho({ userId: "u-ana", clienteId: "c-2", obraId: OBRA_ADMIN }, "obra", null);
    expect(a).not.toBe(b);
  });

  it("não desenha nada", () => {
    const { container } = render(<ContextoRascunhoAdmin userId="u" clienteId="c" />);
    expect(container).toBeEmptyDOMElement();
  });
});
