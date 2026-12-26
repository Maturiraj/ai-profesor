// Jedino mjesto na kojem se bira model AI profesora.
//
// Haiku: kratka i uobičajena pitanja (zadano).
// Sonnet: 1) hrvatski jezik i književnost, gdje je Haiku u usporedbi ozbiljno griješio
// (docs/AI_USAGE_RELEASE.md), 2) učenik ne razumije ili traži drugo objašnjenje,
// 3) zadatak traži dokaz, izvod ili analizu, 4) pitanje je dugo.
// Predmet je oznaka s popisa, a ne tekst učenika. Razgovor s profesorom bez odabranog
// predmeta također ide na Sonnet, jer se ne zna je li riječ o hrvatskom.
export const HAIKU = 'claude-haiku-5-5'
export const SONNET = 'claude-sonnet-5-6'

const LONG_QUESTION_CHARS = 600
const HARD_TASK = /doka[zž]|izvedi|esej|analiziraj|interpretiraj|obrazlo[zž]i/i
const ANOTHER_EXPLANATION = /druk[cč]ij|druga[cč]ij|na drugi na[cč]in|jednostavnij|ne razumijem|nisam razum|ne shva[cć]am|ne ku[zž]im|ne kontam|nije (\S+ ){0,2}jasno|objasni (opet|ponovno|još jednom)/i

// maxTokens obuhvaća i razmišljanje, koje se na ovim modelima ne isključuje.
const PLANS = Object.freeze({
  explain: { model: HAIKU, effort: 'low', maxTokens: 1500 },
  common: { model: HAIKU, effort: 'medium', maxTokens: 4000 },
  hard: { model: SONNET, effort: 'medium', maxTokens: 8000 },
})

/** Oznake predmeta koje preglednik smije poslati. */
export const SUBJECTS = Object.freeze(['mat-a', 'mat-b', 'hrv', 'eng', 'fiz', 'kem', 'bio', 'inf', 'geo', 'pov', 'psi', 'soc', 'mef', 'fer'])

/** Traži li učenik drugo objašnjenje onoga što je već dobio. */
export const wantsAnotherExplanation = (messages) =>
  messages.some((m) => m.role === 'assistant') && ANOTHER_EXPLANATION.test(messages.at(-1).content)

/** @param {{ mode: string, subject?: string|null, messages: Array<{role: string, content: string}> }} request */
export function chooseModel({ mode, subject = null, messages }) {
  if (mode === 'explain') return PLANS.explain

  // Dugačak esej stiže kao više uzastopnih poruka učenika, pa se gledaju zajedno.
  const lastAnswer = messages.findLastIndex((m) => m.role === 'assistant')
  const question = messages.slice(lastAnswer + 1).map((m) => m.content).join('\n')

  const hard =
    subject === 'hrv' ||
    (mode === 'profesor' && !subject) ||
    mode === 'pisanje' ||
    question.length >= LONG_QUESTION_CHARS ||
    HARD_TASK.test(question) ||
    ANOTHER_EXPLANATION.test(question)
  return hard ? PLANS.hard : PLANS.common
}

/** Jeftiniji izbor kad rezervacija za teži zadatak ne stane u ostatak limita; null ako ga nema. */
export function cheaperChoice(choice) {
  return choice.model === SONNET ? PLANS.common : null
}
