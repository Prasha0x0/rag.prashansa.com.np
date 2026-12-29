import { marginsFor } from "./measurement";
import { makeAnnotations } from "./annotations";
import type { FilmData } from "./scene";
import type { Settings } from "./render-thread";
export async function startThread(
  canvas: HTMLCanvasElement,
  data: FilmData,
  onFailure: () => void,
  onSlow: () => void,
) {
  const thread = new Worker(new URL("./render-thread.ts", import.meta.url), {
    type: "module",
  });
  const layer = makeAnnotations(canvas);
  const state: Settings = {
    seconds: 0,
    width: canvas.clientWidth,
    height: canvas.clientHeight,
    dark: true,
    question: data.questions[0].id,
    detail: 0.5,
    pixelRatio: 0.7,
    margins: marginsFor(canvas),
  };
  let busy = false,
    dirty = false,
    stopped = false;
  let submitted = 0,
    queuedFrames = 0,
    queuedMillis = 0;
  function draw() {
    dirty = true;
    if (busy || stopped) return;
    dirty = false;
    busy = true;
    submitted = performance.now();
    thread.postMessage(state);
  }
  function configure(id: string) {
    const q = data.questions.find((q) => q.id === id)!;
    layer.configure(q, data.facts);
    state.question = id;
  }
  function dispose() {
    stopped = true;
    thread.terminate();
    layer.dispose();
  }
  try {
    await new Promise<void>((resolve, reject) => {
      thread.onerror = (e) => reject(Error(e.message));
      thread.onmessage = (e) =>
        e.data.ready ? resolve() : reject(Error(e.data.error));
      const surface = canvas.transferControlToOffscreen();
      thread.postMessage({ canvas: surface, data }, [surface]);
    });
  } catch (error) {
    dispose();
    throw error;
  }
  configure(state.question);
  thread.onerror = () => onFailure();
  thread.onmessage = (e) => {
    if (e.data.error) {
      onFailure();
      return;
    }
    if (stopped) return;
    if (e.data.question === state.question) layer.update(e.data.measurements);
    busy = false;
    // An idle main thread can still be waiting on a slow graphics worker.
    if (dirty) {
      queuedMillis += performance.now() - submitted;
      if (++queuedFrames >= 30) {
        const slow = queuedMillis / queuedFrames > 60;
        queuedFrames = queuedMillis = 0;
        if (slow) onSlow();
      }
    } else queuedFrames = queuedMillis = 0;
    if (dirty) draw();
  };
  return {
    seek(seconds: number) {
      state.seconds = seconds;
      draw();
    },
    resize(width: number, height: number) {
      Object.assign(state, { width, height, margins: marginsFor(canvas) });
      draw();
    },
    setQuestion(id: string) {
      configure(id);
      state.seconds = 0;
      draw();
    },
    setTheme(dark: boolean) {
      state.dark = dark;
      layer.setTheme(dark);
      draw();
    },
    setQuality(q: { detail: number; pixelRatio: number }) {
      Object.assign(state, q);
      draw();
    },
    dispose,
  };
}
