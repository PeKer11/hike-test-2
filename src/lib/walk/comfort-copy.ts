/** Words for the "way itself" setting and the one line in the plan summary. Physical traits only: no safety claims. */
export const comfortCopy = {
  en: {
    settingsTitle: "The way itself",
    levels: { shortest: "Shortest", balanced: "Balanced", main: "Main, lit streets" } as const,
    nightLit: "At night, prefer lit streets",
    skipped: (n: number, extraMin: number) =>
      `Skipped ${n === 1 ? "1 back alley" : `${n} back alleys`}${extraMin >= 1 ? ` (+${Math.round(extraMin)} min)` : ""}`,
    restore: "Back to the shortest way",
  },
  he: {
    settingsTitle: "הדרך עצמה",
    levels: { shortest: "הכי קצר", balanced: "מאוזן", main: "רחובות ראשיים ומוארים" } as const,
    nightLit: "בלילה להעדיף רחובות מוארים",
    skipped: (n: number, extraMin: number) =>
      `עקפנו ${n === 1 ? "סמטה אחת" : `${n} סמטאות`}${extraMin >= 1 ? ` (+${Math.round(extraMin)} דק׳)` : ""}`,
    restore: "לדרך הקצרה",
  },
} as const;
