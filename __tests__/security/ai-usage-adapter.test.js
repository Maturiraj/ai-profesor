import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({ createAdminClient: () => ({ rpc }) }))

import { maxQuoteMicroUsd, quoteMicroUsd } from '@/lib/ai-usage/prices'
import { reserveUsage, completeUsage, getUsageStats, markUsageUncertain } from '@/lib/ai-usage/ledger'
import { SAFE_USD_PER_EUR, eurToMicroUsd } from '@/lib/ai-usage/eur'
import { answerText } from '@/lib/ai-usage/answer'

describe('server-owned usage accounting', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('AI_MONTHLY_BUDGET_EUR_PRO', '3')
    rpc.mockResolvedValue({ data: true, error: null })
  })

  it('prices short Sonnet calls in micro USD rather than whole cents', () => {
    expect(quoteMicroUsd({ model: 'claude-sonnet-4-6', inputTokens: 100, outputTokens: 20 })).toBe(600)
  })

  it('rejects unsupported model and missing budget without writing to the database', async () => {
    await expect(reserveUsage({ userId: crypto.randomUUID(), feature: 'ai-profesor', model: 'unknown', estimatedInputTokens: 100, maxOutputTokens: 200 })).rejects.toThrow(/model/i)
    vi.stubEnv('AI_MONTHLY_BUDGET_EUR_PRO', '')
    await expect(reserveUsage({ userId: crypto.randomUUID(), feature: 'ai-profesor', model: 'claude-sonnet-4-6', estimatedInputTokens: 100, maxOutputTokens: 200 })).rejects.toThrow(/budget/i)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('reserves against server budget with a generated request ID', async () => {
    const userId = crypto.randomUUID()
    const { requestId } = await reserveUsage({ userId, feature: 'ai-profesor', model: 'claude-sonnet-4-6', estimatedInputTokens: 100, maxOutputTokens: 200 })
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/)
    expect(rpc).toHaveBeenCalledWith('ai_usage_reserve', expect.objectContaining({ p_user_id: userId, p_budget_microusd: 2_850_000, p_reserved_microusd: 3300 }))
  })

  it('uses actual usage for completion and keeps missing usage uncertain', async () => {
    const requestId = crypto.randomUUID()
    await completeUsage({ requestId, model: 'claude-sonnet-4-6', usage: { input_tokens: 100, output_tokens: 20 } })
    expect(rpc).toHaveBeenCalledWith('ai_usage_complete', expect.objectContaining({ p_actual_microusd: 600, p_input_tokens: 100, p_output_tokens: 20 }))
    rpc.mockClear()
    await completeUsage({ requestId, model: 'claude-sonnet-4-6', usage: null })
    expect(rpc).toHaveBeenCalledWith('ai_usage_mark_uncertain', { p_request_id: requestId })
  })

  it('fails closed when the ledger RPC is unavailable', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42P01' } })
    await expect(reserveUsage({ userId: crypto.randomUUID(), feature: 'ai-profesor', model: 'claude-sonnet-4-6', estimatedInputTokens: 100, maxOutputTokens: 200 })).rejects.toThrow(/ledger unavailable/i)
  })

  it('prices cached tokens once using the configured category rates', () => {
    expect(quoteMicroUsd({ model: 'claude-sonnet-4-6', inputTokens: 10, outputTokens: 10, cacheReadTokens: 10, cacheWriteTokens: 10 })).toBe(243)
    expect(() => quoteMicroUsd({ model: 'claude-sonnet-4-6', inputTokens: -1 })).toThrow(/token count/i)
  })

  it('limit u eurima preračunava oprezno i odbija neispravan zapis', () => {
    expect(eurToMicroUsd('3')).toBe(2_850_000)
    expect(eurToMicroUsd('3.50')).toBe(3_325_000)
    for (const bad of [undefined, '', '0', '-3', '3,00', '3 €', '3000000', 'NaN']) expect(eurToMicroUsd(bad)).toBeNull()
    // Cijeli limit u dolarima ne prelazi 3 € ni kad euro padne na granični tečaj.
    for (const rate of [SAFE_USD_PER_EUR, 1, 1.0695, 1.2]) expect(eurToMicroUsd('3')).toBeLessThanOrEqual(Math.round(3_000_000 * rate))
  })

  it('statistiku javlja u eurima', async () => {
    rpc.mockResolvedValueOnce({ data: { usedMicroUsd: 950_000 }, error: null })
    const stats = await getUsageStats({ userId: 'u' })
    expect(stats.usedEur).toBeCloseTo(1)
    expect(stats.budgetEur).toBeCloseTo(3)
  })

  it('tekst odgovora čita po vrsti bloka, a ne po mjestu', () => {
    expect(answerText({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"a":' }, { type: 'text', text: '1}' }] })).toBe('{"a":1}')
    expect(answerText({ stop_reason: 'refusal', content: [{ type: 'text', text: 'dio' }] })).toBe('')
    expect(answerText(undefined)).toBe('')
  })

  it('računa cijene novih modela, uključujući višu cijenu Haikua za upit iznad 100 000 tokena', () => {
    expect(quoteMicroUsd({ model: 'claude-sonnet-5-6', inputTokens: 1000, outputTokens: 1000, cacheReadTokens: 1000 })).toBe(12_100)
    expect(quoteMicroUsd({ model: 'claude-haiku-5-5', inputTokens: 1000, outputTokens: 1000 })).toBe(600)
    expect(quoteMicroUsd({ model: 'claude-haiku-5-5', inputTokens: 30 })).toBe(3)
    expect(quoteMicroUsd({ model: 'claude-haiku-5-5', inputTokens: 100_000 })).toBe(10_000)
    expect(quoteMicroUsd({ model: 'claude-haiku-5-5', inputTokens: 1, cacheReadTokens: 100_000 })).toBe(5_001)
  })

  it.each(['claude-haiku-5-5', 'claude-sonnet-5-6'])('rezervacija za %s pokriva razmišljanje i upis u međuspremnik', (model) => {
    const reserved = maxQuoteMicroUsd({ model, inputTokens: 5000, maxOutputTokens: 4000, usesCache: true })
    // Svi izlazni tokeni potrošeni, dio na razmišljanje; dio upita pročitan, dio upisan.
    for (const [read, write] of [[0, 5000], [2500, 2500], [5000, 0], [0, 0]]) {
      expect(quoteMicroUsd({ model, inputTokens: 5000 - read - write, outputTokens: 4000, cacheReadTokens: read, cacheWriteTokens: write })).toBeLessThanOrEqual(reserved)
    }
  })
})
