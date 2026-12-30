// 3D globus: D3 ortografická projekce na <canvas> (lehké a plynulé i na mobilu).
// Dvě vrstvy: base (pevnina, hranice, glow) se kreslí jen při změně, overlay (body, částice) každý snímek.
// Karta země (3D emoji + vlajka + název) je obyčejný DOM prvek nad plátnem → ostrá na každém displeji.
// Pixelový styl: obě plátna mají nižší rozlišení a prohlížeč je zvětší bez vyhlazení (image-rendering: pixelated).
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import {
  geoOrthographic, geoPath, geoGraticule, geoContains, geoBounds, geoCentroid, geoDistance, geoInterpolate, geoArea,
  type GeoPermissibleObjects,
} from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, Geometry } from 'geojson';
import { MARKERS, ISLANDS, COLOR_IX, fetchTopo, TOPO_LO, TOPO_HI } from '../data';
import { countryIcons, emojiUrl, flagUrl } from '../icons';

/** zeměpisná délka do rozsahu −180…180 (JS % u záporných čísel vrací záporný zbytek) */
const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;

export type Paint = 'selected' | 'hit' | 'miss' | 'reveal' | 'hint' | 'info' | 'target' | 'tried';
export interface GlobeHandle {
  setPaint(p: Record<string, Paint>): void;
  flash(codes: string[]): void;
  flyTo(codes: string[], opts?: { duration?: number; maxZoom?: number; minZoom?: number }): void;
  home(opts?: { zoom?: number; duration?: number }): void;
  setAutoRotate(on: boolean): void;
  setInteractive(on: boolean): void;
  /** Průzkum (úvodní obrazovka): najetí / ťuknutí ukáže název a typické objekty země. */
  setExplore(on: boolean): void;
  /** Konec kola: nad zemí vyskočí její typické objekty (null = schovat). */
  showcase(code: string | null, opts?: { burst?: boolean }): void;
  /** Česká edice: místo celého Česka kraje (kódy CZ-JM…), ťuká se na ně jako na státy. */
  setRegions(on: boolean): void;
  /** Ťuknutí vrací souřadnice místo země (hledání měst). */
  setPointPick(on: boolean): void;
  /** Špendlíky na mapě (tip a správné místo); dva body se spojí čarou. */
  setPins(pins: Pin[]): void;
}
export interface Pin { lon: number; lat: number; kind: 'guess' | 'answer' }
interface Props { onPick?: (code: string) => void; onPoint?: (lonLat: [number, number]) => void; offset?: [number, number]; pixel?: boolean; label?: (code: string) => string }
export const REGIONS_TOPO = '/cz-regions.topo.json';

// ---------- barvy: pestrá „political map“ paleta, sousedé mají vždy jinou barvu ----------
const PALETTE = ['#ff6b8b', '#ffb547', '#ffe066', '#7ee081', '#b18cff', '#4fd8c4'];
const BORDER = '#2a1858';
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** f > 0 zesvětlí k bílé, f < 0 ztmaví k tmavě fialové */
const shade = (h: string, f: number) => {
  const to = f >= 0 ? [255, 255, 255] : [30, 14, 60], k = Math.abs(f);
  return `rgb(${hex(h).map((v, i) => Math.round(v + (to[i] - v) * k)).join(',')})`;
};
const LAND = PALETTE.map((c) => c);
const LAND_SOFT = PALETTE.map((c) => shade(c, -0.3)); // ve hře je vybraná země → ostatní trochu ztlumit
const LAND_DIM = PALETTE.map((c) => shade(c, -0.55));
// barvy jako čísla, ať jde najetí plynule prolnout (base → světlejší)
type RGB = number[];
const rgbOf = (c: string): RGB => (c.startsWith('#') ? hex(c) : c.slice(4, -1).split(',').map(Number));
const mixRGB = (a: RGB, b: RGB, t: number) => a.map((v, i) => v + (b[i] - v) * t);
const darkRGB = (a: RGB, k: number) => a.map((v, i) => v + ([30, 14, 60][i] - v) * k);
const css = (a: RGB) => `rgb(${a.map(Math.round).join(',')})`;
const RGB_LAND = LAND.map(rgbOf), RGB_SOFT = LAND_SOFT.map(rgbOf), RGB_DIM = LAND_DIM.map(rgbOf);
const RGB_HOVER = PALETTE.map((c) => rgbOf(shade(c, 0.38)));
const PAINT: Record<Paint, { fill: string; stroke: string; lift?: boolean }> = {
  selected: { fill: '#ffffff', stroke: '#ff2e88', lift: true },
  target: { fill: '#ffffff', stroke: '#00b8ff', lift: true },
  hit: { fill: '#3ee08f', stroke: '#0b5d2e', lift: true },
  miss: { fill: '#ff3b3b', stroke: '#5c0b0b' },
  reveal: { fill: '#ff9500', stroke: '#4a2200', lift: true },
  hint: { fill: '#00e5ff', stroke: '#ffffff' },
  info: { fill: '#9be7ff', stroke: '#ffffff' },
  tried: { fill: '#3d3557', stroke: '#ff3b3b' },
};
const PART_COLORS = ['#ff2e88', '#ffe066', '#2bff88', '#00e5ff', '#b18cff', '#ffffff', '#ff9500'];
const LIFT_HOVER = 5; // výška zvednutí při najetí (CSS px)
const LIFT_SEL = 8; // výška zvednutí vybrané / vyhodnocené země
const FOCUS: Partial<Record<Paint, string>> = { selected: '#ff2e88', target: '#00b8ff' }; // barva obrysu a záře výběru

interface Particle { x: number; y: number; vx: number; vy: number; t0: number; life: number; col: string; size: number }

// rad = úhlový poloměr tvaru kolem těžiště (pro rychlé vyřazení tvarů mimo zorné pole)
interface Shape { code: string; f: Feature<Geometry>; bounds: [[number, number], [number, number]]; centroid: [number, number]; rad: number; area: number }
const topoCache = new Map<string, Promise<Shape[]>>();
function loadShapes(url: string): Promise<Shape[]> {
  if (!topoCache.has(url)) {
    topoCache.set(url, fetchTopo(url).then((topo: Topology) => {
      const fc = feature(topo, topo.objects.countries as GeometryCollection) as unknown as { features: Feature<Geometry>[] };
      return fc.features.map((f) => {
        const centroid = geoCentroid(f as GeoPermissibleObjects);
        let rad = 0;
        const g = f.geometry;
        const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
        for (const poly of polys) for (const ring of poly) for (const pt of ring) rad = Math.max(rad, geoDistance(centroid, pt as [number, number]));
        const c = (f.properties as { c?: number } | null)?.c;
        if (typeof c === 'number') COLOR_IX.set(String(f.id), c); // kraje nesou barvu v datech (sousedé se liší)
        return { code: String(f.id), f, bounds: geoBounds(f as GeoPermissibleObjects), centroid, rad: polys.length ? rad : Math.PI, area: geoArea(f as GeoPermissibleObjects) };
      });
    }));
  }
  return topoCache.get(url)!;
}
// pod tímto poloměrem glóbu (CSS px) se kreslí hrubá mapa – detail by stejně nebyl vidět
const LOD_RADIUS = 480;

// ostrov dostane bod, když by jeho plocha na displeji odpovídala čtverečku menšímu než ISLAND_PX
const ISLAND_PX = 7;
type Marker = { code: string; lon: number; lat: number };
const MARKER_BY = new Map(MARKERS.concat(ISLANDS).map((m) => [m.code, m]));
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const hashPhase = (s: string) => { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 1000; return h / 1000; };

export const Globe = forwardRef<GlobeHandle, Props>(function Globe({ onPick, onPoint, offset = [0, 0], pixel = true, label }, ref) {
  const wrap = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef(label);
  labelRef.current = label;
  const resizeRef = useRef<() => void>(() => {});
  const baseRef = useRef<HTMLCanvasElement>(null);
  const overRef = useRef<HTMLCanvasElement>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const onPointRef = useRef(onPoint);
  onPointRef.current = onPoint;
  const offsetRef = useRef(offset);

  // mutable state outside React (60 fps)
  const S = useRef({
    shapes: [] as Shape[],
    byCode: new Map<string, Shape>(),
    w: 0, h: 0, dpr: 1,
    pixel: pixel,
    k: 1, // měřítko plátna: CSS px → pixely plátna (pixelový styl < 1)
    px: 1, // velikost jednoho „pixelu“ v CSS px
    explore: false,
    tapped: null as string | null, // průzkum na dotykovém displeji: naposledy ťuknutá země
    hoverT: 0,
    hoverXY: null as null | { x: number; y: number },
    show: null as null | { code: string; t0: number },
    parts: [] as Particle[],
    lifts: new Map<string, number>(), // plynulé zvednutí: kód → aktuální výška v CSS px (animuje se nahoru i dolů)
    spin: 1, // auto-rotace se rozjíždí a zastavuje plynule (0…1)
    mouse: null as null | { x: number; y: number }, // poslední poloha myši (hover se přepočítá i když se glóbus točí)
    repickT: 0,
    loBy: new Map<string, Shape>(),
    rot: [-15, -40] as [number, number], // [λ, φ] – rotate = [-lon, -lat]
    zoom: 1,
    zt: 1, // cílový zoom (kolečko myši se dojíždí plynule)
    lo: [] as Shape[],
    hoverAt: null as null | { x: number; y: number },
    markers: MARKERS as Marker[], // body vykreslené v tomto snímku (stálé malé země + aktuálně drobné ostrovy)
    samples: [] as { t: number; a: number; b: number }[], // poslední polohy při tažení (pro výpočet setrvačnosti)
    paint: {} as Record<string, Paint>,
    regions: [] as Shape[], // Česká edice: kraje místo Česka
    pointPick: false,
    pins: [] as Pin[],
    flashes: new Map<string, number>(),
    hover: null as string | null,
    dirty: true,
    autoRotate: true,
    interactive: true,
    vel: [0, 0] as [number, number],
    flight: null as null | { t0: number; dur: number; from: [number, number]; to: [number, number]; z0: number; z1: number; arc: number },
    pointers: new Map<number, { x: number; y: number }>(),
    drag: null as null | { x: number; y: number; t: number; moved: number; pinch?: number; zoom0?: number; lastX: number; lastY: number; lastT: number; anchor?: [number, number] | null },
  });

  useEffect(() => { offsetRef.current = offset; S.current.dirty = true; }, [offset[0], offset[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { S.current.pixel = pixel; resizeRef.current(); }, [pixel]);

  const burstRef = useRef<(code: string, n: number) => void>(() => {});
  const burstAt = (code: string, n: number) => burstRef.current(code, n);

  useImperativeHandle(ref, () => ({
    setPaint(p) { S.current.paint = p; S.current.dirty = true; },
    flash(codes) { const t = performance.now(); for (const c of codes) S.current.flashes.set(c, t); S.current.dirty = true; },
    flyTo(codes, opts = {}) {
      const s = S.current;
      // mapa se ještě načítá → let až po načtení (např. obnovení rozehrané hry)
      if (!s.byCode.size) { loadShapes(TOPO_LO).then(() => setTimeout(() => this.flyTo(codes, opts), 0)); return; }
      const shapes = codes.map((c) => s.byCode.get(c) ?? s.regions.find((r) => r.code === c)).filter(Boolean) as Shape[];
      let center: [number, number];
      let zoom = opts.maxZoom ?? 5;
      if (shapes.length) {
        const main = shapes[0];
        center = main.centroid;
        // úhlová velikost podle hranic (bez přechodu přes 180°)
        const [[x0, y0], [x1, y1]] = main.bounds;
        const dx = x1 >= x0 ? x1 - x0 : x1 + 360 - x0;
        const ang = Math.max(dx * Math.cos((center[1] * Math.PI) / 180), y1 - y0, 0.5);
        zoom = clamp(38 / ang, opts.minZoom ?? 1, opts.maxZoom ?? 9);
        if (shapes.length > 1) zoom = Math.min(zoom, 2.2);
      } else {
        const m = MARKERS.find((x) => x.code === codes[0]);
        if (!m) return;
        center = [m.lon, m.lat];
        zoom = opts.maxZoom ?? 4;
      }
      const from: [number, number] = [-s.rot[0], -s.rot[1]];
      const dist = geoDistance(from, center);
      s.flight = { t0: performance.now(), dur: opts.duration ?? clamp(700 + dist * 500, 700, 1600), from, to: center, z0: s.zoom, z1: zoom, arc: clamp(dist / Math.PI, 0, 1) };
      s.autoRotate = false;
      s.vel = [0, 0];
      s.spin = 0; // jinak by doběh auto-rotace po přistání posunul cíl o ~2° na západ (u krajů je to vidět)
    },
    home(opts = {}) {
      const s = S.current;
      const from: [number, number] = [-s.rot[0], -s.rot[1]];
      s.flight = { t0: performance.now(), dur: opts.duration ?? 900, from, to: [from[0], clamp(from[1], -25, 35)], z0: s.zoom, z1: opts.zoom ?? 1, arc: 0 };
    },
    setAutoRotate(on) { S.current.autoRotate = on; },
    setInteractive(on) { S.current.interactive = on; },
    setExplore(on) { const s = S.current; s.explore = on; if (!on) { s.tapped = null; } s.dirty = true; },
    showcase(code, opts = {}) {
      const s = S.current;
      s.show = code ? { code, t0: performance.now() + 450 } : null;
      if (code && opts.burst) setTimeout(() => burstAt(code, 34), 500);
    },
    setRegions(on) {
      const s = S.current;
      if (!on) { s.regions = []; s.dirty = true; return; }
      loadShapes(REGIONS_TOPO).then((r) => { s.regions = r; s.dirty = true; });
    },
    setPointPick(on) { const s = S.current; s.pointPick = on; s.hover = null; s.dirty = true; if (overRef.current) overRef.current.style.cursor = on ? 'crosshair' : 'grab'; },
    setPins(pins) { S.current.pins = pins; },
  }), []);

  useEffect(() => {
    const s = S.current;
    const base = baseRef.current!, over = overRef.current!;
    const bctx = base.getContext('2d')!, octx = over.getContext('2d')!;
    const proj = geoOrthographic().clipAngle(90).precision(0.8);
    const gpath = geoPath(proj);
    const areaPath = geoPath(proj); // jen pro výpočet plochy průmětu (bez kreslení)
    // zeměpisná síť po 15° (k nápovědám s přibližnou zeměpisnou šířkou a délkou)
    const graticule = geoGraticule().step([15, 15]).extentMinor([[-180, -75.001], [180, 75.001]])();
    const equator = { type: 'LineString' as const, coordinates: Array.from({ length: 73 }, (_, i) => [-180 + i * 5, 0] as [number, number]) };
    let raf = 0, last = performance.now(), alive = true;

    // nejdřív rychle hrubá mapa (40 kB), pak jemná pro přiblížení a přesné klikání
    loadShapes(TOPO_LO).then((lo) => {
      if (!alive) return;
      s.lo = lo;
      s.loBy = new Map(lo.map((x) => [x.code, x]));
      if (!s.shapes.length) s.byCode = new Map(lo.map((x) => [x.code, x]));
      s.dirty = true;
      return loadShapes(TOPO_HI);
    }).then((hi) => {
      if (!alive || !hi) return;
      s.shapes = hi;
      s.byCode = new Map(hi.map((x) => [x.code, x]));
      s.dirty = true;
    });

    if (import.meta.env.DEV) { (window as any).__globeS = s; (window as any).__globeP = proj; } // jen pro ladění a natáčení promo videí ve vývoji
    const baseScale = () => Math.min(s.w * 0.47, s.h * 0.4);
    const applyProj = () => {
      proj.scale(baseScale() * s.zoom).translate([s.w / 2 + offsetRef.current[0], s.h / 2 + offsetRef.current[1]]).rotate([s.rot[0], s.rot[1], 0]);
    };

    const resize = () => {
      const r = wrap.current!.getBoundingClientRect();
      s.w = r.width; s.h = r.height; s.dpr = Math.min(window.devicePixelRatio || 1, 2);
      // pixelový styl: 1 pixel plátna = 2–3 CSS px (podle velikosti displeje), jinak ostré plátno podle DPR
      s.px = s.pixel ? clamp(Math.round(Math.min(s.w, s.h) / 320), 2, 3) : 1;
      s.k = s.pixel ? 1 / s.px : s.dpr;
      for (const c of [base, over]) {
        c.width = Math.round(s.w * s.k); c.height = Math.round(s.h * s.k);
        c.style.imageRendering = s.pixel ? 'pixelated' : 'auto';
      }
      octx.imageSmoothingEnabled = !s.pixel;
      s.dirty = true;
    };
    resizeRef.current = resize;
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap.current!);

    // Která země má být zvednutá; hodnota v s.lifts se k cíli blíží plynule (nahoru i dolů),
    // takže rychlé přejíždění myší mezi zeměmi neskáče.
    const updateLifts = (dt: number) => {
      const want = new Map<string, number>();
      const hov = s.hover && (s.interactive || s.explore) ? s.hover : s.tapped && s.explore ? s.tapped : null; // vždy jen jedna
      if (hov) want.set(hov, LIFT_HOVER);
      for (const [c, p] of Object.entries(s.paint)) if (PAINT[p].lift) want.set(c, LIFT_SEL);
      for (const c of want.keys()) if (!s.lifts.has(c)) s.lifts.set(c, 0);
      const up = 1 - Math.exp(-dt / 55), down = 1 - Math.exp(-dt / 22); // dolů rychleji než nahoru
      for (const [c, v] of s.lifts) {
        const t = want.get(c) ?? 0;
        // přejel jsem na jinou zemi → stará se odznačí hned (zvýrazněná je vždy jen jedna)
        const nv = t === 0 && hov && hov !== c ? 0 : Math.abs(t - v) < 0.3 ? t : v + (t - v) * (t > v ? up : down);
        if (nv !== v) s.dirty = true;
        if (nv === 0) s.lifts.delete(c); else s.lifts.set(c, nv);
      }
    };
    // Česká edice: Česko nahradí jeho kraje (ostatní státy zůstanou kvůli orientaci)
    const withRegions = (list: Shape[]) => (s.regions.length ? list.filter((x) => x.code !== 'CZ').concat(s.regions) : list);
    // v pixelovém stylu jen po celých pixelech (jinak se okraje rozmazávají a pohyb „škube“)
    const snap = (v: number) => (s.pixel ? Math.round(v / s.px) * s.px : v);
    const drawBase = (now: number) => {
      applyProj();
      const ctx = bctx;
      ctx.setTransform(s.k, 0, 0, s.k, 0, 0);
      ctx.clearRect(0, 0, s.w, s.h);
      const r = proj.scale(), [cx, cy] = proj.translate();
      // atmosféra (duhová záře)
      const glow = ctx.createRadialGradient(cx, cy, r * 0.94, cx, cy, r * 1.3);
      glow.addColorStop(0, 'rgba(120,230,255,0.55)');
      glow.addColorStop(0.3, 'rgba(255,110,200,0.22)');
      glow.addColorStop(1, 'rgba(255,110,200,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(cx, cy, r * 1.3, 0, Math.PI * 2); ctx.fill();
      // oceán
      const ocean = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.45, r * 0.05, cx, cy, r);
      ocean.addColorStop(0, '#5aa8ff'); ocean.addColorStop(0.55, '#2f6bf0'); ocean.addColorStop(1, '#1c3aa8');
      ctx.fillStyle = ocean;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      // síť
      gpath.context(ctx);
      ctx.beginPath(); gpath(graticule); ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = s.px * 0.6; ctx.stroke();
      // v pixelovém stylu má plátno 2–3× menší rozlišení → jemná mapa až při větším přiblížení
      const list = withRegions((s.pixel ? r / s.px < LOD_RADIUS / 2 : r < LOD_RADIUS) || !s.shapes.length ? s.lo : s.shapes);
      if (list.length) {
        // tvary mimo viditelnou část koule vůbec nepromítáme
        const center: [number, number] = [-s.rot[0], -s.rot[1]];
        const corner = Math.max(Math.hypot(cx, cy), Math.hypot(s.w - cx, cy), Math.hypot(cx, s.h - cy), Math.hypot(s.w - cx, s.h - cy));
        const vis = (corner >= r ? Math.PI / 2 : Math.asin(corner / r)) + 0.02;
        // „konec kola“: ostatní země ztlumíme, ať odpověď vynikne
        const dim = Object.values(s.paint).some((p) => p === 'hit' || p === 'reveal' || p === 'info');
        // ve hře: vybraná / pojmenovávaná země → ostatní mírně ztlumit, ať výběr vynikne
        const soft = !dim && Object.values(s.paint).some((p) => !!FOCUS[p]);
        const baseRGB = dim ? RGB_DIM : soft ? RGB_SOFT : RGB_LAND;
        // každý tvar se promítne jen jednou do Path2D; stejná cesta pak slouží pro výplň i hranice
        const lands = PALETTE.map(() => new Path2D());
        const flat: [Shape, Path2D][] = [];
        const lifted: [Shape, Path2D, number][] = [];
        const disk = Math.PI * r * r;
        for (const sh of list) {
          const dist = geoDistance(center, sh.centroid);
          if (dist - sh.rad > vis) continue;
          // Tvar na hraně viditelné polokoule: d3-geo ho při ořezu občas „převrátí“ a pak vyplní celou kouli
          // (glóbus na okamžik blikne barvou jedné země). Takový průmět poznáme podle plochy a vynecháme.
          if (dist + sh.rad > Math.PI / 2 - 0.05 && areaPath.area(sh.f as GeoPermissibleObjects) > disk * 0.5 && sh.area < Math.PI * 0.6) continue;
          const v = s.lifts.get(sh.code) ?? 0;
          if (v > 0 || s.paint[sh.code] || s.flashes.has(sh.code)) {
            const p2 = new Path2D(); gpath.context(p2 as unknown as CanvasRenderingContext2D); gpath(sh.f as GeoPermissibleObjects);
            if (v > 0) lifted.push([sh, p2, v]); else flat.push([sh, p2]);
          } else { gpath.context(lands[COLOR_IX.get(sh.code) ?? 0] as unknown as CanvasRenderingContext2D); gpath(sh.f as GeoPermissibleObjects); }
        }
        const bw = s.px * (s.zoom > 2 ? 1 : 0.7);
        ctx.strokeStyle = BORDER; ctx.lineWidth = bw;
        lands.forEach((pth, i) => { ctx.fillStyle = css(baseRGB[i]); ctx.fill(pth); ctx.stroke(pth); });
        // v = jak moc je země „zvednutá“ (0…1): barva se plynule prolíná do světlejší
        const fillOf = (sh: Shape, v: number) => {
          const p = s.paint[sh.code], ci = COLOR_IX.get(sh.code) ?? 0;
          if (p) return { ...PAINT[p], side: css(darkRGB(rgbOf(PAINT[p].fill), 0.45)) };
          const c = mixRGB(baseRGB[ci], RGB_HOVER[ci], v);
          return { fill: css(c), stroke: BORDER, side: css(darkRGB(c, 0.45)) };
        };
        const flashOn = (sh: Shape, p2: Path2D) => {
          const ft = s.flashes.get(sh.code);
          if (ft === undefined) return;
          const k = 1 - (now - ft) / 900;
          if (k <= 0) s.flashes.delete(sh.code);
          else { ctx.fillStyle = `rgba(255,59,59,${0.95 * k})`; ctx.fill(p2); }
        };
        for (const [sh, p2] of flat) {
          const c = fillOf(sh, 0);
          ctx.fillStyle = c.fill; ctx.fill(p2);
          flashOn(sh, p2);
          ctx.strokeStyle = c.stroke; ctx.lineWidth = s.paint[sh.code] ? s.px * 1.2 : bw; ctx.stroke(p2);
        }
        // „vytažené“ země: stín → boční stěny (vrstvy po 1 pixelu) → horní plocha posunutá nahoru
        const step = s.pixel ? s.px : 1;
        // zvednuté země: měkký stín → boční stěna → horní plocha (vybraná: bílá s barevným obrysem a září)
        const sh2 = s.k; // stín se zadává v pixelech plátna (transformace na něj nepůsobí)
        for (const [sh, p2, h] of lifted) {
          const c = fillOf(sh, Math.min(1, h / LIFT_HOVER));
          const lift = snap(h);
          ctx.save();
          ctx.shadowColor = 'rgba(14,6,44,0.5)'; ctx.shadowBlur = (3 + h * 1.4) * sh2; ctx.shadowOffsetY = h * 0.8 * sh2;
          ctx.fillStyle = c.side; ctx.fill(p2);
          ctx.restore();
          ctx.fillStyle = c.side;
          for (let k = step; k < lift; k += step) { ctx.save(); ctx.translate(0, -k); ctx.fill(p2); ctx.restore(); }
          ctx.save(); ctx.translate(0, -lift);
          ctx.lineJoin = 'round';
          const focus = FOCUS[s.paint[sh.code]];
          if (focus) {
            ctx.save(); ctx.shadowColor = focus; ctx.shadowBlur = 18 * sh2; ctx.fillStyle = c.fill; ctx.fill(p2); ctx.restore();
            ctx.fillStyle = c.fill; ctx.fill(p2);
            ctx.strokeStyle = focus; ctx.lineWidth = Math.max(s.px * 1.6, 2); ctx.stroke(p2);
          } else {
            ctx.fillStyle = c.fill; ctx.fill(p2);
            flashOn(sh, p2);
            ctx.strokeStyle = s.paint[sh.code] ? c.stroke : 'rgba(255,255,255,0.9)'; ctx.lineWidth = s.px * 1.3; ctx.stroke(p2);
          }
          ctx.restore();
        }
      }
      // síť jemně i přes pevninu, rovník o něco výrazněji
      ctx.beginPath(); gpath(graticule); ctx.strokeStyle = 'rgba(255,255,255,0.11)'; ctx.lineWidth = s.px * 0.5; ctx.stroke();
      ctx.beginPath(); gpath(equator); ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = s.px * 0.8; ctx.stroke();
      // popisky stupňů u středu pohledu (jen když je koule dost velká, ať to nepřekáží)
      if (r > 260) {
        const cLon = wrapLon(-s.rot[0]), cLat = -s.rot[1];
        const lon0 = Math.round(cLon / 15) * 15, lat0 = Math.max(-75, Math.min(75, Math.round(cLat / 15) * 15));
        ctx.font = `600 ${Math.round(10 * s.px)}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        const vis = (pt: [number, number]) => geoDistance([cLon, cLat], pt) < Math.PI / 2 - 0.25;
        for (let la = -75; la <= 75; la += 15) {
          const pt: [number, number] = [lon0 + 7.5, la];
          if (!vis(pt)) continue;
          const xy = proj(pt); if (!xy) continue;
          ctx.fillText(la === 0 ? '0°' : `${Math.abs(la)}° ${la > 0 ? 'N' : 'S'}`, xy[0] + 3 * s.px, xy[1] - 2 * s.px);
        }
        for (let lo = lon0 - 60; lo <= lon0 + 60; lo += 15) {
          const L = wrapLon(lo); // vždy −180…180 (i po mnoha otočkách glóbu)
          const pt: [number, number] = [L, lat0 + 7.5];
          if (!vis(pt)) continue;
          const xy = proj(pt); if (!xy) continue;
          ctx.fillText(L === 0 || Math.abs(L) === 180 ? `${Math.abs(L)}°` : `${Math.abs(L)}° ${L > 0 ? 'E' : 'W'}`, xy[0] + 3 * s.px, xy[1] - 2 * s.px);
        }
      }
      // stínování koule (3D dojem) + okraj
      const shadeG = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.15, cx, cy, r);
      shadeG.addColorStop(0, 'rgba(255,255,255,0.14)'); shadeG.addColorStop(0.7, 'rgba(255,255,255,0)'); shadeG.addColorStop(1, 'rgba(30,10,80,0.35)');
      ctx.fillStyle = shadeG;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = s.px; ctx.stroke();
    };

    const markerXY = (m: { lon: number; lat: number }): [number, number] | null => {
      const center: [number, number] = [-s.rot[0], -s.rot[1]];
      if (geoDistance(center, [m.lon, m.lat]) > Math.PI / 2 - 0.02) return null;
      return proj([m.lon, m.lat]) as [number, number];
    };

    const anchorOf = (code: string): [number, number] | null => {
      const m = MARKER_BY.get(code);
      const sh = s.byCode.get(code);
      const ll: [number, number] | null = m && (!sh || Math.sqrt(sh.area) * proj.scale() < 30) ? [m.lon, m.lat] : sh ? sh.centroid : m ? [m.lon, m.lat] : null;
      return ll ? markerXY({ lon: ll[0], lat: ll[1] }) : null;
    };
    const spawn = (x: number, y: number, n: number, power = 1) => {
      const now = performance.now();
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, v = (0.06 + Math.random() * 0.16) * power;
        s.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.12 * power, t0: now, life: 500 + Math.random() * 500 * power,
          col: PART_COLORS[(Math.random() * PART_COLORS.length) | 0], size: (Math.random() < 0.3 ? 2 : 1) * Math.max(2, s.px * 1.5) });
      }
      if (s.parts.length > 260) s.parts.splice(0, s.parts.length - 260);
    };
    burstRef.current = (code, n) => { const a = anchorOf(code); if (a) spawn(a[0], a[1] - LIFT_SEL, n, 1.6); };


    // ---------- karta země (DOM): 3D emoji + vlajka + název ----------
    const card = cardRef.current!;
    let cardCode: string | null = null, cardH = 0;
    const setCard = (code: string | null) => {
      if (code === cardCode) return;
      cardCode = code;
      card.classList.remove('on');
      if (!code) return;
      card.replaceChildren();
      const icons = document.createElement('div'); icons.className = 'gc-icons';
      countryIcons(code).forEach((em, i) => {
        const img = new Image(); img.src = emojiUrl(em); img.alt = ''; img.draggable = false; img.style.setProperty('--i', String(i));
        img.addEventListener('error', () => img.remove());
        icons.append(img);
      });
      const name = document.createElement('div'); name.className = 'gc-name';
      const f = flagUrl(code);
      if (f) { const fl = new Image(); fl.src = f; fl.alt = ''; fl.className = 'gc-flag'; fl.addEventListener('error', () => fl.remove()); name.append(fl); }
      const t = document.createElement('span'); t.textContent = labelRef.current?.(code) ?? ''; name.append(t);
      card.append(icons, name);
      cardH = card.offsetHeight;
      void card.offsetWidth; card.classList.add('on');
    };
    const placeCard = (now: number) => {
      const ex = s.explore && !s.show ? (s.hover || s.tapped) : null;
      const code = s.show && now >= s.show.t0 ? s.show.code : s.show ? null : ex;
      setCard(code);
      if (!code) return;
      const a = anchorOf(code);
      if (!a) { card.style.opacity = '0'; return; }
      card.style.opacity = '';
      const top = a[1] - (s.lifts.get(code) ?? 0) - 12;
      const below = top - cardH < 64; // u horního okraje (lišta s přezdívkou) radši pod zemi
      const x = clamp(a[0], 90, s.w - 90);
      const y = below ? a[1] + 16 : top;
      card.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, ${below ? '0' : '-100%'})`;
    };

    const drawOverlay = (now: number) => {
      const ctx = octx;
      ctx.setTransform(s.k, 0, 0, s.k, 0, 0);
      ctx.clearRect(0, 0, s.w, s.h);
      for (const m of s.markers) {
        const xy = markerXY(m);
        if (!xy) continue;
        const p = s.paint[m.code] || (s.hover === m.code ? 'selected' : null);
        const flashing = s.flashes.has(m.code);
        const col = flashing ? '#ff3b3b' : p ? (FOCUS[p] ?? PAINT[p].fill) : '#ffffff';
        const ph = ((now / 2400 + hashPhase(m.code)) % 1);
        const big = !!p || flashing;
        const r0 = Math.max(big ? 4.5 : 2.5, s.px * (big ? 2 : 1.2));
        const rr = r0 + ph * (big ? 12 : 7);
        ctx.globalAlpha = (big ? 0.8 : 0.4) * (1 - ph);
        ctx.strokeStyle = col; ctx.lineWidth = s.px * (s.pixel ? 1 : 1.2);
        if (s.pixel) {
          // pixelové body: čtverečky a čtvercová „vlna“
          ctx.strokeRect(xy[0] - rr, xy[1] - rr, rr * 2, rr * 2);
          ctx.globalAlpha = 1;
          ctx.fillStyle = BORDER; ctx.fillRect(xy[0] - r0 - s.px * 0.5, xy[1] - r0 - s.px * 0.5, r0 * 2 + s.px, r0 * 2 + s.px);
          ctx.fillStyle = col; ctx.fillRect(xy[0] - r0, xy[1] - r0, r0 * 2, r0 * 2);
        } else {
          ctx.beginPath(); ctx.arc(xy[0], xy[1], rr, 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.beginPath(); ctx.arc(xy[0], xy[1], r0, 0, Math.PI * 2);
          ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = BORDER; ctx.lineWidth = 1.2; ctx.stroke();
        }
      }
      // špendlíky (Česká edice – města): tip růžově, správné místo zeleně, mezi nimi čára
      if (s.pins.length) {
        const pts = s.pins.map((pn) => ({ pn, xy: markerXY(pn) }));
        const g = pts.find((x) => x.pn.kind === 'guess'), a = pts.find((x) => x.pn.kind === 'answer');
        if (g?.xy && a?.xy) {
          ctx.save(); ctx.setLineDash([6, 5]); ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(g.xy[0], g.xy[1]); ctx.lineTo(a.xy[0], a.xy[1]); ctx.stroke(); ctx.restore();
        }
        for (const { pn, xy } of pts) {
          if (!xy) continue;
          const col = pn.kind === 'answer' ? '#3ee08f' : '#ff2e88';
          const ph = (now / 1400) % 1;
          ctx.globalAlpha = 0.7 * (1 - ph); ctx.strokeStyle = col; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(xy[0], xy[1], 7 + ph * 14, 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.beginPath(); ctx.arc(xy[0], xy[1], 7, 0, Math.PI * 2);
          ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5; ctx.stroke();
        }
      }
      // částice (jen oslava správné odpovědi)
      const g = 0.0006;
      s.parts = s.parts.filter((q) => now - q.t0 < q.life);
      for (const q of s.parts) {
        const t = now - q.t0;
        const x = q.x + q.vx * t, y = q.y + q.vy * t + 0.5 * g * t * t;
        ctx.globalAlpha = 1 - t / q.life;
        ctx.fillStyle = q.col;
        const z = q.size;
        ctx.fillRect(Math.round(x / s.px) * s.px - z / 2, Math.round(y / s.px) * s.px - z / 2, z, z);
      }
      ctx.globalAlpha = 1;
      placeCard(now);
    };

    const tick = (now: number) => {
      if (!alive) return;
      const dt = Math.min(64, now - last); last = now;
      if (s.flight) {
        const f = s.flight;
        const t = clamp((now - f.t0) / f.dur, 0, 1), e = ease(t);
        const c = geoInterpolate(f.from, f.to)(e);
        s.rot = [-c[0], -c[1]];
        const mid = f.arc * Math.sin(Math.PI * t) * 0.45;
        s.zoom = s.zt = (f.z0 + (f.z1 - f.z0) * e) * (1 - mid);
        if (t >= 1) s.flight = null;
        s.dirty = true;
      } else if (!s.drag) {
        if (Math.abs(s.vel[0]) + Math.abs(s.vel[1]) > 0.002) {
          s.rot = [s.rot[0] + s.vel[0] * dt, clamp(s.rot[1] + s.vel[1] * dt, -88, 88)];
          const decay = Math.pow(0.92, dt / 16.7); // nezávislé na snímkové frekvenci
          s.vel = [s.vel[0] * decay, s.vel[1] * decay];
          s.dirty = true;
        }
        // auto-rotace: při najetí na zemi plynule zpomalí a zastaví, pak se zase rozjede
        const spinTo = s.autoRotate && !(s.explore && (s.hover || s.tapped)) ? 1 : 0;
        s.spin += (spinTo - s.spin) * (1 - Math.exp(-dt / 350));
        if (s.spin > 0.003) { s.rot = [s.rot[0] + dt * 0.006 * s.spin, s.rot[1]]; s.dirty = true; }
      }
      if (!s.flight && !s.drag?.pinch && Math.abs(s.zt - s.zoom) > s.zoom * 0.002) {
        s.zoom += (s.zt - s.zoom) * (1 - Math.exp(-dt / 70));
        s.dirty = true;
      }
      // glóbus se pod stojící myší pohnul (setrvačnost, zoom, přelet) → znovu zjistit, nad čím myš je
      const userMove = !!s.flight || Math.abs(s.vel[0]) + Math.abs(s.vel[1]) > 0.002 || Math.abs(s.zt - s.zoom) > s.zoom * 0.002;
      if (userMove && s.mouse && !s.drag && !s.hoverAt && now - s.repickT > 80) s.hoverAt = s.mouse;
      if (s.hoverAt) {
        const at = s.hoverAt;
        s.hoverAt = null; s.repickT = now;
        const h = (s.interactive || s.explore) && !s.pointPick ? pick(at.x, at.y) : null;
        if (h !== s.hover) {
          s.hover = h; s.hoverT = now; s.dirty = true; over.style.cursor = h ? 'pointer' : 'grab';
        }
      }
      updateLifts(dt);
      if (s.flashes.size) s.dirty = true;
      if (s.dirty) { s.dirty = false; const t0 = performance.now(); drawBase(now); if (import.meta.env.DEV) { const st = ((window as any).__globe ||= { n: 0, ms: 0 }); st.n++; st.ms += performance.now() - t0; } }
      else applyProj();
      // drobné ostrovy: bod jen tehdy, když jsou při tomto přiblížení špatně vidět / trefitelné
      const R = proj.scale();
      s.markers = MARKERS.concat(ISLANDS.filter((m) => { const sh = s.byCode.get(m.code); return !!sh && Math.sqrt(sh.area) * R < ISLAND_PX; }));
      drawOverlay(now);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    // ---------- picking ----------
    const pick = (x: number, y: number): string | null => {
      applyProj();
      const [cx, cy] = proj.translate();
      if (Math.hypot(x - cx, y - cy) > proj.scale()) return null;
      const ll = proj.invert!([x, y]);
      if (!ll) return null;
      const contains = (sh: Shape) => {
        const [[x0, y0], [x1, y1]] = sh.bounds;
        if (ll[1] < y0 - 0.5 || ll[1] > y1 + 0.5) return false;
        if (x1 >= x0 && (ll[0] < x0 - 0.5 || ll[0] > x1 + 0.5)) return false;
        return geoContains(sh.f as GeoPermissibleObjects, ll);
      };
      // 1) přesný zásah území s bodem, 2) země pod prstem, 3) nejbližší bod:
      //    na moři s velkou tolerancí (prst), na pevnině jen těsně vedle bodu (ať jde kliknout i na pobřeží)
      const shapes = withRegions(s.shapes.length ? s.shapes : s.lo);
      const marked = new Set(s.markers.map((m) => m.code));
      for (const sh of shapes) if (marked.has(sh.code) && contains(sh)) return sh.code;
      let land: string | null = null;
      for (const sh of shapes) if (sh.code !== 'AQ' && contains(sh)) { land = sh.code; break; }
      let best: string | null = null, bestD = land ? 8 : 22;
      for (const m of s.markers) {
        const xy = markerXY(m);
        if (!xy) continue;
        const d = Math.hypot(xy[0] - x, xy[1] - y);
        if (d < bestD) { bestD = d; best = m.code; }
      }
      return best ?? land;
    };

    // ---------- pointer interaction ----------
    const el = over;
    const pos = (e: PointerEvent | WheelEvent) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const sens = () => 72 / (baseScale() * s.zoom);
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return; // pravé/prostřední tlačítko glóbem netočí
      try { el.setPointerCapture(e.pointerId); } catch { /* ukazatel už neexistuje */ }
      const p = pos(e);
      s.pointers.set(e.pointerId, p);
      s.flight = null; s.vel = [0, 0]; s.samples = [];
      if (s.pointers.size >= 2) {
        // dva prsty: přibližování k místu mezi prsty – zapamatujeme si, který bod glóbu pod ním je
        const [a, b] = [...s.pointers.values()];
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        applyProj();
        const [cx, cy] = proj.translate();
        const anchor = Math.hypot(mx - cx, my - cy) < proj.scale() * 0.98 ? (proj.invert!([mx, my]) as [number, number] | null) : null;
        s.drag = { x: mx, y: my, t: performance.now(), moved: 99, lastX: mx, lastY: my, lastT: performance.now(), pinch: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), zoom0: s.zoom, anchor };
        s.hover = null;
      } else {
        s.drag = { x: p.x, y: p.y, t: performance.now(), moved: 0, lastX: p.x, lastY: p.y, lastT: performance.now() };
      }
    };
    const onMove = (e: PointerEvent) => {
      const p = pos(e);
      // myš už nemá stisknuté tlačítko, ale „puštění“ se ztratilo (mimo okno, kontextové menu…) → ukončit tažení
      if (s.drag && e.pointerType === 'mouse' && e.buttons === 0) { onUp(e); return; }
      if (!s.drag) {
        if (e.pointerType === 'mouse') { s.mouse = p; if (s.interactive || s.explore) s.hoverAt = p; }
        return;
      }
      s.pointers.set(e.pointerId, p);
      if (s.pointers.size >= 2 && s.drag.pinch) {
        const [a, b] = [...s.pointers.values()];
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        s.zoom = s.zt = clamp(s.drag.zoom0! * (Math.hypot(a.x - b.x, a.y - b.y) / s.drag.pinch), 0.8, 30);
        const k = sens();
        const an = s.drag.anchor;
        if (an) {
          // bod glóbu, který byl na začátku mezi prsty, držíme pořád mezi prsty (zoom i posun dvěma prsty)
          for (let i = 0; i < 3; i++) {
            applyProj();
            if (geoDistance([-s.rot[0], -s.rot[1]], an) > Math.PI / 2 - 0.05) break;
            const q = proj(an)!;
            s.rot = [s.rot[0] + (mx - q[0]) * k, clamp(s.rot[1] - (my - q[1]) * k, -88, 88)];
          }
        } else {
          s.rot = [s.rot[0] + (mx - s.drag.lastX) * k, clamp(s.rot[1] - (my - s.drag.lastY) * k, -88, 88)];
        }
        s.drag.lastX = mx; s.drag.lastY = my;
        s.autoRotate = false;
        s.dirty = true;
        return;
      }
      const now = performance.now();
      const dx = p.x - s.drag.lastX, dy = p.y - s.drag.lastY;
      s.drag.moved += Math.abs(dx) + Math.abs(dy);
      const k = sens();
      s.rot = [s.rot[0] + dx * k, clamp(s.rot[1] - dy * k, -88, 88)];
      s.samples.push({ t: now, a: s.rot[0], b: s.rot[1] });
      while (s.samples.length > 2 && now - s.samples[0].t > 110) s.samples.shift();
      s.drag.lastX = p.x; s.drag.lastY = p.y; s.drag.lastT = now;
      s.autoRotate = false;
      s.dirty = true;
      if (s.hover) { s.hover = null; }
    };
    const onUp = (e: PointerEvent) => {
      const d = s.drag;
      s.pointers.delete(e.pointerId);
      if (e.pointerType === 'mouse') s.pointers.clear(); // myš je jen jedna – nic nesmí zůstat „viset“
      if (s.pointers.size > 0) {
        // zvedl se jeden prst ze dvou → zbylý prst plynule pokračuje v otáčení odtud, kde je (žádný skok)
        if (d) {
          const [q] = [...s.pointers.values()];
          s.drag = { x: q.x, y: q.y, t: d.t, moved: 99, lastX: q.x, lastY: q.y, lastT: performance.now() };
          s.samples = [];
        }
        return;
      }
      s.drag = null;
      if (e.pointerType === 'mouse') { s.mouse = pos(e); s.hoverAt = s.mouse; }
      if (!d) return;
      // setrvačnost z průměrné rychlosti za posledních ~100 ms (ne z jednoho krátkého pohybu), omezená shora
      s.vel = [0, 0];
      const now = performance.now(), sm = s.samples;
      if (!d.pinch && sm.length >= 2 && now - sm[sm.length - 1].t < 60) {
        const a = sm[0], b = sm[sm.length - 1], span = b.t - a.t;
        if (span >= 24) {
          let vx = (b.a - a.a) / span, vy = (b.b - a.b) / span;
          const v = Math.hypot(vx, vy), max = 0.14 / Math.max(1, s.zoom); // °/ms
          if (v > max) { vx *= max / v; vy *= max / v; }
          if (v > 0.006) s.vel = [vx, vy];
        }
      }
      s.samples = [];
      if (d.moved < 8 && !d.pinch && performance.now() - d.t < 600 && (s.interactive || s.explore)) {
        s.vel = [0, 0];
        const p = pos(e);
        if (s.interactive && s.pointPick) {
          applyProj();
          const [cx, cy] = proj.translate();
          const ll = Math.hypot(p.x - cx, p.y - cy) <= proj.scale() ? proj.invert!([p.x, p.y]) : null;
          if (ll) onPointRef.current?.([ll[0], ll[1]]);
          return;
        }
        const code = pick(p.x, p.y);
        if (s.interactive) {
          if (code) onPickRef.current?.(code);
        } else if (e.pointerType !== 'mouse' && code !== s.tapped) {
          // průzkum: ťuknutí ukáže objekty země (na dotykovém displeji není najetí myší)
          s.tapped = code; s.hoverT = performance.now(); s.dirty = true;
          if (code) s.autoRotate = false;
        }
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      s.flight = null;
      s.zt = clamp(s.zt * Math.exp(-e.deltaY * 0.0016), 0.8, 30);
      s.dirty = true;
    };
    const onLeave = () => { s.hoverAt = null; s.mouse = null; if (s.hover) { s.hover = null; s.dirty = true; } };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    // ztracené zachycení myši = konec tažení (dotyk má vlastní pointerup / pointercancel)
    const onLost = (e: PointerEvent) => { if (e.pointerType === 'mouse' && s.drag) onUp(e); };
    el.addEventListener('lostpointercapture', onLost);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      alive = false; cancelAnimationFrame(raf); ro.disconnect();
      el.removeEventListener('pointerdown', onDown); el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onUp); el.removeEventListener('lostpointercapture', onLost);
      el.removeEventListener('pointerleave', onLeave); el.removeEventListener('wheel', onWheel);
    };
  }, []);

  return (
    <div ref={wrap} className="globe">
      <canvas ref={baseRef} />
      <canvas ref={overRef} style={{ touchAction: 'none', cursor: 'grab' }} />
      <div ref={cardRef} className="globe-card" aria-hidden="true" />
    </div>
  );
});
