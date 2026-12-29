import { decisionText } from "./lab-decision";
import { readAloud } from "./read-aloud";
import { separation } from "../scene/separation";
import spec from "../data/encoder.json";
import labURL from "../data/lab.json?url";
import filmURL from "../data/film.json?url";
import type { Query } from "../scene/scene";
type Lab = typeof import("../data/lab.json");
type Encoder = {
  encode(text: string, role?: string): Promise<number[]>;
  dispose(): Promise<void>;
};
const get = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const picker = get<HTMLSelectElement>("prepared"),
  stage = get("lab-stage");
const exampleButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-example]")];
const wording = get<HTMLInputElement>("prepared-search");
const language = get<HTMLSelectElement>("prepared-language");
type Prepared = {
  threshold: number;
  questions: (Query & { fact_ids: number[] })[];
};
type Film = typeof import("../data/film.json");
const [prepared, film]: [Prepared, Film] = (await Promise.all(
  ["/prepared.json", filmURL].map(async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw Error("The passage index could not be loaded.");
    return response.json();
  }),
)) as [Prepared, Film];
const byId = new Map(film.facts.map((f) => [f.id, f]));
let lab: Lab | undefined;
let query: Query,
  accepted = false,
  knownUnsupported = false,
  frame = 0,
  encoder: Encoder | undefined,
  loading: AbortController | undefined;
let scene: ReturnType<typeof import("../scene/scene").createScene> | undefined;
let drawing: Promise<void> | undefined;
type View = "land" | "space" | "follow" | number;
let currentView: View = "space";
let viewRevision = 0;
let searchRevision = 0;
const searchStatus = get("search-status");
function textNode(tag: string, text: string) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
function results(q: Query, knownMissing: boolean) {
  cancelAnimationFrame(frame);
  stopReading();
  viewRevision++;
  query = q;
  for (const button of exampleButtons)
    button.setAttribute("aria-pressed", String(button.dataset.example === q.id));
  knownUnsupported = knownMissing;
  accepted = 1 - q.hits[0].distance >= prepared.threshold;
  const place = byId.get(q.hits[0].id)!.place;
  get("position").textContent = place
    ? place.name +
      " · " +
      place.lat.toFixed(2) +
      "° N, " +
      place.lon.toFixed(2) +
      "° E"
    : "The nearest passage has no single location. Its lamp starts in the topic register.";
  if (place) {
    const cite = document.createElement("a");
    cite.href = place.source;
    cite.textContent = "Coordinate source";
    get("position").append(" · ", cite);
  }
  get("separation").textContent = separation(
    q.hits.map((h) => byId.get(h.id)!),
  );
  get("asked").textContent = q.question;
  get("asked").lang = q.group === "nepali" ? "ne" : "en";
  get("decision").textContent = decisionText(
    1 - q.hits[0].distance, prepared.threshold, knownMissing,
  );
  const rows = q.hits.map((h) => {
    const f = byId.get(h.id)!,
      li = document.createElement("li");
    li.append(
      textNode("b", (1 - h.distance).toFixed(3) + " · " + f.question),
      textNode("p", f.answer),
    );
    for (const s of f.sources) {
      const a = document.createElement("a");
      a.href = s.url;
      a.textContent = s.publisher;
      li.append(a, " · ");
    }
    li.append(f.sources[0].checked);
    return li;
  });
  get("ranked").replaceChildren(...rows);
}
const lift = get<HTMLInputElement>("lift");
let sceneTime=13.4;
function indicate(t: number) {
  sceneTime=t;
  const part =
    t < 9
      ? 0
      : t > 16
        ? Math.max(0, 1 - (t - 16) / 2.2)
        : Math.min(1, (t - 9) / 3);
  lift.value = String(Math.round(100 * part));
  describeLift(lift.valueAsNumber);
}
function describeLift(value: number) {
  lift.setAttribute(
    "aria-valuetext",
    value <= 0
      ? "At their places"
      : value >= 100
        ? "Together by meaning"
        : value + " percent lifted",
  );
}
lift.oninput = () => {
  const value = lift.valueAsNumber;
  describeLift(value);
  void view(9 + (3 * value) / 100);
};
function staticView(t: number) {
  const ns = "http://www.w3.org/2000/svg",
    svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 600 340");
  svg.setAttribute("role", "img");
  svg.setAttribute(
    "aria-label",
    "Three passages tethered to their places. The topic register holds passages without a single location.",
  );
  const located = film.facts.flatMap((f) => (f.place ? [f.place] : []));
  const west = Math.min(...located.map((p) => p.lon)),
    east = Math.max(...located.map((p) => p.lon));
  const south = Math.min(...located.map((p) => p.lat)),
    north = Math.max(...located.map((p) => p.lat));
  const register = film.facts
    .filter((f) => !f.place)
    .sort((a, b) => a.topic.localeCompare(b.topic, "en") || a.id - b.id);
  const pca = [
    query.point,
    ...query.hits.map((h) => film.facts.find((f) => f.id === h.id)!.point),
  ];
  const extent = (k: number) => [
    Math.min(...pca.map((p) => p[k])),
    Math.max(...pca.map((p) => p[k])),
  ];
  const [xmin, xmax] = extent(0),
    [ymin, ymax] = extent(1);
  function projected(p: readonly number[]) {
    return [
      160 + (280 * (p[0] - xmin)) / Math.max(0.0001, xmax - xmin),
      100 - (75 * (p[1] - ymin)) / Math.max(0.0001, ymax - ymin),
    ];
  }
  const lift = Math.max(0, Math.min(1, (t - 9) / 3));
  function circle(x: number, y: number, r: number, color: string) {
    const c = document.createElementNS(ns, "circle");
    Object.entries({ cx: x, cy: y, r, fill: color }).forEach(([k, v]) =>
      c.setAttribute(k, String(v)),
    );
    svg.append(c);
  }
  film.facts.forEach((f) => {
    const index = f.place ? -1 : register.indexOf(f),
      home = f.place
        ? [
            24 + (552 * (f.place.lon - west)) / (east - west),
            265 - (135 * (f.place.lat - south)) / (north - south),
          ]
        : [24 + (552 * (index % 48)) / 47, 300 + 5 * Math.floor(index / 48)];
    const rank = query.hits.findIndex((h) => h.id === f.id);
    if (rank < 0) {
      circle(home[0], home[1], 2, "#efd39b");
      return;
    }
    const p = projected(f.point),
      x = home[0] + lift * (p[0] - home[0]),
      y = home[1] + lift * (p[1] - home[1]);
    const line = document.createElementNS(ns, "line");
    Object.entries({
      x1: home[0],
      y1: home[1],
      x2: x,
      y2: y,
      stroke: "#e4b76a",
    }).forEach(([k, v]) => line.setAttribute(k, String(v)));
    svg.append(line);
    circle(x, y, rank === 0 ? 8 : 5, "#ffd588");
  });
  const q = projected(query.point);
  if (lift > 0) circle(q[0], q[1], 6, "#ee695a");
  stage.replaceChildren(svg);
}
const scheme=matchMedia('(prefers-color-scheme:dark)');
function lightScene(){
 const theme=document.documentElement.dataset.theme;
 scene?.setTheme(theme?theme==='dark':scheme.matches);
 scene?.seek(sceneTime);
}
scheme.addEventListener('change',lightScene);
new MutationObserver(lightScene).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
async function ensureScene() {
  if (drawing) return drawing;
  drawing = (async () => {
    const { createScene } = await import("../scene/scene");
    const canvas = document.createElement("canvas");
    stage.append(canvas);
    try {
      scene = createScene(canvas, { facts: film.facts, questions: [query] });
      await scene.ready;
    } catch {
      scene?.dispose();
      scene = undefined;
      canvas.remove();
      return;
    }
    get("lab-poster")?.remove();
    stage.querySelector(":scope > svg")?.remove();
    scene.setQuality({ detail: "low", pixelRatio: 0.7 });
    const resize = () => scene?.resize(stage.clientWidth, stage.clientHeight);
    new ResizeObserver(resize).observe(stage);
    resize();lightScene();
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      cancelAnimationFrame(frame);
      scene?.dispose();
      scene = undefined;
      staticView(13.4);
    });
  })();
  return drawing;
}
async function view(kind: View) {
  currentView = kind;
  const ticket = ++viewRevision;
  cancelAnimationFrame(frame);
  await ensureScene();
  if (ticket !== viewRevision) return;
  const end = accepted && !knownUnsupported ? 19.3 : 13.4;
  const finish = typeof kind === "number" ? kind
    : kind === "land" ? 3.8
    : kind === "space" ? 13.4
    : end;
  if (!scene) {
    const time = finish === 19.3 ? 3.8 : finish;
    staticView(time);
    indicate(time);
    return;
  }
  scene.setQuery(query);
  if (
    kind !== "follow" ||
    document.documentElement.hasAttribute("data-still")
  ) {
    scene.seek(finish);
    indicate(finish);
    return;
  }
  const start = performance.now();
  function animate(now: number) {
    if (ticket !== viewRevision) return;
    const seconds = Math.min(end, 5.65 + ((now - start) / 1000) * 1.65);
    scene?.seek(seconds);
    indicate(seconds);
    if (seconds < end) frame = requestAnimationFrame(animate);
  }
  frame = requestAnimationFrame(animate);
}
const stopReading = readAloud(get<HTMLButtonElement>("listen"), () => {
  const fact = byId.get(query.hits[0].id)!;
  return fact.answer + " Source: " + fact.sources[0].publisher;
});
function select(id: string, play: boolean) {
  const q = prepared.questions.find((q) => q.id === id);
  if (!q) return;
  picker.value = q.id;
  results(q, !q.fact_ids.length);
  if (play) void view("follow");
}
const typedEntryKey = "askNepalTyped";
function restoreTyped(): Query | undefined {
  const stored = history.state?.[typedEntryKey] as Query | undefined;
  if (stored?.id === "typed" && typeof stored.question === "string"
    && stored.point?.length === 3 && stored.hits?.length === 3
    && stored.hits.every(({ id }) => byId.has(id)))
    return stored;
}
const requested = new URLSearchParams(location.search).get("q");
const restored = !requested && restoreTyped();
if (restored) {
  picker.value = "";
  results(restored, false);
  void view("space");
} else {
  select(
    requested && prepared.questions.some((q) => q.id === requested)
      ? requested
      : picker.dataset.initial!,
    Boolean(requested),
  );
  if (!requested && picker.dataset.initial !== film.questions[0].id) staticView(13.4);
}
function updateAddress(id?: string, typed?: Query) {
  const url = new URL(location.href);
  url.pathname = "/lab/";
  if (id) url.searchParams.set("q", id);
  else url.searchParams.delete("q");
  url.hash = "";
  // Keep free text only on this browser history entry, including Back without BFCache.
  const state = { ...history.state };
  if (typed) state[typedEntryKey] = typed;
  else delete state[typedEntryKey];
  history.replaceState(state, "", url);
}
function choosePrepared(id: string) {
  if (!id) return;
  searchRevision++;
  searchStatus.textContent = "";
  updateAddress(id);
  select(id, true);
}
picker.onchange = () => choosePrepared(picker.value);

const groups = [...picker.querySelectorAll("optgroup")].map((group) => ({
  label: group.label,
  id: group.dataset.group,
  options: [...group.querySelectorAll("option")],
}));
const placeholder = picker.querySelector<HTMLOptionElement>('option[value=""]')!;
function filterPrepared() {
  const search = wording.value.normalize("NFC").trim().toLowerCase().split(/\s+/);
  const matches = groups.flatMap(({ label, id, options }) => {
    if (language.value && language.value !== id) return [];
    const found = options.filter((option) => {
      const words = (label + " " + option.textContent).normalize("NFC").toLowerCase();
      return search.every((term) => words.includes(term));
    });
    if (!found.length) return [];
    const group = document.createElement("optgroup");
    group.label = label;
    group.append(...found);
    return [group];
  });
  picker.replaceChildren(placeholder, ...matches);
  picker.value = [...picker.options].some((option) => option.value === query.id) ? query.id : "";
  const count = picker.options.length - 1;
  picker.disabled = count === 0;
  get("prepared-count").textContent = count === 0 ? "No prepared questions match."
    : count === 1 ? "1 matching question." : count + " matching questions.";
}
wording.oninput = language.onchange = filterPrepared;
for (const button of exampleButtons)
  button.onclick = () => {
    wording.value = language.value = "";
    filterPrepared();
    choosePrepared(button.dataset.example!);
  };

for (const [id, kind] of [
  ["follow", "follow"],
  ["space", "space"],
  ["land", "land"],
] as const)
  get(id).onclick = () => void view(kind);
document.addEventListener("site:still", () => {
  if (document.documentElement.hasAttribute("data-still"))
    cancelAnimationFrame(frame);
});
const load = get<HTMLButtonElement>("load"),
  cancel = get<HTMLButtonElement>("cancel"),
  progress = get<HTMLProgressElement>("progress");
load.onclick = async () => {
  const controller = new AbortController();
  loading = controller;
  load.disabled = true;
  cancel.hidden = false;
  progress.hidden = false;
  progress.value = 0;
  get("model-status").textContent = "Loading and checking local files…";
  try {
    if (!lab) {
      const response = await fetch(labURL, { signal: controller.signal });
      if (!response.ok) throw Error("The passage vectors could not be loaded.");
      lab = await response.json();
    }
    const path = "/encode.mjs";
    const api = await import(/* @vite-ignore */ path);
    encoder = await api.loadEncoder(
      spec,
      controller.signal,
      (n: number) => (progress.value = n),
    );
    get("ask-form").hidden = false;
    load.hidden = true;
    get("model-status").textContent = "Model ready on this device.";
    get("free").focus();
  } catch (error) {
    get("model-status").textContent = controller.signal.aborted
      ? "Download cancelled."
      : String(error);
  } finally {
    load.disabled = false;
    cancel.hidden = true;
    progress.hidden = true;
    loading = undefined;
  }
};
cancel.onclick = () => loading?.abort();
const dot = (a: number[], b: number[]) =>
  a.reduce((sum, v, i) => sum + v * b[i], 0);
const questionError = get("question-error");
const input = get<HTMLInputElement>("free");
input.addEventListener("input", () => {
  questionError.textContent = "";
  input.removeAttribute("aria-invalid");
});
get<HTMLFormElement>("ask-form").onsubmit = async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) {
    questionError.textContent = "Enter a question before searching.";
    input.setAttribute("aria-invalid", "true");
    input.focus();
    return;
  }
  if (!encoder || !lab) return;
  const index = lab;
  const ticket = ++searchRevision;
  const viewAtSubmission = viewRevision;
  searchStatus.textContent = "Searching for the closest passages…";
  try {
    const vector = await encoder.encode(text);
    if (ticket !== searchRevision) return;
    const viewChanged = viewAtSubmission !== viewRevision;
    const point = index.projection.axes.map((axis) =>
      dot(
        axis,
        vector.map((v, i) => v - index.projection.center[i]),
      ),
    );
    const hits = index.vectors
      .map((v, i) => ({ id: index.facts[i].id, distance: 1 - dot(v, vector) }))
      .sort((a, b) => a.distance - b.distance || a.id - b.id)
      .slice(0, 3);
    const typed = {
      id: "typed",
      question: text,
      group: /[\u0900-\u097f]/.test(text) ? "nepali" : "typed",
      point,
      hits,
    };
    updateAddress(undefined, typed);
    picker.value = "";
    results(typed, false);
    searchStatus.textContent = "Search complete.";
    const rendering = view(viewChanged ? currentView : "follow");
    const renderedView = viewRevision;
    await rendering;
    if (ticket === searchRevision && renderedView === viewRevision && !viewChanged) {
      stage.scrollIntoView({ block: "center", behavior: "instant" });
    }
  } catch (error) {
    if (ticket === searchRevision) {
      searchStatus.textContent = "Search could not finish. " + String(error);
    }
  }
};
window.addEventListener("pagehide", () => {
  stopReading();
  searchRevision++;
  viewRevision++;
  searchStatus.textContent = "";
  cancelAnimationFrame(frame);
  loading?.abort();
});

for (const id of ["prepared", "prepared-search", "prepared-language", "follow", "space", "land", "lift", "load"])
  get<HTMLButtonElement>(id).disabled = false;
for (const button of exampleButtons) button.disabled = false;
