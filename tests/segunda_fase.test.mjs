import test from 'node:test'
import assert from 'node:assert/strict'
import { calendarioTodosContraTodos, grupoComecou, jogosEmFalta } from '../src/lib/segundaFase.ts'

const par = g => [g.home, g.away].sort().join('-')

for (const n of [2, 3, 4, 5, 6, 8]) {
  test(`2.ª fase com ${n} equipas: todos contra todos, um jogo por equipa em cada jornada`, () => {
    const equipas = Array.from({ length: n }, (_, i) => `e${i}`)
    const jogos = calendarioTodosContraTodos(equipas, 1)
    assert.equal(jogos.length, (n * (n - 1)) / 2)
    assert.equal(new Set(jogos.map(par)).size, jogos.length, 'nenhum par se repete')
    for (const md of new Set(jogos.map(g => g.matchday))) {
      const emCampo = jogos.filter(g => g.matchday === md).flatMap(g => [g.home, g.away])
      assert.equal(new Set(emCampo).size, emCampo.length, `jornada ${md} sem equipas repetidas`)
    }
    for (const e of equipas) {
      const emCasa = jogos.filter(g => g.home === e).length
      assert.ok(Math.abs(emCasa - (n - 1 - emCasa)) <= 2, `${e} equilibrada entre casa e fora`)
    }
  })
}

test('a segunda volta troca o campo e continua a numeração das jornadas', () => {
  const jogos = calendarioTodosContraTodos(['a', 'b', 'c', 'd'], 2)
  assert.equal(jogos.length, 12)
  assert.deepEqual([...new Set(jogos.map(g => g.matchday))], [1, 2, 3, 4, 5, 6])
  assert.equal(new Set(jogos.map(g => `${g.home}-${g.away}`)).size, 12)
})

test('sem voltas não gera jogos', () => {
  assert.deepEqual(calendarioTodosContraTodos(['a', 'b', 'c', 'd'], 0), [])
})

test('um grupo só está fechado com todos os pares jogados, e não só os jogos criados', () => {
  const equipas = ['a', 'b', 'c'].map(id => ({ id, group_id: 'g' }))
  const j = (home_team_id, away_team_id, golos) => ({ group_id: 'g', home_team_id, away_team_id, home_score: golos, away_score: golos })
  assert.equal(jogosEmFalta(equipas, [j('a', 'b', 1)], 'g'), 2, 'uma jornada lançada não fecha o grupo')
  assert.equal(jogosEmFalta(equipas, [j('a', 'b', 1), j('c', 'a', 0), j('b', 'c', null)], 'g'), 1)
  assert.equal(jogosEmFalta(equipas, [j('a', 'b', 1), j('c', 'a', 0), j('b', 'c', 2)], 'g'), 0)
})

test('uma fase começa no dia do primeiro jogo marcado, ou com o primeiro resultado', () => {
  const j = (match_date, golos = null) => ({ group_id: 'f', match_date, home_score: golos, away_score: golos })
  const dia = d => new Date(2027, 0, d, 0, 30)
  const jogos = [j('2027-01-24'), j('2027-01-17'), j(null)]
  assert.equal(grupoComecou(jogos, 'f', dia(16)), false)
  assert.equal(grupoComecou(jogos, 'f', dia(17)), true, 'no próprio dia já conta')
  assert.equal(grupoComecou([j(null)], 'f', dia(17)), false, 'sem datas ainda não começou')
  assert.equal(grupoComecou([j(null, 1)], 'f', dia(17)), true)
  assert.equal(grupoComecou(jogos, 'outro', dia(30)), false)
})
