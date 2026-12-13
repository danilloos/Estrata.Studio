import { describe, it, expect } from "vitest";

import { extrairMencoes } from "@/lib/tarefa/comentario/queries";
import {
  filtrarMembros,
  normalizarBusca,
  substringDaMencao,
  renderizarConteudoComMencoes,
} from "@/components/tarefa/MentionTextarea";
import type { MembroObraOption } from "@/lib/tarefa/schema";

/**
 * Rework 0043 — parsing de @menção (server) + helpers do MentionTextarea
 * (client). Puros, sem IO.
 */

const MEMBROS: MembroObraOption[] = [
  { user_id: "u-1", nome: "Ana Martins", email: "ana@x.com", role: "admin" },
  { user_id: "u-2", nome: "João da Silva", email: "joao@x.com", role: "gestor" },
  { user_id: "u-3", nome: "Ana Souza", email: "souza@x.com", role: "operador" },
];

describe("extrairMencoes (server)", () => {
  it("casamento exato com nome completo", () => {
    const r = extrairMencoes({
      conteudo: "Podem ver @João da Silva?",
      membros: MEMBROS,
      autorId: "u-1",
    });
    expect(r.map((m) => m.user_id)).toEqual(["u-2"]);
  });

  it("acentos e caixa não importam", () => {
    const r = extrairMencoes({
      conteudo: "sem acento @joao da silva ok",
      membros: MEMBROS,
      autorId: "u-1",
    });
    expect(r.map((m) => m.user_id)).toEqual(["u-2"]);
  });

  it("nomes homônimos: ambos casam (prefiro ambos a notificar ninguém)", () => {
    const r = extrairMencoes({
      conteudo: "hey @Ana Martins e @Ana Souza",
      membros: MEMBROS,
      autorId: "u-2",
    });
    expect(r.map((m) => m.user_id)).toEqual(["u-1", "u-3"]);
  });

  it("autor nunca se auto-notifica", () => {
    const r = extrairMencoes({
      conteudo: "nota pra mim @Ana Martins",
      membros: MEMBROS,
      autorId: "u-1",
    });
    expect(r).toEqual([]);
  });

  it("menção parcial do nome não casa (evita falso positivo)", () => {
    const r = extrairMencoes({
      conteudo: "só o primeiro nome @Ana",
      membros: MEMBROS,
      autorId: "u-2",
    });
    expect(r).toEqual([]);
  });

  it("sem menção → vazio", () => {
    expect(
      extrairMencoes({ conteudo: "comentário comum", membros: MEMBROS, autorId: "u-1" })
    ).toEqual([]);
  });
});

describe("MentionTextarea helpers (client)", () => {
  it("normalizarBusca tira acento/caixa/espaço", () => {
    expect(normalizarBusca("  João Da  Silva ")).toBe("joao da silva");
  });

  it("filtrarMembros por nome e e-mail", () => {
    const porNome = filtrarMembros("ana", MEMBROS);
    expect(porNome.map((m) => m.user_id)).toEqual(["u-1", "u-3"]);
    const porEmail = filtrarMembros("joao@x", MEMBROS);
    expect(porEmail.map((m) => m.user_id)).toEqual(["u-2"]);
  });

  it("substringDaMencao captura texto após @ no cursor", () => {
    expect(substringDaMencao("olá @joã", 8)).toEqual({ query: "joã", start: 4 });
    expect(substringDaMencao("sem menção", 10)).toBeNull();
    // @ seguido de espaço quebra a menção (query vazia após espaço)
    expect(substringDaMencao("olá @ joão", 9)).toBeNull();
  });

  it("renderizarConteudoComMencoes destaca o nome citado", () => {
    const partes = renderizarConteudoComMencoes(
      "olá @João da Silva pode ver?",
      MEMBROS
    );
    const mencao = partes.find((p) => p.mencao);
    expect(mencao?.texto).toContain("@João da Silva");
    expect(partes.some((p) => !p.mencao && p.texto.includes("olá"))).toBe(true);
  });
});
