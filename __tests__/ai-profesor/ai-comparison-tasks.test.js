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
  sudar: 0.5 * 2 * 3 ** 2 - 0.5 * 3 * ((2 * 3) / 3) ** 2,
  ph: 14 + Math.log10(0.01),
  voda: Math.min(4 / 2, (2 * 16) / 32) * 18,
  krizanje: [...Array(16).keys()].filter((i) => (i & 3) !== 0 && (i >> 2) === 0).length / 16,
}

it('zadaci za usporedbu modela imaju računski provjerene odgovore', () => {
  const numeric = tasks.filter((t) => t.odgovor)
  expect(Object.keys(computed).sort()).toEqual(numeric.map((t) => t.id).sort())
  // Ostali imaju opisni ključ, koji ocjenjuje čitatelj.
  for (const task of tasks) expect(Boolean(task.odgovor) !== Boolean(task.kljuc), task.id).toBe(true)
  for (const { id, odgovor } of numeric) {
    const [a, b = 1] = odgovor.split('/').map(Number)
    expect(computed[id], id).toBeCloseTo(a / b, 6)
  }
})
