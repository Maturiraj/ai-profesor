import Anthropic from "@anthropic-ai/sdk";
import { NextResponse, after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePro } from "@/lib/billing/requirePro";
import { isAiEndpointsEnabled } from "@/lib/config/featureFlags";
import { checkRateLimit } from "@/lib/rate-limit";
import { reserveUsage, completeUsage, markUsageUncertain, releaseUsage } from "@/lib/ai-usage/ledger";
import { HAIKU, SUBJECTS, cheaperChoice, chooseModel } from "@/lib/ai-usage/models";
import { LOCKED_MESSAGE, citedSources, findKnowledge, mentionsLocked, withSources } from "./znanje/find";
import { isKnowledgeEnabled } from "./znanje/store";
import { resolveMode, systemPrompt, withContext } from "./prompts";
import { AI_CUT_OFF_MESSAGE, AI_INTERRUPTED_MESSAGE, AI_LIMIT_MESSAGE, AI_REFUSED_MESSAGE } from "@/lib/ai-usage/messages";

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

// Poziv modela prekida se prije isteka funkcije, da obračun uvijek stigne završiti.
export const maxDuration = 300;
const PROVIDER_TIMEOUT_MS = 240_000;

const AI_RATE_LIMIT_MS = 8_000;
const MAX_EXPLAIN_CHARS = 2000;
const MAX_PROFESOR_MSG_CHARS = 4000;
// Raniji odgovor modela vraća se u povijesti i smije biti dulji od učenikove poruke.
const MAX_PROFESOR_ANSWER_CHARS = 32000;
const MAX_PROFESOR_MESSAGES = 20;

function isValidMessage(m, maxChars) {
  return (
    m &&
    (m.role === "user" || m.role === "assistant") &&
    typeof m.content === "string" &&
    m.content.length > 0 &&
    m.content.length <= maxChars
  );
}

const SSE_HEADERS = { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" };
const encoder = new TextEncoder();
const sseEvent = (data) => encoder.encode(`data: ${JSON.stringify(data)}\n\n`);
const textEvent = (text) => sseEvent({ type: "content_block_delta", delta: { text } });

/** Spremljen odgovor u istom obliku kao odgovor modela; bez poziva modela i bez potrošnje. */
function savedReply({ text, answerId }) {
  const body = new ReadableStream({
    start(controller) {
      if (answerId) controller.enqueue(sseEvent({ type: "saved_answer", answerId }));
      controller.enqueue(textEvent(text));
      controller.close();
    },
  });
  return new Response(body, { headers: SSE_HEADERS });
}

export async function POST(req) {
  // Fail-closed: AI_ENDPOINTS_ENABLED must be exactly "true". Do not default on.
  if (!isAiEndpointsEnabled()) {
    return NextResponse.json(
      { error: "AI je privremeno nedostupan.", code: "FEATURE_DISABLED" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const mode = resolveMode(body);
    if (!body || !mode) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

    // AI je dio samo Pro plana, u oba načina rada.
    const feature = mode === "explain" ? "ai-explain" : "ai-profesor";
    const deny = await requirePro(req, { source: feature });
    if (deny) return deny;

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { limited, retryAfterSec } = await checkRateLimit(
      user.id,
      "ai",
      AI_RATE_LIMIT_MS
    );
    if (limited) {
      return NextResponse.json(
        { error: "Pričekaj malo prije sljedeće AI poruke." },
        { status: 429, headers: { "Retry-After": String(retryAfterSec) } }
      );
    }

    const messages = body?.messages;

    let anthropicMessages;

    if (mode === "explain") {
      if (
        !Array.isArray(messages) ||
        messages.length !== 1 ||
        !isValidMessage(messages[0], MAX_EXPLAIN_CHARS) ||
        messages[0].role !== "user"
      ) {
        return NextResponse.json({ error: "Invalid request" }, { status: 400 });
      }
      anthropicMessages = messages;
    } else {
      if (
        !Array.isArray(messages) ||
        messages.length < 1 ||
        messages.length > MAX_PROFESOR_MESSAGES ||
        !messages.every((m) => isValidMessage(m, m?.role === "assistant" ? MAX_PROFESOR_ANSWER_CHARS : MAX_PROFESOR_MSG_CHARS))
      ) {
        return NextResponse.json({ error: "Invalid request" }, { status: 400 });
      }
      if (messages[messages.length - 1]?.role !== "user") {
        return NextResponse.json({ error: "Invalid request" }, { status: 400 });
      }
      // Skraćena povijest zna početi odgovorom, a razgovor mora početi učenikovom porukom.
      anthropicMessages = messages.slice(messages.findIndex((m) => m.role === "user"));
    }

    const subject = body.subject ?? null;
    if (subject !== null && !SUBJECTS.includes(subject)) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

    // Kvar baze znanja prekida zahtjev: bez nje se ne zna je li zadatak još zaključan.
    // explain je privremena iznimka: simulator u njemu već šalje točan odgovor. Prestaje kad
    // modul ispiti počne slati taskId, pa se otključanost može provjeriti po oznaci.
    let sources = [];
    if (mode !== "explain" && isKnowledgeEnabled()) {
      if (await mentionsLocked(user.id, body)) return savedReply({ text: LOCKED_MESSAGE });
      if (mode === "profesor") {
        const found = await findKnowledge({ userId: user.id, taskId: body.taskId, subject, messages: anthropicMessages });
        if (!found) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
        if (found.text) return savedReply(found);
        sources = found.sources;
      }
    }

    const choiceInput = { mode, subject, messages: anthropicMessages };
    const systemFor = (model) => systemPrompt(mode, { steps: model === HAIKU, sources: sources.length > 0 });
    anthropicMessages = withContext(body, withSources(anthropicMessages, sources));
    if (!anthropicMessages) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

    const reserve = ({ model, maxTokens }) =>
      reserveUsage({
        userId: user.id,
        feature,
        tier: "pro",
        model,
        // UTF-8 length plus envelope overhead is deliberately conservative.
        estimatedInputTokens: new TextEncoder().encode(JSON.stringify({ system: systemFor(model), messages: anthropicMessages })).length + 2048,
        // max_tokens ograničava razmišljanje i odgovor zajedno.
        maxOutputTokens: maxTokens,
      });

    let choice = chooseModel(choiceInput);
    let reservation;
    try {
      reservation = await reserve(choice);
    } catch (error) {
      const cheaper = error?.code === "AI_BUDGET_EXCEEDED" ? cheaperChoice(choice) : null;
      if (!cheaper) throw error;
      choice = cheaper;
      reservation = await reserve(choice);
    }
    const { requestId } = reservation;
    const { model, effort, maxTokens } = choice;

    let stream;
    try {
      stream = await anthropic.messages.create({
        model,
        max_tokens: maxTokens,
        thinking: { type: "adaptive" },
        output_config: { effort },
        system: systemFor(model),
        messages: anthropicMessages,
        stream: true,
      }, { signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) });
    } catch (error) {
      if ([400, 401, 403, 429].includes(error?.status)) await releaseUsage({ requestId });
      else await markUsageUncertain({ requestId });
      throw error;
    }


    // Kad učenik prekine odgovor, ostatak se pročita bez slanja. Tako se obračuna stvarna
    // potrošnja, a rezervacija ne ostaje zauzeta do kraja mjeseca. after() drži funkciju živom.
    let cancelled = false;
    let markSettled;
    let answer = "";
    after(new Promise((resolve) => { markSettled = resolve; }));
    const readableStream = new ReadableStream({
      async start(controller) {
        const send = (text) => {
          if (!cancelled) controller.enqueue(textEvent(text));
        };
        let usage = null;
        let finalUsageReceived = false;
        try {
          for await (const event of stream) {
            if (event.type === "message_start" && event.message?.usage) usage = { ...event.message.usage };
            if (event.type === "message_delta" && event.usage) {
              // Završni događaj smije imati null za polja koja je početni već javio.
              const known = Object.entries(event.usage).filter(([, value]) => value != null);
              usage = { ...usage, ...Object.fromEntries(known) };
              finalUsageReceived = true;
            }
            if (event.type === "content_block_delta" && event.delta?.text) {
              answer += event.delta.text;
              send(event.delta.text);
            }
            if (event.type === "message_delta" && event.delta?.stop_reason === "end_turn") {
              const cited = citedSources(answer, sources);
              if (cited) send(cited);
            }
            if (event.type === "message_delta" && event.delta?.stop_reason === "refusal") send(AI_REFUSED_MESSAGE);
            if (event.type === "message_delta" && event.delta?.stop_reason === "max_tokens") send(`\n\n${AI_CUT_OFF_MESSAGE}`);
          }
          if (finalUsageReceived) await completeUsage({ requestId, model, usage });
          else {
            // Istek vremena završava petlju bez iznimke.
            await markUsageUncertain({ requestId });
            send(`\n\n${AI_INTERRUPTED_MESSAGE}`);
          }
          if (!cancelled) controller.close();
        } catch (error) {
          await markUsageUncertain({ requestId }).catch(() => {});
          if (!cancelled) controller.error(error);
        } finally {
          markSettled();
        }
      },
      cancel() {
        cancelled = true;
      },
    });

    return new Response(readableStream, { headers: SSE_HEADERS });
  } catch (err) {
    console.error("[ai] Error:", err);
    if (err?.code === 'AI_BUDGET_EXCEEDED') return NextResponse.json({ error: AI_LIMIT_MESSAGE, code: err.code }, { status: 429 });
    return NextResponse.json({ error: "AI request unavailable" }, { status: 503 });
  }
}
