import "server-only";
import { createAdminClient } from "@/lib/supabase/server";

// Samo točno "true" uključuje bazu znanja. Uključiti tek nakon migracije i uvoza izvora.
export const isKnowledgeEnabled = () => process.env.AI_KNOWLEDGE_ENABLED === "true";

async function rpc(name, params) {
  const { data, error } = await createAdminClient().rpc(name, params);
  if (error) throw new Error(`AI knowledge unavailable: ${error.code || "RPC_ERROR"}`);
  return data;
}

const first = (rows) => rows?.[0] ?? null;

export const getTask = async (userId, taskId) => first(await rpc("kb_get_task", { p_user: userId, p_task_id: taskId }));
export const getAnswer = async (subject, key) => first(await rpc("kb_get_answer", { p_subject: subject, p_question_key: key }));
export const mentionsLockedTask = (userId, keys) => rpc("kb_mentions_locked_task", { p_user: userId, p_message_keys: keys });
export const search = (userId, subject, query) => rpc("kb_search", { p_user: userId, p_subject: subject, p_query: query, p_limit: 5 });
export const reportAnswer = (userId, answerId) => rpc("kb_report_answer", { p_user: userId, p_answer_id: answerId });
export const saveAnswer = (answer) =>
  rpc("kb_save_answer", {
    p_subject: answer.subject, p_task_id: answer.taskId ?? null, p_question: answer.question ?? null,
    p_question_key: answer.questionKey ?? null, p_answer: answer.text, p_writer: answer.writer, p_checker: answer.checker,
    p_agrees: answer.agrees, p_calculation: answer.calculation, p_sources: answer.sources,
  });
