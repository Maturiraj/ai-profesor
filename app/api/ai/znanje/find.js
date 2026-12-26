import "server-only";
import { wantsAnotherExplanation } from "@/lib/ai-usage/models";
import { getAnswer, getTask, mentionsLockedTask, search } from "./store";
import { questionKey, searchQuery, taskKey } from "./text";

export const LOCKED_MESSAGE = "Objašnjenje ovog zadatka dostupno je nakon predaje ispita, odnosno nakon odgovora u vježbi.";

const TASK_ID = /^[A-Za-z0-9_.,:-]{3,120}$/;

/**
 * Traži tekst zaključanog zadatka u svemu što je poslao preglednik: u porukama obiju uloga,
 * jer se raniji "odgovor" može izmisliti, te u kontekstu i starom polju system.
 */
export function mentionsLocked(userId, body) {
  const texts = [body.context, body.system, ...body.messages.map((m) => m.content)];
  return mentionsLockedTask(userId, texts.filter((text) => typeof text === "string").map(taskKey));
}

/**
 * Redoslijed: spremljeno objašnjenje otključanog zadatka; spremljen odgovor na isto opće
 * pitanje; inače izvori za model. Null znači neispravan zahtjev.
 */
export async function findKnowledge({ userId, taskId, subject: label, messages }) {
  if (taskId !== undefined && !(typeof taskId === "string" && TASK_ID.test(taskId))) return null;
  // mat-a i mat-b imaju zajedničko gradivo.
  const subject = label?.split("-")[0] ?? null;
  const question = messages.at(-1).content;

  if (taskId) {
    const task = await getTask(userId, taskId);
    if (!task || task.status === "nepoznat") return null;
    if (task.status !== "otkljucan") return { text: LOCKED_MESSAGE };
    if (task.answer && messages.length === 1 && !wantsAnotherExplanation(messages)) return { text: task.answer, answerId: task.answer_id };
    return { sources: [{ title: task.title, url: task.url, body: task.body }] };
  }

  if (messages.length === 1 && subject) {
    const key = questionKey(question);
    const saved = key ? await getAnswer(subject, key) : null;
    if (saved) return { text: saved.answer, answerId: saved.answer_id };
  }

  // "Daj primjer" samo po sebi nema pojam za pretragu, pa se uzima i prvo pitanje.
  const query = searchQuery(messages.length > 1 ? `${question} ${messages[0].content}` : question);
  return { sources: query ? await search(userId, subject, query) : [] };
}

/** Izvori idu u zadnju poruku kao označen podatak. */
export function withSources(messages, sources) {
  if (!sources?.length) return messages;
  const block = sources.map((s, i) => `[${i + 1}] ${s.title}\n${s.body}`).join("\n\n").replaceAll("<", "‹");
  const last = messages.at(-1);
  return [...messages.slice(0, -1), { ...last, content: `<izvori>\n${block}\n</izvori>\n\n${last.content}` }];
}

/** Popis samo onih izvora koje je model naveo i koje je doista dobio. */
export function citedSources(text, sources) {
  const cited = new Set([...text.matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1])));
  const lines = (sources ?? []).flatMap((s, i) => (cited.has(i + 1) ? [`[${i + 1}] ${s.title}`] : []));
  return lines.length ? `\n\nIzvori: ${lines.join(", ")}` : "";
}
