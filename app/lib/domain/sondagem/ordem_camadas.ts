/**
 * Ordem de gravação das camadas que mudam de profundidade. O banco recusa sobreposição a cada linha gravada, então a
 * camada só vai para o intervalo novo quando nenhuma outra ainda ocupa o lugar. Se todas se bloqueiam (duas trocadas
 * de lugar, por exemplo), uma espera num lugar provisório, abaixo de todas, e as outras andam.
 */

export interface Intervalo {
  de: number;
  ate: number;
}

export interface Deslocamento {
  id: string;
  antes: Intervalo;
  depois: Intervalo;
}

/** `final: false` = lugar provisório; a mesma camada volta num passo seguinte. */
export type Passo = Intervalo & { id: string; final: boolean };

const sobrepoe = (a: Intervalo, b: Intervalo) => a.de < b.ate && b.de < a.ate;

/** `fundoOcupado`: profundidade máxima das camadas que não mudam (o lugar provisório fica abaixo dela). */
export function ordenarDeslocamentos(deslocamentos: Deslocamento[], fundoOcupado = 0): Passo[] {
  const passos: Passo[] = [];
  const pendentes = deslocamentos.map((d) => ({ id: d.id, atual: d.antes, depois: d.depois, estacionada: false }));
  let fundo = Math.ceil(Math.max(fundoOcupado, ...deslocamentos.flatMap((d) => [d.antes.ate, d.depois.ate])));
  while (pendentes.length) {
    const livre = pendentes.findIndex((p) => pendentes.every((o) => o === p || !sobrepoe(p.depois, o.atual)));
    if (livre >= 0) {
      const [p] = pendentes.splice(livre, 1);
      passos.push({ id: p.id, ...p.depois, final: true });
      continue;
    }
    // Estacionada não ocupa lugar de ninguém: com todas estacionadas, sempre há uma livre (os destinos não se sobrepõem).
    const p = pendentes.find((x) => !x.estacionada);
    if (!p) throw new Error("Intervalos novos sobrepostos.");
    fundo += 1;
    p.atual = { de: fundo, ate: fundo + 1 };
    p.estacionada = true;
    passos.push({ id: p.id, ...p.atual, final: false });
  }
  return passos;
}
