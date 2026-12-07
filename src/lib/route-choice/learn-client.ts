/** The signals the app sends back about a compared build (ROUTE_TASTE_LEARN; the server checks the flag and consent). */
export type TasteSignal = "finished" | "dropped" | "comfort_revert";

/** Fire and forget; nothing without a build id (the server gives one only under ROUTE_TASTE_LEARN). */
export function sendTasteEvent(ref: string | null | undefined, kind: TasteSignal): void {
  if (!ref) return;
  void fetch("/api/route-taste", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ref, kind }), keepalive: true }).catch(() => undefined);
}
