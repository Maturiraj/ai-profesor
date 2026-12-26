import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { HAIKU, SONNET, SUBJECTS, chooseModel } from '@/lib/ai-usage/models'

const user = (content) => ({ role: 'user', content })
const answer = { role: 'assistant', content: 'Derivacija mjeri brzinu promjene.' }
const pick = (messages, mode = 'profesor', subject = 'mat-a') => chooseModel({ mode, subject, messages }).model

describe('izbor modela', () => {
  it.each(['Što je derivacija?', 'Kad je bila Francuska revolucija?', 'Riješi 2x + 3 = 7.', 'Što je argument kompleksnog broja?'])(
    'kratko prvo pitanje ide na Haiku: %s', (q) => expect(pick([user(q)])).toBe(HAIKU))

  it.each(['Dokaži da je √2 iracionalan.', 'Izvedi formulu za put.', 'Analiziraj pjesmu.', 'Ne shvaćam ovo.', 'I dalje mi nije baš jasno.', 'Ne razumijem logaritme.', 'a'.repeat(600)])(
    'težak ili dug zadatak ide na Sonnet: %.30s', (q) => expect(pick([user(q)])).toBe(SONNET))

  it.each(['Objasni drukčije.', 'Možeš li drugačije?', 'Ne razumijem.', 'Nije mi jasno'])(
    'drugo objašnjenje ide na Sonnet: %s', (q) => expect(pick([user('Što je derivacija?'), answer, user(q)])).toBe(SONNET))

  it('novo kratko pitanje nakon težeg vraća se na Haiku', () =>
    expect(pick([user('Dokaži tvrdnju.'), answer, user('Daj primjer.')])).toBe(HAIKU))

  it('esej podijeljen na više poruka gleda se kao cjelina', () =>
    expect(pick([user('a'.repeat(500)), user('a'.repeat(120))])).toBe(SONNET))

  it('sav hrvatski ide na Sonnet, po oznaci predmeta ili vrsti razgovora', () => {
    expect(pick([user('Što je personifikacija?')], 'profesor', 'hrv')).toBe(SONNET)
    expect(pick([user('Kako započeti uvod?')], 'pisanje', null)).toBe(SONNET)
    expect(pick([user('Što je metafora?')], 'profesor', null)).toBe(SONNET)
    expect(pick([user('Kamo upisati?')], 'upis', null)).toBe(HAIKU)
    for (const subject of ['mat-a', 'mat-b', 'fiz', 'kem', 'bio']) expect(pick([user('Objasni pojam.')], 'profesor', subject)).toBe(HAIKU)
  })

  it('oznake predmeta na stranici su na popisu', async () => {
    const page = readFileSync('app/ai-profesor/page.js', 'utf8')
    const ids = [...page.slice(page.indexOf('const SUBJECTS'), page.indexOf('Quick prompts')).matchAll(/id: '([^']+)'/g)].map((m) => m[1])
    expect(ids.length).toBeGreaterThan(5)
    for (const id of ids) expect(SUBJECTS).toContain(id)
  })

  it('kratko obrazloženje uvijek ide na Haiku', () => expect(pick([user('a'.repeat(1900))], 'explain')).toBe(HAIKU))
})
