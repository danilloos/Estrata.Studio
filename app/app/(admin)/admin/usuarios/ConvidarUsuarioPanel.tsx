"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { convidarUsuarioAction } from "@/lib/admin/usuario/actions";
import type { ConviteActionState } from "@/lib/admin/_shared";
import { ROLE_LABEL, USER_ROLES, type UserRole } from "@/lib/admin/schema";
import { AvisoConviteSemEmail } from "./AvisoConviteSemEmail";
import { AvisoRascunho } from "@/components/rascunho/RascunhoUi";
import { CAMPOS_USUARIO, sanearUsuario } from "@/lib/rascunho/formularios";
import { useRascunho } from "@/lib/rascunho/useRascunho";
import { EnviarLinkIcon } from "@/components/icons/acao";

interface ProjetoOpcao {
  id: string;
  nome: string;
}

/** T-79 — convite de novo usuário (cria conta + membership inicial). */
export function ConvidarUsuarioPanel({ projetos }: { projetos: ProjetoOpcao[] }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [email, setEmail] = useState("");
  const [nome, setNome] = useState("");
  const [projetoId, setProjetoId] = useState(projetos[0]?.id ?? "");
  const [role, setRole] = useState<UserRole>("operador");
  const [state, setState] = useState<ConviteActionState | null>(null);
  const [pending, setPending] = useState(false);

  // Rascunho automático (só no aparelho): nome, e-mail, projeto e papel. Convite enviado apaga.
  const rascunho = useRascunho({
    form: "usuario", alvo: null, ativo: aberto, valores: { nome, email, projeto_id: projetoId, role }, campos: CAMPOS_USUARIO,
  });
  function continuarRascunho() {
    const g = rascunho.continuar();
    if (!g) return;
    const v = sanearUsuario(g, { projetos: projetos.map((p) => p.id) });
    if (typeof v.nome === "string") setNome(v.nome);
    if (typeof v.email === "string") setEmail(v.email);
    if (typeof v.projeto_id === "string") setProjetoId(v.projeto_id);
    if (typeof v.role === "string") setRole(v.role as UserRole);
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await convidarUsuarioAction({
          email,
          nome,
          projeto_id: projetoId,
          role,
        });
        setState(result);
        if (result.ok) {
          rascunho.apagar();
          setEmail("");
          setNome("");
          // Falha de envio: mantém o painel aberto para o admin ver o aviso e copiar o link.
          if (result.emailEnviado !== false) setAberto(false);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <FormPanel
      title="Novo usuário"
      ctaLabel="+ Convidar usuário"
      open={aberto}
      onOpenChange={setAberto}
    >
    <form
      onSubmit={onSubmit}
      className="space-y-4"
    >
      {rascunho.aviso && <AvisoRascunho salvoEm={rascunho.aviso.salvoEm} aoContinuar={continuarRascunho} aoDescartar={rascunho.descartarAviso} />}
      <label className="block">
        <span className="text-app-label font-medium text-lichen">Nome</span>
        <input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          required
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        />
      </label>

      <label className="block">
        <span className="text-app-label font-medium text-lichen">E-mail</span>
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        />
      </label>

      <div className="flex items-end gap-2">
        <label className="flex-1">
          <span className="text-app-label text-lichen">Projeto</span>
          <select
            value={projetoId}
            onChange={(e) => setProjetoId(e.target.value)}
            className="mt-1 w-full px-2.5 py-1.5 rounded-input border border-data text-app-cell"
          >
            {projetos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="text-app-label text-lichen">Papel</span>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="mt-1 px-2.5 py-1.5 rounded-input border border-data text-app-cell"
          >
            {USER_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {state && !state.ok && (
        <p className="text-app-label text-status-block-text">{state.error}</p>
      )}
      {state?.ok && state.emailEnviado === false && state.conviteLink && (
        <AvisoConviteSemEmail link={state.conviteLink} />
      )}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending || !projetoId}
          className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap"
        >
          <EnviarLinkIcon width={20} height={20} />
          {pending ? "Enviando…" : "Enviar convite"}
        </button>
        <button
          type="button"
          onClick={() => {
            setAberto(false);
            setState(null);
          }}
          className="btn btn-outline btn-sm"
        >
          Cancelar
        </button>
      </div>
    </form>
    </FormPanel>
  );
}
