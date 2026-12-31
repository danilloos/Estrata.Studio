/** O que só o Android sabe dizer (`AparelhoModule.kt`): um id novo e a posição do satélite. */
import { TurboModuleRegistry, type TurboModule } from "react-native";

export interface Spec extends TurboModule {
  /** UUID sorteado pelo aparelho: vira a chave do registro no servidor. O Hermes não tem `crypto`. */
  novoId(): string;
  /** `null` quando o satélite não respondeu a tempo. Falha sem permissão ou com a localização desligada. */
  posicao(): Promise<{ latitude: number; longitude: number; precisaoM: number } | null>;
}

export default TurboModuleRegistry.getEnforcing<Spec>("Aparelho");
