// Spoken "take me home" guidance. Pure functions (no React, no GPS, no speech), so the logic can be tested on its own.

export type Turn = "left" | "right" | "slight-left" | "slight-right" | "sharp-left" | "sharp-right" | "uturn" | "straight" | "roundabout";

export interface RouteStep {
  type: "depart" | "turn" | "arrive";
  turn: Turn;
  lat: number;
  lng: number;
  distanceM: number; // how far to walk AFTER this point, until the next one
  exit?: number;
}

export interface HomeRoute {
  atHome?: boolean;
  distanceM: number;
  durationS: number;
  steps: RouteStep[];
  path: [number, number][]; // [lat, lng] points along the route
}

export interface Fix {
  lat: number;
  lng: number;
  heading?: number | null; // direction of travel in degrees, when the phone knows it
  speed?: number | null;   // metres per second
}

export const TURN_M = 25;          // "turn now" when this close to the turn
export const WARN_M = 70;          // "in 70 meters, turn left" when this close
export const ARRIVE_M = 30;        // home
export const OFF_ROUTE_M = 60;     // further than this from the route counts as off route
export const OFF_ROUTE_TICKS = 3;  // ...for this many readings in a row
export const WRONG_WAY_DEG = 120;  // walking this far away from the right direction
export const REASSURE_MS = 60_000; // say something kind if nothing was said for this long

const EARTH_M = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function metersBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingTo(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

// 0..180: how different two directions are
export function angleDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

// shortest distance from a point to the route line
export function distanceToPath(p: { lat: number; lng: number }, path: [number, number][]): number {
  if (!path.length) return 0;
  const kx = 111320 * Math.cos(rad(p.lat));
  const ky = 111320;
  let best = Infinity;
  for (let i = 0; i < path.length; i++) {
    const [aLat, aLng] = path[i];
    const [bLat, bLng] = path[Math.min(i + 1, path.length - 1)];
    const ax = (aLng - p.lng) * kx, ay = (aLat - p.lat) * ky;
    const bx = (bLng - p.lng) * kx, by = (bLat - p.lat) * ky;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

// ── words ────────────────────────────────────────────────────────────────────
export function sayDistance(m: number): string {
  if (m < 20) return "a few steps";
  if (m < 100) return `about ${Math.round(m / 10) * 10} meters`;
  if (m < 1000) return `about ${Math.round(m / 50) * 50} meters`;
  return `about ${(m / 1000).toFixed(1)} kilometers`;
}

const ordinal = (n: number) => ["", "first", "second", "third", "fourth", "fifth"][n] || `${n}th`;
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export function turnPhrase(step: RouteStep): string {
  switch (step.turn) {
    case "left": return "Turn left";
    case "right": return "Turn right";
    case "slight-left": return "Bear left";
    case "slight-right": return "Bear right";
    case "sharp-left": return "Turn sharp left";
    case "sharp-right": return "Turn sharp right";
    case "uturn": return "Turn around";
    case "roundabout": return step.exit ? `At the roundabout, take the ${ordinal(step.exit)} exit` : "Go around the roundabout";
    default: return "Keep going straight";
  }
}

// "Walk about 150 meters. Then turn left."  (j = the next point you are heading for)
export function leadPhrase(steps: RouteStep[], j: number): string {
  const walk = steps[j - 1]?.distanceM ?? 0;
  const upcoming = steps[j];
  const walkText = walk < 20 ? "Walk a few steps." : `Walk ${sayDistance(walk)}.`;
  if (!upcoming || upcoming.type === "arrive") return `${walkText} Then you will be home.`;
  return `${walkText} Then ${lowerFirst(turnPhrase(upcoming))}.`;
}

export function startPhrase(route: HomeRoute): string {
  return `Let's go home. ${leadPhrase(route.steps, 1)}`;
}

// ── guidance state machine ───────────────────────────────────────────────────
export interface NavState {
  next: number;        // index of the next point to reach (0 is where the walk started)
  warned: number;      // the point we already said "in 70 meters" for
  offCount: number;
  wrongCount: number;
  lastWrongAt: number;
  lastSpokeAt: number;
}

export const startNav = (now = Date.now()): NavState => ({ next: 1, warned: -1, offCount: 0, wrongCount: 0, lastWrongAt: 0, lastSpokeAt: now });

export interface TickResult {
  state: NavState;
  say?: string;
  arrived?: boolean;
  offRoute?: boolean;
}

// Call with every new position. Returns what to say (if anything) and the new state.
export function tick(prev: NavState, fix: Fix, route: HomeRoute, now = Date.now()): TickResult {
  const steps = route.steps;
  const s: NavState = { ...prev };
  const out: TickResult = { state: s };
  const target = steps[s.next];
  if (!target) return out;
  const dTarget = metersBetween(fix, target);
  const speak = (text: string) => { out.say = text; s.lastSpokeAt = now; };

  // away from the route for a while: ask for a fresh route
  s.offCount = distanceToPath(fix, route.path) > OFF_ROUTE_M ? s.offCount + 1 : 0;
  if (s.offCount >= OFF_ROUTE_TICKS) {
    s.offCount = 0;
    out.offRoute = true;
    return out;
  }

  if (target.type === "arrive") {
    if (dTarget <= ARRIVE_M) { out.arrived = true; speak("You are home. Well done."); return out; }
    if (dTarget <= WARN_M && s.warned !== s.next) { s.warned = s.next; speak("You are almost home."); }
  } else if (dTarget <= TURN_M) {
    s.next += 1;
    s.warned = -1;
    speak(`${turnPhrase(target)} now. ${leadPhrase(steps, s.next)}`);
  } else if (dTarget <= WARN_M && s.warned !== s.next) {
    s.warned = s.next;
    speak(`In ${sayDistance(dTarget)}, ${lowerFirst(turnPhrase(target))}.`);
  }

  // walking in the wrong direction (only judged when the phone knows the direction and they are really walking)
  const heading = fix.heading;
  if (!out.say && heading != null && heading >= 0 && (fix.speed ?? 0) >= 1) {
    const diff = angleDiff(heading, bearingTo(fix, steps[s.next] ?? target));
    s.wrongCount = diff >= WRONG_WAY_DEG ? s.wrongCount + 1 : 0;
    if (s.wrongCount >= 2 && now - s.lastWrongAt > 20_000) {
      s.wrongCount = 0;
      s.lastWrongAt = now;
      speak("Please turn around.");
    }
  }

  // a calm word if it has been quiet for a while
  if (!out.say && now - s.lastSpokeAt >= REASSURE_MS) {
    const home = steps[steps.length - 1];
    speak(`You are doing well. Keep walking. Home is ${sayDistance(metersBetween(fix, home))} away.`);
  }
  return out;
}

export const formatMeters = (m: number) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`);
