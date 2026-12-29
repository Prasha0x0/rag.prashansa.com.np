import { lampName, placeLabels } from "./label";
import type { Fact, Query } from "./renderer";
import type { Measurements } from "./measurement";
import "./annotations.css";

export function makeAnnotations(canvas: HTMLCanvasElement) {
  const layer = document.createElement("div");
  layer.className = "relief-notes";
  layer.hidden = true;
  canvas.after(layer);
  function div(name: string) {
    const e = document.createElement("div");
    e.className = name;
    layer.append(e);
    return e;
  }
  const band = div("register-label");
  band.textContent = "No single place · arranged by topic";
  const sentence = div("relief-sentence");
  const legend = div("relief-ranks");
  const ticks = [0, 1, 2].map(() => {
    const el = document.createElement("div"),
      name = document.createElement("b"),
      distance = document.createElement("small");
    el.className = "relief-tick";
    el.append(name, distance);
    legend.append(el);
    return { el, name, distance };
  });
  const answer = div("relief-answer");
  const place = document.createElement("small"),
    copy = document.createElement("p"),
    source = document.createElement("a");
  answer.append(place, copy, source);
  function configure(q: Query, facts: Fact[]) {
    const hits = q.hits.map((hit) => facts.find((f) => f.id === hit.id)!);
    sentence.textContent = q.question;
    sentence.lang = q.group === "nepali" ? "ne" : "en";
    place.textContent = "Closest passage · " + (hits[0].place?.name ?? hits[0].topic);
    copy.textContent = hits[0].answer;
    source.textContent = hits[0].sources[0].publisher;
    source.href = hits[0].sources[0].url;
    source.title = hits[0].sources[0].title;
    ticks.forEach(({ name, distance }, i) => {
      name.textContent = (i === 0 ? "Closest · " : (i + 1) + ". ") + lampName(hits[i]);
      distance.textContent = "Distance " + q.hits[i].distance.toFixed(3);
    });
  }
  function visibility(el: HTMLElement, alpha: number) {
    const hidden = alpha < 0.01;
    if (el.hidden !== hidden) el.hidden = hidden;
    if (!hidden) {
      const opacity = alpha.toFixed(2);
      if (el.style.opacity !== opacity) el.style.opacity = opacity;
    }
  }
  function update({
    frame,
    question,
    hits,
    width,
    height,
    margins,
  }: Measurements) {
    layer.hidden = false;
    const compact = width < 700;
    layer.classList.toggle("compact-relief", compact);
    layer.style.setProperty("--free-top", margins.top + "px");
    layer.style.setProperty("--free-bottom", margins.bottom + "px");
    visibility(band, (1 - frame.labels) * (1 - frame.answer));
    visibility(sentence, frame.sentence);
    visibility(answer, frame.answer);
    visibility(legend, frame.labels);
    if (frame.labels) {
      const boxes = placeLabels(
        hits,
        ticks.map(({ el }) => ({
          w: el.offsetWidth,
          h: el.offsetHeight,
        })),
        width,
        margins.top + 3,
        height - margins.bottom - 4,
        question,
      );
      legend.dataset.queryX = (question.x / width).toFixed(6);
      legend.dataset.queryY = (question.y / height).toFixed(6);
      ticks.forEach(({ el }, i) => {
        el.dataset.lampX = (hits[i].x / width).toFixed(6);
        el.dataset.lampY = (hits[i].y / height).toFixed(6);
        el.style.left = boxes[i].x + "px";
        el.style.top = boxes[i].y + "px";
      });
    }
    answer.style.maxHeight =
      Math.max(84, height - margins.bottom - margins.top - 20) + "px";
  }
  return {
    configure,
    update,
    setTheme(_dark: boolean) {},
    dispose() {
      layer.remove();
    },
  };
}
