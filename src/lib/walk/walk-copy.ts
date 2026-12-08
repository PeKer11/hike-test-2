/**
 * Every user-facing string on the live-walk screen, in one place so a Hebrew
 * (or any other) translation can replace this file's contents without touching
 * components. Strings that carry a value are small functions, not templates.
 */
import type { AttractionCategory } from "@/lib/types";
import { convertKm, formatDistance, formatShortDistance, speedUnitLabel } from "@/lib/utils/geo";
import { getUnits } from "@/lib/utils/units";
import { discoveryCopy, discoveryText } from "@/lib/walk/discovery-copy";
import type { Relation } from "@/lib/walk/poi-relation";

const COMPASS_POINTS = [
  "north",
  "north-east",
  "east",
  "south-east",
  "south",
  "south-west",
  "west",
  "north-west",
] as const;

/** Nearest 10 m, never "0 m": a walker cannot act on finer than that. */
function roundedMeters(meters: number): string {
  if (getUnits() === "miles") return formatDistance(meters, "en", "miles");
  return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
}

/** A short way in the walker's unit ("120 m" or "400 ft"). */
function near(meters: number, lang: "en" | "he"): string {
  if (!Number.isFinite(meters)) return `${meters} ${lang === "he" ? "מ׳" : "m"}`;
  return formatShortDistance(meters, lang, getUnits());
}

/** A walking speed, given in km/h, in the walker's unit. */
export function spd(kmh: number, lang: "en" | "he"): string {
  const units = getUnits();
  return `${units === "miles" ? Number(convertKm(kmh, units).toFixed(1)) : kmh} ${speedUnitLabel(lang, units)}`;
}

export const walkCopy = {
  /** Discovery callouts, tier badges, direction options (EN + HE tables). */
  discovery: { ...discoveryCopy, text: discoveryText },
  hud: {
    details: "Details",
    endWalk: "End walk",
    detailsTitle: "Walk details",
    /** The sheet's own words (the English strings above stay the default). */
    sheet: {
      en: {
        details: "Details",
        handle: "Expand or collapse",
        endWalk: "End walk",
        endConfirm: "End walk?",
        nextStop: "Next stop",
        stopOf: (index: number, total: number) => `Stop ${index} of ${total}`,
        minUnit: "min",
        ends: "ends",
        overBudget: (min: number) => `+${min} min over plan`,
        upcoming: "Coming up",
        sections: { walk: "The walk", conditions: "Conditions", places: "Places around", display: "Display", about: "About the map" },
        backToPlan: "Back to previous plan",
        backToWalk: "Back to walk",
        backToMap: "Back to map",
        ask: "Ask Traike…",
        arrive: "Arrive",
        explore: "What's around",
        accessLine: { stroller: "Stroller route: no steps", wheelchair: "Wheelchair route: no steps" },
        accessRemembered: { stroller: "I remembered you have a stroller", wheelchair: "I remembered you use a wheelchair" },
        accessOff: "Turn off",
        accessForget: "Turn off and forget",
        accessKeep: "Keep",
        accessOffNotice: { stroller: "Stroller mode is off from now on", wheelchair: "Wheelchair mode is off from now on" },
        accessForgetFailed: "Turned off, but I couldn't forget it. You can delete it under Me.",
      },
      he: {
        details: "פרטים",
        handle: "הרחבה או כיווץ",
        endWalk: "סיום הליכה",
        endConfirm: "לסיים את ההליכה?",
        nextStop: "התחנה הבאה",
        stopOf: (index: number, total: number) => `תחנה ${index} מתוך ${total}`,
        minUnit: "דק׳",
        ends: "סיום",
        overBudget: (min: number) => `+${min} דק׳ מעבר לתכנון`,
        upcoming: "בהמשך",
        sections: { walk: "ההליכה", conditions: "תנאים", places: "מקומות סביבי", display: "תצוגה", about: "על המפה" },
        backToPlan: "חזרה לתכנון הקודם",
        backToWalk: "חזרה להליכה",
        backToMap: "חזרה למפה",
        ask: "שאלו את Traike…",
        arrive: "הגעה",
        explore: "מה יש סביבי",
        accessLine: { stroller: "מסלול לעגלה: בלי מדרגות", wheelchair: "מסלול לכיסא גלגלים: בלי מדרגות" },
        accessRemembered: { stroller: "זכרתי שיש לכם עגלה", wheelchair: "זכרתי שאתם עם כיסא גלגלים" },
        accessOff: "לכבות",
        accessForget: "לכבות ולשכוח",
        accessKeep: "להשאיר",
        accessOffNotice: { stroller: "מעכשיו בלי מצב עגלה", wheelchair: "מעכשיו בלי מצב כיסא גלגלים" },
        accessForgetFailed: "כיביתי, אבל לא הצלחתי לשכוח. אפשר למחוק ב״אני״.",
      },
    },
    /** The GPS chip: shown only while the position is still being found or is weak. */
    gps: {
      en: { searching: "Finding your location…", weak: "Weak GPS", denied: "Location is off. Allow it in your browser settings." },
      he: { searching: "מאתר מיקום…", weak: "GPS חלש", denied: "המיקום כבוי. אפשר אותו בהגדרות הדפדפן." },
    },
  },
  /** The result line on the walk sheet after a rebuild (added, nothing fit, failed). */
  notice: {
    en: {
      added: (name: string, min: number) => `Added: ${name}${min > 0 ? ` · +${min} min` : ""}`,
      undo: "Undo",
      removed: (names: string) => `Removed: ${names}`,
      removedNoStops: (names: string) => `Removed: ${names}. A short walk with no stops instead.`,
      removeFailed: "Couldn't remove that stop. The walk stays as it was.",
      carryOn: "Carrying on your way",
      nothingFit: "No place fits the time that is left",
      shortened: (n: number, min: number) => `Shortened: ${n} stop${n === 1 ? "" : "s"} fewer · about ${min} min left`,
      lengthened: (n: number, min: number) => `Lengthened: ${n} stop${n === 1 ? "" : "s"} more · about ${min} min left`,
      noShorterRoute: "Couldn't shorten it further. You can head back from the chat.",
      shortenedWithout: (name: string, min: number) => `Shortened: without ${name} · about ${min} min left`,
      shortenedSwapped: (name: string, min: number) => `Shortened: a nearer place instead of ${name} · about ${min} min left`,
      gone: "That place is no longer within reach",
      replanFailed: "Couldn't update your route just now. Staying on the current one.",
      manualResume: "We reshaped your walk for your pace. Take a look, then press Start Walk.",
      noShorter: "Couldn't find a shorter way back from here.",
      stillUpdating: "Still updating your route. Try again in a moment.",
      // "Back to my route": every way a tap can end says so on the sheet (rejoin.ts, RejoinOutcome).
      wayBackDrawn: (m: number) => `Way back drawn. Follow the green line (${near(m, "en")}).`,
      wayBackDrawnFar: (m: number) => `Way back drawn (${near(m, "en")}). Walk to the road first, then follow the green line.`,
      wayBackBusy: "Still finding the way back…",
      wayBackStale: "Waiting for a fresh GPS fix. Tap again in a moment.",
      wayBackFailedOptions: "No street way back found. Finding other ways for you…",
      wayBackFailedRebuild: "No street way back found. Rebuilding your route from here.",
      wayBackFarRebuild: "You're far from the route. Rebuilding it from here.",
      wayBackRebuild: "Rebuilding your route from here.",
    },
    he: {
      added: (name: string, min: number) => `נוסף: ${name}${min > 0 ? ` · +${min} דק׳` : ""}`,
      undo: "ביטול",
      removed: (names: string) => `הוסר: ${names}`,
      removedNoStops: (names: string) => `הוסר: ${names}. במקומו, הליכה קצרה בלי עצירות.`,
      removeFailed: "לא הצלחנו להסיר את העצירה. ההליכה נשארת כמו שהייתה.",
      carryOn: "ממשיכים בדרך שלכם",
      nothingFit: "לא נמצא מקום שנכנס בזמן שנשאר",
      shortened: (n: number, min: number) => `קוצר: ${n === 1 ? "עצירה אחת פחות" : `${n} עצירות פחות`} · נשארו כ-${min} דק׳`,
      lengthened: (n: number, min: number) => `הוארך: ${n === 1 ? "עצירה אחת יותר" : `${n} עצירות יותר`} · נשארו כ-${min} דק׳`,
      noShorterRoute: "אי אפשר לקצר יותר. אפשר לחזור הביתה מהצ׳אט.",
      shortenedWithout: (name: string, min: number) => `קוצר: בלי ${name} · נשארו כ-${min} דק׳`,
      shortenedSwapped: (name: string, min: number) => `קוצר: מקום קרוב יותר במקום ${name} · נשארו כ-${min} דק׳`,
      gone: "המקום כבר לא בהישג יד",
      replanFailed: "לא הצלחנו לבנות מסלול מעודכן. ממשיכים במסלול הנוכחי.",
      manualResume: "התאמנו את ההליכה לקצב שלכם. הציצו, ולחצו על התחלה.",
      noShorter: "לא מצאנו דרך קצרה יותר חזרה מכאן.",
      stillUpdating: "המסלול עדיין מתעדכן. נסו שוב בעוד רגע.",
      wayBackDrawn: (m: number) => `סימנו את הדרך חזרה. לכו לפי הקו הירוק (${near(m, "he")}).`,
      wayBackDrawnFar: (m: number) => `סימנו את הדרך חזרה (${near(m, "he")}). קודם לכו אל הכביש, ואז לפי הקו הירוק.`,
      wayBackBusy: "עדיין מחפשים דרך חזרה…",
      wayBackStale: "ממתינים לקליטת GPS עדכנית. נסו שוב בעוד רגע.",
      wayBackFailedOptions: "לא נמצאה דרך חזרה ברחובות. מחפשים לכם דרכים אחרות…",
      wayBackFailedRebuild: "לא נמצאה דרך חזרה ברחובות. בונים מחדש את המסלול מכאן.",
      wayBackFarRebuild: "אתם רחוקים מהמסלול. בונים אותו מחדש מכאן.",
      wayBackRebuild: "בונים מחדש את המסלול מכאן.",
    },
  },
  stats: {
    pace: "Walking pace",
    paceUnit: "km/h",
    paused: "Paused",
    unknown: "—",
    timeToFinish: "Left, with visits",
    timeUnit: "min",
    distanceToFinish: "Distance to finish",
    distanceUnit: "km",
  },
  statsHe: {
    pace: "קצב הליכה",
    paceUnit: 'קמ"ש',
    paused: "עומדים",
    unknown: "—",
    timeToFinish: "כולל ביקורים",
    timeUnit: "דק׳",
    distanceToFinish: 'ק"מ לסיום',
    distanceUnit: 'ק"מ',
  },
  // "Continue, avoid alleys" at sunset. The check reads alleys, closed ways and house steps, not street lights: never promise light.
  lit: {
    en: {
      title: (extraMin: number) => `Moved to a way with fewer alleys${extraMin > 0 ? ` (+${extraMin} min)` : ""}`,
      keep: "Keep",
      restore: "Back to the previous way",
      none: "Found no way with fewer alleys. Staying on this one.",
      unchecked: "Couldn't check the streets ahead for alleys. Staying on this route.",
    },
    he: {
      title: (extraMin: number) => `עברנו לדרך עם פחות סמטאות${extraMin > 0 ? ` (‎+${extraMin} דק׳)` : ""}`,
      keep: "להישאר",
      restore: "חזרה לדרך הקודמת",
      none: "לא מצאנו דרך עם פחות סמטאות. ממשיכים במסלול הזה.",
      unchecked: "לא הצלחנו לבדוק אם יש סמטאות בהמשך. ממשיכים במסלול הזה.",
    },
  },
  pace: {
    en: {
      slowTitle: "You're going slower than planned",
      slowAction: "Show shorter route",
      slowKeepStops: "Keep all stops",
      fastTitle: "You're at a great pace!",
      fastAction: "Extend the hike",
      dismiss: "Dismiss",
      // The "ask" setting's standing question (same wording the old banner used).
      askStill: "You've been still for a while. Planning to keep going at this rate?",
      askSlow: "You're walking slower than planned. Do you plan to speed back up?",
      askFast: "You're ahead of plan. Want to add another stop?",
      askSlowConfirm: "Adjust my route",
      askFastConfirm: "Add a stop",
      askSlowDismiss: "I'll speed up",
      askFastDismiss: "No, keep it as is",
      askMoreTime: "Give me more time",
    },
    he: {
      slowTitle: "אתם הולכים לאט מהמתוכנן",
      slowAction: "להציג מסלול קצר יותר",
      slowKeepStops: "לשמור את כל העצירות",
      fastTitle: "הקצב שלכם מעולה!",
      fastAction: "להאריך את ההליכה",
      dismiss: "סגירה",
      askStill: "עמדתם זמן מה. מתכוונים להמשיך בקצב הזה?",
      askSlow: "אתם הולכים לאט מהמתוכנן. מתכוונים להאיץ?",
      askFast: "אתם לפני הזמן. להוסיף עוד עצירה?",
      askSlowConfirm: "להתאים את המסלול",
      askFastConfirm: "להוסיף עצירה",
      askSlowDismiss: "אאיץ",
      askFastDismiss: "לא, להשאיר כמו שזה",
      askMoreTime: "לתת לי עוד זמן",
    },
  },
  /** The card and messages around a route update in the middle of a walk. */
  rebuild: {
    en: {
      updating: "Updating your route…",
      slow: "Still working, this one is slow.",
      keep: "Keep my current route",
      cancelled: "Kept your current route.",
      failed: "Couldn't build an updated route just now — keeping you on your current one.",
      manualResume: "We reshaped your walk for your pace. Take a look, then press Start Walk when you're ready.",
      pinnedWarning: (min: number) =>
        `At your current pace you probably won't reach every pinned stop within the remaining ${min} min. Keep going anyway, add time, or unpin a stop.`,
    },
    he: {
      updating: "מעדכנים את המסלול…",
      slow: "עדיין עובדים על זה, זה לוקח יותר זמן.",
      keep: "להישאר במסלול הנוכחי",
      cancelled: "נשארנו במסלול הנוכחי.",
      failed: "לא הצלחנו לבנות מסלול מעודכן כרגע. ממשיכים במסלול הנוכחי.",
      manualResume: "התאמנו את ההליכה לקצב שלכם. הציצו, ולחצו על התחלה כשתהיו מוכנים.",
      pinnedWarning: (min: number) =>
        `בקצב הנוכחי כנראה לא תגיעו לכל העצירות שננעלו בתוך ${min} הדקות שנשארו. אפשר להמשיך בכל זאת, להוסיף זמן, או לבטל נעילה של עצירה.`,
    },
  },
  offRoute: {
    title: "You're off the route",
    // The question the "ask" setting poses: same wording the old banner used.
    askTitle: "You've gone off the planned route",
    showWayBack: "Back to my route",
    replan: "Best route from here",
    dismiss: "I know where I'm going",
    talk: "Tell me what you want",
    findingWay: "Finding the way back…",
    wayBackFailed: "Couldn't find a way back just now. Re-plan from here?",
  },
  /** "Best route from here": keep the stop order or let Traike re-order (small question + the setting's labels). */
  routeOrder: {
    en: {
      title: "Which order for your stops?",
      keep: "Keep my stop order",
      reorder: "Let Traike re-order for the shortest route",
      cancel: "Cancel",
      setting: "When I tap \"Best route from here\"",
      ask: "Ask each time",
      keepOption: "Keep my stop order",
      reorderOption: "Re-order for the shortest route",
    },
    he: {
      title: "באיזה סדר לעבור בעצירות?",
      keep: "לשמור על סדר העצירות שלי",
      reorder: "שטרייק יסדר מחדש למסלול הקצר ביותר",
      cancel: "ביטול",
      setting: "כשאני לוחץ על \"המסלול הכי טוב מכאן\"",
      ask: "לשאול אותי כל פעם",
      keepOption: "לשמור על סדר העצירות שלי",
      reorderOption: "לסדר מחדש למסלול הקצר ביותר",
    },
  },
  /** The "you have arrived" card: shown once the route is walked and every stop is visited. */
  finished: {
    en: { title: "You've reached the end of your route", finish: "Finish walk", keep: "Keep walking" },
    he: { title: "הגעתם לסוף המסלול", finish: "סיום הליכה", keep: "ממשיכים ללכת" },
  },
  /** The plan assumes a much slower pace than the walker is really walking: offer to plan at the real one. */
  paceMismatch: {
    en: {
      title: (kmh: number) => `You're walking about ${spd(kmh, "en")}`,
      body: (plannedKmh: number) => `Your plan assumes ${spd(plannedKmh, "en")}.`,
      update: (kmh: number) => `Plan at ${spd(kmh, "en")}`,
      updateAndLengthen: (kmh: number) => `Plan at ${spd(kmh, "en")} and lengthen the walk`,
      spare: (min: number) => `About ${min} min to spare at that pace.`,
      keep: (plannedKmh: number) => `Keep ${spd(plannedKmh, "en")}`,
    },
    he: {
      title: (kmh: number) => `אתם הולכים כ-${spd(kmh, "he")}`,
      body: (plannedKmh: number) => `התוכנית מניחה ${spd(plannedKmh, "he")}.`,
      update: (kmh: number) => `לתכנן לפי ${spd(kmh, "he")}`,
      updateAndLengthen: (kmh: number) => `לתכנן לפי ${spd(kmh, "he")} ולהאריך את ההליכה`,
      spare: (min: number) => `נשארו כ-${min} דק׳ פנויות בקצב הזה.`,
      keep: (plannedKmh: number) => `להישאר ב-${spd(plannedKmh, "he")}`,
    },
  },
  turn: {
    straight: (m: number) => `Keep straight, ${roundedMeters(m)}`,
    left: (m: number) => `Turn left, ${roundedMeters(m)}`,
    right: (m: number) => `Turn right, ${roundedMeters(m)}`,
    around: (m: number) => `Turn around, ${roundedMeters(m)}`,
    compass: (bearingDeg: number, m: number) =>
      `Head ${COMPASS_POINTS[Math.round((((bearingDeg % 360) + 360) % 360) / 45) % 8]}, ${roundedMeters(m)}`,
    // Appended to the card title once a direction is known.
    toGetBack: (instruction: string) => `${instruction} to get back on track`,
  },
  /** The big centred off-route card (the English strings match `offRoute`, which existing tests read). */
  offRouteCard: {
    en: {
      askTitle: "You've gone off the planned route",
      title: "You're off the route",
      meters: "m from the route",
      from: "from the route",
      back: "Back to my route",
      best: "Best route from here",
      talk: "Tell me what you want",
      dismiss: "I know where I'm going",
      finding: "Finding the way back…",
      autoReturn: "Returns to your route automatically if you do nothing",
      minimise: "Minimise",
      rebuildPill: "Rebuild route from here",
      pill: (m: number) => `Off route · ${near(m, "en")}`,
      hint: (kind: string, m: number, bearing: number) => {
        switch (kind) {
          case "straight": return `Keep straight, ${near(m, "en")}`;
          case "left": return `Turn left, ${near(m, "en")}`;
          case "right": return `Turn right, ${near(m, "en")}`;
          case "around": return `Turn around, ${near(m, "en")}`;
          default: return `Head ${COMPASS_POINTS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8]}, ${near(m, "en")}`;
        }
      },
    },
    he: {
      askTitle: "סטיתם מהמסלול",
      title: "אתם מחוץ למסלול",
      meters: "מ׳ מהמסלול",
      from: "מהמסלול",
      back: "חזרה למסלול",
      best: "המסלול הכי טוב מכאן",
      talk: "ספרו לי מה אתם רוצים",
      dismiss: "הכול בסדר, ממשיכים ככה",
      finding: "מחפשים דרך חזרה…",
      autoReturn: "אם לא תבחרו, תחזרו למסלול אוטומטית",
      minimise: "הקטנה",
      rebuildPill: "בנו מסלול מחדש מכאן",
      pill: (m: number) => `מחוץ למסלול · ${near(m, "he")}`,
      hint: (kind: string, m: number, bearing: number) => {
        const north = ["צפונה", "צפון-מזרחה", "מזרחה", "דרום-מזרחה", "דרומה", "דרום-מערבה", "מערבה", "צפון-מערבה"];
        switch (kind) {
          case "straight": return `המשיכו ישר, ${near(m, "he")}`;
          case "left": return `פנו שמאלה, ${near(m, "he")}`;
          case "right": return `פנו ימינה, ${near(m, "he")}`;
          case "around": return `הסתובבו, ${near(m, "he")}`;
          default: return `לכו ${north[Math.round((((bearing % 360) + 360) % 360) / 45) % 8]}, ${near(m, "he")}`;
        }
      },
    },
  },
  callout: {
    nextStop: "Next stop",
    osmBadge: "OSM",
    mappedBadge: "Mapped",
    relation: (relation: Relation): string => {
      switch (relation) {
        case "here":
          return "right here";
        case "ahead":
          return "ahead";
        case "left":
          return "on your left";
        case "right":
          return "on your right";
        case "behind":
          return "behind you";
      }
    },
    line: (categoryLabel: string, relationLabel: string, meters: number) =>
      `${categoryLabel} · ${relationLabel} · ${formatShortDistance(meters, "en", getUnits())}`,
    dismiss: "Dismiss",
  },
  visit: {
    title: "Would you like to visit?",
    detour: (minutes: number) => `≈ ${minutes} min detour and visit`,
    add: "Add to walk",
    notNow: "Not now",
  },
  scenery: {
    wood: "Wooded area (mapped)",
    park: "Park (mapped)",
    water: "Water (mapped)",
    beach: "Beach (mapped)",
    viewpoint: "Viewpoint (mapped)",
    other: "Green space (mapped)",
  },
  categories: {
    landmark: "Landmark",
    museum: "Museum",
    park: "Park",
    food: "Food & drink",
    viewpoint: "Viewpoint",
    religious: "Place of worship",
    shopping: "Shop",
    entertainment: "Entertainment",
    nature: "Nature",
    other: "Place",
  } satisfies Record<AttractionCategory, string>,
} as const;
