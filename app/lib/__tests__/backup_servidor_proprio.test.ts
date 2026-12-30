/**
 * `deploy/servidor-proprio/scripts/backup.sh`: cópia cifrada diária. O teste troca `docker` e `age` por duplas que
 * só registram as chamadas e copiam a entrada para o arquivo de saída. Prova o que o script promete: cifra os dois
 * dados, não leva o `.env`, deixa modo 600, apaga só as cópias antigas e religa o aplicativo mesmo quando falha.
 */
import { describe, expect, it } from "vitest";
import { spawnSync, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PASTA = path.join(process.cwd(), "..", "deploy", "servidor-proprio");

const temBash = (() => {
  try {
    execFileSync("sh", ["-c", "command -v bash"], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
})();

const DOCKER_FALSO = `#!/bin/sh
echo "docker $*" >> "$LOG"
case "$*" in
  *"compose exec"*) [ -z "$FALHAR_DUMP" ] || exit 1; echo "CONTEUDO-DO-BANCO" ;;
  *"run --rm"*) echo "CONTEUDO-DOS-ARQUIVOS" ;;
esac
exit 0
`;

const AGE_FALSO = `#!/bin/sh
echo "age $*" >> "$LOG"
saida=""
while [ $# -gt 0 ]; do
  case "$1" in -o) saida="$2"; shift 2 ;; *) shift ;; esac
done
cat > "$saida"
`;

function montar() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "backup-sh-"));
  const bin = path.join(tmp, "bin");
  const pilha = path.join(tmp, "pilha");
  const destino = path.join(tmp, "copias");
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(pilha, "scripts"), { recursive: true });
  fs.copyFileSync(path.join(PASTA, "scripts", "backup.sh"), path.join(pilha, "scripts", "backup.sh"));
  fs.writeFileSync(path.join(bin, "docker"), DOCKER_FALSO, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "age"), AGE_FALSO, { mode: 0o755 });
  const log = path.join(tmp, "chamadas.log");
  fs.writeFileSync(log, "");
  const rodar = (env: Record<string, string>) =>
    spawnSync("bash", [path.join(pilha, "scripts", "backup.sh")], {
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, LOG: log, FALHAR_DUMP: "", ...env },
      encoding: "utf8",
    });
  return { tmp, pilha, destino, log, rodar };
}

describe.skipIf(!temBash)("backup.sh", () => {
  it("cifra banco e arquivos, sem .env, com modo 600 e volume do projeto", () => {
    const m = montar();
    try {
      fs.writeFileSync(path.join(m.pilha, ".env"), "PROJETO=meuprojeto\nSEGREDO=nao-pode-vazar\n");
      const r = m.rodar({ BACKUP_AGE_RECIPIENT: "age1abc", BACKUP_DESTINO: m.destino });
      expect(r.status, r.stderr).toBe(0);
      const nomes = fs.readdirSync(m.destino);
      const banco = nomes.find((n) => /^banco-\d{8}-\d{4}\.dump\.age$/.test(n));
      const arquivos = nomes.find((n) => /^arquivos-\d{8}-\d{4}\.tgz\.age$/.test(n));
      expect(banco).toBeTruthy();
      expect(arquivos).toBeTruthy();
      expect(nomes.length).toBe(2);
      for (const n of nomes) expect(fs.statSync(path.join(m.destino, n)).mode & 0o777).toBe(0o600);
      expect(fs.readFileSync(path.join(m.destino, banco!), "utf8")).toContain("CONTEUDO-DO-BANCO");
      const log = fs.readFileSync(m.log, "utf8");
      expect(log).toContain("-r age1abc");
      expect(log).toContain("-v meuprojeto_arquivos:/data:ro");
      expect(log).not.toContain("nao-pode-vazar");
      expect(log.indexOf("compose stop app")).toBeLessThan(log.indexOf("compose exec"));
      expect(log).toMatch(/compose start arquivos app/);
    } finally {
      fs.rmSync(m.tmp, { recursive: true, force: true });
    }
  });

  it("apaga só as cópias com mais de BACKUP_DIAS dias, pelos nomes que ele mesmo cria", () => {
    const m = montar();
    try {
      fs.mkdirSync(m.destino);
      const velho = path.join(m.destino, "banco-20200101-0230.dump.age");
      const velhoArq = path.join(m.destino, "arquivos-20200101-0230.tgz.age");
      const alheio = path.join(m.destino, "outra-coisa.txt");
      for (const f of [velho, velhoArq, alheio]) {
        fs.writeFileSync(f, "x");
        const antigo = new Date(Date.now() - 30 * 86400_000);
        fs.utimesSync(f, antigo, antigo);
      }
      const r = m.rodar({ BACKUP_AGE_RECIPIENT: "age1abc", BACKUP_DESTINO: m.destino, BACKUP_DIAS: "7" });
      expect(r.status, r.stderr).toBe(0);
      expect(fs.existsSync(velho)).toBe(false);
      expect(fs.existsSync(velhoArq)).toBe(false);
      expect(fs.existsSync(alheio)).toBe(true);
    } finally {
      fs.rmSync(m.tmp, { recursive: true, force: true });
    }
  });

  it("recusa rodar sem chave pública ou sem destino", () => {
    const m = montar();
    try {
      expect(m.rodar({ BACKUP_DESTINO: m.destino }).status).toBe(2);
      expect(m.rodar({ BACKUP_AGE_RECIPIENT: "age1abc" }).status).toBe(2);
      expect(fs.readFileSync(m.log, "utf8")).toBe("");
    } finally {
      fs.rmSync(m.tmp, { recursive: true, force: true });
    }
  });

  it("religa o aplicativo e o armazenamento quando o dump falha", () => {
    const m = montar();
    try {
      const r = m.rodar({ BACKUP_AGE_RECIPIENT: "age1abc", BACKUP_DESTINO: m.destino, FALHAR_DUMP: "1" });
      expect(r.status).not.toBe(0);
      expect(fs.readFileSync(m.log, "utf8")).toMatch(/compose start arquivos app/);
    } finally {
      fs.rmSync(m.tmp, { recursive: true, force: true });
    }
  });
});
