import { createClient } from "@supabase/supabase-js";

import { poiIdentityKeys } from "@/lib/preferences/poi-key";
import type { Coordinates } from "@/lib/types";

type Env = Record<string, string | undefined>;

/** What the walker's own history says about places, for the route features. Read only with learning consent. */
export interface WalkerFacts {
  vote(place: { name: string; coordinates: Coordinates }): -1 | 1 | undefined;
}

export function serviceClient(env: Env = process.env) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
}

export async function consented(db: NonNullable<ReturnType<typeof serviceClient>>, userId: string): Promise<boolean> {
  const { data, error } = await db.from("profiles").select("learning_consent").eq("id", userId).maybeSingle();
  return !error && data?.learning_consent === "granted";
}

/** Null without consent, a service role, or on any failure. */
export async function loadWalkerFacts(userId: string, env: Env = process.env): Promise<WalkerFacts | null> {
  try {
    const db = serviceClient(env);
    if (!db || !(await consented(db, userId))) return null;
    const { data } = await db.from("attraction_feedback").select("signal, osm_id, poi_name, lat, lng").eq("user_id", userId).in("signal", ["upvote", "downvote"]).not("poi_name", "is", null);
    const votes = new Map<string, -1 | 1>();
    for (const r of data ?? []) for (const k of poiIdentityKeys({ osmId: r.osm_id, name: r.poi_name, lat: Number(r.lat), lng: Number(r.lng) })) votes.set(k, r.signal === "upvote" ? 1 : -1);
    return { vote: (p) => poiIdentityKeys({ name: p.name, ...p.coordinates }).map((k) => votes.get(k)).find((v) => v !== undefined) };
  } catch {
    return null;
  }
}
