import test from 'node:test'
import assert from 'node:assert/strict'
import { calendarioTodosContraTodos } from '../src/lib/segundaFase.ts'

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
