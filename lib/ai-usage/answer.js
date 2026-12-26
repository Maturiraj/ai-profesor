/**
 * Tekst odgovora iz messages.create() bez streama. Novi modeli odgovor mogu početi
 * blokom razmišljanja, pa content[0] nije uvijek tekst. Odbijen odgovor daje ''.
 */
export function answerText(message) {
  if (message?.stop_reason === 'refusal') return ''
  return (message?.content ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('')
    .trim()
}
