import type { Frame } from "./timeline";
export type Margins = { top: number; bottom: number; film: boolean };
export type Measurements = {
  frame: Frame;
  question: { x: number; y: number };
  hits: { x: number; y: number }[];
  width: number;
  height: number;
  margins: Margins;
};
export function marginsFor(canvas: HTMLCanvasElement): Margins {
  const film = canvas.closest("#film");
  const controls = film?.querySelector(".transport")?.getBoundingClientRect();
  const box = canvas.getBoundingClientRect();
  const phone = box.width / Math.max(1, box.height) < 0.89;
  const heading = film?.querySelector(".film-copy")?.getBoundingClientRect();
  return {
    top:
      heading &&
      (phone ||
        (film instanceof HTMLElement && Number(film.dataset.chapter) > 0))
        ? Math.max(0, heading.bottom - box.top + 6)
        : 10,
    bottom: controls ? Math.max(0, box.bottom - controls.top) : 0,
    film: Boolean(film),
  };
}
