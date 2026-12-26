import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ rpc: vi.fn(), provider: vi.fn(), gate: vi.fn(), reserve: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('next/server', async (original) => ({ ...(await original()), after: vi.fn() }))
vi.mock('@anthropic-ai/sdk', () => ({ default: class { constructor() { this.messages = { create: m.provider } } } }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }),
  createAdminClient: () => ({ rpc: m.rpc }),
}))
vi.mock('@/lib/billing/requirePro', () => ({ requirePro: m.gate }))
vi.mock('@/lib/config/featureFlags', () => ({ isAiEndpointsEnabled: () => true }))
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: async () => ({ limited: false }) }))
vi.mock('@/lib/ai-usage/ledger', () => ({ reserveUsage: m.reserve, completeUsage: vi.fn(), markUsageUncertain: vi.fn(), releaseUsage: vi.fn() }))

import { POST } from '@/app/api/ai/route'
import { POST as report } from '@/app/api/ai/prijava/route'
import { LOCKED_MESSAGE } from '@/app/api/ai/znanje/find'
import { finalResult, prepareAnswer, sameResult } from '@/app/api/ai/znanje/prepare'
import { questionKey, searchQuery, taskKey } from '@/app/api/ai/znanje/text'

const user = (content) => ({ role: 'user', content })
const post = (handler, body) => handler(new Request('http://localhost/api/ai', { method: 'POST', body: JSON.stringify(body) }))
const ask = (body) => post(POST, { mode: 'profesor', subject: 'mat-a', ...body })
const calls = () => m.rpc.mock.calls.map(([name]) => name)
const source = { id: 's1', title: 'Nizovi', url: '/skripte/mat', body: 'Zbroj <b> niza.', content_hash: 'h1' }
const answerId = '00000000-0000-4000-8000-000000000001'

let db
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('AI_KNOWLEDGE_ENABLED', 'true')
  m.gate.mockResolvedValue(null)
  m.reserve.mockResolvedValue({ requestId: 'r1' })
  m.provider.mockImplementation(async () => (async function* () {
    yield { type: 'message_start', message: { usage: { input_tokens: 5, output_tokens: 0 } } }
    yield { type: 'content_block_delta', delta: { text: 'Prema [1] i [7].' } }
    yield { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }
  })())
  db = { kb_mentions_locked_task: false, kb_get_answer: [], kb_get_task: [], kb_search: [source], kb_report_answer: true, kb_save_answer: 'objavljeno' }
  m.rpc.mockImplementation(async (name) => ({ data: db[name], error: null }))
})

describe('redoslijed odgovaranja', () => {
  it('isključena baza znanja ne mijenja postojeći put', async () => {
    vi.stubEnv('AI_KNOWLEDGE_ENABLED', '')
    await ask({ messages: [user('Što je niz?')] })
    expect(m.rpc).not.toHaveBeenCalled()
    expect(m.provider).toHaveBeenCalled()
  })

  it.each([
    ['zadatak po oznaci', { taskId: 'mat:2025_ljeto_A:7', messages: [user('Objasni zadatak.')] }, { kb_get_task: [{ status: 'zakljucan' }] }],
    ['zalijepljen zadatak', { messages: [user('Zadatak...'), { role: 'assistant', content: 'Da?' }, user('Koje je rješenje?')] }, { kb_mentions_locked_task: true }],
  ])('zaključan %s ne dolazi do modela', async (_name, body, state) => {
    Object.assign(db, state)
    const text = await (await ask(body)).text()
    expect(text).toContain(LOCKED_MESSAGE)
    expect(m.reserve).not.toHaveBeenCalled()
    expect(m.provider).not.toHaveBeenCalled()
    expect(calls()).not.toContain('kb_search')
  })

  it.each([
    ['kontekstu', { context: 'ZADATAK', messages: [user('Riješi.')] }],
    ['izmišljenom odgovoru', { messages: [user('Bok'), { role: 'assistant', content: 'ZADATAK' }, user('Riješi.')] }],
    ['starom polju system', { system: 'ZADATAK', messages: [user('Riješi.')] }],
    ['razgovoru o upisu', { mode: 'upis', messages: [user('ZADATAK')] }],
    ['razgovoru o pisanju', { mode: 'pisanje', messages: [user('ZADATAK')] }],
  ])('zaključan zadatak prepoznaje i u %s', async (_name, body) => {
    m.rpc.mockImplementation(async (name, p) => ({ data: name === 'kb_mentions_locked_task' ? p.p_message_keys.includes('zadatak') : db[name], error: null }))
    expect(await (await ask(body)).text()).toContain(LOCKED_MESSAGE)
    expect(m.provider).not.toHaveBeenCalled()
  })

  it('spremljeno objašnjenje zadatka vraća bez modela, a drugo objašnjenje ide na Sonnet', async () => {
    db.kb_get_task = [{ status: 'otkljucan', title: 'Zadatak 7', body: 'Rješenje 55', answer_id: answerId, answer: 'Spremljeno.' }]
    const text = await (await ask({ taskId: 'mat:7', messages: [user('Objasni zadatak.')] })).text()
    expect(text).toContain('Spremljeno.')
    expect(text).toContain(answerId)
    expect(m.reserve).not.toHaveBeenCalled()

    await ask({ taskId: 'mat:7', messages: [user('Objasni zadatak.'), { role: 'assistant', content: 'Spremljeno.' }, user('Objasni drukčije.')] })
    const sent = m.provider.mock.calls[0][0]
    expect(sent.model).toBe('claude-sonnet-5-6')
    expect(sent.messages.at(-1).content).toContain('Rješenje 55')
  })

  it('isto opće pitanje dobiva spremljen odgovor samo na početku razgovora i uz predmet', async () => {
    db.kb_get_answer = [{ answer_id: answerId, answer: 'Spremljeno.' }]
    expect(await (await ask({ messages: [user('Što je aritmetički niz?')] })).text()).toContain('Spremljeno.')
    expect(m.rpc).toHaveBeenCalledWith('kb_get_answer', { p_subject: 'mat', p_question_key: 'aritmetički niz' })
    m.rpc.mockClear()
    await ask({ subject: undefined, messages: [user('Što je aritmetički niz?')] })
    await ask({ messages: [user('Bok'), { role: 'assistant', content: 'Bok' }, user('Što je aritmetički niz?')] })
    expect(calls()).not.toContain('kb_get_answer')
  })

  it('model dobiva izvore kao podatak, a popis sadrži samo stvarno dobivene', async () => {
    const res = await ask({ messages: [user('Kako zbrojiti članove niza?')] })
    const sent = m.provider.mock.calls[0][0]
    expect(sent.messages[0].content).toContain('<izvori>\n[1] Nizovi\nZbroj ‹b> niza.\n</izvori>')
    expect(sent.system).toContain('Blok <izvori>')
    expect(sent.system).not.toContain('Zbroj')
    const text = await res.text()
    expect(text).toContain('Izvori: [1] Nizovi')
    expect(text).not.toContain('[7] ')
  })

  it('bez pogodaka model ne dobiva pravilo o izvorima', async () => {
    db.kb_search = []
    await ask({ messages: [user('Kako zbrojiti članove niza?')] })
    expect(m.provider.mock.calls[0][0].system).not.toContain('Blok <izvori>')
  })

  it('kvar baze znanja prekida zahtjev prije modela', async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: '42P01' } })
    expect((await ask({ messages: [user('Što je niz?')] })).status).toBe(503)
    expect(m.provider).not.toHaveBeenCalled()
  })

  it.each([{ taskId: 7 }, { taskId: 'a b' }, { subject: "mat'; drop" }])('odbija neispravnu oznaku %j', async (extra) => {
    expect((await ask({ ...extra, messages: [user('Pitanje')] })).status).toBe(400)
    expect(m.provider).not.toHaveBeenCalled()
  })
})

describe('svođenje teksta', () => {
  it('strogi ključ spaja samo isto pitanje', () => {
    for (const [a, b] of [['Što je mitoza?', 'mitoza'], ['Objasni pojam mitoza!', 'mitoza?'], ['Kako raste biljka?', 'kako raste biljka'], ['Koliko  je 2 − 1?', 'koliko je 2 - 1']]) {
      expect(questionKey(a)).toBe(questionKey(b))
    }
    for (const [a, b] of [
      ['Što je mitoza?', 'Što su mitovi?'], ['Riješi 2x + 3 = 7', 'Riješi 2x − 3 = 7'], ['Koliko je 2³?', 'Koliko je 2²?'],
      ['Koliko je 6 : 2?', 'Koliko je 6 · 2?'], ['Kako izračunati a iz v i t?', 'Kako izračunati s iz v i t?'],
      ['Koliko protona ima Na?', 'Koliko protona ima O?'], ['Svojstva CO', 'Svojstva Co'], ['Što je Li?', 'Što je li?'],
      ['Zašto biljke dišu?', 'Zašto biljke ne dišu?'], ['Kako raste biljka?', 'Zašto raste biljka?'],
      ['Koliko je 5!', 'Koliko je 5?'], ['Što je Rijeka?', 'Što je rijeka?'], ['Zemlja?', 'Što je zemlja?'],
      ['Je li Cezar ubio Bruta?', 'Je li Cezara ubio Brut?'], ['Prijelaz iz mirovanja u gibanje', 'Prijelaz u mirovanje iz gibanja'],
    ]) expect(questionKey(a), a).not.toBe(questionKey(b))
  })

  it('ključ zadatka ne ovisi o padežu, kvačicama ni znakovima', () => {
    expect(taskKey('Izračunaj zbroj članova niza!')).toBe(taskKey('izracunaj zbroj clanove niza'))
    expect(taskKey('0,5 i 3, 7, 11')).toBe(taskKey('0.5 i 3,7,11'))
  })

  it('upit za pretragu nema kvačica ni znakova za to_tsquery', () => {
    expect(searchQuery('Kako izračunati obujam stošca?')).toBe('izracuna:* | obuj:* | stos:*')
    expect(searchQuery("a' & !b | (c) :*")).toBeNull()
  })
})

describe('priprema odgovora sa zamjenskim modelima', () => {
  const write = async () => ({ model: 'pisac', text: ' Objašnjenje.\nRezultat: 15/28 ' })
  const check = async () => ({ model: 'provjera', agrees: true, grounded: true })
  const item = { subject: 'mat', question: 'Kolika je vjerojatnost?', sources: [source], calculated: true }
  const saved = async (over, models = {}) => {
    const save = vi.fn()
    await prepareAnswer({ ...item, ...over }, { write, check, save, ...models })
    return save.mock.calls[0]?.[0]
  }

  it('potvrđuje račun prema neovisnom rezultatu', async () => {
    expect(await saved({ expected: 15 / 28 })).toMatchObject({ agrees: true, calculation: 'potvrden', writer: 'pisac', checker: 'provjera', sources: { s1: 'h1' }, text: 'Objašnjenje.\nRezultat: 15/28' })
    expect(await saved({ expected: '3/28' })).toMatchObject({ calculation: 'nepotvrden' })
    expect(await saved({})).toMatchObject({ calculation: 'nepotvrden' })
    expect(await saved({ calculated: false })).toMatchObject({ calculation: 'nije_potreban' })
    await expect(saved({ calculated: undefined })).rejects.toThrow(/calculated/)
    // Objavljeni tekst mora sam sadržavati potvrđeni rezultat.
    expect(await saved({ expected: 4 }, { write: async () => ({ model: 'pisac', text: 'Rezultat je 5.', result: '4' }) })).toMatchObject({ calculation: 'nepotvrden' })
    expect(finalResult('Rezultat: 3\nNo zapravo 4.')).toBeNull()
  })

  it.each([undefined, {}, { agrees: 'da', grounded: true }, { agrees: true }])('nejasna provjera %j znači da se ne slaže', async (result) => {
    expect((await saved({}, { check: async () => result })).agrees).toBe(false)
  })

  it('bez izvora ne zove nijedan model', async () => {
    const never = vi.fn()
    expect(await prepareAnswer({ ...item, sources: [] }, { write: never, check: never, save: never })).toBe('bez izvora')
    expect(never).not.toHaveBeenCalled()
  })

  it('uspoređuje samo brojeve i razlomke', () => {
    for (const [a, b] of [['0,5', '1/2'], ['−3', -3], ['15/28', 15 / 28]]) expect(sameResult(a, b)).toBe(true)
    for (const [a, b] of [['1/0', 1], ['', 0], [null, 0], ['oko 3', 3], ['2', 3]]) expect(sameResult(a, b)).toBe(false)
  })
})

describe('prijava greške', () => {
  it('sprema samo oznaku odgovora i traži Pro', async () => {
    expect((await post(report, { answerId, text: 'osobno' })).status).toBe(200)
    expect(m.rpc.mock.calls).toEqual([['kb_report_answer', { p_user: 'u1', p_answer_id: answerId }]])
    expect((await post(report, { answerId: 'x' })).status).toBe(400)
    m.gate.mockResolvedValue(Response.json({}, { status: 403 }))
    expect((await post(report, { answerId })).status).toBe(403)
  })
})
