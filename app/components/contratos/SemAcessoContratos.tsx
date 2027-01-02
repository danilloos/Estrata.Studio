/** Recusa da tela de contratos para quem não vê preço em nenhuma concessão e não tem empresa ligada. */
export function SemAcessoContratos() {
  return (
    <div className="mx-auto max-w-[720px] p-4 lg:p-6">
      <p role="alert" className="rounded-card bg-status-block-bg px-4 py-3 text-app-body text-status-block-text">
        Seu papel nesta obra não dá acesso a contratos. Peça ao administrador do cliente para ligar você a uma empresa ou dar acesso à concessão.
      </p>
    </div>
  );
}
