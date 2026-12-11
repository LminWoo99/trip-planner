import { useEffect, useRef, useState } from "react";
import { besideOf, route, slotsFor, tileAt, type Tile } from "./gameField";

// Game mode: the day's stops as flags on a small dot-art field, two travelers walking between them.
// Drawn on our own canvas (no Google map), so it also works offline and costs no map loads.

export interface GameStop {
  readonly id: string;
  readonly n: number;
  readonly title: string;
  readonly time: string;
  readonly place: string;
  readonly done: boolean;
}

interface Props {
  stops: readonly GameStop[];
  /** a new seq walks the pair to that stop, even if it is the same stop again */
  walk: { id: string; seq: number } | null;
  dayN: number;
  dateLabel: string;
}

const C = {
  grass: "#78c850", grass2: "#58a838", path: "#ecdca4", pebble: "#c8b070", tree: "#2f7a3a", tree2: "#4aa850", trunk: "#7a4a28",
  water: "#4f8ef0", wave: "#b0d4ff", tall: "#3a9a40", blade: "#1f6a2a", petal1: "#f05060", petal2: "#f8d040",
  roof: "#d84444", roof2: "#b02c2c", wall: "#f8f0e0", door: "#6a4428", win: "#7ab8f0", edge: "#283040",
  pin: "#5b4fe0", done: "#9aa0a8", white: "#ffffff", box: "#f8f8f8", boxEdge: "#3060b0", boxLine: "#a8c0e8", text: "#303038",
  night: "#18203c", star: "#f8d860", heart: "#f05078",
};
const FIELD_PX = { w: 240, h: 144 };

type Dir = "up" | "down" | "left" | "right";
type Step = "stand" | "a" | "b";
type Bitmap = readonly string[];
type Palette = Readonly<Record<string, string>>;

// two travelers (10x12): k outline, h hat, r hair, s skin, b top, p pants
const HEAD = ["..kkkkkk..", ".khhhhhhk.", "khhhhhhhhk", "kkkkkkkkkk"];
const SHEAD = ["..kkkkkk..", ".khhhhhhk.", "khhhhhhhhk", "..kkkkkkkk"];
const BODY = ["..kbbbbk..", ".kbbbbbbk.", "kskbbbbksk"];
const SBODY = ["..kbbbbk..", "..kbbbbk..", "..kbsbbk.."];
const LEGS: Record<Step, Bitmap> = { stand: [".kppkkppk.", ".kkk..kkk."], a: [".kppkkppk.", ".kkk......"], b: [".kppkkppk.", "......kkk."] };
const SLEGS: Record<Step, Bitmap> = { stand: ["..kppppk..", "..kk..kk.."], a: ["..kppppk..", ".kk....kk."], b: ["..kppppk..", "...kkkk..."] };
const FACES = [
  { front: [".kssssssk.", ".kskssksk.", ".kssssssk."], back: [".khhhhhhk.", ".khhhhhhk.", ".kssssssk."], side: [".khhssssk.", ".khhssksk.", ".khsssssk."] },
  { front: [".krssssrk.", ".krksskrk.", ".krssssrk."], back: [".krrrrrrk.", ".krrrrrrk.", ".krrrrrrk."], side: [".krrssssk.", ".krrssksk.", ".krrsssk.."] },
];
const PAL: readonly Palette[] = [
  { k: C.edge, h: "#e04848", s: "#f8d0a8", b: "#3878e0", p: "#40485a" },
  { k: C.edge, h: "#3fae6a", r: "#8a5030", s: "#f8d0a8", b: "#f08838", p: "#40485a" },
];
const DIGITS: Record<string, Bitmap> = {
  0: ["###", "#.#", "#.#", "#.#", "###"], 1: [".#.", "##.", ".#.", ".#.", "###"], 2: ["##.", "..#", ".#.", "#..", "###"],
  3: ["##.", "..#", ".#.", "..#", "##."], 4: ["#.#", "#.#", "###", "..#", "..#"], 5: ["###", "#..", "##.", "..#", "##."],
  6: [".##", "#..", "###", "#.#", "###"], 7: ["###", "..#", ".#.", ".#.", ".#."], 8: ["###", "#.#", "###", "#.#", "###"], 9: ["###", "#.#", "###", "..#", "##."],
};
const CHECK = ["....#", "...#.", "#.#..", ".#...", "....."];
const HEART = [".##.##.", "#######", "#######", ".#####.", "..###..", "...#..."];

function sprite(who: number, dir: Dir, st: Step): Bitmap {
  const f = FACES[who];
  if (dir === "left" || dir === "right") return [...SHEAD, ...f.side, ...SBODY, ...SLEGS[st]];
  return [...HEAD, ...(dir === "up" ? f.back : f.front), ...BODY, ...LEGS[st]];
}
const dirOf = (a: Tile, b: Tile): Dir => (b[0] > a[0] ? "right" : b[0] < a[0] ? "left" : b[1] > a[1] ? "down" : "up");

interface State {
  t: number;
  me: Tile; mate: Tile; dir: Dir; mateDir: Dir;
  steps: Tile[]; prog: number; n: number;
  mode: "idle" | "walk" | "arrive" | "talk";
  timer: number; target: number;
  lines: string[] | null; typed: number;
  intro: number; introKind: "open" | "day";
}

export function TripGame({ stops, walk, dayN, dateLabel }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const props = useRef({ stops, dayN, dateLabel });
  props.current = { stops, dayN, dateLabel };
  const api = useRef<{ walkTo: (i: number) => void; newDay: () => void } | null>(null);
  const [said, setSaid] = useState("");

  useEffect(() => {
    const cv = canvas.current!;
    const c = cv.getContext("2d")!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = FIELD_PX.w, H = FIELD_PX.h, OX = 0, OY = 0, visible = true, raf = 0, last = performance.now();
    const textCache = new Map<string, HTMLCanvasElement>();

    const R = (col: string, x: number, y: number, w: number, h: number) => { c.fillStyle = col; c.fillRect(x | 0, y | 0, w, h); };
    const bitmap = (rows: Bitmap, x: number, y: number, pal: Palette, flip = false) => {
      for (let r = 0; r < rows.length; r++) for (let i = 0; i < rows[r].length; i++) {
        const col = pal[rows[r][flip ? rows[r].length - 1 - i : i]];
        if (col) R(col, x + i, y + r, 1, 1);
      }
    };
    // small text, hard-thresholded so it reads as dot text when the canvas is scaled up
    const pxText = (str: string, size: number, color: string) => {
      const k = `${str}|${size}|${color}`;
      const hit = textCache.get(k);
      if (hit) return hit;
      const t = document.createElement("canvas"), x = t.getContext("2d")!;
      const font = `700 ${size}px "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif`;
      x.font = font;
      t.width = Math.max(1, Math.ceil(x.measureText(str).width) + 2);
      t.height = Math.ceil(size * 1.45);
      x.font = font; x.textBaseline = "top"; x.fillStyle = "#000"; x.fillText(str, 1, 1);
      const d = x.getImageData(0, 0, t.width, t.height);
      const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
      for (let i = 0; i < d.data.length; i += 4) {
        const on = d.data[i + 3] > 80;
        d.data[i] = rgb[0]; d.data[i + 1] = rgb[1]; d.data[i + 2] = rgb[2]; d.data[i + 3] = on ? 255 : 0;
      }
      x.putImageData(d, 0, 0);
      textCache.set(k, t);
      return t;
    };
    const fit = (str: string, size: number, max: number) => {
      if (pxText(str, size, C.text).width <= max) return str;
      let s = str;
      while (s.length > 1 && pxText(`${s}…`, size, C.text).width > max) s = s.slice(0, -1);
      return `${s}…`;
    };

    // canvas follows the card's shape; the 240x144 field stays whole and the rest is forest
    const resize = () => {
      const box = cv.parentElement!.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const ratio = box.width / box.height;
      if (ratio >= FIELD_PX.w / FIELD_PX.h) { H = FIELD_PX.h; W = Math.round(H * ratio); } else { W = FIELD_PX.w; H = Math.round(W / ratio); }
      cv.width = W; cv.height = H; c.imageSmoothingEnabled = false;
      OX = Math.round((W - FIELD_PX.w) / 2); OY = Math.round((H - FIELD_PX.h) / 2);
    };

    const slots = () => slotsFor(props.current.stops.length);
    const s: State = {
      t: 0, me: [1, 5], mate: [2, 5], dir: "down", mateDir: "down", steps: [], prog: 0, n: 0,
      mode: "idle", timer: 0, target: -1, lines: null, typed: 0, intro: 0, introKind: "open",
    };
    const place = () => {
      const st = props.current.stops, sl = slots();
      let k = -1;
      st.forEach((x, i) => { if (x.done) k = i; });
      s.me = sl[Math.max(0, k)] ?? [1, 5];
      s.mate = besideOf(s.me);
      s.dir = "down"; s.mateDir = dirOf(s.mate, s.me);
      s.steps = []; s.mode = "idle"; s.lines = null;
      setSaid("");
    };
    const arrive = () => { s.mode = "arrive"; s.timer = reduce ? 0 : 0.6; s.mateDir = dirOf(s.mate, s.me); };
    api.current = {
      walkTo(i) {
        const target = slots()[i];
        if (!target) return;
        s.target = i; s.lines = null; s.prog = 0;
        s.steps = route(s.me, target);
        if (!s.steps.length || reduce) {
          if (s.steps.length > 1) s.mate = s.steps[s.steps.length - 2];
          s.me = target; s.steps = []; arrive();
        } else s.mode = "walk";
      },
      newDay() { place(); s.intro = reduce ? 0 : 0.0001; s.introKind = "day"; },
    };
    place();
    s.intro = reduce ? 0 : 0.0001;

    const total = () => (s.lines ? s.lines.reduce((a, l) => a + l.length, 0) : 0);
    const update = (dt: number) => {
      s.t += dt;
      if (s.intro > 0) { s.intro += dt; if (s.intro > (s.introKind === "day" ? 2.3 : 1.0)) s.intro = 0; return; }
      if (s.mode === "walk") {
        const next = s.steps[0];
        s.dir = dirOf(s.me, next); s.mateDir = dirOf(s.mate, s.me);
        s.prog += dt / 0.2;
        if (s.prog >= 1) { s.prog = 0; s.mate = s.me; s.me = next; s.steps.shift(); s.n++; if (!s.steps.length) arrive(); }
      } else if (s.mode === "arrive") {
        s.timer -= dt;
        if (s.timer <= 0) {
          const stop = props.current.stops[s.target];
          if (!stop) { s.mode = "idle"; return; }
          const max = W - 18;
          s.lines = [fit(`둘이서 ${stop.title} 도착!`, 11, max), fit([stop.time, stop.place].filter(Boolean).join(" · ") || `${stop.n}번째 장소`, 11, max)];
          s.typed = reduce ? 999 : 0; s.mode = "talk"; s.timer = 3.2;
          setSaid(s.lines.join(" "));
        }
      } else if (s.mode === "talk") {
        if (s.typed < total()) s.typed += dt * 24;
        else { s.timer -= dt; if (s.timer <= 0) { s.mode = "idle"; s.lines = null; } }
      }
    };

    const tile = (ch: string, x: number, y: number) => {
      if (ch === "P") { R(C.path, x, y, 16, 16); R(C.pebble, x + 3, y + 4, 2, 1); R(C.pebble, x + 12, y + 9, 1, 1); R(C.pebble, x + 7, y + 13, 2, 1); }
      else if (ch === "T") {
        R(C.grass, x, y, 16, 16); R(C.edge, x + 2, y + 1, 12, 11); R(C.tree, x + 3, y + 2, 10, 9);
        R(C.tree2, x + 4, y + 3, 4, 3); R(C.tree2, x + 9, y + 6, 2, 2); R(C.grass, x + 2, y + 1, 1, 1); R(C.grass, x + 13, y + 1, 1, 1);
        R(C.edge, x + 6, y + 12, 4, 4); R(C.trunk, x + 7, y + 12, 2, 3);
      } else if (ch === "w") {
        const o = Math.floor(s.t * 2) % 2 ? 4 : 0;
        R(C.water, x, y, 16, 16); R(C.wave, x + 2 + o, y + 4, 4, 1); R(C.wave, x + 9 - o, y + 11, 4, 1);
      } else if (ch === "t") {
        R(C.tall, x, y, 16, 16);
        for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) {
          const bx = x + 1 + j * 5, by = y + 3 + i * 7;
          R(C.blade, bx, by + 2, 1, 3); R(C.blade, bx + 1, by, 1, 3); R(C.blade, bx + 2, by + 1, 1, 4); R(C.grass, bx + 3, by + 2, 1, 3);
        }
      } else {
        R(C.grass, x, y, 16, 16); R(C.grass2, x + 3, y + 5, 1, 1); R(C.grass2, x + 5, y + 5, 1, 1); R(C.grass2, x + 4, y + 6, 1, 1);
        R(C.grass2, x + 10, y + 11, 1, 1); R(C.grass2, x + 12, y + 11, 1, 1); R(C.grass2, x + 11, y + 12, 1, 1);
        if (ch === "f") {
          const b = Math.floor(s.t * 1.5) % 2;
          for (const [fx, fy, col] of [[5, 6, C.petal1], [11, 9, C.petal2]] as const) {
            const X = x + fx, Y = y + fy + b;
            R(col, X - 1, Y, 3, 1); R(col, X, Y - 1, 1, 3); R(C.white, X, Y, 1, 1);
          }
        }
      }
    };
    const house = (x: number, y: number) => {
      R(C.edge, x, y + 2, 32, 13); R(C.roof, x + 1, y + 3, 30, 11);
      for (let i = 0; i < 3; i++) R(C.roof2, x + 2, y + 5 + i * 3, 28, 1);
      R(C.edge, x + 1, y + 15, 30, 17); R(C.wall, x + 2, y + 16, 28, 15); R(C.door, x + 13, y + 22, 6, 10);
      R(C.edge, x + 4, y + 19, 6, 5); R(C.win, x + 5, y + 20, 4, 3); R(C.edge, x + 22, y + 19, 6, 5); R(C.win, x + 23, y + 20, 4, 3);
    };
    const flag = (t: Tile, n: number, done: boolean, lift: number) => {
      const digits = String(n).split("");
      const inner = done ? 6 : digits.length * 4 + 2;
      const x = t[0] * 16 + 11 - inner - 1, y = t[1] * 16 - lift;
      R(C.edge, t[0] * 16 + 11, y + 1, 1, 14); R(C.edge, x - 1, y + 1, inner + 2, 7); R(done ? C.done : C.pin, x, y + 2, inner, 5);
      if (done) bitmap(CHECK, x, y + 2, { "#": C.white });
      else digits.forEach((d, i) => bitmap(DIGITS[d], x + 1 + i * 4, y + 2, { "#": C.white }));
    };
    const bubble = (x: number, y: number, heart: boolean) => {
      R(C.edge, x, y, 11, 11); R(C.white, x + 1, y + 1, 9, 9);
      if (heart) bitmap(HEART, x + 2, y + 3, { "#": C.heart });
      else { R(C.text, x + 5, y + 2, 1, 5); R(C.text, x + 5, y + 8, 1, 1); }
    };
    const traveler = (who: number, x: number, y: number, dir: Dir, st: Step, bob: number) => {
      bitmap(sprite(who, dir, st), x + 3, y + 3 - bob, PAL[who], dir === "left");
      if (tileAt(Math.round(x / 16), Math.round(y / 16)) === "t") {
        for (let j = 0; j < 3; j++) { const bx = x + 1 + j * 5, by = y + 10; R(C.blade, bx, by + 2, 1, 4); R(C.blade, bx + 1, by, 1, 6); R(C.blade, bx + 2, by + 1, 1, 5); }
      }
    };

    const draw = () => {
      const { stops: st, dayN: dn, dateLabel: dl } = props.current;
      if (s.intro > 0 && s.introKind === "day" && s.intro < 1.4) {
        R(C.night, 0, 0, W, H);
        const big = pxText(`DAY ${dn}`, 24, C.white);
        c.drawImage(big, Math.round(W / 2 - big.width / 2), Math.round(H / 2 - 26));
        const sub = pxText(dl, 11, C.wave);
        c.drawImage(sub, Math.round(W / 2 - sub.width / 2), Math.round(H / 2 + 10));
        [[40, 30], [200, 36], [46, 112], [194, 116], [120, 22]].forEach(([x, y], i) => {
          const col = Math.floor(s.intro * 6 + i) % 2 ? C.star : C.boxEdge;
          R(col, x + OX - 2, y + OY, 5, 1); R(col, x + OX, y + OY - 2, 1, 5);
        });
        return;
      }
      c.save();
      c.translate(OX, OY);
      const x0 = Math.floor(-OX / 16) - 1, y0 = Math.floor(-OY / 16) - 1;
      for (let y = y0; y <= y0 + Math.ceil(H / 16) + 2; y++) for (let x = x0; x <= x0 + Math.ceil(W / 16) + 2; x++) {
        const ch = tileAt(x, y);
        tile(ch === "h" ? "g" : ch, x * 16, y * 16);
      }
      house(32, 48); house(192, 48);
      const sl = slots(), popAt = s.introKind === "day" ? 1.7 : 0.5;
      st.forEach((stop, i) => {
        if (!sl[i]) return;
        if (s.intro > 0) { const k = s.intro - popAt - i * 0.12; if (k >= 0) flag(sl[i], stop.n, stop.done, k < 0.1 ? 3 : 0); return; }
        flag(sl[i], stop.n, stop.done, 0);
      });
      let px = s.me[0] * 16, py = s.me[1] * 16, qx = s.mate[0] * 16, qy = s.mate[1] * 16, step: Step = "stand", bob = 0, mateBob = 0;
      if (s.mode === "walk" && s.steps.length) {
        const [tx, ty] = s.steps[0];
        px += (tx - s.me[0]) * 16 * s.prog; py += (ty - s.me[1]) * 16 * s.prog;
        qx += (s.me[0] - s.mate[0]) * 16 * s.prog; qy += (s.me[1] - s.mate[1]) * 16 * s.prog;
        step = s.prog < 0.5 ? (s.n % 2 ? "a" : "b") : "stand";
        bob = mateBob = s.prog < 0.5 ? 1 : 0;
      } else if (s.mode === "idle") { bob = Math.floor(s.t * 1.6) % 2; mateBob = 1 - bob; }
      const mateStep: Step = step === "a" ? "b" : step === "b" ? "a" : "stand";
      const pair = [
        { who: 0, x: px, y: py, dir: s.dir, st: step, bob },
        { who: 1, x: qx, y: qy, dir: s.mateDir, st: mateStep, bob: mateBob },
      ].sort((a, b) => a.y - b.y);
      for (const p of pair) traveler(p.who, p.x, p.y, p.dir, p.st, p.bob);
      if (s.mode === "arrive") {
        bubble(px + 3, py - 10 - (s.timer > 0.4 ? 3 : 0), false);
        if (s.timer < 0.45) bubble(qx + 3, qy - 10, true);
      }
      c.restore();

      if (s.lines) {
        const y = H - 44;
        R(C.boxEdge, 0, y, W, 44); R(C.box, 2, y + 2, W - 4, 40); R(C.boxLine, 4, y + 4, W - 8, 1); R(C.boxLine, 4, y + 39, W - 8, 1);
        let left = Math.floor(s.typed);
        s.lines.forEach((ln, i) => {
          const part = ln.slice(0, Math.max(0, Math.min(ln.length, left)));
          left -= ln.length;
          if (part) c.drawImage(pxText(part, 11, C.text), 9, y + 6 + i * 16);
        });
      } else if (s.mode === "idle" && s.intro === 0 && st.length > 0) {
        const hint = pxText("번호를 누르면 둘이 걸어가요", 10, C.text);
        R(C.boxEdge, 3, H - 17, hint.width + 10, 15); R(C.box, 4, H - 16, hint.width + 8, 13); c.drawImage(hint, 8, H - 15);
      }
      if (s.intro > 0) {
        const t = s.introKind === "day" ? s.intro - 1.4 : s.intro;
        if (s.introKind === "open" && t < 0.3) { if (Math.floor(t / 0.075) % 2 === 0) R(C.white, 0, 0, W, H); }
        else {
          const k = (t - (s.introKind === "open" ? 0.3 : 0)) / 0.5;
          if (k < 1) {
            c.fillStyle = C.night; c.beginPath(); c.rect(0, 0, W, H);
            c.arc(px + OX + 8, py + OY + 8, Math.max(1, k * Math.hypot(W, H)), 0, Math.PI * 2, true); c.fill();
          }
        }
      }
    };

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (visible) { update(dt); draw(); }
      raf = requestAnimationFrame(loop);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(cv.parentElement!);
    // battery: nothing moves while the card is scrolled away
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; last = performance.now(); });
    io.observe(cv);
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); api.current = null; };
  }, []);

  // a day change replays the DAY screen; the first mount plays the opening instead
  const shownDay = useRef(dayN);
  useEffect(() => {
    if (shownDay.current === dayN) return;
    shownDay.current = dayN;
    api.current?.newDay();
  }, [dayN]);

  useEffect(() => {
    if (!walk) return;
    const i = props.current.stops.findIndex((x) => x.id === walk.id);
    if (i >= 0) api.current?.walkTo(i);
  }, [walk]);

  return (
    <>
      <canvas ref={canvas} className="game-canvas" role="img" aria-label={`게임 모드: ${stops.length}곳 일정을 깃발로 보여주는 그림 지도`} />
      <span className="sr-only" aria-live="polite">{said}</span>
    </>
  );
}
