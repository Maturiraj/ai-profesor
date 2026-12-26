import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePro } from "@/lib/billing/requirePro";
import { isAiEndpointsEnabled } from "@/lib/config/featureFlags";
import { isKnowledgeEnabled, reportAnswer } from "../znanje/store";

const reply = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Prijava greške u spremljenom odgovoru. Bez teksta, samo oznaka odgovora. */
export async function POST(request) {
  if (!isAiEndpointsEnabled() || !isKnowledgeEnabled()) return reply({ error: "AI je privremeno nedostupan." }, 503);
  const denied = await requirePro(request, { source: "ai-prijava" });
  if (denied) return denied;
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return reply({ error: "Unauthorized" }, 401);

  const body = await request.json().catch(() => null);
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body?.answerId ?? "")) return reply({ error: "Invalid request" }, 400);
  try {
    // Isti odgovor i kad je već povučen, da se ne otkriva njegovo stanje.
    await reportAnswer(user.id, body.answerId);
    return reply({ ok: true });
  } catch {
    return reply({ error: "Prijava nije spremljena. Pokušaj ponovno." }, 503);
  }
}
