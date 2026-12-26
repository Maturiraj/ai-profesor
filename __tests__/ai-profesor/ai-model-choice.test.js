import { describe, expect, it } from 'vitest'
import { HAIKU, SONNET, chooseModel } from '@/lib/ai-usage/models'

const user = (content) => ({ role: 'user', content })
const answer = { role: 'assistant', content: 'Derivacija mjeri brzinu promjene.' }
const pick = (messages, mode = 'profesor') => chooseModel({ mode, messages }).model

describe('izbor modela', () => {
  it.each(['Što je derivacija?', 'Kad je bila Francuska revolucija?', 'Riješi 2x + 3 = 7.', 'Ne razumijem logaritme.'])(
    'kratko prvo pitanje ide na Haiku: %s', (q) => expect(pick([user(q)])).toBe(HAIKU))

  it.each(['Dokaži da je √2 iracionalan.', 'Izvedi formulu za put.', 'Analiziraj pjesmu.', 'Predloži tezu o krivnji.', 'Koje je vrste zavisna rečenica?', 'a'.repeat(600)])(
    'težak ili dug zadatak ide na Sonnet: %.30s', (q) => expect(pick([user(q)])).toBe(SONNET))

  it.each(['Objasni drukčije.', 'Možeš li drugačije?', 'Ne razumijem.', 'Nije mi jasno'])(
    'drugo objašnjenje ide na Sonnet: %s', (q) => expect(pick([user('Što je derivacija?'), answer, user(q)])).toBe(SONNET))

  it('novo kratko pitanje nakon težeg vraća se na Haiku', () =>
    expect(pick([user('Dokaži tvrdnju.'), answer, user('Daj primjer.')])).toBe(HAIKU))

  it('esej podijeljen na više poruka gleda se kao cjelina', () =>
    expect(pick([user('a'.repeat(500)), user('a'.repeat(120))])).toBe(SONNET))

  it('kratko obrazloženje uvijek ide na Haiku', () => expect(pick([user('a'.repeat(1900))], 'explain')).toBe(HAIKU))
})
