import { saveAnswer } from "./store";
import { questionKey } from "./text";

/**
 * Priprema jednog spremljenog odgovora. Jedan model piše, drugi neovisno provjerava prema
 * izvorima, a račun potvrđuje program. Objavu odlučuje baza (kb_save_answer).
 *
 * write({ question, sources }) → { model, text }; računski odgovor završava retkom "Rezultat: 15/28"
 * check({ question, sources, text }) → { model, agrees, grounded }
 *
 * Modeli se predaju izvana: u testu su zamjena, a stvarno pokretanje traži odobrenje.
 *
 * @param {{ subject: string, taskId?: string, question: string,
 *   sources: Array<{ id: string, title: string, body: string, content_hash: string }>,
 *   calculated: boolean, expected?: number|string }} item calculated je obavezan, da se računski
 *   zadatak ne bi objavio bez provjere; expected je neovisno izračunat ili službeni rezultat.
 */
export async function prepareAnswer(item, { write, check, save = saveAnswer }) {
  const { subject, taskId, question, sources, expected, calculated } = item;
  if (typeof calculated !== "boolean") throw new TypeError("calculated je obavezan");
  if (!sources.length) return "bez izvora";

  const draft = await write({ question, sources });
  if (!draft?.text?.trim()) return "bez odgovora";
  const review = await check({ question, sources, text: draft.text });

  return save({
    subject,
    taskId,
    ...(taskId ? {} : { question, questionKey: questionKey(question) }),
    text: draft.text.trim(),
    writer: draft.model,
    checker: review?.model ?? "nema",
    // Samo izričita potvrda; nejasan ishod provjere znači da se ne slaže.
    agrees: review?.agrees === true && review?.grounded === true,
    calculation: !calculated ? "nije_potreban" : sameResult(finalResult(draft.text), expected) ? "potvrden" : "nepotvrden",
    sources: Object.fromEntries(sources.map((s) => [s.id, s.content_hash])),
  });
}

/** Rezultat iz samog objavljenog teksta, a ne iz zasebnog polja koje bi se moglo razlikovati. */
export const finalResult = (text) => /(?:^|\n)Rezultat:\s*([^\n]+?)\s*$/.exec(text)?.[1] ?? null;

/** Uspoređuje brojeve i razlomke ("15/28", "0,5"), bez izvršavanja teksta. */
export function sameResult(actual, expected) {
  const [a, b] = [toNumber(actual), toNumber(expected)];
  return a !== null && b !== null && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
}

function toNumber(value) {
  const match = /^([+-]?\d+(?:[.,]\d+)?)(?:\/(\d+(?:[.,]\d+)?))?$/.exec(String(value ?? "").replaceAll("−", "-").replace(/\s/g, ""));
  if (!match) return null;
  const [top, bottom] = [match[1], match[2] ?? "1"].map((n) => Number(n.replace(",", ".")));
  return bottom === 0 ? null : top / bottom;
}
