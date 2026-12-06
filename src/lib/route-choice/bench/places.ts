/** Curated public Tel Aviv place names by kind, for the synthetic benchmark pairs. No user data, no coordinates. */
export const PLACES: Record<string, string[]> = {
  park: ["Yarkon Park", "Charles Clore Park", "Meir Park", "Independence Park", "Dubnov Garden", "Sarona Garden"],
  landmark: ["Jaffa Clock Tower", "Dizengoff Circle", "Rothschild Boulevard", "Old Jaffa Port", "Habima Square", "Great Synagogue"],
  museum: ["Eretz Israel Museum", "Tel Aviv Museum of Art", "ANU Museum", "Rubin Museum", "Palmach Museum", "Bialik House"],
  shopping: ["Carmel Market", "Levinsky Market", "Nachalat Binyamin", "Jaffa Flea Market", "Sarona Market", "Tel Aviv Port Market"],
  food: ["Abulafia Bakery", "Hummus Abu Hassan", "Miznon", "Cafe Mersand", "Dr. Shakshuka", "Sabich Frishman"],
  viewpoint: ["Azrieli Observatory", "Jaffa Hill Lookout", "Wishing Bridge", "Herbert Samuel Promenade", "Givat Aliyah Lookout"],
  lodging: ["Hotel Montefiore", "The Norman", "Hotel Rothschild 22"],
};

/** The i-th public name of a kind (wraps around). */
export const placeName = (kind: string, i: number): string => {
  const list = PLACES[kind] ?? PLACES.landmark;
  return list[((i % list.length) + list.length) % list.length];
};
