import { makeAnnotations } from "./annotations";
import { createRenderer, type FilmData, type Query } from "./renderer";
import { marginsFor } from "./measurement";
export type { Fact, Query, FilmData } from "./renderer";

export function createScene(
  canvas: HTMLCanvasElement,
  data: FilmData,
  allowSoftware = true,
) {
  const notes = makeAnnotations(canvas);
  let width = canvas.clientWidth,
    height = canvas.clientHeight,
    seconds = 0,
    query = data.questions[0],
    dark = true;
  let quality: { detail?: number | string; pixelRatio?: number } = {};
  let engine: Awaited<ReturnType<typeof createRenderer>> | undefined,
    disposed = false;
  const ready = createRenderer(
    canvas,
    data,
    (m) => notes.update(m),
    allowSoftware,
  )
    .then((scene) => {
      if (disposed) {
        scene.dispose();
        return;
      }
      engine = scene;
      scene.setQuery(query);
      scene.setQuality(quality);
      scene.resize(width, height, marginsFor(canvas));
      scene.setTheme(dark);
      scene.seek(seconds);
    })
    .catch((error) => {
      notes.dispose();
      throw error;
    });
  notes.configure(query, data.facts);
  function setQuery(q: Query) {
    if (query === q) return;
    query = q;
    notes.configure(q, data.facts);
    engine?.setQuery(q);
  }
  return {
    ready,
    setQuery,
    setQuestion(id: string) {
      const q = data.questions.find((q) => q.id === id);
      if (!q) throw Error("Unknown question");
      setQuery(q);
    },
    setTheme(value: boolean) {
      dark = value;
      engine?.setTheme(value);
    },
    setQuality(value: typeof quality) {
      quality = value;
      engine?.setQuality(value);
    },
    resize(w: number, h: number) {
      width = w;
      height = h;
      engine?.resize(w, h, marginsFor(canvas));
      engine?.seek(seconds);
    },
    seek(t: number) {
      seconds = t;
      engine?.seek(t);
    },
    dispose() {
      disposed = true;
      notes.dispose();
      engine?.dispose();
      engine = undefined;
    },
  };
}
