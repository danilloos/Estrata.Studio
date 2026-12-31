/**
 * Sessão do aplicativo: quem entrou, os dados do turno e a concessão escolhida. Tudo num valor só, cifrado no cofre do
 * aparelho. A senha nunca é guardada.
 */
import { z } from "zod";
import { PacoteSchema, type Pacote } from "@/lib/campo/acesso";
import type { Api, Falha } from "./api";

export interface Cofre {
  ler(): Promise<string | null>;
  gravar(valor: string): Promise<void>;
  apagar(): Promise<void>;
}

const EstadoSchema = z.object({
  email: z.string(),
  token: z.string().nullable(),
  pacote: PacoteSchema.nullable(),
  /** Hora do aparelho em que o pacote chegou. */
  baixadoEm: z.string().nullable(),
  concessaoId: z.string().nullable(),
});
export type Estado = z.infer<typeof EstadoSchema>;
export type Resultado = { estado: Estado; aviso: Falha | null };

const VAZIO: Estado = { email: "", token: null, pacote: null, baixadoEm: null, concessaoId: null };

export function telaDe(e: Estado): "entrar" | "preparar" | "inicio" {
  if (!e.token) return "entrar";
  return e.pacote && e.concessaoId ? "inicio" : "preparar";
}

/** Hora certa, mesmo com o relógio do celular errado: a diferença foi medida quando o último pacote chegou. */
export function horaDoServidor({ pacote, baixadoEm }: Estado, agora = new Date()): Date {
  if (!pacote || !baixadoEm) return agora;
  return new Date(agora.getTime() + Date.parse(pacote.serverNow) - Date.parse(baixadoEm));
}

/** Mantém a escolha se ainda vale; senão, a única concessão em que a pessoa grava; senão, ela escolhe. */
function concessaoValida(pacote: Pacote, atual: string | null): string | null {
  const gravaveis = pacote.concessoes.filter((c) => c.podeGravar);
  if (gravaveis.some((c) => c.id === atual)) return atual;
  return gravaveis.length === 1 ? gravaveis[0]!.id : null;
}

export function criarSessao(cofre: Cofre, api: Api, agora: () => Date = () => new Date()) {
  let estado = VAZIO;

  async function guardar(novo: Estado): Promise<Estado> {
    estado = novo;
    await cofre.gravar(JSON.stringify(novo));
    return novo;
  }

  async function atualizar(): Promise<Resultado> {
    if (!estado.token) return { estado, aviso: null };
    const r = await api.pacote(estado.token);
    if (r.ok) {
      const concessaoId = concessaoValida(r.pacote, estado.concessaoId);
      return { estado: await guardar({ ...estado, pacote: r.pacote, baixadoEm: agora().toISOString(), concessaoId }), aviso: null };
    }
    // Sessão terminada: pede a senha de novo e mantém os dados desta pessoa.
    if (r.codigo === "unauthorized") await guardar({ ...estado, token: null });
    return { estado, aviso: r };
  }

  return {
    async abrir(): Promise<Estado> {
      try {
        const lido = EstadoSchema.safeParse(JSON.parse((await cofre.ler()) ?? "null"));
        estado = lido.success ? lido.data : VAZIO;
      } catch {
        estado = VAZIO;
      }
      return estado;
    },
    async entrar(emailDigitado: string, senha: string): Promise<Resultado> {
      const email = emailDigitado.trim().toLowerCase();
      const r = await api.entrar(email, senha);
      if (!r.ok) return { estado, aviso: r };
      await guardar({ ...(email === estado.email ? estado : VAZIO), email, token: r.token });
      return atualizar();
    },
    atualizar,
    async escolher(concessaoId: string | null): Promise<Estado> {
      const pode = concessaoId === null || estado.pacote?.concessoes.some((c) => c.id === concessaoId && c.podeGravar);
      return pode ? guardar({ ...estado, concessaoId }) : estado;
    },
    async sair(): Promise<Estado> {
      const { token } = estado;
      estado = VAZIO;
      await cofre.apagar();
      if (token) void api.sair(token);
      return estado;
    },
  };
}
export type Sessao = ReturnType<typeof criarSessao>;
