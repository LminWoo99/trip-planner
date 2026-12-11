import { useEffect, useRef, useState } from "react";
import { Gamepad2, Map as MapIcon, Maximize2, Minimize2, Navigation } from "lucide-react";
import type { Item } from "../../domain/types";
import { gmapsRoute } from "../../domain/geo";
import { hasGoogleKey, loadMaps } from "../../infra/google";
import { TripGame } from "./TripGame";

export interface MapStop {
  readonly n: number;
  readonly item: Item;
}

const SAPA = { lat: 22.3364, lng: 103.8438 };
const GAME_KEY = "map-game";

// Every new google.maps.Map is a billed map load. Coming back to the schedule tab remounts this
// component, so one map (and its element) is kept for the whole app session and moved into place.
let shared: { map: google.maps.Map; div: HTMLDivElement } | null = null;

type PinView = google.maps.OverlayView & { readonly pos: google.maps.LatLngLiteral };
let PinViewClass: (new (pos: google.maps.LatLngLiteral, el: HTMLElement) => PinView) | null = null;

/** HTML pins (they can animate, unlike classic markers). Built after the Maps script has loaded. */
function makePin(pos: google.maps.LatLngLiteral, el: HTMLElement): PinView {
  if (!PinViewClass) {
    PinViewClass = class extends google.maps.OverlayView {
      readonly pos: google.maps.LatLngLiteral;
      private readonly el: HTMLElement;
      constructor(p: google.maps.LatLngLiteral, e: HTMLElement) {
        super();
        this.pos = p;
        this.el = e;
      }
      onAdd() {
        this.getPanes()?.overlayMouseTarget.appendChild(this.el);
        google.maps.OverlayView.preventMapHitsAndGesturesFrom(this.el);
      }
      draw() {
        const p = this.getProjection()?.fromLatLngToDivPixel(new google.maps.LatLng(this.pos));
        if (p) { this.el.style.left = `${p.x}px`; this.el.style.top = `${p.y}px`; }
      }
      onRemove() { this.el.remove(); }
    };
  }
  return new PinViewClass(pos, el);
}

interface Props {
  stops: readonly MapStop[];
  note: string;
  terrain: boolean;
  /** next stop, only on today's page during the trip */
  nextId: string | null;
  focus: { id: string; seq: number } | null;
  onPin: (id: string) => void;
  dayN: number;
  dateLabel: string;
}

export function DayMap({ stops, note, terrain, nextId, focus, onPin, dayN, dateLabel }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const overlays = useRef<(PinView | google.maps.Polyline)[]>([]);
  const pins = useRef(new Map<string, { el: HTMLButtonElement; pos: google.maps.LatLngLiteral }>());
  const onPinRef = useRef(onPin);
  onPinRef.current = onPin;
  const [status, setStatus] = useState<"loading" | "ready" | "offline" | "nokey">(hasGoogleKey() ? "loading" : "nokey");
  const [big, setBig] = useState(false);
  const [game, setGame] = useState(() => { try { return localStorage.getItem(GAME_KEY) === "1"; } catch { return false; } });
  const located = stops.filter((s) => s.item.lat !== null && s.item.lng !== null);
  const missing = stops.length - located.length;
  const focusId = focus?.id ?? null;

  useEffect(() => {
    if (!hasGoogleKey()) return;
    if (!navigator.onLine) { setStatus("offline"); return; }
    let alive = true;
    const host = el.current;
    loadMaps().then(({ Map }) => {
      if (!alive || !host) return;
      if (!shared) {
        const div = document.createElement("div");
        div.style.cssText = "position:absolute;inset:0";
        shared = { div, map: new Map(div, { center: SAPA, zoom: 13, disableDefaultUI: true, gestureHandling: "cooperative", clickableIcons: false }) };
      }
      host.appendChild(shared.div);
      map.current = shared.map;
      setStatus("ready");
    }).catch(() => alive && setStatus("offline"));
    return () => {
      alive = false;
      // the shared map outlives this screen: take this screen's pins off it
      overlays.current.forEach((o) => o.setMap(null));
      overlays.current = [];
      pins.current.clear();
      if (shared && host?.contains(shared.div)) host.removeChild(shared.div);
    };
  }, []);

  useEffect(() => {
    map.current?.setMapTypeId(terrain ? "terrain" : "roadmap");
  }, [terrain, status]);

  const key = located.map((s) => `${s.item.id}:${s.n}:${s.item.lat},${s.item.lng}`).join("|");
  useEffect(() => {
    const m = map.current;
    if (!m || status !== "ready") return;
    overlays.current.forEach((o) => o.setMap(null));
    overlays.current = [];
    pins.current.clear();
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pts = located.map((s) => ({ lat: s.item.lat!, lng: s.item.lng! }));
    let raf = 0;
    if (pts.length > 1) {
      const line = new google.maps.Polyline({
        map: m, path: reduce ? pts : [pts[0]], strokeOpacity: 0,
        icons: [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 0.8, strokeColor: "#565d66", scale: 3 }, offset: "0", repeat: "12px" }],
      });
      overlays.current.push(line);
      // the route draws itself from the first stop to the last
      if (!reduce) {
        const segs = pts.slice(1).map((p, i) => Math.hypot(p.lat - pts[i].lat, p.lng - pts[i].lng));
        const total = segs.reduce((a, b) => a + b, 0) || 1;
        const start = performance.now() + 150;
        const step = (now: number) => {
          const k = Math.max(0, Math.min(1, (now - start) / 900));
          let left = (1 - (1 - k) ** 3) * total;
          const path = [pts[0]];
          for (let i = 0; i < segs.length; i++) {
            if (left >= segs[i]) { path.push(pts[i + 1]); left -= segs[i]; continue; }
            const f = segs[i] ? left / segs[i] : 0;
            path.push({ lat: pts[i].lat + (pts[i + 1].lat - pts[i].lat) * f, lng: pts[i].lng + (pts[i + 1].lng - pts[i].lng) * f });
            break;
          }
          line.setPath(path);
          if (k < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
      }
    }
    located.forEach((s, i) => {
      const wrap = document.createElement("div");
      wrap.className = "gpin-at";
      wrap.style.zIndex = String(100 + s.n);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "gpin drop";
      btn.style.setProperty("--d", `${i * 90}ms`);
      btn.textContent = String(s.n);
      btn.setAttribute("aria-label", `${s.n}. ${s.item.title}`);
      btn.addEventListener("click", () => onPinRef.current(s.item.id));
      btn.addEventListener("animationend", () => btn.classList.remove("drop", "hop"));
      wrap.appendChild(btn);
      const view = makePin(pts[i], wrap);
      view.setMap(m);
      overlays.current.push(view);
      pins.current.set(s.item.id, { el: btn, pos: pts[i] });
    });
    fitAll(m, pts);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, status]);

  // done / next / focus change the pins in place, so a realtime update doesn't replay the drop
  const doneKey = located.map((s) => (s.item.done ? 1 : 0)).join("");
  useEffect(() => {
    if (status !== "ready") return;
    pins.current.forEach(({ el: b }, id) => {
      const s = located.find((x) => x.item.id === id);
      b.classList.toggle("done", Boolean(s?.item.done));
      b.classList.toggle("next", id === nextId && id !== focusId);
      b.classList.toggle("focus", id === focusId);
      b.classList.toggle("dim", focusId !== null && id !== focusId);
      (b.parentElement as HTMLElement).style.zIndex = id === focusId ? "999" : String(100 + (s?.n ?? 0));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, status, doneKey, nextId, focusId]);

  // focusing hops the pin and brings it to the middle; clearing it frames the whole day again
  useEffect(() => {
    const m = map.current;
    if (!m || status !== "ready") return;
    const hit = focusId ? pins.current.get(focusId) : null;
    if (hit) {
      hit.el.classList.remove("hop");
      void hit.el.offsetWidth;
      hit.el.classList.add("hop");
      m.panTo(hit.pos);
    } else if (!focusId) {
      fitAll(m, located.map((s) => ({ lat: s.item.lat!, lng: s.item.lng! })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, status]);

  // re-frame every stop after the map grows or shrinks
  useEffect(() => {
    const m = map.current;
    if (!m || status !== "ready") return;
    m.setOptions({ gestureHandling: big ? "greedy" : "cooperative" });
    const t = setTimeout(() => fitAll(m, located.map((s) => ({ lat: s.item.lat!, lng: s.item.lng! }))), 260);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [big]);

  const toggleGame = () => {
    const on = !game;
    setGame(on);
    try { localStorage.setItem(GAME_KEY, on ? "1" : "0"); } catch { /* private mode: not remembered */ }
  };

  const route = gmapsRoute(stops.filter((s) => s.item.place).map((s) => s.item));

  return (
    <div className={`map ${big ? "big" : ""} ${game ? "gaming" : ""}`}>
      <div ref={el} style={{ position: "absolute", inset: 0 }} aria-label="오늘 동선 지도" />
      {status === "offline" && <div className="map-empty">오프라인이라 지도를 못 불러와요</div>}
      {status === "nokey" && <div className="map-empty">지도 키가 설정되지 않았어요</div>}
      {status === "ready" && located.length === 0 && <div className="map-empty">위치가 등록된 장소가 없어요</div>}
      {game && (
        <TripGame
          stops={stops.map((s) => ({ id: s.item.id, n: s.n, title: s.item.title, time: s.item.time, place: s.item.place, done: s.item.done }))}
          walk={focus}
          dayN={dayN}
          dateLabel={dateLabel}
        />
      )}
      <button className={`map-game ${game ? "on" : ""}`} onClick={toggleGame} aria-pressed={game} aria-label={game ? "지도로 돌아가기" : "게임 모드 켜기"}>
        {game ? <MapIcon className="icon" /> : <Gamepad2 className="icon" />}{game ? "지도" : "게임"}
      </button>
      <span className="map-note">{note}{missing > 0 ? `, ${missing}곳 위치 없음` : ""}</span>
      {(status === "ready" || game) && (
        <button className="map-expand" onClick={() => setBig(!big)} aria-label={big ? "지도 작게 보기" : "지도 크게 보기"}>
          {big ? <Minimize2 className="icon" /> : <Maximize2 className="icon" />}
        </button>
      )}
      {route && (
        <a className="map-route" href={route} target="_blank" rel="noopener noreferrer"><Navigation className="icon" />구글맵 동선</a>
      )}
    </div>
  );
}

/** Frame all stops with room for the pins; never zoom in past street level. */
function fitAll(m: google.maps.Map, pts: google.maps.LatLngLiteral[]) {
  if (pts.length === 0) { m.setCenter(SAPA); m.setZoom(13); return; }
  if (pts.length === 1) { m.setCenter(pts[0]); m.setZoom(15); return; }
  const b = new google.maps.LatLngBounds();
  pts.forEach((p) => b.extend(p));
  m.fitBounds(b, { top: 60, bottom: 48, left: 36, right: 36 });
  google.maps.event.addListenerOnce(m, "idle", () => { if ((m.getZoom() ?? 0) > 16) m.setZoom(16); });
}
