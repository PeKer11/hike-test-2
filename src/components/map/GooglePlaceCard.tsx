"use client";

import { useEffect, useRef, useState } from "react";

import { BackIcon } from "@/components/ui/icons";
import { distanceM, namesOverlap } from "@/lib/places/match";

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY;

/* eslint-disable @typescript-eslint/no-explicit-any */
let loading: Promise<any> | null = null;

/** Loads the Maps JavaScript API once, only when a card is first opened. */
function loadGoogle(): Promise<any> {
  const w = window as any;
  if (w.google?.maps?.importLibrary) return Promise.resolve(w.google);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    // importLibrary only exists once Google's own callback has fired, not on script.onload.
    w.__traikeGoogleReady = () => resolve(w.google);
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(KEY ?? "")}&loading=async&v=weekly&callback=__traikeGoogleReady`;
    script.async = true;
    script.onerror = () => reject(new Error("Google Maps failed to load"));
    document.head.appendChild(script);
  });
  return loading;
}

const MATCH_RADIUS_M = 100;
const PLACE_ID = /^[A-Za-z0-9_-]{10,300}$/;

/**
 * Google's own Place Details card for a place found by name near a point: stars and review count first,
 * the reviews behind "See reviews" with a way back. Google draws and attributes the content; nothing
 * from it is stored or re-drawn on our map.
 */
/** What Leaflet's disableClickPropagation does, without importing Leaflet: it touches `window` on import, so a server render crashed. */
function keepOffTheMap(el: HTMLElement) {
  for (const type of ["mousedown", "touchstart", "dblclick", "contextmenu"]) el.addEventListener(type, stop);
  (el as HTMLElement & { _leaflet_disable_click?: boolean })._leaflet_disable_click = true;
}
const stop = (e: Event) => e.stopPropagation();

export function GooglePlaceCard({ name, lat, lng, placeId: knownId, startWithReviews = false }: { name: string; lat: number; lng: number; placeId?: string; startWithReviews?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [placeId, setPlaceId] = useState<string | null>(knownId ?? null);
  const [state, setState] = useState<"loading" | "ready" | "none" | "error">(knownId ? "ready" : "loading");
  const [showReviews, setShowReviews] = useState(startWithReviews);
  const [matchedName, setMatchedName] = useState<string | null>(null);

  useEffect(() => {
    if (!KEY || knownId) return;
    let alive = true;
    (async () => {
      try {
        const google = await loadGoogle();
        const { Place } = await google.maps.importLibrary("places");
        const { places } = await Place.searchByText({ textQuery: name, fields: ["id", "displayName", "location"], locationBias: { center: { lat, lng }, radius: 300 }, maxResultCount: 5 });
        if (!alive) return;
        const match = (places ?? []).find((p: any) => p.location && distanceM(lat, lng, p.location.lat(), p.location.lng()) <= MATCH_RADIUS_M && namesOverlap(name, p.displayName ?? ""));
        if (!match) return setState("none");
        setPlaceId(match.id);
        setMatchedName(match.displayName ?? null);
        setState("ready");
      } catch (error) {
        console.error("GooglePlaceCard", error);
        if (alive) setState("error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [name, lat, lng, knownId]);

  // A place id comes from Google, but it ends up in the DOM, so only the characters a real id has are let through.
  const safeId = placeId && PLACE_ID.test(placeId) ? placeId : null;

  useEffect(() => {
    const el = host.current;
    if (!safeId || !el) return;
    const card = document.createElement(showReviews ? "gmp-place-details" : "gmp-place-details-compact");
    card.setAttribute("style", "width:100%");
    const request = document.createElement("gmp-place-details-place-request");
    request.setAttribute("place", safeId);
    const parts = showReviews ? ["gmp-place-rating", "gmp-place-reviews"] : ["gmp-place-rating", "gmp-place-type", "gmp-place-attribution"];
    card.append(request, ...parts.map((t) => document.createElement(t)));
    el.replaceChildren(card);
  }, [safeId, showReviews]);

  if (!KEY) return null;
  return (
    // Clicks inside the card must not reach the map, or Leaflet closes the popup.
    <div
      ref={(el) => {
        if (el) keepOffTheMap(el);
      }}
      className="pt-1"
    >
      {state === "loading" ? <p className="text-[13px] text-charcoal/80">Loading Google rating…</p> : null}
      {state === "none" ? <p className="text-[13px] text-charcoal/80">No Google match for this place.</p> : null}
      {state === "error" || (placeId && !safeId) ? <p className="text-[13px] text-charcoal/80">Could not load Google reviews.</p> : null}
      {state === "ready" && matchedName ? <p className="text-[13px] text-charcoal/80">Google: {matchedName}</p> : null}
      {state === "ready" ? (
        <button type="button" className="mb-1 inline-flex items-center gap-1 text-[13px] underline" onClick={() => setShowReviews((v) => !v)}>
          {showReviews ? <BackIcon className="h-4 w-4" /> : null}
          {showReviews ? "Back" : "See reviews"}
        </button>
      ) : null}
      <div ref={host} style={{ minWidth: 260, maxHeight: 190, overflowY: "auto" }} />
    </div>
  );
}
