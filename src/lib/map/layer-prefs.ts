/**
 * The place layers on the map. One choice each, the same while planning and while walking. "places" and "rated" are
 * on by default; "all" (every place Google's search returned, not only the top-rated ones) is off until tapped.
 */
export type PlaceLayer = "places" | "rated" | "all";

const KEY: Record<PlaceLayer, string> = { places: "traike.layer.places.v1", rated: "traike.layer.rated.v1", all: "traike.layer.googleAll.v1" };
/** The one switch there used to be; it meant the rated places. */
const OLD_RATED_KEY = "traike.topRated.v1";

export function loadLayer(layer: PlaceLayer): boolean {
  try {
    const saved = localStorage.getItem(KEY[layer]) ?? (layer === "rated" ? localStorage.getItem(OLD_RATED_KEY) : null);
    return layer === "all" ? saved === "on" : saved !== "off";
  } catch {
    return layer !== "all";
  }
}

export function saveLayer(layer: PlaceLayer, on: boolean): void {
  try {
    localStorage.setItem(KEY[layer], on ? "on" : "off");
  } catch {
    // Storage blocked: the choice just won't persist.
  }
}
