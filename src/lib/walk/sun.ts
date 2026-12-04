/**
 * Where the sun is, from the NOAA solar-position formulas. Pure arithmetic: no network, no clock.
 * Good to about a minute for sunrise and sunset, which is plenty for "is it dark enough to prefer lit streets".
 */

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const MS_PER_DAY = 86_400_000;
/** Sun centre at the horizon, with refraction and the sun's own radius. */
const HORIZON_DEG = -0.833;
/** Evening twilight is not dark yet: the night starts this long after sunset. */
export const NIGHT_AFTER_SUNSET_MIN = 30;

interface SunState {
  declRad: number;
  /** Equation of time, minutes. */
  eqTime: number;
}

function sunState(ms: number): SunState {
  const jd = ms / MS_PER_DAY + 2440587.5;
  const t = (jd - 2451545) / 36525;
  const l0 = (((280.46646 + t * (36000.76983 + t * 0.0003032)) % 360) + 360) % 360;
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const mr = m * RAD;
  const c =
    Math.sin(mr) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * mr) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * mr) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const lambda = (l0 + c - 0.00569 - 0.00478 * Math.sin(omega * RAD)) * RAD;
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = (eps0 + 0.00256 * Math.cos(omega * RAD)) * RAD;
  const declRad = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const y = Math.tan(eps / 2) ** 2;
  const l0r = l0 * RAD;
  const eqTime =
    4 *
    DEG *
    (y * Math.sin(2 * l0r) - 2 * e * Math.sin(mr) + 4 * e * y * Math.sin(mr) * Math.cos(2 * l0r) - 0.5 * y * y * Math.sin(4 * l0r) - 1.25 * e * e * Math.sin(2 * mr));
  return { declRad, eqTime };
}

/** Hour angle of the sun in degrees (0 at solar noon, positive in the afternoon) and its height above the horizon. */
function sunAt(ms: number, lat: number, lng: number): { hourAngleDeg: number; elevationDeg: number } {
  const { declRad, eqTime } = sunState(ms);
  const utcMin = (((ms % MS_PER_DAY) + MS_PER_DAY) % MS_PER_DAY) / 60_000;
  const solarMin = (((utcMin + eqTime + 4 * lng) % 1440) + 1440) % 1440;
  const hourAngleDeg = solarMin / 4 - 180;
  const latR = lat * RAD;
  const cosZenith = Math.sin(latR) * Math.sin(declRad) + Math.cos(latR) * Math.cos(declRad) * Math.cos(hourAngleDeg * RAD);
  return { hourAngleDeg, elevationDeg: 90 - Math.acos(Math.max(-1, Math.min(1, cosZenith))) * DEG };
}

/** Sunrise and sunset (ms since epoch) on the solar day that contains `ms` at this longitude; null in polar day or night. */
export function sunTimes(ms: number, lat: number, lng: number): { sunrise: number; sunset: number } | null {
  const approxNoon = Math.floor(ms / MS_PER_DAY) * MS_PER_DAY + MS_PER_DAY / 2 - (lng / 360) * MS_PER_DAY;
  const { declRad, eqTime } = sunState(approxNoon);
  const latR = lat * RAD;
  const cosHa = (Math.cos((90 - HORIZON_DEG) * RAD) - Math.sin(latR) * Math.sin(declRad)) / (Math.cos(latR) * Math.cos(declRad));
  if (cosHa < -1 || cosHa > 1) return null;
  const haDeg = Math.acos(cosHa) * DEG;
  const noonMin = 720 - 4 * lng - eqTime;
  const dayStart = Math.floor(approxNoon / MS_PER_DAY) * MS_PER_DAY;
  return {
    sunrise: dayStart + (noonMin - 4 * haDeg) * 60_000,
    sunset: dayStart + (noonMin + 4 * haDeg) * 60_000,
  };
}

/**
 * True from 30 minutes after sunset until sunrise, at this time and place. In polar day it is never night;
 * in polar night it always is.
 */
export function isNight(ms: number, lat: number, lng: number): boolean {
  const now = sunAt(ms, lat, lng);
  if (now.elevationDeg >= HORIZON_DEG) return false;
  // Evening (past solar noon): the sun must have been down for the whole twilight allowance.
  if (now.hourAngleDeg > 0) return sunAt(ms - NIGHT_AFTER_SUNSET_MIN * 60_000, lat, lng).elevationDeg < HORIZON_DEG;
  return true;
}
