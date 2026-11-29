/** Review nit: the (not yet applied) migration can be run twice, and the table itself refuses a Google name. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/20261130100000_walked_places.sql", "utf8");

it("every policy is dropped before it is created", () => {
  const created = [...sql.matchAll(/create policy "([^"]+)" on (\S+)/g)].map((m) => `${m[1]}|${m[2]}`);
  expect(created).toHaveLength(3);
  for (const c of created) {
    const [name, table] = c.split("|");
    expect(sql.indexOf(`drop policy if exists "${name}" on ${table};`)).toBeGreaterThan(-1);
    expect(sql.indexOf(`drop policy if exists "${name}" on ${table};`)).toBeLessThan(sql.indexOf(`create policy "${name}"`));
  }
});

it("a Google row cannot hold a label", () => {
  // A separate alter table: "create table if not exists" skips a table that is already there.
  const drop = sql.indexOf("alter table public.walked_places drop constraint if exists walked_places_google_no_label;");
  const add = sql.indexOf("alter table public.walked_places add constraint walked_places_google_no_label check (source <> 'google' or label is null);");
  expect(drop).toBeGreaterThan(-1);
  expect(add).toBeGreaterThan(drop);
});
