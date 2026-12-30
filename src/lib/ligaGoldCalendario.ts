/**
 * O calendário oficial da segunda fase da Liga Masters 35 2026/27, a Liga
 * Gold, tal como a Sideline o publicou: 8 equipas, 7 jornadas, 28 jogos.
 *
 * Os nomes são os de `EQUIPAS_OFICIAIS`. Os jogos em casa do Bola Cacém saíram
 * sem data nem hora. Sem imports, para os unitários o lerem tal como está.
 */
export interface JogoLigaGold {
  numero: number
  matchday: number
  casa: string
  fora: string
  /** `AAAA-MM-DD`, ou `null` enquanto a organização não a marcar. */
  data: string | null
  hora: string | null
}

const j = (numero: number, casa: string, fora: string, data: string | null = null, hora: string | null = null): JogoLigaGold =>
  ({ numero, matchday: Math.ceil(numero / 4), casa, fora, data, hora })

export const CALENDARIO_LIGA_GOLD: JogoLigaGold[] = [
  j(1, 'Banco Portugal', 'Veteranos Sul', '2027-01-08', '21:45'),
  j(2, 'Torre', 'Cascais', '2027-01-10', '18:30'),
  j(3, 'Camarate', 'Técnico', '2027-01-09', '18:30'),
  j(4, 'Bola Cacém', 'DS Private TV'),

  j(5, 'Veteranos Sul', 'Torre', '2027-01-31', '15:30'),
  j(6, 'Cascais', 'Camarate', '2027-01-31', '18:00'),
  j(7, 'Técnico', 'Bola Cacém', '2027-01-29', '22:15'),
  j(8, 'DS Private TV', 'Banco Portugal', '2027-01-29', '21:45'),

  j(9, 'Banco Portugal', 'Torre', '2027-02-19', '21:45'),
  j(10, 'Cascais', 'DS Private TV', '2027-02-21', '18:00'),
  j(11, 'Técnico', 'Veteranos Sul', '2027-02-19', '22:15'),
  j(12, 'Camarate', 'Bola Cacém', '2027-02-20', '18:30'),

  j(13, 'Torre', 'Camarate', '2027-03-07', '18:30'),
  j(14, 'DS Private TV', 'Técnico', '2027-03-05', '21:45'),
  j(15, 'Veteranos Sul', 'Cascais', '2027-03-07', '15:30'),
  j(16, 'Bola Cacém', 'Banco Portugal'),

  j(17, 'Técnico', 'Banco Portugal', '2027-04-02', '22:15'),
  j(18, 'DS Private TV', 'Torre', '2027-04-02', '21:45'),
  j(19, 'Camarate', 'Veteranos Sul', '2027-04-03', '18:30'),
  j(20, 'Cascais', 'Bola Cacém', '2027-04-04', '18:00'),

  j(21, 'Banco Portugal', 'Camarate', '2027-04-16', '21:45'),
  j(22, 'Técnico', 'Cascais', '2027-04-16', '22:15'),
  j(23, 'Veteranos Sul', 'DS Private TV', '2027-04-18', '15:30'),
  j(24, 'Bola Cacém', 'Torre'),

  j(25, 'Cascais', 'Banco Portugal', '2027-05-16', '18:00'),
  j(26, 'Camarate', 'DS Private TV', '2027-05-15', '18:30'),
  j(27, 'Torre', 'Técnico', '2027-05-16', '18:30'),
  j(28, 'Bola Cacém', 'Veteranos Sul'),
]

/**
 * O instante de um dia e hora de Lisboa, seja qual for o fuso do aparelho. A
 * hora de verão de 2027 começa a 28 de março, e a prova acaba em maio.
 */
export const instanteEmLisboa = (data: string, hora: string): string =>
  new Date(`${data}T${hora}:00${data >= '2027-03-28' ? '+01:00' : '+00:00'}`).toISOString()

export const EQUIPAS_LIGA_GOLD = [...new Set(CALENDARIO_LIGA_GOLD.flatMap(g => [g.casa, g.fora]))]

/** O jogo oficial entre duas equipas, seja quem for a visitada — jogam uma vez só. */
export const jogoOficialEntre = (a: string | null, b: string | null): JogoLigaGold | null =>
  CALENDARIO_LIGA_GOLD.find(g => (g.casa === a && g.fora === b) || (g.casa === b && g.fora === a)) ?? null
