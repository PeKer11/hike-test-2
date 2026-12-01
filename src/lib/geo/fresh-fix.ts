import type { Coordinates } from "@/lib/types";

/** Fixes worse than this are not trusted to move a start the walker already has. */
const MAX_ACCURACY_M = 100;

/**
 * One fresh GPS reading, for "from where I am" when the start is already the walker's own position.
 * Never asks for permission (only called once location was allowed) and never waits more than `timeoutMs`:
 * null means "keep the start you have".
 */
export function readFreshPosition(timeoutMs = 4_000): Promise<Coordinates | null> {
  const geo = typeof navigator !== "undefined" ? navigator.geolocation : undefined;
  if (!geo || typeof geo.getCurrentPosition !== "function") return Promise.resolve(null);
  return new Promise((resolve) => {
    let done = false;
    const finish = (value: Coordinates | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    try {
      geo.getCurrentPosition(
        (pos) => {
          const { latitude: lat, longitude: lng, accuracy } = pos.coords;
          const ok = Number.isFinite(lat) && Number.isFinite(lng) && Number.isFinite(accuracy) && accuracy <= MAX_ACCURACY_M;
          finish(ok ? { lat, lng } : null);
        },
        () => finish(null),
        { enableHighAccuracy: true, maximumAge: 10_000, timeout: timeoutMs },
      );
    } catch {
      finish(null);
    }
  });
}
