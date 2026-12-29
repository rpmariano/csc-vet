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

/**
 * Quantos jogos faltam para um grupo estar fechado: os pares de equipas sem
 * nenhum resultado.
 *
 * Contam-se os pares e não os jogos por lançar: a série em que o clube não
 * joga é escrita à mão, jornada a jornada, e com uma só lançada estava "tudo
 * terminado". E uma linha repetida, ou contra uma equipa do outro grupo, não
 * deixa o grupo aberto para sempre.
 */
export const jogosEmFalta = (
  equipas: { id: string; group_id?: string | null }[],
  jogos: { group_id: string; home_team_id: string; away_team_id: string; home_score: number | null; away_score: number | null }[],
  grupoId: string,
): number => {
  const ids = equipas.filter(e => e.group_id === grupoId).map(e => e.id)
  const par = (a: string, b: string) => [a, b].sort().join('|')
  const jogados = new Set(jogos
    .filter(j => j.group_id === grupoId && j.home_score !== null && j.away_score !== null)
    .map(j => par(j.home_team_id, j.away_team_id)))
  return ids.reduce((n, a, i) => n + ids.slice(i + 1).filter(b => !jogados.has(par(a, b))).length, 0)
}

/**
 * Se um grupo já se está a jogar: chegou o dia do primeiro jogo marcado, ou já
 * há um resultado. Sem datas nem resultados, ainda não.
 *
 * O dia é o do calendário de quem vê, comparado em texto: `match_date` sem
 * hora é a meia-noite UTC, e passada por `new Date()` podia ser a véspera.
 */
export const grupoComecou = (
  jogos: { group_id?: string | null; match_date?: string | null; home_score: number | null; away_score: number | null }[],
  grupoId: string,
  agora: Date = new Date(),
): boolean => {
  const dois = (n: number) => String(n).padStart(2, '0')
  const hoje = `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}`
  return jogos.some(j => j.group_id === grupoId && (
    (j.home_score !== null && j.away_score !== null)
    || Boolean(j.match_date && j.match_date.slice(0, 10) <= hoje)))
}
