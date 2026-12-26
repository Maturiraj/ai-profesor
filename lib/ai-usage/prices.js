import 'server-only'

// First-party Claude API, USD per million tokens. Verified 2026-12-26:
// https://platform.claude.com/docs/en/about-claude/pricing
// The 1-hour cache-write rate is a conservative upper bound when TTL is unknown.
// Thinking tokens are billed as output tokens and are included in usage.output_tokens.
export const PRICE_VERSION = 'anthropic-2026-12-26'
const RATES = Object.freeze({
  'claude-haiku-5-5': {
    input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.2,
    // Cijeli zahtjev prelazi na višu cijenu kad je upit (s međuspremnikom) dulji od praga.
    longPrompt: { over: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 1 },
  },
  'claude-sonnet-5-6': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 4 },
  // Još ih koriste rute drugih modula. Ukloniti kad svi prijeđu na nove modele.
  'claude-sonnet-4-6': { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 6 },
  'claude-haiku-4-5': { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 2 },
})

export function quoteMicroUsd({ model, inputTokens = 0, outputTokens = 0, cacheReadTokens = 0, cacheWriteTokens = 0 }) {
  const base = RATES[model]
  if (!base) throw new Error('Unsupported AI model price')
  for (const count of [inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens]) {
    if (!Number.isSafeInteger(count) || count < 0) throw new Error('Invalid token count')
  }
  const promptTokens = inputTokens + cacheReadTokens + cacheWriteTokens
  const rate = base.longPrompt && promptTokens > base.longPrompt.over ? base.longPrompt : base
  // USD/MTok multiplied by tokens equals micro USD. Round once, at the end;
  // toFixed uklanja pogrešku decimalnog zapisa (30 * 0.1 = 3.0000000000000004).
  const amount = inputTokens * rate.input + outputTokens * rate.output + cacheReadTokens * rate.cacheRead + cacheWriteTokens * rate.cacheWrite
  return Math.ceil(Number(amount.toFixed(6)))
}

/**
 * Najveći mogući trošak zahtjeva, za rezervaciju. maxOutputTokens je max_tokens zahtjeva
 * i već obuhvaća razmišljanje. Uz usesCache cijeli se upit računa kao upis u međuspremnik.
 */
export function maxQuoteMicroUsd({ model, inputTokens, maxOutputTokens, usesCache = false }) {
  return quoteMicroUsd({
    model,
    outputTokens: maxOutputTokens,
    ...(usesCache ? { cacheWriteTokens: inputTokens } : { inputTokens }),
  })
}
