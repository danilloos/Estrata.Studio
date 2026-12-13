import type { InstalacaoNaoConfigurada } from "@/lib/instalacao/config";
import { VARIAVEIS_OPERADOR } from "@/lib/instalacao/config";

/**
 * Aviso no lugar do texto legal quando a instalação não identifica o operador dos dados. Nunca mostra nome
 * inventado: sem configuração, não há Termos nem aceite. Lista só NOMES de variáveis (nenhum valor).
 */
export function OperadorNaoConfigurado({ estado }: { estado: InstalacaoNaoConfigurada }) {
  const pendentes = [...estado.faltando, ...estado.invalidos];
  const lista = pendentes.length > 0 ? pendentes : [...VARIAVEIS_OPERADOR];
  return (
    <div className="space-y-3 text-app-body text-forest-ink" data-operador-nao-configurado>
      <p>
        <strong>Operador não configurado nesta instalação.</strong> Os textos legais (Termos de Serviço e nota de
        privacidade do operador) só aparecem depois que o administrador da instalação identificar quem opera os dados.
      </p>
      <p>O administrador da instalação deve definir, no ambiente do servidor, as variáveis abaixo e reiniciar o aplicativo:</p>
      <ul className="list-disc pl-6 font-mono text-app-label">
        {lista.map((nome) => (
          <li key={nome}>{nome}</li>
        ))}
      </ul>
      <p>Enquanto isso, ninguém consegue registrar o aceite dos Termos. Detalhes em docs/configuracao.md, seção 5.</p>
    </div>
  );
}
