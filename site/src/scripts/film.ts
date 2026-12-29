import {placeLabels} from "../scene/label";
import {readAloud} from './read-aloud';
import config from '../../site.config.mjs';

interface Scene {
  seek(seconds: number): void;
  resize(w: number, h: number): void;
  dispose(): void;
  setQuestion(id: string): void;
  setTheme?(dark: boolean): void;
  setQuality?(q: { pixelRatio: number; detail: number }): void;
}
declare global {
  interface Window {
    __film?: { seek(seconds: number): Promise<void> };
  }
}
const root = document.querySelector<HTMLElement>('#film')!;
const art = root.querySelector<HTMLElement>('.film-art')!;
const stills = art.querySelector<HTMLElement>('.film-stills')!;
const button = root.querySelector<HTMLButtonElement>('[data-play]')!;
const range = root.querySelector<HTMLInputElement>('input')!;
const label = root.querySelector('output')!;
const openingQuestions = root.querySelectorAll<HTMLElement>('[data-opening-question]');
const { duration, chapters } = config.film;
const parameter = new URLSearchParams(location.search).get('film');
const capture = parameter !== null && parameter.trim() !== '' && Number.isFinite(Number(parameter));
const wrap = (t: number) => ((t % duration) + duration) % duration;
const key = config.slug + '-film';
function saved(k: string) {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
let held = capture,
  paused = saved(key) === 'paused',
  globalPause = saved(config.slug + '-still') === '1',
  playWhilePagePaused = false;
let time = capture ? wrap(Number(parameter)) : 0,
  visible = false,
  ready = false,
  left = false;
let fallback = parameter === 'stills',
  building = false,
  generation = 0;
let canvas: HTMLCanvasElement | undefined, scene: Scene | undefined;
let raf = 0,
  stillTimer=0,
  previous = 0,
  lastDraw = 0,
  releaseTimer = 0,
  samples = 0,
  sampleTotal = 0,
  tier = 0;
const phone = matchMedia('(max-aspect-ratio:8/9)');
const scheme = matchMedia('(prefers-color-scheme:dark)');
const dark = () =>
  document.documentElement.dataset.theme
    ? document.documentElement.dataset.theme === 'dark'
    : scheme.matches;
const active = () => ready && visible && !left && !document.hidden;
const playing = () => !paused && !held && (!globalPause || playWhilePagePaused);
let current = -1;
let dataPromise: Promise<unknown> | undefined;
const picker = root.querySelector<HTMLSelectElement>('#take')!;
const poster = art.querySelector<HTMLPictureElement>('.film-poster')!;
let requestedStill = '',
  pendingStill: Promise<void> = Promise.resolve();
const images = new Map<string, Promise<HTMLImageElement>>();
function imageFor(i: number) {
  const file =
    '/film-stills/' +
    picker.value +
    '/' +
    (phone.matches ? 'phone' : 'desktop') + (dark() ? '-' : '-day-') +
    (i + 1) +
    '.jpg';
  let image = images.get(file);
  if (!image) {
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.dataset.chapter = String(i);
    img.src = file;
    image = img.decode().then(() => img);
    images.set(file, image);
  }
  return { file, image };
}
type Point = {x:number;y:number};
type Pins = Record<string, Record<string, {pins:Point[]; query:Point}>>;
let positions: Promise<Pins> | undefined;
async function labelPhotograph(img: HTMLImageElement) {
  positions ??= fetch('/film-stills/positions.json').then(response => response.json());
  const layout = (await positions)[picker.value]?.[phone.matches ? 'phone' : 'desktop'];
  if (!layout || current !== 2 || img.parentElement !== stills ||
      new URL(img.src).pathname !== requestedStill) return;
  const notes = art.querySelector<HTMLElement>('.still-notes:not([hidden])')!;
  const ticks = [...notes.querySelectorAll<HTMLElement>('.relief-tick')];
  notes.classList.add('located');
  const {width,height} = art.getBoundingClientRect();
  // Match the centered object-fit: cover crop used by the still.
  const fit = Math.max(width/img.naturalWidth,height/img.naturalHeight);
  const w = img.naturalWidth*fit, h = img.naturalHeight*fit;
  const top = Math.max(0,root.querySelector('.film-copy')!.getBoundingClientRect().bottom -
    art.getBoundingClientRect().top + 4);
  const project = (p:Point) => ({x:(width-w)/2+p.x*w,y:(height-h)/2+p.y*h});
  const bottom = height - root.querySelector('.transport')!.clientHeight - 4;
  // Anchor labels at the nearest edge when the crop hides a lamp.
  const pins = layout.pins.map(project).map(({ x, y }) => ({
    x: Math.max(0, Math.min(width, x)),
    y: Math.max(top, Math.min(bottom, y)),
  }));
  const sizes = ticks.map(el => {
    const { width, height } = el.getBoundingClientRect();
    return { w: Math.ceil(width) + 2, h: Math.ceil(height) + 2 };
  });
  const boxes = placeLabels(pins, sizes, width, top, bottom, project(layout.query));
  ticks.forEach((el,i) => { el.style.left=boxes[i].x+'px'; el.style.top=boxes[i].y+'px'; });
}
function loadStill(i: number) {
  const { file, image } = imageFor(i);
  if (file === requestedStill) return pendingStill;
  requestedStill = file;
  pendingStill = image.then(
    (img) => {
      if (requestedStill !== file) return;
      img.style.opacity = '1';
      stills.replaceChildren(img);
      poster.hidden = true;
      if (i===2) void labelPhotograph(img).catch(()=>{});
    },
    () => {
      images.delete(file);
      if (requestedStill === file) {
        stills.replaceChildren();
        poster.hidden = false;
      }
    },
  );
  return pendingStill;
}
function updateCopy() {
  const i = chapters.findLastIndex((c) => time >= c.start);
  if (current !== i) {
    current = i; root.dataset.chapter=String(i);
    label.textContent = chapters[i].label;
  }
  if (fallback) {
    void loadStill(i);
    const next = (i + 1) % chapters.length;
    const end = next === 0 ? duration : chapters[next].start;
    if(end-time<1)void imageFor(next).image.catch(()=>{});
  }
  if (i===4) root.style.setProperty("--route", String(Math.min(4,(time-21)*1.35)));
  range.value = String(time);
  range.setAttribute('aria-valuetext', time.toFixed(1) + ' seconds, ' + chapters[i].label);
}
function release() {
  generation++;
  const old = scene;
  scene = undefined;
  const oldCanvas = canvas;
  canvas = undefined;
  oldCanvas?.remove();
  try {
    old?.dispose();
  } catch {
    /* The context may already be lost. */
  }
  delete root.dataset.tier;
  if (!fallback) delete window.__film;
}
function useStills() {
  fallback = true;
  release();
  root.dataset.tier = 'stills';
  updateCopy();
}
function draw() {
  const before = current;
  updateCopy();
  try {
    if (current !== before) scene?.resize(art.clientWidth, art.clientHeight);
    scene?.seek(time);
  } catch {
    useStills();
  }
}
function configure() {
  const artBox=art.getBoundingClientRect();
  const heading=root.querySelector('.film-copy')!.getBoundingClientRect();
  art.style.setProperty('--free-top',Math.max(0,heading.bottom-artBox.top+8)+'px');
  art.style.setProperty('--free-bottom',root.querySelector('.transport')!.clientHeight+'px');
  if (!scene) {
    if(fallback && ready) {
      updateCopy();
      const img=stills.querySelector("img");
      if(current===2 && img) void labelPhotograph(img).catch(()=>{});
    }
    return;
  }
  try {
    scene.setQuality?.({
      pixelRatio: tier === 0 ? Math.min(1.5, devicePixelRatio) : 0.7,
      detail: tier < 2 ? 1 : 0.5,
    });
    scene.resize(art.clientWidth || 1, art.clientHeight || 1);
    scene.setTheme?.(dark());
    draw();
  } catch {
    useStills();
  }
}
let hardware: Promise<boolean> | undefined;
function supportsLiveFilm() {
  if (!hardware)
    hardware = new Promise<boolean>((resolve) => {
      if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
        import('../scene/capability')
          .then((m) => m.hardwareContext(document.createElement('canvas')))
          .then(resolve, () => resolve(false));
        return;
      }
      const probe = new Worker(new URL('../scene/capability-worker.ts', import.meta.url), {
        type: 'module',
      });
      const finish = (result: boolean) => {
        probe.terminate();
        resolve(result);
      };
      probe.onmessage = (event) => finish(event.data === true);
      probe.onerror = (event) => {
        event.preventDefault();
        finish(false);
      };
      probe.postMessage(null);
    }).catch(() => false);
  return hardware;
}
function lowerQuality(){
  if(!scene||fallback)return;
  tier++;
  if(tier>=4)useStills();else configure();
  samples=sampleTotal=0;
}
async function build() {
  const ticket = generation;
  building = true;
  const fresh = document.createElement('canvas');
  let replacement: Scene | undefined;
  try {
    if(!capture && !await supportsLiveFilm()){
      if(ticket===generation)useStills();
      return;
    }
    const data = await (dataPromise ??= import('../data/film.json').then(m=>m.default)) as import('../scene/scene').FilmData;
    if (ticket !== generation || !active()) return;
    art.append(fresh);
    if(!capture && typeof fresh.transferControlToOffscreen === 'function'){
      const { startThread } = await import('../scene/thread-player');
      tier = devicePixelRatio > 1.5 || navigator.hardwareConcurrency <= 4 ? 2 : 0;
      replacement = await startThread(fresh,data,()=>{useStills();sync()},lowerQuality);
    }else{
      const {createScene}=await import('../scene/scene');
      const local=createScene(fresh,data,capture); replacement=local; await local.ready;
    }
    replacement.setQuestion(picker.value);
    if (ticket !== generation || !active()) return;
    scene = replacement;
    replacement = undefined;
    canvas = fresh;
    fresh.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      if (canvas === fresh) {
        useStills();
        sync();
      }
    });
    root.dataset.tier = 'scene';
    configure();
  } catch {
    if (ticket === generation) useStills();
  } finally {
    if (replacement) replacement.dispose();
    if(canvas !== fresh) fresh.remove();
    building = false;
    sync();
  }
}
function animate(now: number) {
  raf = stillTimer = 0;
  if (!active() || !playing()) return;
  const dt = previous ? now - previous : 0;
  time = wrap(time + Math.min(fallback?500:100, dt) / 1000);
  previous = now;
  if (scene && dt > 0 && !capture) {
    samples++;
    sampleTotal += dt;
    if (samples >= 50) {
      if (sampleTotal / samples > 30) {
        lowerQuality();
      }
      samples = 0;
      sampleTotal = 0;
    }
  }
  const interval=tier<3?0:32;
  if (now-lastDraw>=interval) {
    draw();
    lastDraw = now;
  }
  scheduleFrame();
}
function scheduleFrame() {
  if (fallback) stillTimer = window.setTimeout(() => animate(performance.now()), 150);
  else raf = requestAnimationFrame(animate);
}
function sync() {
  const action = playing() ? 'Pause' : 'Play';
  button.textContent = action;
  button.setAttribute('aria-label', action + ' film');
  if (!active() || !playing()) {
    cancelAnimationFrame(raf);clearTimeout(stillTimer);
    raf = stillTimer = 0;
    previous = 0;
  }
  if (!active()) return;
  if (fallback) {
    if(root.dataset.tier!=='stills')useStills();
    root.dataset.tier = 'stills';
  }
  if (!fallback && !scene && !building) {
    void build();
    return;
  }
  if ((scene || fallback) && playing() && !raf && !stillTimer) scheduleFrame();
  if (parameter !== null && (scene || fallback))
    window.__film = {
      async seek(seconds) {
        if (!Number.isFinite(seconds)) throw Error('Expected finite seconds');
        held = true;
        time = wrap(seconds);
        sync();
        draw();
        if (fallback) await loadStill(current);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      },
    };
}
function toggle() {
  const play = !playing();
  paused = !play;
  held = false;
  playWhilePagePaused = play && globalPause;
  try {
    if (paused) localStorage.setItem(key, 'paused');
    else localStorage.removeItem(key);
  } catch {}
  sync();
}
const transcript = root.querySelector<HTMLDetailsElement>('.transcript')!;
let stopReading:(()=>void)|undefined;
transcript.addEventListener('toggle',()=>{
  if(!transcript.open){stopReading?.();return}
  stopReading??=readAloud(root.querySelector<HTMLButtonElement>('#listen-film')!,()=>
    [...root.querySelectorAll('[data-transcript]:not([hidden]) li')].map(li=>
      li.querySelector('[data-passage]')?.textContent+' Source: '+li.querySelector('a')?.textContent).join(' '));
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && transcript.open) {
    transcript.open = false;
    transcript.querySelector('summary')?.focus();
  }
});
const mast = document.querySelector<HTMLElement>('[data-film-header]');
if (mast) {
  let edge: IntersectionObserver;
  new ResizeObserver(() => {
    edge?.disconnect();
    const height = mast.offsetHeight;
    edge = new IntersectionObserver(
      ([entry]) => {
        mast.toggleAttribute('data-past', entry.boundingClientRect.bottom <= height);
      },
      { rootMargin: '-' + height + 'px 0px 0px' },
    );
    edge.observe(root);
  }).observe(mast);
}
function selectTranscript() {
  root.querySelectorAll<HTMLElement>('[data-transcript]').forEach(el=>el.hidden=el.dataset.transcript!==picker.value);
}
selectTranscript();
picker.addEventListener('change', () => {
  for (const question of openingQuestions)
    question.hidden = question.dataset.openingQuestion !== picker.value;
  stopReading?.();
  images.clear(); requestedStill='';
  selectTranscript();
  root.querySelectorAll<HTMLElement>('[data-still-question]').forEach(el=>el.hidden=el.dataset.stillQuestion!==picker.value);
  scene?.setQuestion(picker.value); time=0; previous=0; draw(); sync();
});
button.addEventListener('click', toggle);
document.addEventListener('keydown', (e) => {
  if ((!visible && !root.contains(document.activeElement)) || e.ctrlKey || e.metaKey || e.altKey) return;
  const pageFocus = e.target === document.body || e.target === document.documentElement;
  if (!pageFocus && (!(e.target instanceof Element) || !root.contains(e.target))) return;
  if (
    e.repeat ||
    e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement ||
    (!pageFocus && e.target !== root && e.key === ' ')
  )
    return;
  if (e.key === ' ' || e.key.toLowerCase() === 'k') {
    e.preventDefault();
    toggle();
  }
});
range.addEventListener('input', () => {
  sync();
  time = Math.min(duration - 0.001, range.valueAsNumber);
  previous = 0;
  draw();
});
for (const mark of root.querySelectorAll<HTMLElement>('.marks span'))
  mark.style.left = (Number(mark.dataset.time) / duration) * 100 + '%';
const resizeFilm=new ResizeObserver(configure);
for(const el of [art,root.querySelector('.transport')!,root.querySelector('.film-copy')!])resizeFilm.observe(el);
new MutationObserver(configure).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-theme'],
});
scheme.addEventListener('change', configure);
phone.addEventListener('change',()=>{if(fallback)draw();});
document.addEventListener('site:still', (event) => {
  const explicitPause = (event as CustomEvent<{ explicitPause: boolean }>).detail.explicitPause;
  if (explicitPause !== globalPause) playWhilePagePaused = false;
  globalPause = explicitPause;
  sync();
});
document.addEventListener('visibilitychange', sync);
new IntersectionObserver(
  (entries) => {
    visible = entries.at(-1)!.intersectionRatio > 0;
    clearTimeout(releaseTimer);
    if (!visible) releaseTimer = window.setTimeout(release, 10000);
    sync();
  },
  { threshold: [0, 0.001] },
).observe(art);
window.addEventListener('pagehide', () => {
  left = true;
  release();
  sync();
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) {
    try { paused = localStorage.getItem(key) === 'paused'; } catch { /* Keep the current choice. */ }
  }
  left = false;
  sync();
});
function afterLoad() {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const start = () => {
        ready = true;
        sync();
      };
      if (window.requestIdleCallback) window.requestIdleCallback(start, { timeout: 1200 });
      else setTimeout(start, 40);
    }),
  );
}
// Keep the poster visible through first paint before probing for live playback.
const primeStill = () => {void imageFor(chapters.findLastIndex(c=>time>=c.start)).image.catch(()=>{});};
if(fallback)primeStill();
if (document.readyState === 'complete') afterLoad();
else window.addEventListener('load', afterLoad, { once: true });
sync();
