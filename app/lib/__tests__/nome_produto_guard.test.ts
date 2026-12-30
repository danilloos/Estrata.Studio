import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { ENDOSSO_FABRICANTE, NOME_PRODUTO } from "@/lib/brand";
import manifest from "@/app/manifest";

/**
 * Troca de nome: o nome que o cliente lê é "PaviTrack.Studio".
 * Este guarda varre o código-fonte de `app/` e falha quando uma linha que NÃO é
 * comentário ainda escreve um nome antigo, PaviCycle, Estrata ou Stratto (título, `metadata`, `aria-label`, `alt`,
 * texto de JSX, modelo de e-mail, nome do remetente, propriedade de planilha...).
 * Comentário de código fica fora do escopo (limpeza por módulo, decidida à parte).
 * Identificador interno NÃO muda (cookie, chave de armazenamento, cache, banco,
 * nome de arquivo/componente): cada um está na lista abaixo, com o motivo.
 */
const RAIZ = join(__dirname, "..", "..");
const PASTAS = ["app", "components", "lib", "public"];
const EXT = /\.(tsx?|js|html|webmanifest)$/;

/** Identificadores internos que continuam com um nome antigo, um motivo por linha. */
const IDENTIFICADORES_INTERNOS: Array<[RegExp, string]> = [
  [/pavicycle_(obra_id|cliente_assumido|assuncao_id|last_seen|painel_|aviso_gps_v1)/g, "cookies e chaves de armazenamento do navegador (mudar desconecta todo mundo)"],
  [/pavicycle[:.](open-command-palette|queue-changed|sidebar-open-groups|copia\.guardadas|clock\.offset)/g, "eventos do navegador e chaves de armazenamento local"],
  [/pavicycle-(offline|static-|nav-|heatmap-source|heatmap-layer|sp-credencial)/g, "IndexedDB, caches do service worker, ids de camada do mapa e chave de derivação do SharePoint"],
  [/startsWith\("pavicycle-"\)/g, "limpeza dos bancos IndexedDB antigos, pelo prefixo do nome interno"],
  [/RodapePavicycle/g, "nome de arquivo e de componente (identificador, não texto)"],
  [/pavicycle-studio-lockup\.png/g, "nome do arquivo de imagem (fatia do logotipo)"],
  [/estrata[._:](atividade|rascunho|login_indisponivel|painel_|sessao-expirada|criar-instalacao)/g, "chaves do navegador, cookie, evento e trava do banco (mudar perde rascunho e sessão)"],
  [/RodapeEstrata|data-rodape-estrata/g, "nome de componente e de atributo (identificador, não texto)"],
  [/estrata\.studio/gi, "o outro produto, de viabilidade de jazida, que mantém o nome"],
  [/ESTRATA|StatusEstrata|estrata_v10[38]|Estrata v10[38]/g, "planilha de origem dos critérios de jazida (procedência do dado)"],
];

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (nome === "node_modules" || nome === "__tests__" || nome === ".next") return [];
    return statSync(caminho).isDirectory() ? arquivos(caminho) : [caminho];
  });
}

function ehComentario(linha: string): boolean {
  const t = linha.trim();
  return t.startsWith("//") || t.startsWith("*") || t.startsWith("/*") || t.startsWith("{/*") || t.startsWith("<!--");
}

function restos(): string[] {
  const achados: string[] = [];
  const todos = PASTAS.flatMap((p) => arquivos(join(RAIZ, p)))
    .filter((f) => EXT.test(f) && !/\.test\.tsx?$/.test(f));
  for (const f of todos) {
    const rel = relative(RAIZ, f).split("\\").join("/");
    let emBloco = false; // dentro de um comentário `/* ... */` de várias linhas
    readFileSync(f, "utf-8").split(/\r?\n/).forEach((linha, i) => {
      if (emBloco) {
        if (linha.includes("*/")) emBloco = false;
        return;
      }
      if (ehComentario(linha)) {
        if (linha.includes("/*") && !linha.includes("*/")) emBloco = true;
        return;
      }
      let resto = linha.replace(/\s\/\/\s.*$/, "");
      for (const [padrao] of IDENTIFICADORES_INTERNOS) resto = resto.replace(padrao, "");
      if (/pavicycle|estrata|stratto/i.test(resto)) achados.push(`${rel}:${i + 1}: ${linha.trim().slice(0, 100)}`);
    });
  }
  return achados;
}

describe("nome do produto (fonte única e guarda)", () => {
  it("a fonte única do nome é PaviTrack.Studio", () => {
    expect(NOME_PRODUTO).toBe("PaviTrack.Studio");
    expect(ENDOSSO_FABRICANTE).toBe("PaviTrack.Studio by vdc.studio");
  });

  it("nenhum texto visível ao cliente escreve o nome antigo", () => {
    expect(restos()).toEqual([]);
  });

  it("o manifesto do PWA (rota gerada de lib/brand.ts) usa o nome novo", () => {
    const m = manifest();
    expect((m.name ?? "").startsWith(NOME_PRODUTO)).toBe(true);
    expect(m.short_name).toBe(NOME_PRODUTO);
    expect(m.description).toContain(ENDOSSO_FABRICANTE);
  });

  it("a lista de identificadores internos não ficou vazia por engano", () => {
    expect(IDENTIFICADORES_INTERNOS.length).toBeGreaterThan(0);
  });
});
