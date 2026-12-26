import { expect, it } from 'vitest'
import tasks from '@/lib/ai-usage/usporedba/zadaci.json'

// Svaki odgovor računa se neovisno o zapisu u zadaci.json.
const bisect = (f, a, b) => {
  for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (f(a) * f(m) <= 0) b = m; else a = m }
  return (a + b) / 2
}
const pairs = [...'cccccppp'].flatMap((a, i, all) => all.slice(i + 1).map((b) => a !== b))
const f = (x) => x ** 3 * Math.exp(x - 1)
const d = (31 - 11) / 5
const first = 11 - 2 * d

const computed = {
  linearna: bisect((x) => 3 * (x - 2) - (2 * x + 5), -100, 100),
  kvadratna: [...Array(100).keys()].filter((x) => x * x - 7 * x + 10 === 0).reduce((s, x) => s + x * x, 0),
  logaritam: bisect((x) => Math.log2(x - 1) + Math.log2(x + 1) - 3, 1.001, 100),
  derivacija: (f(1 + 1e-5) - f(1 - 1e-5)) / 2e-5,
  niz: Array.from({ length: 20 }, (_, i) => first + i * d).reduce((a, b) => a + b),
  vjerojatnost: pairs.filter(Boolean).length / pairs.length,
  'kosi-hitac': 12 * Math.sqrt((2 * 45) / 10),
  otpornici: 12 / (1 / (1 / 6 + 1 / 3) + 4),
  razrjedenje: (500 * 0.3) / 2,
}

it('zadaci za usporedbu modela imaju računski provjerene odgovore', () => {
  expect(Object.keys(computed)).toEqual(tasks.map((t) => t.id))
  for (const { id, odgovor } of tasks) {
    const [a, b = 1] = odgovor.split('/').map(Number)
    expect(computed[id], id).toBeCloseTo(a / b, 6)
  }
})
