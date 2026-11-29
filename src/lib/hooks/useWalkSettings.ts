"use client";

import { useCallback, useEffect, useState } from "react";

import {
  clampPaceCheckInterval,
  clampDeviationDistance,
  DEFAULT_WALK_SETTINGS,
  toCalloutLevel,
  toDeviationResponseMode,
  toLearningConsent,
  toUiLanguageSetting,
  toPaceResponseMode,
  toRouteOrderMode,
  type WalkSettings,
} from "@/lib/types/walk-settings";

const WALK_SETTINGS_STORAGE_KEY = "walk-settings";

/**
 * A stored blob is not necessarily one this version wrote — the key has been
 * in localStorage since before the pace modes were split out of a single
 * `paceCheckEnabled` boolean, so the parse is deliberately untyped and every
 * field is re-derived rather than trusted. `toPaceResponseMode` is where the
 * old flag is honoured.
 */
function sanitizeSettings(
  candidate: (Partial<WalkSettings> & { paceCheckEnabled?: unknown }) | null | undefined,
): WalkSettings {
  const learningConsent = toLearningConsent(candidate?.learningConsent);
  return {
    fastPaceMode: toPaceResponseMode(
      candidate?.fastPaceMode,
      candidate?.paceCheckEnabled,
    ),
    slowPaceMode: toPaceResponseMode(
      candidate?.slowPaceMode,
      candidate?.paceCheckEnabled,
    ),
    deviationMode: toDeviationResponseMode(candidate?.deviationMode),
    // A blob written before this flag existed predates the heading-continued
    // rebuild entirely, so a missing field is not an opt-out from anything —
    // it fills in as the default, same reasoning as history persistence below.
    continueHeadingOnSilence:
      typeof candidate?.continueHeadingOnSilence === "boolean"
        ? candidate.continueHeadingOnSilence
        : DEFAULT_WALK_SETTINGS.continueHeadingOnSilence,
    // A blob written before this flag existed has no opinion on it, and the
    // behaviour it was written under was "resume automatically" — so a missing
    // field has to fill in as true, not false.
    autoResumeAfterRebuild:
      typeof candidate?.autoResumeAfterRebuild === "boolean"
        ? candidate.autoResumeAfterRebuild
        : DEFAULT_WALK_SETTINGS.autoResumeAfterRebuild,
    paceCheckIntervalMs: clampPaceCheckInterval(
      typeof candidate?.paceCheckIntervalMs === "number"
        ? candidate.paceCheckIntervalMs
        : DEFAULT_WALK_SETTINGS.paceCheckIntervalMs,
    ),
    deviationDistanceM: clampDeviationDistance(
      typeof candidate?.deviationDistanceM === "number"
        ? candidate.deviationDistanceM
        : DEFAULT_WALK_SETTINGS.deviationDistanceM,
    ),
    // Learning needs an explicit yes: blobs from before the consent screen
    // (flag true, consent missing) come back off and get asked.
    learningConsent,
    preferenceLearningEnabled:
      learningConsent === "granted" && candidate?.preferenceLearningEnabled !== false,
    uiLanguage: toUiLanguageSetting(candidate?.uiLanguage),
    // A blob written before this flag existed predates persisted history
    // altogether, so there is nothing stored that a missing field could be an
    // opt-out from — it fills in as the default like a brand-new walker's.
    historyPersistenceEnabled:
      typeof candidate?.historyPersistenceEnabled === "boolean"
        ? candidate.historyPersistenceEnabled
        : DEFAULT_WALK_SETTINGS.historyPersistenceEnabled,
    // Older blobs have no level: they get the default, "normal".
    calloutLevel: toCalloutLevel(candidate?.calloutLevel),
    // Only an explicit true opts in; a missing or odd value is off.
    socialSharingEnabled: candidate?.socialSharingEnabled === true,
    // Missing counts as on: only an explicit "no" stops the question.
    askStopFeedback: candidate?.askStopFeedback !== false,
    stopSuggestionMode: candidate?.stopSuggestionMode === "ask" ? "ask" : "propose",
    routeOrderMode: toRouteOrderMode(candidate?.routeOrderMode),
  };
}

function readStoredSettings(): WalkSettings {
  if (typeof window === "undefined") {
    return DEFAULT_WALK_SETTINGS;
  }

  try {
    const raw = window.localStorage.getItem(WALK_SETTINGS_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_WALK_SETTINGS;
    }

    const parsed = JSON.parse(raw) as Partial<WalkSettings> & {
      paceCheckEnabled?: unknown;
    };
    // A blob from before the consent screen that explicitly switched learning off
    // already said no: that is "declined" (do not re-ask). true / missing is
    // unset. Only for stored blobs: in live state `false` + unset is just the
    // default and must stay unset.
    const migrated =
      toLearningConsent(parsed?.learningConsent) === "unset" &&
      parsed?.preferenceLearningEnabled === false
        ? { ...parsed, learningConsent: "declined" as const }
        : parsed;
    return sanitizeSettings(migrated);
  } catch {
    return DEFAULT_WALK_SETTINGS;
  }
}

export function useWalkSettings(): {
  settings: WalkSettings;
  setSettings: (partial: Partial<WalkSettings>) => void;
  /** False until the stored blob has been read (first client render). */
  loaded: boolean;
} {
  const [loaded, setLoaded] = useState(false);
  // The server has no localStorage, so it can only ever render the defaults.
  // Reading the stored blob during the first client render would therefore make
  // hydration disagree with the server-rendered markup — and the settings panel
  // renders the stored values as *text* ("On — …" / "Off — …"), which is the
  // mismatch React throws on rather than silently patches. So the first render
  // matches the server, and the stored settings land immediately after mount.
  const [settings, setSettingsState] = useState<WalkSettings>(
    DEFAULT_WALK_SETTINGS,
  );

  useEffect(() => {
    const stored = readStoredSettings();
    setSettingsState((current) =>
      // A walker who changed a setting before this effect ran owns the value;
      // don't stomp it with what was on disk at mount.
      current === DEFAULT_WALK_SETTINGS ? stored : current,
    );
    setLoaded(true);
  }, []);

  const setSettings = useCallback((partial: Partial<WalkSettings>) => {
    setSettingsState((current) => {
      const next = sanitizeSettings({
        ...current,
        ...partial,
      });

      if (typeof window !== "undefined") {
        // Blocked or full storage must not stop the new value from taking effect
        // in memory (the consent screen would otherwise never close).
        try {
          window.localStorage.setItem(
            WALK_SETTINGS_STORAGE_KEY,
            JSON.stringify(next),
          );
        } catch {
          // keep the in-memory setting
        }
      }

      return next;
    });
  }, []);

  return { settings, setSettings, loaded };
}
