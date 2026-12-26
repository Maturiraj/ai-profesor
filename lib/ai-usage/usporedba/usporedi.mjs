// Usporedba modela na malom skupu vlastitih, provjerenih zadataka (nisu iz ispita).
// Pokreće se iz sastavljene aplikacije:
//   node --conditions=react-server lib/ai-usage/usporedba/usporedi.mjs             samo procjena troška
//   node --conditions=react-server lib/ai-usage/usporedba/usporedi.mjs --pokreni   PLAĆENI pozivi, traži odobrenje
import { readFileSync } from 'node:fs'
import { HAIKU, SONNET } from '../models.js'
import { maxQuoteMicroUsd, quoteMicroUsd } from '../prices.js'

const SYSTEM = 'Ti si profesor za državnu maturu. Kratko objasni postupak na hrvatskom. Zadnji redak neka bude točno: ODGOVOR: <vrijednost>, bez mjerne jedinice.'
const RUNS = [
  { model: HAIKU, effort: 'medium', maxTokens: 4000 },
  { model: SONNET, effort: 'medium', maxTokens: 8000 },
]
const tasks = JSON.parse(readFileSync(new URL('./zadaci.json', import.meta.url), 'utf8'))
const usd = (micro) => `$${(micro / 1e6).toFixed(4)}`

for (const { model, maxTokens } of RUNS) {
  const max = tasks.reduce((sum, task) => sum + maxQuoteMicroUsd({
    model, inputTokens: new TextEncoder().encode(SYSTEM + task.pitanje).length + 100, maxOutputTokens: maxTokens,
  }), 0)
  console.log(`${model}: ${tasks.length} zadataka, najviše ${usd(max)}`)
}
if (!process.argv.includes('--pokreni')) process.exit(0)

const { default: Anthropic } = await import('@anthropic-ai/sdk')
const client = new Anthropic()
for (const { model, effort, maxTokens } of RUNS) {
  let correct = 0
  const withResult = tasks.filter((task) => task.odgovor).length
  let spent = 0
  for (const task of tasks) {
    const { content, usage, stop_reason } = await client.messages.create({
      model, max_tokens: maxTokens, thinking: { type: 'adaptive' }, output_config: { effort },
      system: SYSTEM, messages: [{ role: 'user', content: task.pitanje }],
    })
    const text = content.filter((block) => block.type === 'text').map((block) => block.text).join('')
    const result = text.match(/ODGOVOR:\s*(.+?)[\s.*]*$/)?.[1].replace(/^x\s*=\s*/, '')
    const ok = task.odgovor !== undefined && result === task.odgovor
    correct += ok
    spent += quoteMicroUsd({ model, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens })
    console.log(`\n## ${model} / ${task.id}: ${!task.odgovor ? `ocjenjuje se ručno, očekuje se: ${task.kljuc}` : ok ? 'točno' : `NETOČNO (${result ?? stop_reason}, treba ${task.odgovor})`}\n${text}`)
  }
  console.log(`\n${model}: ${correct}/${withResult} računskih točno, ${usd(spent)}`)
}
