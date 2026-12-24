import { Writable } from "node:stream";
import { describe, it, expect, vi } from "vitest";
import { executar, type Dependencias } from "../superficie-comando";

// Disco cheio no diretório temporário: o gzip é gravado por `createWriteStream`, que aqui falha ao escrever.
vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs")>();
  const falhaDeDisco = () =>
    new Writable({
      write(_pedaco, _codificacao, volta) {
        volta(Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" }));
      },
    });
  return { ...real, default: real, createWriteStream: falhaDeDisco };
});

const SUPERFICIE = "22222222-2222-4222-8222-222222222222";
const ADMIN = "33333333-3333-4333-8333-333333333333";
const ARGS = ["--arquivo", "/tmp/levantamento-ficticio.xml", "--superficie", SUPERFICIE, "--admin", ADMIN, "--datum", "Imbituba", "--fuso", "24", "--hemisferio", "S", "--dt-levantamento", "2026-03-10"];
const XML =
  '<?xml version="1.0"?><LandXML version="1.2"><Surfaces><Surface name="A"><Definition surfType="TIN"><Pnts>' +
  '<P id="1">8000010 300010 100</P><P id="2">8000110 300010 101</P></Pnts><Faces></Faces></Definition></Surface></Surfaces></LandXML>';

describe("carga: disco cheio ao gravar o gzip temporário", () => {
  it("a mensagem fala do disco, não de arquivo ilegível; saída 1 e nenhum banco aberto", async () => {
    const erros: string[] = [];
    const abrirBanco = vi.fn(async () => {
      throw new Error("abrirBanco não pode ser chamado");
    });
    const deps: Dependencias = {
      abrirFluxo: () =>
        (async function* () {
          yield XML;
        })(),
      urlBanco: "postgresql://fictício",
      abrirBanco,
      abrirArmazenamento: () => ({ cabecalho: async () => null, enviar: async () => {} }),
      saida: () => {},
      erro: (m) => erros.push(m),
    };
    expect(await executar(ARGS, deps)).toBe(1);
    const t = erros.join("\n");
    expect(t).toContain("disco");
    expect(t).toContain("ENOSPC");
    expect(t).not.toContain("Não foi possível ler o arquivo");
    expect(abrirBanco).not.toHaveBeenCalled();
  });
});
