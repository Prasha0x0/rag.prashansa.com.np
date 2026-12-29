import { createRenderer, type FilmData } from "./renderer";
import type { Margins, Measurements } from "./measurement";
export type Settings = {
  seconds: number;
  question: string;
  width: number;
  height: number;
  dark: boolean;
  pixelRatio: number;
  detail: number;
  margins: Margins;
};
type Init = { canvas: OffscreenCanvas; data: FilmData };
let film: Awaited<ReturnType<typeof createRenderer>>,
  previous: Settings | undefined,
  measurements: Measurements | undefined;
self.onmessage = async (event: MessageEvent<Init | Settings>) => {
  try {
    if ("canvas" in event.data) {
      const { canvas, data } = event.data;
      canvas.addEventListener("webglcontextlost", () =>
        self.postMessage({ error: "Graphics context lost" }),
      );
      film = await createRenderer(
        canvas,
        data,
        (m) => (measurements = m),
        false,
      );
      self.postMessage({ ready: true });
      return;
    }
    const state = event.data;
    if (previous?.question !== state.question) film.setQuestion(state.question);
    if (
      previous?.detail !== state.detail ||
      previous.pixelRatio !== state.pixelRatio
    )
      film.setQuality(state);
    if (
      previous?.width !== state.width ||
      previous.height !== state.height ||
      previous.margins.top !== state.margins.top ||
      previous.margins.bottom !== state.margins.bottom
    )
      film.resize(state.width, state.height, state.margins);
    if (previous?.dark !== state.dark) film.setTheme(state.dark);
    film.seek(state.seconds);
    previous = state;
    self.postMessage({ measurements, question: state.question });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
