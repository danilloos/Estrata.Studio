/**
 * Sessão do aplicativo: quem entrou, os dados do turno e a concessão escolhida. Tudo num valor só, cifrado no cofre do
 * aparelho. A senha nunca é guardada.
 */
import { z } from "zod";
import { PacoteSchema, type ObraPacote, type Pacote } from "@/lib/campo/acesso";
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
  /** Última vez que o servidor respondeu a esta pessoa, na hora do aparelho. */
  contatoEm: z.string().nullable().default(null),
  concessaoId: z.string().nullable(),
});
export type Estado = z.infer<typeof EstadoSchema>;
export type Resultado = { estado: Estado; aviso: Falha | null };

const VAZIO: Estado = { email: "", token: null, pacote: null, baixadoEm: null, contatoEm: null, concessaoId: null };

export function telaDe(e: Estado): "entrar" | "preparar" | "inicio" {
  if (!e.token) return "entrar";
  // Quem só grava ficha de ensaio não tem concessão a escolher.
  const soFichas = !e.pacote?.concessoes.some((c) => c.podeGravar) && obrasDoTurno(e).length > 0;
  return e.pacote && (e.concessaoId || soFichas) ? "inicio" : "preparar";
}

/** Obras em que a pessoa faz ficha de ensaio: as da concessão do turno e as que não têm concessão. */
export const obrasDoTurno = ({ pacote, concessaoId }: Estado): ObraPacote[] =>
  (pacote?.obras ?? []).filter((o) => o.ensaios.length > 0 && (!concessaoId || !o.concessaoId || o.concessaoId === concessaoId));

/** Hora certa, mesmo com o relógio do celular errado: a diferença foi medida quando o último pacote chegou. */
export function horaDoServidor({ pacote, baixadoEm }: Estado, agora = new Date()): Date {
  if (!pacote || !baixadoEm) return agora;
  return new Date(agora.getTime() + Date.parse(pacote.serverNow) - Date.parse(baixadoEm));
}

const HORA_MS = 3_600_000;
const VENCEU: Falha = {
  ok: false,
  codigo: "unauthorized",
  erro: "Este celular ficou mais de 12 horas sem falar com o sistema. Entre com a senha para fazer registros novos e enviar os que faltam.",
};

/**
 * Relógio atrasado além do limite também vence. Quem acerta o relógio aos poucos ganha tempo no aparelho, mas não acesso:
 * é o servidor que aceita ou recusa cada envio.
 */
export function semContato({ contatoEm, baixadoEm }: Estado, horas: number, agora = new Date()): boolean {
  const ultimo = contatoEm ?? baixadoEm;
  return ultimo !== null && Math.abs(agora.getTime() - Date.parse(ultimo)) > horas * HORA_MS;
}

/** Turno inteiro sem sinal é o limite (DECISÃO-367): depois dele, só a senha libera registro novo e envio. */
export const venceu = (estado: Estado, agora?: Date) => semContato(estado, 12, agora);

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
    if (venceu(estado, agora())) {
      await guardar({ ...estado, token: null });
      return { estado, aviso: VENCEU };
    }
    const r = await api.pacote(estado.token);
    if (r.ok) {
      const concessaoId = concessaoValida(r.pacote, estado.concessaoId);
      const agoraIso = agora().toISOString();
      return { estado: await guardar({ ...estado, pacote: r.pacote, baixadoEm: agoraIso, contatoEm: agoraIso, concessaoId }), aviso: null };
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
      await guardar({ ...(email === estado.email ? estado : VAZIO), email, token: r.token, contatoEm: agora().toISOString() });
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
