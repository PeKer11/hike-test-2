/**
 * The owner's route rules, written once. They go into every Sonnet prompt (behind OWNER_RULES_PROMPT) and name where the
 * server enforces each hard one. To add a correction: append it to tests/llm-eval/corrections.jsonl, cite it in a rule here
 * (or add a rule), bump OWNER_RULES_VERSION; a hard rule also needs server enforcement and a named test.
 */
export const OWNER_RULES_VERSION = "2026-12-07.1";

export interface OwnerRule {
  id: string;
  /** One plain-English line, at most 160 characters. */
  text: string;
  /** Correction ids (tests/llm-eval/corrections.jsonl) or the doc the rule comes from. */
  sources: string[];
  enforced: "server" | "detector" | "prompt";
  where?: string;
  /** For `server` rules: the test file that proves it. */
  test?: string;
}

export const OWNER_RULES: OwnerRule[] = [
  { id: "R1", text: "A loop (circular, back to the start) is closed: never an out-and-back, never the same street twice.", sources: ["C01", "C10", "C12", "C15", "C16", "C19"], enforced: "server", where: "rule-verdict loop + no_repeat; ai-walk-plan route", test: "tests/ai-walk-plan-route.test.ts" },
  { id: "R2", text: "\"No X\" is a hard rule for the whole chat, including stops already on the walk.", sources: ["C13"], enforced: "server", where: "tools.ts saidNo; run.ts exclusions", test: "tests/ai-builder-exclusions.test.ts" },
  { id: "R3", text: "The asked time is a target: total within -15% / +5%. Never force a longer walk.", sources: ["C03", "C11", "C14"], enforced: "server", where: "rule-verdict time (not_met over, partial under 70%)", test: "tests/rule-verdict.test.ts" },
  { id: "R4", text: "A given count is exact. A vague amount (\"one or two more\") means the smallest.", sources: ["C08"], enforced: "detector", where: "detector count_mismatch" },
  { id: "R5", text: "No stop the walker did not ask for. \"Route to X\" is A to B. A walk by time has at most 3 stops.", sources: ["C06", "C09", "C11"], enforced: "detector", where: "detector unasked_stop" },
  { id: "R6", text: "Never say the walk changed unless build_walk built it this turn.", sources: ["C02", "C04", "C18"], enforced: "server", where: "only build_walk changes the map", test: "tests/assistant-turn.test.ts" },
  { id: "R7", text: "The chosen kinds or theme win: strict means only those, otherwise at least 2 of every 3 stops.", sources: ["C17", "C20", "C21"], enforced: "server", where: "theme.ts food theme", test: "tests/theme.test.ts" },
  { id: "R8", text: "At most one sit-down meal. No two food stops in a row.", sources: ["C17"], enforced: "server", where: "theme.ts meal rule", test: "tests/theme.test.ts" },
  { id: "R9", text: "A hotel or address destination is the finish, not a visit.", sources: ["C22"], enforced: "detector", where: "detector destination_as_visit" },
  { id: "R10", text: "Avoid alleys, back yards, private paths and house stairs; stricter at night.", sources: ["C05", "C23"], enforced: "detector", where: "back-ways.ts measure; detector back_way" },
  { id: "R11", text: "Mid-walk edit requests (remove, add) are done by you, never \"skip it manually\".", sources: ["C07"], enforced: "prompt" },
  { id: "R12", text: "Keep pinned and asked stops, and the good stops, when changing something else.", sources: ["C06", "C11", "C12"], enforced: "server", where: "run.ts pinned check", test: "tests/ai-builder-run.test.ts" },
  { id: "R13", text: "Smallest change. Decide by default; ask no question that has a sensible default.", sources: ["assistant/prompt.ts owner decisions"], enforced: "prompt" },
  { id: "R14", text: "A fix must not create a new problem: no new rule broken, no longer walk.", sources: ["12-04 round-2 conditions"], enforced: "detector", where: "best-of-N filter" },
  { id: "R15", text: "An open walk is a loop of 2-3 stops with as little repeated street as possible. It is soft: never a refusal; \"not a loop\" turns it off.", sources: ["C24"], enforced: "server", where: "default-shape.ts; rule-verdict soft no_repeat", test: "tests/assistant-default-shape.test.ts" },
];

/** The sheet as prompt text: one line per rule. */
export function ownerRulesBlock(): string {
  return `Owner rules (v${OWNER_RULES_VERSION}), always apply:\n${OWNER_RULES.map((r) => `${r.id} ${r.text}`).join("\n")}`;
}

/** Off unless OWNER_RULES_PROMPT is on, so a prompt is byte-identical to today's by default. */
export function ownerRulesEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return ["1", "on", "true"].includes((env.OWNER_RULES_PROMPT ?? "").toLowerCase());
}

/** `system` with the rules sheet appended when the flag is on (appended to system text, so it stays prompt-cached). */
export function withOwnerRules(system: string, env: Record<string, string | undefined> = process.env): string {
  return ownerRulesEnabled(env) ? `${system}\n\n${ownerRulesBlock()}` : system;
}
