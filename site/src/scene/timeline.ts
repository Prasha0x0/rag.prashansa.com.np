export const DURATION = 25;
export const chapters = [
  { start: 0, still: 0, name: "Across the relief" },
  { start: 5, still: 6.4, name: "A question arrives" },
  { start: 9, still: 13.4, name: "Three nearest facts" },
  { start: 16, still: 19.3, name: "Back to the source" },
  { start: 21, still: 23.1, name: "Across Nepal again" },
] as const;

export function ease(time: number, start: number, end: number) {
  const x = Math.max(0, Math.min(1, (time - start) / (end - start)));
  return x * x * (3 - 2 * x);
}

/** Blend camera poses in world space. The last approach ends at the first pose. */
export function frameAt(seconds: number) {
  const t = Math.max(0, Math.min(DURATION, seconds));
  const opening = 1 - ease(t, 2.3, 8.8) + ease(t, 21.5, 25);
  const returnFlight = ease(t, 16, 18.2);
  const valley = returnFlight * (1 - ease(t, 21, 24.8));
  return {
    preview: 1 - ease(t, 6.1, 8.2) + ease(t, 23.4, 25),
    chapter: chapters.reduce((n, c, i) => (t >= c.start ? i : n), 0),
    opening,
    valley,
    flyby: ease(t, 0, 3.9) * (1 - ease(t, 20.5, 23)),
    shade: ease(t, 8.8, 11.7) * (1 - ease(t, 16, 19)),
    ignition: ease(t, 0, 4.6) * (1 - ease(t, 22, 25)),
    turn: ease(t, 9, 11.7),
    returnFlight,
    settle: ease(t, 18.4, 21.7),
    sentence: ease(t, 5, 5.45) * (1 - ease(t, 7.2, 8.1)),
    arrival: ease(t, 7.1, 9),
    query: ease(t, 6.9, 7.6) * (1 - ease(t, 16, 17.6)),
    labels: ease(t, 11.1, 11.8) * (1 - ease(t, 15.9, 16.5)),
    answer: ease(t, 18.1, 18.65) * (1 - ease(t, 20.85, 21.8)),
  };
}
export type Frame = ReturnType<typeof frameAt>;
export function factAt(frame: Frame, eastKm: number, rank: number) {
  const order = Math.max(0, Math.min(1, (450 - eastKm) / 900)) * 0.82;
  const light = 0.6 + 0.4 * ease(frame.ignition, order, order + 0.16);
  const lift =
    rank < 0
      ? 0
      : frame.turn * (1 - (rank === 0 ? frame.returnFlight : frame.settle));
  return { light: rank < 0 ? light * (1 - 0.84 * frame.shade) : light, lift };
}

type Position = { x: number; y: number; z: number };
type Pose = { eye: Position; aim: Position };
function blend(a: Position, b: Position, amount: number): Position {
  return {
    x: a.x + (b.x - a.x) * amount,
    y: a.y + (b.y - a.y) * amount,
    z: a.z + (b.z - a.z) * amount,
  };
}

/** World coordinates in local kilometres. The survey framing depends on aspect. */
export function cameraAt(
  frame: Frame,
  survey: Pose,
  plains: Position,
  winner: Position | null,
  film = true,
): Pose {
  const t = frame.flyby;
  const opening = film ? frame.opening : 0;
  const eye = blend(
    survey.eye,
    {
      x: plains.x - 12 + 30 * t,
      y: plains.y + 13 + 12 * t,
      z: plains.z + 62 - 70 * t,
    },
    opening,
  );
  const aim = blend(
    survey.aim,
    {
      x: plains.x + 7 + 35 * t,
      y: plains.y + 17,
      z: plains.z - 105,
    },
    opening,
  );
  if (!winner) return { eye, aim };
  return {
    eye: blend(
      eye,
      { x: winner.x + 58, y: winner.y + 67, z: winner.z + 126 },
      frame.valley,
    ),
    aim: blend(
      aim,
      { x: winner.x + 14, y: winner.y + 5, z: winner.z - 12 },
      frame.valley,
    ),
  };
}
