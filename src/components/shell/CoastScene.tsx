"use client";

import { useEffect, useMemo, useRef, useState } from "react";

/**
 * The Jaffa coast illustration (design `coast()`, round 58) with day and night versions, and the design's motion
 * (`prepare59` / `draw59`): a 12 s loop. Boats bob and roll with a wake and a moving sail, palms sway, birds cross and
 * fade, the water shifts with sparkles, and at night some stars twinkle. One requestAnimationFrame loop at about 30 fps,
 * stopped when the component unmounts or the page is hidden. With reduced motion the still drawing is shown, no loop.
 */

function coastRaw(night: boolean, short: boolean): string {
 const windowRows = (x: number, y: number, count: number, space: number, w: number, h: number) =>Array.from({length:count},(_,i)=>`<path d="M${x+i*space} ${y}v-${h}a${w/2} ${w/2} 0 0 1 ${w} 0v${h}z"/>`).join('');
 const birds = (x: number, y: number, s: number) =>`<path d="M0 0q5-5 10 1 5-6 10-2" transform="translate(${x} ${y}) scale(${s})" stroke="var(--silk)" stroke-width="2.1" stroke-linecap="round" fill="none"/>`;
 const palm = (x: number, y: number, s: number) =>`<g fill="currentColor" transform="translate(${x} ${y}) scale(${s})">
 <path d="M-4 99 Q-8 51 0 0h3Q-2 53 5 99Z"/>
 <path d="M1 1Q-18-27-46-3Q-35-6-29-4l5-4-1 4 6-1 5-2-1 3Q-6-3 1 2M0 1Q-24-8-34 22l12-10 3-7 1 5 6-4 3-4 1 3Q-3 1 0 2M0 0Q-17 2-13 28L-9 19l-1-4 3 2Q-4 8 0 4M1 2Q8-21-13-31l6 13 5 3-3 1ZM0 2Q6-32 31-25l-12 6-6 1 3 2L9-9 5-8 6-5Z M1 2Q22-23 42 4L29-1l-2-4-2 3Q14-4 1 2M2 1Q22-5 25 26l-8-9-1-6-2 3Z"/>
 </g>`;
 const boat = (x: number, y: number, s: number) =>`<g transform="translate(${x} ${y}) scale(${s})"><path fill="var(--silk)" d="M-16 2h32l-6 6h-20z"/><path stroke="var(--silk)" stroke-width="1.4" d="M0 3v-36"/><path d="M2 0v-29L15 0Z" fill="var(--foam)"/><path d="M-2-19V0h-10Z" fill="var(--wall)"/></g>`;
 const stars=Array.from({length:38},(_,i)=>`<circle cx="${(i*183.25+24)%400}" cy="${80+(i*i*12.6)%95}" r="${i%6===0?1.3:.7}" opacity="${i%3===1?.95:.5}"/>`).join('');
 return `<svg class="vista" viewBox="0 0 390 330" preserveAspectRatio="none" aria-hidden="true">
 <rect width="390" height="330" fill="var(--air)"/>
 ${night?`<g fill="var(--foam)" class="stars40">${stars}</g><circle cx="126" cy="118" r="29" fill="var(--sunset)"/><circle fill="var(--air)" cx="137" cy="108" r="26"/>`:`<circle cx="98" cy="131" r="39" fill="var(--sunset)"/>
 <g fill="var(--foam)" opacity=".86"><path d="M-5 112h21q12-19 30-4 12-4 22 6H-5zM105 149h20q10-10 17-5 20-20 40 3 9-4 17 3h-94Z"/><path d="M170 65h8q9-12 21-2 10-4 19 3h-48z"/></g>`}
 ${night?'':birds(155,117,.48)+birds(165,105,.38)}
 <path d="M0 203 47 179l49-6 23 12h21v-6h18v8h25v-5h9v-8h11v11h19v4l56-5v-9h12v3h6v-10h18v7h24v-5h20v6h36v50H0Z" fill="var(--haze)"/>
 <path d="M0 193h390v143H0Z" fill="var(--sea)"/>
 <path d="M0 195h205l-83 3-4 3 76 5H0Z" fill="var(--surf)"/>
 <path d="M0 199h345m-18 4h24m-156 5h55m42 9h53m-161 4h91m19 7h22m-168 4h43m24 4h36m10 5h49m-130 1h26m-141 26h162" stroke="var(--foam)" opacity=".56" stroke-width="1.5"/>
 <path fill="var(--surf)" d="M121 225h98l-40 4H99ZM25 258h178l-29 6H5Zm213-39h67l-45 3h-36zm33 32h84v8h-52Z"/>
 ${boat(281,210,.54)}${short?boat(217,216,.73):boat(219,231,.92)}
 <path fill="var(--wall)" d="M-12 154h18v-11h12v14h30v12h55v-8h14v12h8v-9h15v17h18v10h16v9h13v10h-199z"/>
 <path fill="var(--shadeWall)" d="M94 162h9v10h14v10h16v6h17v6h16v7h12v10H94z"/>
 <path fill="var(--sunset)" d="M111 170v-4a11 11 0 0 1 22 0v4z"/>
 <path fill="var(--trim)" d="M104 182h18v2h-18zm-95-7h40v3H9z"/>
 <g fill="var(--silk)">${windowRows(109,195,3,11,4,5)}${windowRows(144,203,3,9,4,5)}</g>
 <g transform="translate(73 108)">
 <path d="M-16 118V40h3V18L0-6l13 24v22h3v78Z" fill="var(--wall)"/>
 <path fill="var(--shadeWall)" d="M3 118V40l-1-22L0-6l13 24v22h3v78z"/>
 <path d="M-13 18 0-6l14 24z" fill="var(--roof)"/><path d="M0-6 3 18h11z" fill="var(--silk)"/>
 <path stroke="var(--silk)" stroke-width="2" d="M0-4v-10"/><circle cy="-14" r="1.8" fill="var(--silk)"/>
 <path fill="var(--silk)" d="M-15 17h30v3h-30zm-3 21h36v3h-36zm0 25h36v3h-36z"/>
 <g fill="var(--glassLight)">${windowRows(-10,34,2,6,3,9)}${windowRows(6,34,1,5,4,9)}${windowRows(-10,93,2,7,4,13)}</g>
 <circle cx="-5" cy="52" r="8" fill="var(--foam)" stroke="var(--silk)" stroke-width="2"/><path d="M-5 47v5l4 2" fill="none" stroke="var(--silk)" stroke-linecap="round" stroke-width="1.8"/>
 <ellipse cx="10" cy="52" rx="3.8" ry="7" fill="var(--glassLight)"/>
 </g>
 <path fill="var(--roof)" d="M0 180h23v-18h18v24h14v23h25v-6h28v12l42-5 7 7-22 9-92 6-43 8z"/>
 <path fill="var(--wall)" d="M0 203h33v-13h23v22h19v10h23v-7h14v17H0z"/>
 <g fill="var(--glassLight)">${windowRows(4,215,3,9,5,6)}${windowRows(37,209,2,9,5,9)}</g>
 <g color="var(--leaf)">${palm(17,159,.64)}${palm(103,196,.41)}${palm(328,207,.59)}</g>
 <path d="M-15 220Q31 212 49 226q32-7 50 1t48 0Q77 250 0 253Z" fill="var(--silk)"/>
 <path fill="var(--wall)" d="M0 241q35-2 81-7l53-4Q79 239 0 248z"/>
 <path fill="var(--prom)" d="M0 247c131-20 172-4 224 4 77 11 122-22 183-14v110H0z"/>
 <path fill="var(--shadeWall)" d="M0 254c131-24 184-7 224-1 77 11 122-20 183-13v110H0z"/>
 <path fill="var(--prom)" d="M46 299c112-63 190-31 307-56l-1 29L161 321z"/>
 <path fill="var(--leaf)" d="M-8 302v-33q8-13 21-8 5-14 21-10 10-17 22-2 12-2 19 6 11-6 23 2 19-5 20 10l35 7v31ZM242 313v-44q21-10 42-4 6-13 18-9 8-16 30-9 0-11 18-12 21-13 53 5v73z"/>
 <g color="var(--silk)">${palm(371,189,.9)}${palm(30,224,.75)}</g>
 <path d="M0 268q32-6 65 5 61-10 111-2 90 14 140-4 58-16 79-11v96H0Z" fill="var(--silk)"/>
 <g fill="var(--sunset)">${[4,17,50,59,90,309,321,329,356,362,370,383].map((x,i)=>`<circle cx="${x}" cy="${(x>300?255:263)+(i*7)%12-6}" r="${i%4+2}"/>`).join('')}</g></svg>`
}

/** The art as the Home base uses it: no clouds, cropped to the bottom (design `home()` `lower39`). */
function coastMarkup(night: boolean, short: boolean): string {
  return coastRaw(night, short)
    .replace(/<g fill="var\(--foam\)" opacity="\.86">[\s\S]*?<\/g>/, "")
    .replace('viewBox="0 0 390 330"', short ? 'viewBox="0 17 390 249"' : 'viewBox="0 39 390 291"');
}

const NS = "http://www.w3.org/2000/svg";

/** Wraps `el` in a <g> so a transform can move it without touching its own attributes. */
function group(svg: SVGSVGElement, el: Element): SVGGElement {
  const g = document.createElementNS(NS, "g");
  el.before(g);
  g.append(el);
  return g;
}

interface Scene {
  svg: SVGSVGElement;
  stars: Element[];
  birds: SVGGElement[];
  palms: Element[];
  boats: { hull: SVGGElement; wake: SVGPathElement; sail: Element }[];
  waves: Element | undefined;
  spark: SVGPathElement[];
}

function prepare(svg: SVGSVGElement, night: boolean): Scene {
  const list = Array.from(svg.children);
  const stars = Array.from(svg.querySelectorAll(".stars40 circle"));
  const birds = list.filter((e) => e.getAttribute("d")?.startsWith("M0 0q5")).map((e) => group(svg, e));
  const palms = Array.from(svg.querySelectorAll('g[fill="currentColor"]')).map((g) => g.lastElementChild!).filter(Boolean);
  const boats = list
    .filter((e) => e.firstElementChild?.getAttribute("d")?.startsWith("M-16 2"))
    .map((e) => {
      const wake = document.createElementNS(NS, "path");
      wake.setAttribute("fill", "var(--foam)");
      e.prepend(wake);
      return { hull: group(svg, e), wake, sail: e.children[3] };
    });
  const waves = list.find((e) => e.getAttribute("d")?.startsWith("M0 199h"));
  const shine = document.createElementNS(NS, "g");
  waves?.after(shine);
  const spark = Array.from({ length: 14 }, () => {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("fill", night ? "var(--sunset)" : "var(--foam)");
    shine.append(p);
    return p;
  });
  return { svg, stars, birds, palms, boats, waves, spark };
}

function draw(o: Scene, ms: number) {
  const t = (ms / 12000) * Math.PI * 2;
  const S = Math.sin;
  o.boats.forEach(({ hull, wake, sail }, i) => {
    const k = i ? 1 : -1;
    const x = i ? 219 : 281;
    const y = i ? 231 : 210;
    const b = t * (i ? 5 : 6) + i;
    const roll = 2.4 * S(b) + 1.2 * S(2 * b + 0.4);
    hull.setAttribute("transform", `translate(${k * (i ? 14 : 10) * S(t)} ${1.05 * S(b - 0.8) + 0.48 * S(2 * b)}) rotate(${roll} ${x} ${y})`);
    const w = 24 + 5 * S(b + 0.3);
    wake.setAttribute("d", `M-${w} 8 Q0 6 ${w} 8Q0 10 -${w} 8Z`);
    wake.setAttribute("opacity", String(0.45 + 0.14 * S(b)));
    sail?.setAttribute("d", `M2 0V-29Q${11 + 1.6 * S(t * 4 + i) + 0.6 * S(b)} -15 15 0Z`);
  });
  o.palms.forEach((p, i) => p.setAttribute("transform", `rotate(${2.6 * S(3 * t + i * 0.38) + 1.1 * S(5 * t + i * 0.72)}) skewX(${2 * S(3 * t + i)})`));
  o.birds.forEach((g, i) => {
    const phase = (t / (2 * Math.PI)) % 1;
    g.setAttribute("transform", `translate(${(phase - 0.5) * 110} ${6 * S(t + i) + 1.1 * S(9 * t + i)})`);
    g.setAttribute("opacity", String(Math.min(1, phase * 9, (1 - phase) * 9)));
    const wing = -4.1 + 4 * S(12 * t + i * 2.5);
    g.firstElementChild?.setAttribute("d", `M0 0Q5 ${wing} 10 1Q15 ${wing - 1} 20 -1`);
  });
  o.waves?.setAttribute("transform", `translate(${4 * S(2 * t)},${0.8 * S(4 * t)})`);
  o.spark.forEach((p, i) => {
    const u = t * ((i % 3) + 2) + i * 2.4;
    const amp = (1 + S(u)) / 2;
    const x = 185 + ((i * 37) % 133) + 5 * S(t * 2 + i);
    const y = 197 + ((i * 17) % 42) + 1.3 * S(3 * t + i);
    const w = amp * (4 + (i % 5) * 2);
    p.setAttribute("d", `M${x - w} ${y}q${w} -1.6 ${2 * w} 0q-${w} 1.6 -${2 * w} 0`);
    p.setAttribute("opacity", String(amp * 0.8));
  });
  o.stars.forEach((p, i) => {
    if (i % 3 === 1) p.setAttribute("opacity", String(0.59 + 0.4 * S(((i % 4) + 1) * t + i)));
  });
}

export function CoastScene({ night }: { night: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [short, setShort] = useState(false);
  useEffect(() => {
    const sync = () => setShort(window.innerHeight < 700);
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);
  const html = useMemo(() => coastMarkup(night, short), [night, short]);

  useEffect(() => {
    const svg = ref.current?.querySelector("svg");
    if (!svg || typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const scene = prepare(svg, night);
    let raf = 0;
    let last = 0;
    let age = 0;
    let lastDraw = 0;
    const tick = (time: number) => {
      raf = window.requestAnimationFrame(tick);
      if (document.hidden) {
        last = 0;
        return;
      }
      if (time - lastDraw < 32) return; // about 30 fps
      if (last) age += Math.min(time - last, 70);
      last = time;
      lastDraw = time;
      draw(scene, age);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [html, night]);

  return <div ref={ref} className="r58-coast" aria-hidden dangerouslySetInnerHTML={{ __html: html }} />;
}
