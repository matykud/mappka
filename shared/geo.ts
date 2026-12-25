// Nejkratší vzdálenost hranic dvou zemí (km) z TopoJSON topologie – bez závislostí, sdílí Worker i frontend.
// Bere body i úsečky hranic obou zemí (jednotkové vektory) a hledá nejmenší úhlovou vzdálenost.
// Sousedé sdílejí hraniční oblouky, takže vyjde přesně 0. U hrubé mapy je chyba nejvýš desítky km.

export interface TopoLike {
  transform?: { scale: [number, number]; translate: [number, number] };
  arcs: number[][][];
  objects: { countries: { geometries: { id?: string | number; type: string; arcs?: unknown }[] } };
}

const R_KM = 6371;
const toVec = (lon: number, lat: number, out: number[]) => {
  const l = (lon * Math.PI) / 180, p = (lat * Math.PI) / 180, c = Math.cos(p);
  out.push(c * Math.cos(l), c * Math.sin(l), Math.sin(p));
};

function collectArcs(a: unknown, out: Set<number>) {
  if (typeof a === 'number') out.add(a < 0 ? ~a : a);
  else if (Array.isArray(a)) for (const x of a) collectArcs(x, out);
}

// segs: na úsečku [n̂(3), n̂×a (3), b×n̂ (3)]; cap/rad: obalová čepice
interface Shape { pts: Float64Array; segs: Float64Array; cap: [number, number, number]; rad: number }

export class BorderIndex {
  private topo: TopoLike;
  private geoms = new Map<string, unknown>();
  private cache = new Map<string, Shape | null>();

  constructor(topo: TopoLike) {
    this.topo = topo;
    for (const g of topo.objects.countries.geometries) if (g.id != null && g.arcs) this.geoms.set(String(g.id), g.arcs);
  }

  /** Body a úsečky hranic země (jednotkové vektory), nebo null, pokud země nemá tvar. */
  shape(code: string): Shape | null {
    if (this.cache.has(code)) return this.cache.get(code)!;
    const arcs = this.geoms.get(code);
    let res: Shape | null = null;
    if (arcs) {
      const ids = new Set<number>();
      collectArcs(arcs, ids);
      const t = this.topo.transform, pts: number[] = [], segs: number[] = [];
      for (const id of ids) {
        let x = 0, y = 0;
        const start = pts.length;
        for (const pt of this.topo.arcs[id]) {
          if (t) { x += pt[0]; y += pt[1]; toVec(x * t.scale[0] + t.translate[0], y * t.scale[1] + t.translate[1], pts); }
          else toVec(pt[0], pt[1], pts);
        }
        for (let i = start; i + 5 < pts.length; i += 3) pushSeg(pts, i, i + 3, segs);
      }
      res = withCap(new Float64Array(pts), new Float64Array(segs));
    }
    this.cache.set(code, res);
    return res;
  }

  /**
   * Nejkratší vzdálenost hranic v km (0 = sousedí / dotýkají se).
   * fallback: [lon, lat] pro země bez tvaru (nejmenší území se kreslí jen jako bod).
   */
  distanceKm(a: string, b: string, fallback: (code: string) => [number, number]): number {
    const A = this.shape(a) ?? point(fallback(a)), B = this.shape(b) ?? point(fallback(b));
    let ang = nearest(A.pts, B, Math.PI);
    if (ang > 1e-9) ang = nearest(B.pts, A, ang);
    return ang < 1e-9 ? 0 : ang * R_KM;
  }
}

/** Obalová „čepice“ tvaru: střed (jednotkový vektor) a úhlový poloměr – pro rychlé přeskočení vzdálených bodů. */
function withCap(pts: Float64Array, segs: Float64Array): Shape {
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < pts.length; i += 3) { cx += pts[i]; cy += pts[i + 1]; cz += pts[i + 2]; }
  const n = Math.hypot(cx, cy, cz);
  if (n < 1e-9) return { pts, segs, cap: [1, 0, 0], rad: Math.PI };
  cx /= n; cy /= n; cz /= n;
  let minDot = 1;
  for (let i = 0; i < pts.length; i += 3) minDot = Math.min(minDot, cx * pts[i] + cy * pts[i + 1] + cz * pts[i + 2]);
  return { pts, segs, cap: [cx, cy, cz], rad: Math.acos(Math.max(-1, minDot)) };
}

/** Min. úhel od bodů `pts` k tvaru B (jeho bodům i úsečkám); bestAng = dosud nejlepší výsledek. */
function nearest(pts: Float64Array, B: Shape, bestAng: number): number {
  const pb = B.pts, segs = B.segs, [cx, cy, cz] = B.cap;
  let bestDot = Math.cos(bestAng), bestSin = Math.sin(Math.min(bestAng, Math.PI / 2));
  for (let i = 0; i < pts.length; i += 3) {
    const x = pts[i], y = pts[i + 1], z = pts[i + 2];
    // dolní mez vzdálenosti bodu k B: úhel ke středu čepice minus její poloměr
    if (Math.acos(Math.max(-1, Math.min(1, x * cx + y * cy + z * cz))) - B.rad > bestAng) continue;
    for (let j = 0; j < pb.length; j += 3) {
      const d = x * pb[j] + y * pb[j + 1] + z * pb[j + 2];
      if (d > bestDot) { bestDot = d; bestAng = Math.acos(Math.min(1, d)); bestSin = Math.sin(Math.min(bestAng, Math.PI / 2)); }
    }
    // úsečky: jen kde kolmý průmět bodu padne dovnitř úsečky (konce řeší bod–bod)
    for (let k = 0; k < segs.length; k += 9) {
      const s = x * segs[k] + y * segs[k + 1] + z * segs[k + 2];
      const as = s < 0 ? -s : s;
      if (as >= bestSin) continue;
      if (x * segs[k + 3] + y * segs[k + 4] + z * segs[k + 5] < 0) continue;
      if (x * segs[k + 6] + y * segs[k + 7] + z * segs[k + 8] < 0) continue;
      bestSin = as; bestAng = Math.asin(as); bestDot = Math.cos(bestAng);
    }
    if (bestAng < 1e-9) return 0;
  }
  return bestAng;
}

function pushSeg(p: number[], i: number, j: number, out: number[]) {
  const ax = p[i], ay = p[i + 1], az = p[i + 2], bx = p[j], by = p[j + 1], bz = p[j + 2];
  let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
  const nn = Math.hypot(nx, ny, nz);
  if (nn < 1e-12) return;
  nx /= nn; ny /= nn; nz /= nn;
  out.push(nx, ny, nz,
    ny * az - nz * ay, nz * ax - nx * az, nx * ay - ny * ax, // n̂ × a
    by * nz - bz * ny, bz * nx - bx * nz, bx * ny - by * nx); // b × n̂
}

function point([lon, lat]: [number, number]): Shape {
  const out: number[] = [];
  toVec(lon, lat, out);
  return withCap(new Float64Array(out), new Float64Array(0));
}
