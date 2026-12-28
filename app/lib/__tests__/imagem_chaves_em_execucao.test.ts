/**
 * Imagem montada fora da hospedagem (docs/publicacao.md): a chave do mapa e o endereço do rastreador de erros só
 * existem em execução. `ENV X=$X` com o argumento ausente grava texto vazio na montagem, o Next copia esse vazio para
 * dentro do código do servidor e a variável de execução deixa de ser lida (visto em 2026-12-27: página sem mapa e sem
 * rastreador com as duas variáveis presentes no contêiner). O `ARG` sozinho basta: ele já chega ao `RUN`.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const dockerfile = fs.readFileSync(path.join(process.cwd(), "Dockerfile.prod"), "utf8");

describe("Dockerfile.prod: variáveis públicas", () => {
  it.each(["NEXT_PUBLIC_SENTRY_DSN", "NEXT_PUBLIC_MAPTILER_KEY", "NEXT_PUBLIC_APP_URL"])(
    "%s é argumento de montagem e nunca vira ENV",
    (nome) => {
      expect(dockerfile).toMatch(new RegExp(`^ARG ${nome}$`, "m"));
      expect(dockerfile).not.toMatch(new RegExp(`^ENV ${nome}=`, "m"));
    }
  );
});
