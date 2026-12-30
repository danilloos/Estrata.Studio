"use client";

import { useState } from "react";
import { ExcluirIcon, SalvarIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import {
  definirBloqueioUsuarioAction,
  definirLaboratorioUsuarioAction,
  gerarLinkSenhaUsuarioAction,
  reenviarConviteAction,
  removerMembershipAction,
  revogarConviteAction,
  salvarMembershipAction,
  salvarUsuarioAction,
} from "@/lib/admin/usuario/actions";
import type { AdminActionState, ConviteActionState } from "@/lib/admin/_shared";
import { ROLE_LABEL, USER_ROLES, type UserRole, type UsuarioRow } from "@/lib/admin/schema";
import { formatDate } from "@/lib/domain/format";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { AcessoBadge } from "../AcessoBadge";
import { AvisoConviteSemEmail } from "../AvisoConviteSemEmail";

interface ProjetoOpcao {
  id: string;
  nome: string;
}

interface LaboratorioOpcao {
  id: string;
  nome: string;
  ativo: boolean;
}

export function UsuarioFormPanel({
  usuario,
  projetos,
  laboratorios = [],
  ehVoceMesmo,
  podeAdministrar = false,
}: {
  usuario: UsuarioRow;
  projetos: ProjetoOpcao[];
  /** Laboratórios do cadastro, para ligar quem tem o papel Laboratório (0245). */
  laboratorios?: LaboratorioOpcao[];
  ehVoceMesmo: boolean;
  /** Mesma decisão da action (`podeAdministrar` de lib/auth); sem ela o botão de link de senha não aparece. */
  podeAdministrar?: boolean;
}) {
  const router = useRouter();
  const [nome, setNome] = useState(usuario.nome ?? "");
  const [isAdmin, setIsAdmin] = useState(usuario.is_tenant_admin);
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);
  const [bloqueioAberto, setBloqueioAberto] = useState(false);
  const [conviteState, setConviteState] = useState<ConviteActionState | null>(null);
  const [reenviando, setReenviando] = useState(false);
  const [revogarAberto, setRevogarAberto] = useState(false);
  const [linkSenhaAberto, setLinkSenhaAberto] = useState(false);
  // O link é credencial: vive só neste estado (some ao fechar a tela); nunca em storage, endereço ou log.
  const [linkSenha, setLinkSenha] = useState<string | null>(null);
  // Link de senha: conta ativa (já tem senha) de OUTRA pessoa; convite pendente usa "Reenviar convite".
  const podeGerarLinkSenha = podeAdministrar && !ehVoceMesmo && !usuario.convite_pendente;

  // O seletor de projeto começa VAZIO (exige escolha): antes começava no primeiro projeto do cliente, que podia ser um onde a
  // pessoa já está e que nem aparecia na lista, e "Adicionar" agia sobre ele sem a tela mostrar.
  const [novoProjeto, setNovoProjeto] = useState("");
  const [novoRole, setNovoRole] = useState<UserRole>("operador");
  const [salvandoMembership, setSalvandoMembership] = useState(false);
  // Papel em edição de cada vínculo existente (só entra aqui quando a pessoa mexe no seletor da linha).
  const [papelEmEdicao, setPapelEmEdicao] = useState<Record<string, UserRole>>({});
  const [salvandoPapel, setSalvandoPapel] = useState<string | null>(null);
  // Laboratório em edição de cada vínculo com o papel Laboratório ("" = desligar).
  const [labEmEdicao, setLabEmEdicao] = useState<Record<string, string>>({});
  const [salvandoLab, setSalvandoLab] = useState<string | null>(null);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await salvarUsuarioAction(usuario.id, {
          nome,
          is_tenant_admin: isAdmin,
        });
        setState(result);
        if (result.ok) router.refresh();
      } finally {
        setPending(false);
      }
    })();
  }

  // Bloquear exige o motivo (DECISÃO-222); liberar aceita vazio. Recusa do servidor volta como frase dentro do diálogo.
  async function onConfirmarBloqueio(motivo: string) {
    const result = await definirBloqueioUsuarioAction(usuario.id, !usuario.bloqueado, motivo);
    if (!result.ok) return result.error ?? "Não foi possível alterar o acesso.";
    setState(result);
    router.refresh();
    return null;
  }

  function onReenviarConvite() {
    setReenviando(true);
    void (async () => {
      try {
        const result = await reenviarConviteAction(usuario.id);
        setConviteState(result);
        if (result.ok) router.refresh();
      } finally {
        setReenviando(false);
      }
    })();
  }

  async function onRevogarConvite(motivo: string) {
    const result = await revogarConviteAction(usuario.id, motivo);
    if (result.ok) router.push("/admin/usuarios");
    else setConviteState(result);
  }

  async function onGerarLinkSenha(justificativa: string) {
    setLinkSenha(null);
    const result = await gerarLinkSenhaUsuarioAction(usuario.id, justificativa);
    if (!result.ok || !result.link) return result.error ?? "Não foi possível gerar o link.";
    setLinkSenha(result.link);
    return null;
  }

  function onAdicionarMembership() {
    // Só age sobre o projeto que a lista mostra (`projetoEscolhido` vale só se ainda é um projeto disponível).
    if (!projetoEscolhido) return;
    setSalvandoMembership(true);
    void (async () => {
      try {
        const result = await salvarMembershipAction(usuario.id, {
          projeto_id: projetoEscolhido,
          role: novoRole,
        });
        setState(result);
        if (result.ok) {
          setNovoProjeto("");
          router.refresh();
        }
      } finally {
        setSalvandoMembership(false);
      }
    })();
  }

  function onSalvarPapel(projetoId: string) {
    const role = papelEmEdicao[projetoId];
    if (!role) return;
    setSalvandoPapel(projetoId);
    void (async () => {
      try {
        const result = await salvarMembershipAction(usuario.id, { projeto_id: projetoId, role });
        setState(result);
        if (result.ok) {
          setPapelEmEdicao((atual) => {
            const { [projetoId]: _descartado, ...resto } = atual;
            return resto;
          });
          router.refresh();
        }
      } finally {
        setSalvandoPapel(null);
      }
    })();
  }

  function onSalvarLaboratorio(projetoId: string) {
    setSalvandoLab(projetoId);
    void (async () => {
      try {
        const result = await definirLaboratorioUsuarioAction(usuario.id, { projeto_id: projetoId, laboratorio_id: labEmEdicao[projetoId] || null });
        setState(result);
        if (result.ok) {
          setLabEmEdicao((atual) => {
            const { [projetoId]: _descartado, ...resto } = atual;
            return resto;
          });
          router.refresh();
        }
      } finally {
        setSalvandoLab(null);
      }
    })();
  }

  function onRemoverMembership(projetoId: string) {
    void (async () => {
      const result = await removerMembershipAction(usuario.id, projetoId);
      setState(result);
      if (result.ok) router.refresh();
    })();
  }

  const projetosDisponiveis = projetos.filter(
    (p) => !usuario.memberships.some((m) => m.projeto_id === p.id)
  );
  const projetoEscolhido = projetosDisponiveis.some((p) => p.id === novoProjeto) ? novoProjeto : "";

  return (
    <div className="grid gap-5 md:grid-cols-2 items-start">
      <form onSubmit={onSubmit} className="rounded-card bg-paper p-5 elev-lattice space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="min-w-0 wrap-anywhere font-display text-app-card text-forest-ink">
            {usuario.email ?? usuario.id}
          </span>
        </div>

        <label className="block">
          <span className="text-app-label font-medium text-lichen">Nome</span>
          <input
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
          />
        </label>

        <label className="flex items-center gap-2.5">
          <input
            type="checkbox"
            checked={isAdmin}
            onChange={(e) => setIsAdmin(e.target.checked)}
            disabled={ehVoceMesmo && usuario.is_tenant_admin}
          />
          <span className="text-app-body text-forest-ink">
            Administrador deste cliente
          </span>
        </label>
        {ehVoceMesmo && usuario.is_tenant_admin && (
          <p className="text-app-label text-mist -mt-2">
            Você não pode remover o próprio acesso de admin aqui.
          </p>
        )}

        {state && !state.ok && (
          <p className="text-app-label text-status-block-text">{state.error}</p>
        )}

        <div className="flex items-center gap-3">
          <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
            <SalvarIcon width={20} height={20} />
            {pending ? "Salvando…" : "Salvar"}
          </button>
          {state?.ok && (
            <span className="text-app-label text-status-ok-text">Salvo.</span>
          )}
        </div>

        <div className="pt-3 border-t border-data">
          <div className="flex flex-wrap items-center gap-2.5 mb-2">
            <p className="text-app-label font-medium text-lichen">Acesso</p>
            <AcessoBadge usuario={usuario} />
            {usuario.convite_pendente && usuario.convite_enviado_em && (
              <span className="text-app-label text-mist">
                convite enviado em {formatDate(usuario.convite_enviado_em)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setBloqueioAberto(true)}
            disabled={ehVoceMesmo}
            className={`btn btn-sm ${
              usuario.bloqueado ? "btn-fill" : "btn-outline"
            }`}
          >
            {usuario.bloqueado ? "Liberar acesso" : "Bloquear acesso"}
          </button>
          {ehVoceMesmo && (
            <p className="mt-1.5 text-app-label text-mist">
              Você não pode bloquear a si mesmo.
            </p>
          )}

          {usuario.convite_pendente && (
            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onReenviarConvite}
                disabled={reenviando}
                className="btn btn-outline btn-sm"
              >
                {reenviando ? "Reenviando…" : "Reenviar convite"}
              </button>
              <button
                type="button"
                onClick={() => setRevogarAberto(true)}
                className="btn btn-outline btn-sm text-status-block-text"
              >
                Revogar convite
              </button>
            </div>
          )}
          {podeGerarLinkSenha && (
            <div className="mt-3">
              <button
                type="button"
                onClick={() => setLinkSenhaAberto(true)}
                className="btn btn-outline btn-sm"
              >
                Gerar link de nova senha
              </button>
            </div>
          )}
          {linkSenha && (
            <div className="mt-1.5">
              <AvisoConviteSemEmail
                link={linkSenha}
                rotulo="Link de nova senha"
                texto="Link gerado. Envie só para essa pessoa. Ele vale por 1 hora e só pode ser usado uma vez. Esta tela mostra o link uma única vez: ao sair daqui, ele some."
              />
            </div>
          )}
          {conviteState?.ok && conviteState.emailEnviado === false && conviteState.conviteLink && (
            <div className="mt-1.5">
              <AvisoConviteSemEmail link={conviteState.conviteLink} />
            </div>
          )}
          {conviteState?.ok && conviteState.emailEnviado !== false && (
            <p role="status" className="mt-1.5 text-app-label text-status-ok-text">
              Convite reenviado.
            </p>
          )}
          {conviteState && !conviteState.ok && (
            <p role="alert" className="mt-1.5 text-app-label text-status-block-text">
              {conviteState.error}
            </p>
          )}
        </div>
      </form>

      <ConfirmDialog
        open={bloqueioAberto}
        onOpenChange={setBloqueioAberto}
        titulo={usuario.bloqueado ? "Liberar o acesso?" : "Bloquear o acesso?"}
        descricao={
          usuario.bloqueado
            ? `${usuario.nome ?? usuario.email ?? "Esta pessoa"} volta a poder entrar no sistema.`
            : `${usuario.nome ?? usuario.email ?? "Esta pessoa"} deixa de poder entrar no sistema. As sessões abertas são encerradas. Você pode liberar o acesso depois.`
        }
        justificativaLabel={
          usuario.bloqueado
            ? "Motivo (opcional, fica registrado na auditoria)"
            : "Motivo do bloqueio (obrigatório, fica registrado na auditoria)"
        }
        justificativaMax={500}
        justificativaOpcional={usuario.bloqueado}
        confirmarLabel={usuario.bloqueado ? "Liberar acesso" : "Bloquear acesso"}
        onConfirmar={onConfirmarBloqueio}
      />

      <ConfirmDialog
        open={linkSenhaAberto}
        onOpenChange={setLinkSenhaAberto}
        titulo="Gerar link de nova senha?"
        descricao={`Gerar um link para ${usuario.nome ?? usuario.email ?? "esta pessoa"} criar uma nova senha? O link vale 1 hora e funciona uma vez. Envie o link só para essa pessoa.`}
        justificativaLabel="Motivo (fica registrado na auditoria)"
        justificativaMax={500}
        confirmarLabel="Gerar link"
        cancelarLabel="Cancelar"
        onConfirmar={onGerarLinkSenha}
      />

      <ConfirmDialog
        open={revogarAberto}
        onOpenChange={setRevogarAberto}
        titulo="Revogar convite?"
        descricao="A conta pendente é apagada e o link enviado deixa de funcionar. Para dar acesso de novo, será preciso convidar outra vez."
        justificativaLabel="Motivo da revogação"
        justificativaMax={500}
        confirmarLabel="Revogar convite"
        onConfirmar={onRevogarConvite}
      />

      <div className="rounded-card bg-paper p-5 elev-lattice">
        <div className="flex items-center gap-2.5 mb-4">
          <span className="font-display text-app-card text-forest-ink">
            Acesso por projeto
          </span>
        </div>

        <div className="flex flex-col gap-2 mb-4">
          {usuario.memberships.length === 0 && (
            <p className="text-app-body text-lichen">Sem projetos vinculados.</p>
          )}
          {usuario.memberships.map((m) => {
            const papel = papelEmEdicao[m.projeto_id] ?? m.role;
            const labAtual = m.laboratorio_id ?? "";
            const lab = labEmEdicao[m.projeto_id] ?? labAtual;
            return (
              <div
                key={m.projeto_id}
                data-vinculo
                className="flex flex-wrap items-center gap-3 rounded-sm data-border px-3 py-2"
              >
                <span className="min-w-0 flex-1 text-app-body text-forest-ink">
                  {m.projeto_nome}
                </span>
                {/* Mudar o papel de um vínculo que já existe: controle próprio, na linha do vínculo. */}
                <select
                  aria-label={`Papel em ${m.projeto_nome}`}
                  value={papel}
                  onChange={(e) => {
                    const novo = e.target.value as UserRole;
                    setPapelEmEdicao((atual) => {
                      const { [m.projeto_id]: _descartado, ...resto } = atual;
                      return novo === m.role ? resto : { ...resto, [m.projeto_id]: novo };
                    });
                  }}
                  className="min-h-11 rounded-input border border-data px-2.5 py-1.5 text-app-cell sm:min-h-0"
                >
                  {USER_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
                {papelEmEdicao[m.projeto_id] && (
                  <button
                    type="button"
                    aria-label={`Salvar papel em ${m.projeto_nome}`}
                    onClick={() => onSalvarPapel(m.projeto_id)}
                    disabled={salvandoPapel === m.projeto_id}
                    className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <SalvarIcon width={20} height={20} />
                    {salvandoPapel === m.projeto_id ? "…" : "Salvar papel"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onRemoverMembership(m.projeto_id)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap text-app-label text-status-block-text"
                >
                  <ExcluirIcon width={16} height={16} />
                  Remover
                </button>
                {m.role === "laboratorio" && (
                  <div className="flex w-full flex-wrap items-end gap-2">
                    <label className="min-w-0 flex-1 basis-56">
                      <span className="text-app-label text-lichen">Laboratório</span>
                      <select
                        aria-label={`Laboratório em ${m.projeto_nome}`}
                        value={lab}
                        onChange={(e) => {
                          const novo = e.target.value;
                          setLabEmEdicao((atual) => {
                            const { [m.projeto_id]: _descartado, ...resto } = atual;
                            return novo === labAtual ? resto : { ...resto, [m.projeto_id]: novo };
                          });
                        }}
                        className="mt-1 min-h-11 w-full rounded-input border border-data px-2.5 py-1.5 text-app-cell sm:min-h-0"
                      >
                        <option value="">Sem laboratório</option>
                        {laboratorios
                          .filter((l) => l.ativo || l.id === labAtual)
                          .map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.ativo ? l.nome : `${l.nome} (inativo)`}
                            </option>
                          ))}
                      </select>
                    </label>
                    {labEmEdicao[m.projeto_id] !== undefined && (
                      <button
                        type="button"
                        aria-label={`Salvar laboratório em ${m.projeto_nome}`}
                        onClick={() => onSalvarLaboratorio(m.projeto_id)}
                        disabled={salvandoLab === m.projeto_id}
                        className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap"
                      >
                        <SalvarIcon width={20} height={20} />
                        {salvandoLab === m.projeto_id ? "Salvando" : "Salvar laboratório"}
                      </button>
                    )}
                    {!labAtual && (
                      <p className="w-full text-app-label text-lichen">Sem laboratório, a pessoa não vê nenhum envio de testemunhos.</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {projetosDisponiveis.length > 0 && (
          <div className="flex items-end gap-2 pt-3 border-t border-data">
            <label className="flex-1">
              <span className="text-app-label text-lichen">Projeto</span>
              <select
                value={projetoEscolhido}
                onChange={(e) => setNovoProjeto(e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 rounded-input border border-data text-app-cell"
              >
                <option value="">Escolha um projeto…</option>
                {projetosDisponiveis.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="text-app-label text-lichen">Papel</span>
              <select
                value={novoRole}
                onChange={(e) => setNovoRole(e.target.value as UserRole)}
                className="mt-1 px-2.5 py-1.5 rounded-input border border-data text-app-cell"
              >
                {USER_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={onAdicionarMembership}
              disabled={salvandoMembership || !projetoEscolhido}
              className="btn btn-outline btn-sm"
            >
              {salvandoMembership ? "…" : "Adicionar"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
