# Valhalla pilot 2026-12-04: verdict (Opus review)

**Verdict: Valhalla is not worth hosting for now.** The gate (≥ 50% fewer back-way metres at ≤ +8% length, medians) passes only overall for "day", and that pass is weak. Every city/profile cell fails.

Why the overall pass is weak:
- ORS already has few back-ways. The median is 29 m on a ~1.7 km walk, and 12 of 29 routes have 0 m.
- Valhalla "day" equals Valhalla default on back-way metres in 27 of 30 pairs, so the comfort options barely act. `alley_factor` 1 vs 20 changed 1 of 12 Pattaya routes.
- "Night" makes walks longer (+10% overall, +32% in Pattaya). That breaks the owner's "no forced longer walks".
- `edge.lit` is empty in these tiles, so "prefer lit streets" can't be checked or used.

What this means for P0/P1 (ORS + avoid_polygons):
- It stays the right path.
- The soft compare will fire on a minority of routes: the threshold is > 80 m or > 10% by day, and the ORS median is 29 m. That fits "no new problems".
- Jerusalem has the most back-ways (median 72 m).

Run setup:
- Local only, free.
- Tiles 1.2 GB in ~/Documents/test/valhalla-pilot (removable).
- ORS calls: 60, of which 31 were wasted on the retired api.openrouteservice.org URL (HTTP 410). The app already uses api.heigit.org.
- Sample routes (all 4 routers) are in `docs/valhalla-pilot-2026-12-04/*.geojson`. View them at geojson.io.

---

# Valhalla vs ORS back-alley pilot

## Method
- Valhalla 3.9.3 (pyvalhalla), tiles built from Thailand + Israel/Palestine Geofabrik PBFs (one run, 164 s, no admin/timezone/elevation). Service on 127.0.0.1:8002.
- 30 pairs, seed 42, 0.5-2 km straight line (haversine of the snapped points, so "km" IS the straight line), each point snapped with /locate (pedestrian). 12 Pattaya, 9 Tel Aviv, 9 Jerusalem.
- Routes: ORS foot-walking (https://api.heigit.org/openrouteservice, the old api.openrouteservice.org URL returns 410), Valhalla pedestrian default, day, night.
- All four routes measured identically: /trace_attributes, shape_match map_snap, search_radius 50, edge.use + edge.length + edge.lit. Back-way m = length on alley, driveway, parking_aisle, service_road.
- ORS calls: 31 wasted/diagnostic on the dead URL (all 410) + 29 real = 60. Pair 26 (shortest, 0.52 km) got no ORS call, so it is excluded from ORS comparisons (n/a).

## Per pair (back-way m / total length m)
| # | city | km | ors back/len m | default back/len m | day back/len m | night back/len m |
|---|---|---|---|---|---|---|
| 1 | Pattaya | 1.59 | 3/1906 | 21/3376 | 21/3334 | 21/3334 |
| 2 | Pattaya | 1.23 | 65/1591 | 0/1584 | 0/1584 | 0/1584 |
| 3 | Pattaya | 1.98 | 0/2479 | 0/3269 | 0/3269 | 0/3269 |
| 4 | Pattaya | 1.73 | 214/2581 | 126/2357 | 126/2860 | 126/2860 |
| 5 | Pattaya | 1.97 | 0/2243 | 0/3177 | 0/3177 | 0/3177 |
| 6 | Pattaya | 1.61 | 0/1636 | 0/1636 | 0/1641 | 0/1641 |
| 7 | Pattaya | 1.32 | 161/1690 | 161/1690 | 161/1690 | 161/1690 |
| 8 | Pattaya | 1.95 | 333/3064 | 68/2381 | 68/2381 | 68/3071 |
| 9 | Pattaya | 1.34 | 0/1474 | 0/1473 | 0/1498 | 0/2275 |
| 10 | Pattaya | 1.84 | 236/2886 | 204/2673 | 204/2673 | 204/2673 |
| 11 | Pattaya | 1.22 | 0/1713 | 0/1587 | 0/1713 | 0/1713 |
| 12 | Pattaya | 1.07 | 282/1848 | 0/1638 | 0/1638 | 0/1638 |
| 13 | TelAviv | 1.66 | 0/2077 | 0/2122 | 0/2190 | 0/2778 |
| 14 | TelAviv | 1.44 | 27/2020 | 75/1774 | 75/2017 | 0/3296 |
| 15 | TelAviv | 1.09 | 0/1410 | 0/1357 | 0/1412 | 0/2199 |
| 16 | TelAviv | 1.33 | 0/1797 | 0/1569 | 0/1797 | 0/1874 |
| 17 | TelAviv | 1.41 | 0/1685 | 0/1626 | 0/1704 | 0/1723 |
| 18 | TelAviv | 0.95 | 0/1047 | 0/1020 | 0/1089 | 0/1089 |
| 19 | TelAviv | 0.89 | 127/1092 | 54/1081 | 54/1081 | 54/1528 |
| 20 | TelAviv | 1.91 | 29/2618 | 29/2423 | 29/2554 | 29/4362 |
| 21 | TelAviv | 1.25 | 0/1507 | 0/1493 | 0/1653 | 0/1886 |
| 22 | Jerusalem | 1.5 | 96/2047 | 96/1852 | 96/1852 | 96/2090 |
| 23 | Jerusalem | 1.03 | 75/1323 | 75/1250 | 114/1349 | 75/1585 |
| 24 | Jerusalem | 0.67 | 44/868 | 44/854 | 44/881 | 44/860 |
| 25 | Jerusalem | 1.82 | 69/2432 | 0/2317 | 48/2272 | 48/2272 |
| 26 | Jerusalem | 0.52 | n/a | 0/741 | 0/741 | 0/754 |
| 27 | Jerusalem | 1.76 | 154/2086 | 121/2095 | 121/2095 | 32/2161 |
| 28 | Jerusalem | 1.36 | 0/1699 | 0/1694 | 0/1692 | 0/1694 |
| 29 | Jerusalem | 1.02 | 547/1404 | 0/1303 | 0/1303 | 0/1303 |
| 30 | Jerusalem | 1.18 | 37/1572 | 15/1433 | 35/1455 | 35/1453 |

- Pattaya day: n=12; median back-way ORS 34 m vs day 0 m (reduction 100%); median length ORS 1877 vs day 2047 m (+9.1%) -> FAIL
- Pattaya night: n=12; median back-way ORS 34 m vs night 0 m (reduction 100%); median length ORS 1877 vs night 2474 m (+31.8%) -> FAIL
- Pattaya: ORS had 0 back-way m in 5/12 pairs
- TelAviv day: n=9; median back-way ORS 0 m vs day 0 m (reduction nan%); median length ORS 1685 vs day 1704 m (+1.1%) -> FAIL
- TelAviv night: n=9; median back-way ORS 0 m vs night 0 m (reduction nan%); median length ORS 1685 vs night 1886 m (+11.9%) -> FAIL
- TelAviv: ORS had 0 back-way m in 6/9 pairs
- Jerusalem day: n=8; median back-way ORS 72 m vs day 46 m (reduction 36%); median length ORS 1636 vs day 1574 m (-3.8%) -> FAIL
- Jerusalem night: n=8; median back-way ORS 72 m vs night 40 m (reduction 45%); median length ORS 1636 vs night 1640 m (+0.2%) -> FAIL
- Jerusalem: ORS had 0 back-way m in 1/8 pairs
- ALL day: n=29; median back-way ORS 29 m vs day 0 m (reduction 100%); median length ORS 1713 vs day 1704 m (-0.5%) -> PASS
- ALL night: n=29; median back-way ORS 29 m vs night 0 m (reduction 100%); median length ORS 1713 vs night 1886 m (+10.1%) -> FAIL
- ALL: ORS had 0 back-way m in 12/29 pairs

warnings: {}
option_check: {"pattaya_pairs": 12, "routes_differ": 1, "backway_total_af1": 737, "backway_total_af20": 580}
ors_calls=29 stopped=False last_err=None

## Gate (day/night vs ORS: median back-way -50% or more AND median length at most +8%)
Overall: day PASS (median ORS 29 m -> 0 m, length -0.5%), night FAIL (length +10.1%).
Per city: all six city/profile cells FAIL. Pattaya day: back-way 34 -> 0 m but length +9.1%; night +31.8%. Tel Aviv: ORS median back-way already 0 (6/9 pairs), so no reduction is possible; night +11.9% length. Jerusalem: day -36% / night -45% back-way (short of 50%), length -3.8% / +0.2%.
Caveat on the overall PASS: it comes from medians of tiny numbers. The ORS median of 29 m is itself a few dozen metres, and Valhalla day equals default back-way in 27 of 30 pairs (in the other 3 it was slightly higher). The gain is mostly Valhalla's default already routing off alleys, not the day options. ORS had 0 back-way m in 12/29 pairs (Pattaya 5/12, Tel Aviv 6/9, Jerusalem 1/8).

## Option check
alley_factor 1 vs 20 on 12 Pattaya pairs changed only 1 route; total back-way 737 m -> 580 m. The option works but rarely bites. Valhalla returned no warnings; no option was rejected (alley_factor, driveway_factor, use_lit, use_living_streets, sidewalk_factor, walkway_factor). Unknown names are silently ignored, so "not rejected" is not proof they take effect.

## Caveats
- Map-snap misses: all 4 routes snapped (no failures), but ORS geometry on OSM may snap onto a parallel edge; back-way figures are +/- tens of metres.
- edge.lit returned 0 m for every route (lit tags absent in these tiles/cities, or not exposed), so use_lit effects could not be verified, and night differs mostly by longer detours.
- Night routes are often much longer (e.g. Tel Aviv #14 3296 vs 1774 m).
- Length/straight-line ratio > 1.8 (likely snap problems, e.g. gated compounds, private roads, or one-sided access; the pair endpoints may be inside enclosed areas):
  - #1 Pattaya 1.59 km: ors x1.20, default x2.12
- Only 30 pairs, one run; not statistically strong.
