/** The two place layers on the map. One choice each, the same while planning and while walking; both on by default. */
export type PlaceLayer = "places" | "rated";

const KEY: Record<PlaceLayer, string> = { places: "traike.layer.places.v1", rated: "traike.layer.rated.v1" };
/** The one switch there used to be; it meant the rated places. */
const OLD_RATED_KEY = "traike.topRated.v1";

export function loadLayer(layer: PlaceLayer): boolean {
  try {
    const saved = localStorage.getItem(KEY[layer]) ?? (layer === "rated" ? localStorage.getItem(OLD_RATED_KEY) : null);
    return saved !== "off";
  } catch {
    return true;
  }
}

export function saveLayer(layer: PlaceLayer, on: boolean): void {
  try {
    localStorage.setItem(KEY[layer], on ? "on" : "off");
  } catch {
    // Storage blocked: the choice just won't persist.
  }
}
