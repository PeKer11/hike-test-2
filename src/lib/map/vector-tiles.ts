/**
 * OpenStreetMap vector tiles from OpenFreeMap (free, no key, commercial use allowed: docs/data-source-terms.md), decoded
 * here so the map can be painted in the app's own colours. Only what the painter needs is read: geometry, class and name.
 */

export const TILE_INFO_URL = "https://tiles.openfreemap.org/planet";
/** The credit OpenFreeMap asks for, without its own (optional) name. */
export const PAINTED_CREDIT = "© OpenMapTiles © OpenStreetMap contributors";
/** The deepest zoom the tiles have; closer views scale these up. */
export const MAX_TILE_ZOOM = 14;

export interface TileFeature {
  /** 1 point, 2 line, 3 polygon. */
  type: number;
  tags: Record<string, string | number | boolean>;
  /** Rings, lines or points, in tile units (0..extent). */
  parts: [number, number][][];
}
export interface TileLayerData {
  extent: number;
  features: TileFeature[];
}
export type VectorTile = Record<string, TileLayerData>;

const text = new TextDecoder();

class Reader {
  pos = 0;
  private view: DataView;
  constructor(readonly buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  get done() {
    return this.pos >= this.buf.length;
  }
  varint(): number {
    let out = 0;
    let mul = 1;
    for (;;) {
      if (this.pos >= this.buf.length) throw new Error("truncated tile");
      const b = this.buf[this.pos++];
      out += (b & 0x7f) * mul;
      if (b < 0x80) return out;
      mul *= 128;
    }
  }
  bytes(): Uint8Array {
    const len = this.varint();
    const end = this.pos + len;
    if (end > this.buf.length) throw new Error("truncated tile");
    const out = this.buf.subarray(this.pos, end);
    this.pos = end;
    return out;
  }
  float() {
    const v = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }
  double() {
    const v = this.view.getFloat64(this.pos, true);
    this.pos += 8;
    return v;
  }
  skip(wire: number) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.bytes();
    else if (wire === 5) this.pos += 4;
    else throw new Error("bad tile");
  }
}

function readValue(buf: Uint8Array): string | number | boolean {
  const r = new Reader(buf);
  let out: string | number | boolean = "";
  while (!r.done) {
    const key = r.varint();
    const field = key >> 3;
    if (field === 1) out = text.decode(r.bytes());
    else if (field === 2) out = r.float();
    else if (field === 3) out = r.double();
    else if (field === 4 || field === 5) out = r.varint();
    else if (field === 6) {
      const n = r.varint();
      out = n % 2 ? -(n + 1) / 2 : n / 2;
    } else if (field === 7) out = r.varint() !== 0;
    else r.skip(key & 7);
  }
  return out;
}

function readGeometry(buf: Uint8Array): [number, number][][] {
  const r = new Reader(buf);
  const parts: [number, number][][] = [];
  let part: [number, number][] = [];
  let x = 0;
  let y = 0;
  const delta = () => {
    const n = r.varint();
    return n % 2 ? -(n + 1) / 2 : n / 2;
  };
  while (!r.done) {
    const cmd = r.varint();
    const id = cmd & 7;
    const count = cmd >> 3;
    if (id === 7) {
      if (part.length) part.push([part[0][0], part[0][1]]);
      continue;
    }
    for (let i = 0; i < count; i++) {
      x += delta();
      y += delta();
      if (id === 1) parts.push((part = []));
      part.push([x, y]);
    }
  }
  return parts;
}

function readLayer(buf: Uint8Array, wanted: ReadonlySet<string>): [string, TileLayerData] | null {
  const r = new Reader(buf);
  let name = "";
  let extent = 4096;
  const keys: string[] = [];
  const values: (string | number | boolean)[] = [];
  const raw: Uint8Array[] = [];
  while (!r.done) {
    const key = r.varint();
    const field = key >> 3;
    if (field === 1) {
      name = text.decode(r.bytes());
      if (!wanted.has(name)) return null;
    } else if (field === 2) raw.push(r.bytes());
    else if (field === 3) keys.push(text.decode(r.bytes()));
    else if (field === 4) values.push(readValue(r.bytes()));
    else if (field === 5) extent = r.varint();
    else r.skip(key & 7);
  }
  const features = raw.map((bytes): TileFeature => {
    const f = new Reader(bytes);
    const out: TileFeature = { type: 0, tags: {}, parts: [] };
    while (!f.done) {
      const key = f.varint();
      const field = key >> 3;
      if (field === 2) {
        const t = new Reader(f.bytes());
        while (!t.done) out.tags[keys[t.varint()]] = values[t.varint()];
      } else if (field === 3) out.type = f.varint();
      else if (field === 4) out.parts = readGeometry(f.bytes());
      else f.skip(key & 7);
    }
    return out;
  });
  return [name, { extent, features }];
}

const WANTED: ReadonlySet<string> = new Set(["water", "waterway", "landcover", "landuse", "park", "building", "transportation", "transportation_name", "place", "water_name"]);

export function decodeTile(buf: Uint8Array): VectorTile {
  const r = new Reader(buf);
  const out: VectorTile = {};
  while (!r.done) {
    const key = r.varint();
    if (key >> 3 === 3) {
      const layer = readLayer(r.bytes(), WANTED);
      if (layer) out[layer[0]] = layer[1];
    } else r.skip(key & 7);
  }
  return out;
}

let template: Promise<string> | null = null;
/** The current dated tile address; the plain address only answers with this pointer. */
function tileTemplate(): Promise<string> {
  template ??= fetch(TILE_INFO_URL)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`tiles ${r.status}`))))
    .then((info: { tiles?: string[] }) => {
      const url = info.tiles?.[0];
      if (!url?.startsWith("https://tiles.openfreemap.org/")) throw new Error("unexpected tile address");
      return url;
    })
    .catch((e) => {
      template = null; // the next map tries again
      throw e;
    });
  return template;
}

const CACHE_MAX = 80;
const cache = new Map<string, Promise<VectorTile>>();

/** One decoded tile. Shared by every map on the page; the browser's own cache keeps the bytes between visits. */
export function loadTile(z: number, x: number, y: number): Promise<VectorTile> {
  const n = 2 ** z;
  if (y < 0 || y >= n) return Promise.resolve({});
  const wx = ((x % n) + n) % n;
  const key = `${z}/${wx}/${y}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const job = tileTemplate()
    .then((url) => fetch(url.replace("{z}", String(z)).replace("{x}", String(wx)).replace("{y}", String(y))))
    .then(async (r) => {
      if (r.status === 204 || r.status === 404) return {};
      if (!r.ok) throw new Error(`tile ${r.status}`);
      return decodeTile(new Uint8Array(await r.arrayBuffer()));
    })
    .catch((e) => {
      cache.delete(key);
      throw e;
    });
  cache.set(key, job);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return job;
}
