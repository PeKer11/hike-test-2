import type { Access } from "./access";
import { ACCESS_WORDS } from "./access-words";

/** Drop what is remembered about a stroller / wheelchair, with the same delete as "what I remember about you". False when any of it stayed. */
export async function forgetAccessFacts(mode: Access): Promise<boolean> {
  try {
    const res = await fetch("/api/standing-facts");
    if (!res.ok) return false;
    const facts = (await res.json()) as { id: string; text: string }[];
    const gone = await Promise.all(
      facts.filter((f) => ACCESS_WORDS[mode].test(f.text)).map((f) => fetch(`/api/standing-facts?id=${encodeURIComponent(f.id)}`, { method: "DELETE" })),
    );
    return gone.every((r) => r.ok);
  } catch {
    return false;
  }
}
