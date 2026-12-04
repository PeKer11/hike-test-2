import json, math, random, time, statistics as st, urllib.request, urllib.error, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
V = "http://127.0.0.1:8002"
ENV = os.path.join(HERE, "../hiking-route-planner-redesign/.env.local")
BACK = {"alley", "driveway", "parking_aisle", "service_road"}
CITIES = [("Pattaya", 12, (12.915, 12.955, 100.865, 100.900)),
          ("TelAviv", 9, (32.055, 32.090, 34.765, 34.790)),
          ("Jerusalem", 9, (31.770, 31.790, 35.205, 35.230))]
OPTS = {
 "default": {},
 "day": {"alley_factor": 4, "driveway_factor": 8, "use_lit": 0.3, "use_living_streets": 0.6, "sidewalk_factor": 0.9},
 "night": {"alley_factor": 10, "driveway_factor": 15, "use_lit": 1, "use_living_streets": 0.3, "sidewalk_factor": 0.8, "walkway_factor": 1.5},
}
warnings_seen = {}

def post(path, body, timeout=60):
    req = urllib.request.Request(V + path, json.dumps(body).encode(), {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        try: return json.load(e)
        except Exception: return {"error": str(e)}

def hav(a, b):
    R = 6371000; p1, p2 = math.radians(a[0]), math.radians(b[0])
    dl = math.radians(b[1]-a[1]); dp = p2-p1
    h = math.sin(dp/2)**2 + math.cos(p1)*math.cos(p2)*math.sin(dl/2)**2
    return 2*R*math.asin(math.sqrt(h))

def snap(lat, lon):
    r = post("/locate", {"locations": [{"lat": lat, "lon": lon}], "costing": "pedestrian", "verbose": False})
    try:
        n = r[0]["edges"][0]
        return (n["correlated_lat"], n["correlated_lon"])
    except Exception:
        return None

def make_pairs():
    rnd = random.Random(42); out = []
    for city, n, (la0, la1, lo0, lo1) in CITIES:
        got = 0; tries = 0
        while got < n and tries < 2000:
            tries += 1
            a = snap(rnd.uniform(la0, la1), rnd.uniform(lo0, lo1))
            b = snap(rnd.uniform(la0, la1), rnd.uniform(lo0, lo1))
            if not a or not b: continue
            d = hav(a, b)
            if 500 <= d <= 2000:
                out.append({"city": city, "a": a, "b": b, "km": round(d/1000, 2)}); got += 1
    return out

def decode(s, prec=6):
    pts = []; i = lat = lon = 0; f = 10**prec
    while i < len(s):
        for k in (0, 1):
            sh = res = 0
            while True:
                b = ord(s[i]) - 63; i += 1
                res |= (b & 31) << sh; sh += 5
                if b < 32: break
            d = ~(res >> 1) if res & 1 else res >> 1
            if k == 0: lat += d
            else: lon += d
        pts.append((lat/f, lon/f))
    return pts

def vroute(a, b, name):
    body = {"locations": [{"lat": a[0], "lon": a[1]}, {"lat": b[0], "lon": b[1]}], "costing": "pedestrian"}
    if OPTS[name]: body["costing_options"] = {"pedestrian": OPTS[name]}
    r = post("/route", body)
    if "trip" not in r: return None
    if r.get("warnings"): warnings_seen.setdefault(name, r["warnings"])
    return decode(r["trip"]["legs"][0]["shape"])

def measure(pts):
    """map-snap trace_attributes; returns (total_m, backway_m, lit_unknown_m, lit_m) or None"""
    body = {"shape": [{"lat": p[0], "lon": p[1]} for p in pts], "costing": "pedestrian",
            "shape_match": "map_snap",
            "filters": {"attributes": ["edge.use", "edge.length", "edge.lit"], "action": "include"},
            "trace_options": {"search_radius": 50, "gps_accuracy": 10}}
    r = post("/trace_attributes", body, 120)
    if "edges" not in r: return None
    tot = back = lit = 0.0
    for e in r["edges"]:
        L = e.get("length", 0) * 1000
        tot += L
        if e.get("use") in BACK: back += L
        if e.get("lit"): lit += L
    return {"length_m": round(tot), "backway_m": round(back), "lit_m": round(lit)}

def ors_key():
    for line in open(ENV):
        if line.startswith("ORS_API_KEY="): return line.split("=", 1)[1].strip().strip('"\'')

def ors_route(key, a, b, st_):
    if st_["stop"] or st_["n"] >= 60: return None
    wait = 2.2 - (time.time() - st_["t"])
    if wait > 0: time.sleep(wait)
    st_["t"] = time.time(); st_["n"] += 1
    req = urllib.request.Request("https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson",
        json.dumps({"coordinates": [[a[1], a[0]], [b[1], b[0]]]}).encode(),
        {"Content-Type": "application/json", "Authorization": key})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            d = json.load(r)
        return [(c[1], c[0]) for c in d["features"][0]["geometry"]["coordinates"]]
    except urllib.error.HTTPError as e:
        st_["last"] = e.code
        if e.code in (401, 402, 403, 429): st_["stop"] = True
        return None
    except Exception:
        return None

def med(xs): return st.median(xs) if xs else float("nan")

def main():
    cache = os.path.join(HERE, "results.json")
    if os.path.exists(cache) and os.environ.get("REUSE"):
        res = json.load(open(cache))
    else:
        # option check: alley_factor 1 vs 20 on the Pattaya pairs
        pairs = make_pairs()
        key = ors_key(); s = {"n": 31, "t": 0, "stop": False}  # 31 calls already used on the dead api.openrouteservice.org URL (HTTP 410)
        skip = min(range(len(pairs)), key=lambda i: pairs[i]["km"])  # shortest pair gets no ORS call (budget)
        res = {"pairs": [], "ors_calls": 0}
        for pi, p in enumerate(pairs):
            a, b = tuple(p["a"]), tuple(p["b"])
            shapes = {"ors": None if pi == skip else ors_route(key, a, b, s)}
            for n in OPTS: shapes[n] = vroute(a, b, n)
            p["shapes"] = {k: v for k, v in shapes.items()}
            p["m"] = {k: (measure(v) if v else None) for k, v in shapes.items()}
            res["pairs"].append(p)
        res["ors_calls"] = s["n"] - 31; res["ors_skipped_pair"] = skip + 1; res["ors_stopped"] = s["stop"]; res["ors_last_err"] = s.get("last")
        res["warnings"] = warnings_seen
        # option check: alley_factor 1 vs 20 on Pattaya pairs
        diff = 0; tot = 0; bw = [0, 0]
        for p in pairs:
            if p["city"] != "Pattaya": continue
            r = []
            for af in (1, 20):
                body = {"locations": [{"lat": p["a"][0], "lon": p["a"][1]}, {"lat": p["b"][0], "lon": p["b"][1]}], "costing": "pedestrian",
                        "costing_options": {"pedestrian": {"alley_factor": af}}}
                x = post("/route", body); r.append(x["trip"]["legs"][0]["shape"] if "trip" in x else None)
            tot += 1; diff += (r[0] != r[1])
            for i in (0, 1):
                m = measure(decode(r[i])) if r[i] else None
                if m: bw[i] += m["backway_m"]
        res["option_check"] = {"pattaya_pairs": tot, "routes_differ": diff, "backway_total_af1": bw[0], "backway_total_af20": bw[1]}
        json.dump(res, open(cache, "w"))
    # output
    rows = []; names = ["ors", "default", "day", "night"]
    for p in res["pairs"]:
        rows.append(p)
    lines = ["| # | city | km | " + " | ".join(f"{n} back/len m" for n in names) + " |", "|" + "---|"*(3+len(names))]
    for i, p in enumerate(rows):
        cells = [f"{p['m'][n]['backway_m']}/{p['m'][n]['length_m']}" if p["m"].get(n) else "n/a" for n in names]
        lines.append(f"| {i+1} | {p['city']} | {p['km']} | " + " | ".join(cells) + " |")
    def gate(sub, which):
        ok = [p for p in sub if p["m"].get("ors") and p["m"].get(which)]
        if not ok: return "n/a", None
        mb_o = med([p["m"]["ors"]["backway_m"] for p in ok]); mb_v = med([p["m"][which]["backway_m"] for p in ok])
        ml_o = med([p["m"]["ors"]["length_m"] for p in ok]); ml_v = med([p["m"][which]["length_m"] for p in ok])
        red = (1 - mb_v/mb_o)*100 if mb_o else float("nan")
        dl = (ml_v/ml_o - 1)*100
        pas = (mb_o > 0 and red >= 50) and dl <= 8
        return (f"n={len(ok)}; median back-way ORS {mb_o:.0f} m vs {which} {mb_v:.0f} m (reduction {red:.0f}%); "
                f"median length ORS {ml_o:.0f} vs {which} {ml_v:.0f} m ({dl:+.1f}%) -> {'PASS' if pas else 'FAIL'}"), pas
    gl = []
    for grp, sub in [("Pattaya", [p for p in rows if p["city"] == "Pattaya"]), ("TelAviv", [p for p in rows if p["city"] == "TelAviv"]),
                     ("Jerusalem", [p for p in rows if p["city"] == "Jerusalem"]), ("ALL", rows)]:
        for w in ("day", "night"):
            gl.append(f"- {grp} {w}: {gate(sub, w)[0]}")
        z = [p for p in sub if p["m"].get("ors")]
        zero = sum(1 for p in z if p["m"]["ors"]["backway_m"] == 0)
        gl.append(f"- {grp}: ORS had 0 back-way m in {zero}/{len(z)} pairs")
    open(os.path.join(HERE, "table.md"), "w").write("\n".join(lines) + "\n\n" + "\n".join(gl) + "\n\nwarnings: " + json.dumps(res.get("warnings")) + "\noption_check: " + json.dumps(res.get("option_check")) + f"\nors_calls={res['ors_calls']} stopped={res.get('ors_stopped')} last_err={res.get('ors_last_err')}\n")
    # geojson
    for city in ("Pattaya", "TelAviv", "Jerusalem"):
        cand = [p for p in rows if p["city"] == city and all(p["m"].get(n) for n in names)]
        if not cand: continue
        p = cand[0]; feats = []
        for n in names:
            feats.append({"type": "Feature", "properties": {"router": n, **{k: p["m"][n][k] for k in ("length_m", "backway_m")}},
                          "geometry": {"type": "LineString", "coordinates": [[c[1], c[0]] for c in p["shapes"][n]]}})
        json.dump({"type": "FeatureCollection", "features": feats}, open(os.path.join(HERE, f"sample_{city}.geojson"), "w"))
    print(open(os.path.join(HERE, "table.md")).read())

if __name__ == "__main__":
    main()
