/**
 * Constantes das regras de usinagem (T-14).
 *
 * ⚠️ PROVISÓRIO — spec pede validação com engenharia:
 * "tolerância validável (constante configurável, **confirmar valor com
 * engenharia antes de fixar** — README marca como provisório)".
 *
 * Quando o valor real for confirmado, atualizar AQUI (única fonte) e os
 * testes permanecem verdes se o fixture for parametrizado pelo próprio
 * const. Ver `regras.test.ts`.
 */

/**
 * Tolerância do teor de ligante em pontos percentuais.
 * Lote é bloqueado quando |teor_aferido − teor_projeto| > este valor.
 *
 * Fonte atual: regra de projeto ("bloqueio quando
 * |teorAferido - teorProjeto| > 0.3 p.p."). **Provisório** até
 * confirmação pela engenharia de pavimentação do cliente.
 */
export const TOLERANCIA_TEOR_PP = 0.3;

/**
 * Zona de atenção (warning, não bloqueia): delta acima deste valor acende
 * `atencao` mas ainda dentro da tolerância. Default 80% do limite.
 */
export const ATENCAO_TEOR_FRACAO = 0.8; // 0,8 × 0,3 = 0,24 p.p.

/**
 * Norma técnica vinculada à tolerância de teor de ligante.
 */
export const NORMA_TOLERANCIA_TEOR = "Tolerância do teor de ligante";

/**
 * Norma técnica geral para cálculos de dosagem CBUQ (teor, massa CAP).
 */
export const NORMA_DOSAGEM_CBUQ = "Dosagem do CBUQ";

/**
 * Fração do disponível que dispara zona de atenção (warning, não bloqueia).
 * Default 80% — mesmo padrão de `ATENCAO_TEOR_FRACAO`.
 *
 * Sem norma técnica vinculada — reuso RAP é controle operacional de
 * inventário (não pode consumir mais do que existe fisicamente), não
 * regra normativa PAV. O popover do CalcPopover omitirá o badge de norma.
 */
export const ATENCAO_REUSO_FRACAO = 0.8;

/**
 * Zona de atenção da faixa de temperatura da mistura (T-105): fração da
 * LARGURA da faixa, a partir de cada borda, que acende `atencao` (warning,
 * não bloqueia). Default 80% — mesmo padrão de `ATENCAO_TEOR_FRACAO`, só que
 * aplicado às duas bordas de uma faixa absoluta em vez de um delta único.
 * Ex.: faixa 140–170°C (largura 30) → margem = 30 × (1−0,8) = 6°C — atenção
 * em 140–146°C e 164–170°C.
 */
export const ATENCAO_TEMPERATURA_FRACAO = 0.8;

/**
 * Norma técnica vinculada à faixa de temperatura de usinagem.
 * PROVISÓRIO — mesma ressalva de `TOLERANCIA_TEOR_PP`: confirmar com
 * engenharia de pavimentação antes de fixar como definitivo.
 */
export const NORMA_TEMPERATURA_MISTURA = "Faixa de temperatura da mistura";
