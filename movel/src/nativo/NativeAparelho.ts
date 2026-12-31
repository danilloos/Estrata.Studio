/** O que só o Android sabe dizer (`AparelhoModule.kt`): um id novo, a posição do satélite e o bloqueio de tela. */
import { TurboModuleRegistry, type TurboModule } from "react-native";

export interface Spec extends TurboModule {
  /** UUID sorteado pelo aparelho: vira a chave do registro no servidor. O Hermes não tem `crypto`. */
  novoId(): string;
  /** `null` quando o satélite não respondeu a tempo. Falha sem permissão ou com a localização desligada. */
  posicao(): Promise<{ latitude: number; longitude: number; precisaoM: number } | null>;
  /** O celular tem PIN, senha, desenho, digital ou rosto. */
  temBloqueio(): boolean;
  /** Abre o bloqueio do próprio celular. `false`: a pessoa desistiu ou errou. */
  desbloquear(): Promise<boolean>;
  /** Abre os ajustes do Android para a pessoa criar um bloqueio de tela. */
  configurarBloqueio(): Promise<void>;
}

export default TurboModuleRegistry.getEnforcing<Spec>("Aparelho");
