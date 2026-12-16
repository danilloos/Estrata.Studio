/**
 * `deploy/servidor-proprio/scripts/gerar-env.sh`: quando o certificado é interno do Caddy, o aplicativo precisa de
 * `CA_EXTRA=/proxy-ca/root.crt`; sem ele a conexão do servidor ao armazenamento de arquivos falha com
 * UNABLE_TO_GET_ISSUER_CERT_LOCALLY (fotos e anexos). O Caddy usa certificado interno em localhost, `*.localhost`,
 * `*.internal` e `*.local`. Em domínio público (Let's Encrypt) o valor fica vazio.
 */
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PASTA = path.join(process.cwd(), "..", "deploy", "servidor-proprio");

function gerar(args: string[]): Record<string, string> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gerar-env-"));
  try {
    fs.mkdirSync(path.join(tmp, "scripts"));
    fs.copyFileSync(path.join(PASTA, "scripts", "gerar-env.sh"), path.join(tmp, "scripts", "gerar-env.sh"));
    fs.copyFileSync(path.join(PASTA, ".env.exemplo"), path.join(tmp, ".env.exemplo"));
    execFileSync("bash", [path.join(tmp, "scripts", "gerar-env.sh"), ...args], { stdio: "pipe" });
    const env: Record<string, string> = {};
    for (const linha of fs.readFileSync(path.join(tmp, ".env"), "utf8").split("\n")) {
      const m = linha.match(/^([A-Z_]+)=(.*)$/);
      if (m) env[m[1]] = m[2];
    }
    return env;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const temFerramentas = ["bash", "openssl"].every((c) => {
  try {
    execFileSync("sh", ["-c", `command -v ${c}`], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
});

describe.skipIf(!temFerramentas)("gerar-env.sh: CA_EXTRA", () => {
  it("localhost usa a autoridade local do proxy", () => {
    expect(gerar([]).CA_EXTRA).toBe("/proxy-ca/root.crt");
  });

  it("nome .internal (rede local sem domínio) usa a autoridade local do proxy", () => {
    const env = gerar(["--dominio", "app.exemplo.internal", "--arquivos", "arquivos.exemplo.internal", "--bind", "192.0.2.10"]);
    expect(env.CA_EXTRA).toBe("/proxy-ca/root.crt");
    expect(env.APP_URL).toBe("https://app.exemplo.internal");
    expect(env.ARQUIVOS_URL).toBe("https://arquivos.exemplo.internal");
    expect(env.PROXY_BIND).toBe("192.0.2.10");
  });

  it("nome .local usa a autoridade local do proxy", () => {
    expect(gerar(["--dominio", "app.exemplo.local"]).CA_EXTRA).toBe("/proxy-ca/root.crt");
  });

  it("domínio público deixa CA_EXTRA vazio", () => {
    expect(gerar(["--dominio", "app.empresa.com.br", "--arquivos", "arquivos.empresa.com.br"]).CA_EXTRA).toBe("");
  });
});
