/**
 * O calendário da segunda fase de um campeonato: os apurados dos grupos numa
 * série única, todos contra todos.
 *
 * Sem imports, para os unitários o lerem tal como está.
 */

export type VoltasDaFase = 0 | 1 | 2

export interface JogoGerado {
  matchday: number
  home: string
  away: string
}

/**
 * Todos contra todos pelo método do círculo: a primeira equipa fica parada e as
 * outras rodam, o que dá a cada uma um jogo por jornada. Com um número ímpar,
 * uma folga em cada jornada. A segunda volta repete a primeira com o campo
 * trocado; zero voltas é "o calendário lanço-o eu".
 */
export const calendarioTodosContraTodos = (equipas: string[], voltas: VoltasDaFase): JogoGerado[] => {
  if (equipas.length < 2 || voltas === 0) return []

  let roda: (string | null)[] = equipas.length % 2 === 0 ? [...equipas] : [...equipas, null]
  const jornadas = roda.length - 1
  const primeira: JogoGerado[] = []

  for (let j = 0; j < jornadas; j++) {
    for (let i = 0; i < roda.length / 2; i++) {
      const a = roda[i]
      const b = roda[roda.length - 1 - i]
      if (a === null || b === null) continue
      /* A equipa parada alterna por jornada e as outras por mesa: sem isto a
         primeira da lista jogava sempre em casa. */
      const troca = i === 0 ? j % 2 === 1 : i % 2 === 1
      primeira.push({ matchday: j + 1, home: troca ? b : a, away: troca ? a : b })
    }
    roda = [roda[0], roda[roda.length - 1], ...roda.slice(1, -1)]
  }

  if (voltas === 1) return primeira
  return [
    ...primeira,
    ...primeira.map(g => ({ matchday: g.matchday + jornadas, home: g.away, away: g.home })),
  ]
}
