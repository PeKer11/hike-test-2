"use client";

import { useEffect, useState } from "react";

import { ownerPick } from "@/lib/route-choice/owner-labels";

interface Walk {
  label: string;
  stops: Array<{ kind: string; visitMin?: number }>;
  totalMin: number;
  km: number;
  flags: string[];
}
interface Row {
  id: string;
  created_at: string;
  shown: string | null;
  hand_pick: string | null;
  ranker_pick: string | null;
  outcome: string | null;
  candidates: Walk[];
}

/** One compared build at a time: every walk side by side, pick the better one (or "same"). The picks never leave his rows. */
export function RouteLabels() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/owner/route-labels")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { rows: Row[] }) => setRows(d.rows.filter((r) => r.candidates.length >= 2)))
      .catch(() => setError("Could not load."));
  }, []);

  const save = async (row: Row, pick: string) => {
    const res = await fetch("/api/owner/route-labels", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: row.id, pick }) });
    if (!res.ok) return setError("Could not save.");
    setRows((all) => all?.map((r) => (r.id === row.id ? { ...r, outcome: `owner:${pick}` } : r)) ?? null);
  };

  if (error) return <p style={{ padding: 24 }}>{error}</p>;
  if (!rows) return <p style={{ padding: 24 }}>Loading…</p>;
  const open = rows.filter((r) => !ownerPick(r.outcome));
  const row = open[0];
  return (
    <main style={{ padding: 24, fontFamily: "system-ui", maxWidth: 960, margin: "0 auto" }}>
      <h1 style={{ fontSize: 22 }}>Route labels</h1>
      <p>
        {rows.length - open.length} labelled, {open.length} to go. The newest 30% are held out and never trained on.
      </p>
      {row ? (
        <section>
          <p style={{ color: "#666" }}>{new Date(row.created_at).toLocaleString()}</p>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${row.candidates.length}, 1fr)`, gap: 12 }}>
            {row.candidates.map((w) => (
              <button key={w.label} onClick={() => save(row, w.label)} style={{ textAlign: "left", padding: 16, borderRadius: 12, border: "1px solid #ccc", background: "#fff", cursor: "pointer" }}>
                <strong style={{ fontSize: 18 }}>Walk {w.label}</strong>
                <p>
                  {w.totalMin} min · {w.km} km
                </p>
                <ol>
                  {w.stops.map((s, i) => (
                    <li key={i}>
                      {s.kind}
                      {s.visitMin ? ` (${s.visitMin} min)` : ""}
                    </li>
                  ))}
                </ol>
                {w.flags.length ? <p style={{ color: "#a33" }}>{w.flags.join(", ")}</p> : null}
              </button>
            ))}
          </div>
          <button onClick={() => save(row, "same")} style={{ marginTop: 12, padding: "8px 16px" }}>
            About the same
          </button>
        </section>
      ) : (
        <p>Nothing left to label.</p>
      )}
    </main>
  );
}
