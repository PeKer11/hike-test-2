import type { SupabaseClient } from "@supabase/supabase-js";

import { cleanUntrustedText } from "@/lib/llm/sanitize";

import { GOOGLE_PLACE_ID, isUnsafeMemoryText } from "./memory-proposal";

/**
 * Places the walker said they already walked (R6-4, table `walked_places`). A Google row keeps only the place id
 * (exempt from Google's caching ban): no name, no coordinates. An OSM row is "lat,lng" at 4 decimals; an area row a
 * normalised town or street name. Every read degrades to nothing when the table is missing (42P01): a chat never breaks.
 */
export type WalkedSource = "google" | "osm" | "area";
export type WalkedOrigin = "chat" | "walk_end" | "settings";

export interface WalkedPlace {
  id: string;
  source: WalkedSource;
  placeRef: string;
  label: string | null;
  walkedOn: string | null;
  createdAt: string;
}

const COLUMNS = "id, source, place_ref, label, walked_on, created_at";
const DAY_MS = 86_400_000;
const OSM_REF = /^-?\d{1,2}\.\d{4},-?\d{1,3}\.\d{4}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function toPlace(row: Record<string, unknown>): WalkedPlace | null {
  if (typeof row.id !== "string" || typeof row.place_ref !== "string" || !["google", "osm", "area"].includes(String(row.source))) return null;
  return {
    id: row.id,
    source: row.source as WalkedSource,
    placeRef: row.place_ref,
    label: typeof row.label === "string" ? row.label : null,
    walkedOn: typeof row.walked_on === "string" ? row.walked_on : null,
    createdAt: typeof row.created_at === "string" ? row.created_at : new Date(0).toISOString(),
  };
}

/** The walker's places, newest first: those walked in the last `days`, at most `limit`. Empty on any failure. */
export async function listWalkedPlaces(client: SupabaseClient, userId: string, now: Date, opts: { days?: number; limit?: number } = {}): Promise<WalkedPlace[]> {
  const days = opts.days ?? 90;
  const limit = opts.limit ?? 30;
  try {
    const since = new Date(now.getTime() - days * DAY_MS);
    const { data, error } = await client.from("walked_places").select(COLUMNS).eq("user_id", userId).order("created_at", { ascending: false }).limit(Math.max(limit, 100));
    if (error || !Array.isArray(data)) return [];
    return (data as Record<string, unknown>[])
      .map(toPlace)
      .filter((p): p is WalkedPlace => p !== null)
      .filter((p) => {
        const at = Date.parse(p.walkedOn ?? p.createdAt);
        return Number.isFinite(at) ? at >= since.getTime() : true;
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, limit);
  } catch {
    return [];
  }
}

export interface WalkedInput {
  source: WalkedSource;
  placeRef: string;
  label: string | null;
  walkedOn: string | null;
}

/** The body of a "remember this place" tap, checked as if it were hostile. */
export function cleanWalkedInput(raw: Record<string, unknown>): { ok: true; value: WalkedInput } | { ok: false; error: string } {
  const source = raw.source;
  if (source !== "google" && source !== "osm" && source !== "area") return { ok: false, error: "source must be google, osm or area" };
  const rawRef = typeof raw.placeRef === "string" ? raw.placeRef.trim() : "";
  const rawLabel = typeof raw.label === "string" ? cleanUntrustedText(raw.label, 120) : "";
  if (isUnsafeMemoryText(rawRef) || isUnsafeMemoryText(rawLabel)) return { ok: false, error: "not a place" };
  let placeRef = rawRef;
  if (source === "google" && !GOOGLE_PLACE_ID.test(rawRef)) return { ok: false, error: "bad place id" };
  if (source === "osm") {
    const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(rawRef);
    if (!m || Math.abs(Number(m[1])) > 90 || Math.abs(Number(m[2])) > 180) return { ok: false, error: "bad coordinates" };
    placeRef = `${Number(m[1]).toFixed(4)},${Number(m[2]).toFixed(4)}`;
    if (!OSM_REF.test(placeRef)) return { ok: false, error: "bad coordinates" };
  }
  if (source === "area") {
    placeRef = cleanUntrustedText(rawRef || rawLabel, 300).toLowerCase();
    if (!placeRef) return { ok: false, error: "empty place" };
  }
  const walkedOn = typeof raw.walkedOn === "string" && DATE.test(raw.walkedOn) && Number.isFinite(Date.parse(raw.walkedOn)) ? raw.walkedOn : null;
  // Google's terms: no names of Google places are kept. Others keep the walker's own words (or the OSM name).
  const label = source === "google" ? null : rawLabel || (source === "area" ? cleanUntrustedText(rawRef, 120) : null);
  return { ok: true, value: { source, placeRef, label: label || null, walkedOn } };
}

/** Writes places for the walker in one statement (their session, RLS). "missing" when the table is not there yet. */
export async function addWalkedPlaces(client: SupabaseClient, userId: string, places: WalkedInput[], origin: WalkedOrigin): Promise<"ok" | "missing" | "failed"> {
  const rows = places.map((place) => ({ user_id: userId, source: place.source, place_ref: place.placeRef, label: place.label, walked_on: place.walkedOn, origin }));
  const { error } = await client.from("walked_places").upsert(rows.length === 1 ? rows[0] : rows, { onConflict: "user_id,source,place_ref", ignoreDuplicates: true });
  if (!error) return "ok";
  return error.code === "42P01" || error.code === "PGRST205" ? "missing" : "failed";
}

export async function deleteWalkedPlace(client: SupabaseClient, userId: string, id: string): Promise<boolean> {
  const { error } = await client.from("walked_places").delete().eq("id", id).eq("user_id", userId);
  return !error;
}

/** "lat,lng" of an OSM row, for the distance filter. */
export function osmSpot(ref: string): { lat: number; lng: number } | null {
  const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(ref);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
}
