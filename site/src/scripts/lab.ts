import { decisionText } from "./lab-decision";
import { labDiagram } from "./lab-diagram";
import { readAloud } from "./read-aloud";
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
const browser = document.querySelector<HTMLDetailsElement>(".prepared-browser")!;
const options = get<HTMLTemplateElement>("prepared-options");
type Prepared = {
  questions: (Query & { fact_ids: number[] })[];
};
type Film = typeof import("../data/film.json");
const initial = JSON.parse(stage.dataset.initial!) as Prepared["questions"][number];
const threshold = Number(stage.dataset.threshold);
const byId = new Map<number, Film["facts"][number]>();
let preparedRequest: Promise<Prepared> | undefined;
let filmRequest: Promise<Film> | undefined;
let separation: typeof import("../scene/separation").separation;
async function fetchData<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw Error("The passage index could not be loaded.");
  return response.json();
}
function loadPrepared() {
  return preparedRequest ??= fetchData<Prepared>("/prepared.json").catch((error) => {
    preparedRequest = undefined;
    throw error;
  });
}
function loadFilm() {
  return filmRequest ??= Promise.all([
    fetchData<Film>(filmURL),
    import("../scene/separation"),
  ]).then(([film, labels]) => {
    for (const fact of film.facts) byId.set(fact.id, fact);
    separation = labels.separation;
    return film;
  }).catch((error) => {
    filmRequest = undefined;
    throw error;
  });
}
let lab: Lab | undefined;
let query: Query = initial,
  accepted = 1 - initial.hits[0].distance >= threshold,
  knownUnsupported = !initial.fact_ids.length,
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
  accepted = 1 - q.hits[0].distance >= threshold;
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
    1 - q.hits[0].distance, threshold, knownMissing,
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
function staticView(time: number) {
  stage.innerHTML = labDiagram([...byId.values()], query, time);
}
function finishStaticView() {
  const fact = byId.get(query.hits[0].id)!;
  const summary = document.createElement("div");
  summary.className = "fallback-answer";
  const source = document.createElement("a");
  source.href = fact.sources[0].url;
  source.textContent = fact.sources[0].publisher;
  summary.append(
    textNode("b", "Closest passage · " + fact.question),
    textNode("p", fact.answer),
    source,
  );
  stage.append(summary);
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
    const film = await loadFilm();
    const canvas = document.createElement("canvas");
    if (!canvas.getContext("webgl2", { antialias: false })) return;
    const { createScene } = await import("../scene/scene");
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
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    resize();lightScene();
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      observer.disconnect();
      scene?.dispose();
      scene = undefined;
      canvas.remove();
      staticView(sceneTime);
    });
  })().catch((error) => {
    drawing = undefined;
    throw error;
  });
  return drawing;
}
async function view(kind: View) {
  currentView = kind;
  const ticket = ++viewRevision;
  cancelAnimationFrame(frame);
  try {
    await ensureScene();
  } catch {
    if (ticket === viewRevision)
      get("lab-update").textContent = "The diagram could not load. The passages are still available below.";
    return;
  }
  if (ticket !== viewRevision) return;
  const end = accepted && !knownUnsupported ? 19.3 : 13.4;
  const finish = typeof kind === "number" ? kind
    : kind === "land" ? 3.8
    : kind === "space" ? 13.4
    : end;
  scene?.setQuery(query);
  const draw = (time: number) => {
    if (scene) scene.seek(time);
    else staticView(time);
    indicate(time);
  };
  const complete = () => {
    draw(finish);
    if (!scene && kind === "follow") finishStaticView();
  };
  if (kind !== "follow" || document.documentElement.hasAttribute("data-still")) {
    complete();
    return;
  }
  const start = performance.now();
  draw(5.65);
  function animate(now: number) {
    if (ticket !== viewRevision) return;
    const seconds = Math.min(end, 5.65 + ((now - start) / 1000) * 1.65);
    if (seconds >= end) complete();
    else {
      draw(seconds);
      frame = requestAnimationFrame(animate);
    }
  }
  frame = requestAnimationFrame(animate);
}
const stopReading = readAloud(get<HTMLButtonElement>("listen"), () => {
  const closest = get("ranked").firstElementChild;
  return (closest?.querySelector("p")?.textContent ?? "")
    + " Source: " + (closest?.querySelector("a")?.textContent ?? "");
});
const typedEntryKey = "askNepalTyped";
function restoreTyped(): Query | undefined {
  const stored = history.state?.[typedEntryKey] as Query | undefined;
  if (stored?.id === "typed" && typeof stored.question === "string"
    && stored.point?.length === 3 && stored.hits?.length === 3)
    return stored;
}
async function select(id: string, ticket: number, record = false) {
  try {
    const [prepared] = await Promise.all([loadPrepared(), loadFilm()]);
    if (ticket !== searchRevision) return;
    const q = prepared.questions.find((q) => q.id === id);
    if (!q) return;
    if (record) pushResult(q.id);
    picker.value = q.id;
    results(q, !q.fact_ids.length);
    get("lab-update").textContent = "";
    void view(record ? "follow" : "space");
  } catch {
    if (ticket === searchRevision) {
      picker.value = query.id === "typed" ? "" : query.id;
      get("lab-update").textContent = "That example could not load. Try choosing it again.";
    }
  }
}
async function restoreResult(traversing = false) {
  const ticket = ++searchRevision;
  if (traversing) {
    viewRevision++;
    cancelAnimationFrame(frame);
    searchStatus.textContent = "";
    get("lab-update").textContent = "";
  }
  const requested = new URLSearchParams(location.search).get("q");
  if (requested && requested !== initial.id
    && options.content.querySelector('option[value="' + CSS.escape(requested) + '"]')) {
    await select(requested, ticket);
    return;
  }
  const restored = !requested && restoreTyped();
  if (!restored && !traversing) return;
  const previous = restored || initial;
  try {
    await loadFilm();
    if (ticket !== searchRevision || !previous.hits.every(({ id }) => byId.has(id))) return;
    picker.value = restored ? "" : initial.id;
    results(previous, !restored && !initial.fact_ids.length);
    void view("space");
  } catch {
    if (ticket === searchRevision)
      get("lab-update").textContent = "The previous result could not load. Try refreshing this page.";
  }
}
function pushResult(id?: string, typed?: Query) {
  const url = new URL(location.href);
  if (id) url.searchParams.set("q", id);
  else url.searchParams.delete("q");
  url.hash = "";
  // Keep free text only on this browser history entry, including Back without BFCache.
  const state = { ...history.state };
  if (typed) state[typedEntryKey] = typed;
  else delete state[typedEntryKey];
  history.pushState(state, "", url);
}
function choosePrepared(id: string) {
  if (!id) return;
  const ticket = ++searchRevision;
  searchStatus.textContent = "";
  if (id === query.id) {
    pushResult(id);
    get("lab-update").textContent = "";
    void view("follow");
  } else {
    get("lab-update").textContent = "Loading the example…";
    void select(id, ticket, true);
  }
}
picker.onchange = () => choosePrepared(picker.value);

const readGroups = () => [...options.content.querySelectorAll("optgroup")].map((group) => ({
  label: group.label,
  id: group.dataset.group,
  // Filtering moves these copies into the picker. History still reads the template.
  options: [...group.querySelectorAll("option")].map(
    option => option.cloneNode(true) as HTMLOptionElement,
  ),
}));
let groups: ReturnType<typeof readGroups> | undefined;
const placeholder = picker.querySelector<HTMLOptionElement>('option[value=""]')!;
function filterPrepared() {
  const search = wording.value.normalize("NFC").trim().toLowerCase().split(/\s+/);
  const matches = (groups ??= readGroups()).flatMap(({ label, id, options }) => {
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
browser.ontoggle = () => {
  if (browser.open && !groups) filterPrepared();
};
for (const button of exampleButtons)
  button.onclick = () => {
    wording.value = language.value = "";
    if (groups) filterPrepared();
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
    const [vector] = await Promise.all([encoder.encode(text), loadFilm()]);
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
    pushResult(undefined, typed);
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
if (browser.open) filterPrepared();

void restoreResult();
window.addEventListener("popstate", () => void restoreResult(true));
