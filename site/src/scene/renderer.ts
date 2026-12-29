import * as THREE from "three";
import { makeDuskGround } from "./dusk-ground";
import { makeDiyos } from "./dusk-lamps";
import { lampName } from "./label";
import { arrangeLift } from "./lift-layout";
import { makeThread } from "./threads";
import { frameAt, factAt, cameraAt } from "./timeline";
import type { Margins, Measurements } from "./measurement";

export type Fact = {
  id: number;
  topic: string;
  point: readonly number[];
  answer: string;
  sources: { url: string; title: string; publisher: string }[];
  place?: { lat: number; lon: number; name: string } | null;
};
export type Query = {
  id: string;
  question: string;
  group: string;
  point: readonly number[];
  hits: { id: number; distance: number }[];
};
export type FilmData = { facts: Fact[]; questions: Query[] };

export async function createRenderer(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  data: FilmData,
  onFrame: (m: Measurements) => void,
  allowSoftware = true,
) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
  });
  if (!allowSoftware) {
    const gl = renderer.getContext(),
      info = gl.getExtension("WEBGL_debug_renderer_info");
    const device = gl.getParameter(
      info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER,
    );
    if (/swiftshader|llvmpipe|software rasterizer|softpipe/i.test(device)) {
      renderer.dispose();
      throw Error("Use the chapter stills on this renderer.");
    }
  }
  renderer.setClearColor(0x222a39);
  const ground = await makeDuskGround(data.facts).catch((error) => {
    renderer.dispose();
    throw error;
  });
  const terrain = new THREE.Scene();
  terrain.add(ground.mesh, ground.backdrop);
  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      depthWrite: false,
      depthTest: false,
      uniforms: {
        morning: ground.mesh.material.uniforms.morning,
        horizon: { value: 0.5 },
      },
      vertexShader: `varying float v; void main(){v=uv.y;gl_Position=vec4(position.xy,.999,1.);}`,
      fragmentShader: `varying float v; uniform float morning,horizon;
      void main(){
        float air=smoothstep(-.08,.53,v-horizon);
        vec3 dusk=mix(vec3(.55,.43,.43),vec3(.085,.115,.205),air);
        vec3 dawn=mix(vec3(.89,.77,.63),vec3(.43,.56,.71),air);
        gl_FragColor=vec4(mix(dusk,dawn,morning),1.);
      }`,
    }),
  );
  sky.frustumCulled = false;
  sky.renderOrder = -3;
  terrain.add(sky);
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(38, 1, 1, 8500);
  renderer.autoClear = false;
  const surveyEye = new THREE.Vector3(),
    surveyAim = new THREE.Vector3();
  const eye = new THREE.Vector3(),
    aim = new THREE.Vector3();
  const lowland = data.facts.find(
    (fact) => fact.place?.name === "Lumbini",
  )?.place;
  const plains = lowland ? ground.anchor(lowland) : new THREE.Vector3();
  const survey = { eye: surveyEye, aim: surveyAim };
  const n = data.facts.length,
    lamps = makeDiyos(n + 2);
  scene.add(lamps.points);
  const viewport = new THREE.Vector2(),
    ties = [0, 1, 2].map((i) => makeThread(i, viewport, true));
  const links = [0, 1, 2].map((i) => makeThread(i, viewport));
  const openingTether = makeThread(0, viewport, true);
  [...ties, ...links, openingTether].forEach((t) => scene.add(t.mesh));
  const origins = data.facts.map((f) =>
    f.place ? ground.anchor(f.place) : new THREE.Vector3(),
  );
  const sorted = data.facts
    .filter((f) => !f.place)
    .sort((a, b) => a.topic.localeCompare(b.topic, "en") || a.id - b.id);
  const register = new Map(sorted.map((f, i) => [f.id, i]));
  let query = data.questions[0],
    hits: number[] = [],
    liftScreen: THREE.Vector2[] = [];
  const raised = Array.from({ length: 4 }, () => new THREE.Vector3());
  const redPoint = new THREE.Vector3();
  let width = 1,
    height = 1,
    dirty = true;
  let margins: Margins = { top: 0, bottom: 0, film: true };
  let ratio = 1;
  const sockets = new Map<number, THREE.Vector2>();
  const sizes = new Float32Array(n);
  const scratch = new THREE.Vector3(),
    eyeSpace = new THREE.Vector3();
  function screen(p: THREE.Vector3) {
    const v = p.clone().project(camera);
    return new THREE.Vector2((1 + v.x) * 0.5, (1 - v.y) * 0.5);
  }
  function world(x: number, y: number, depth: number) {
    const ray = new THREE.Vector3(2 * x - 1, 1 - 2 * y, 0).applyMatrix4(
      camera.projectionMatrixInverse,
    );
    return ray.multiplyScalar(-depth / ray.z).applyMatrix4(camera.matrixWorld);
  }
  function layout() {
    hits = query.hits.map((h) => data.facts.findIndex((f) => f.id === h.id));
    if (hits.length !== 3 || hits.some((i) => i < 0))
      throw Error("A question needs three ranked passages.");
    const phone = width / height < 0.89,
      compact = width < 700;
    camera.clearViewOffset();
    camera.aspect = width / height;
    camera.zoom = 1;
    // The survey looks north across the Terai. On a phone the same
    // relief recedes along its long axis so the eastern ranges still fit.
    surveyAim.set(12, 18, -67);
    const offset = phone
      ? new THREE.Vector3(-1150, 790, 245)
      : new THREE.Vector3(-110, 580, 900);
    surveyEye.copy(surveyAim).add(offset);
    camera.position.copy(surveyEye);
    camera.lookAt(surveyAim);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    const places = data.facts.flatMap((f, i) =>
      f.place ? [screen(origins[i])] : [],
    );
    const bounds = new THREE.Box2().setFromPoints(places);
    const span = bounds.getSize(new THREE.Vector2());
    camera.zoom = Math.min(
      1.5,
      0.84 / Math.max(0.01, span.x),
      0.44 / Math.max(0.01, span.y),
    );
    camera.updateProjectionMatrix();
    const rows = compact ? 5 : 3;
    const cols = Math.ceil(sorted.length / rows);
    const left = compact || !margins.film ? 0.04 : 0.4,
      right = 0.97;
    data.facts.forEach((f, i) => {
      const rank = register.get(f.id);
      if (rank === undefined) {
        sizes[i] = compact ? 14 : 22;
        return;
      }
      const row = Math.floor(rank / cols),
        u = (rank % cols) / Math.max(1, cols - 1);
      const x = left + (right - left) * u;
      const y =
        height -
        margins.bottom -
        9 -
        (rows - row - 1) * (compact ? 5 : 8) -
        6 * Math.sin(Math.PI * u);
      sockets.set(i, new THREE.Vector2(x, y / height));
      origins[i].copy(world(x, y / height, 185));
      sizes[i] = compact ? 11 + 1.9 * row : 19 + 6 * row;
    });
    const positions = arrangeLift(
      [query.point, ...hits.map((i) => data.facts[i].point)],
      hits.map((i) => screen(origins[i]).x * width),
      hits.map((i) => (compact ? 32 : lampName(data.facts[i]).length * 7.6)),
      width,
      height,
      margins.top,
      margins.bottom,
    );
    if (!margins.film) {
      const cx = new THREE.Box2()
        .setFromPoints(positions)
        .getCenter(new THREE.Vector2()).x;
      positions.forEach((p) => {
        p.x += width * 0.5 - cx;
      });
    }
    liftScreen = positions.map(
      (p) => new THREE.Vector2(p.x / width, p.y / height),
    );
    hits.forEach((i, k) =>
      ground.mesh.material.uniforms.litPlaces.value[k].set(
        data.facts[i].place ? origins[i].x : -9999,
        origins[i].z,
      ),
    );
    dirty = false;
  }
  function seek(time: number) {
    if (dirty) layout();
    const f = frameAt(time);
    const winner = origins[hits[0]];
    const pose = cameraAt(
      f,
      survey,
      plains,
      data.facts[hits[0]].place ? winner : null,
      margins.film,
    );
    eye.set(pose.eye.x, pose.eye.y, pose.eye.z);
    aim.set(pose.aim.x, pose.aim.y, pose.aim.z);
    camera.position.copy(eye);
    camera.lookAt(aim);
    camera.updateMatrixWorld();
    const uniforms = ground.mesh.material.uniforms;
    uniforms.range.value = ground.backdrop.material.uniforms.range.value =
      eye.distanceTo(aim);
    uniforms.dim.value = f.shade;
    // The four PCA points keep their projected arrangement during the dive.
    // Reproject at the current distance so the camera cannot overtake a lamp.
    const depth = eye.distanceTo(aim) * 0.62;
    liftScreen.forEach((p, i) => raised[i].copy(world(p.x, p.y, depth)));
    redPoint.copy(
      world(
        liftScreen[0].x - 0.18 * (1 - f.arrival),
        liftScreen[0].y + 0.22 * (1 - f.arrival),
        depth,
      ),
    );
    const preview = margins.film ? f.preview : 0;
    if (preview > 0) {
      const phone = width / height < 0.89;
      const y = THREE.MathUtils.clamp(
        height * (phone ? 0.43 : 0.38),
        Math.min(margins.top + 38, height - margins.bottom - 36),
        height - margins.bottom - 36,
      );
      redPoint.lerp(world(phone ? 0.63 : 0.65, y / height, depth), preview);
    }
    const queryLight = Math.max(f.query, preview);
    const ray = scratch.copy(redPoint).sub(eye);
    const elevation = data.facts[hits[0]].place ? winner.y : 0;
    const scale = (elevation - eye.y) / Math.min(-1, ray.y);
    uniforms.queryLight.value.set(
      eye.x + ray.x * scale,
      eye.z + ray.z * scale,
      f.query,
    );
    const horizon = eyeSpace.copy(aim).sub(eye);
    horizon.y = 0;
    horizon.setLength(6000).add(eye);
    sky.material.uniforms.horizon.value = 1 - screen(horizon).y;
    ground.prepare(renderer);
    renderer.clear();
    renderer.render(terrain, camera);
    renderer.clearDepth();
    for (const [i, p] of sockets) origins[i].copy(world(p.x, p.y, 185));
    openingTether.mesh.visible = preview > 0.01;
    openingTether.uniforms.start.value.copy(winner);
    openingTether.uniforms.end.value.copy(redPoint);
    openingTether.uniforms.reach.value = 1;
    openingTether.uniforms.opacity.value = preview;
    const marks: Measurements["hits"] = [];
    origins.forEach((origin, i) => {
      const rank = hits.indexOf(i),
        point = factAt(f, origin.x, rank);
      scratch.copy(origin);
      const depth = -eyeSpace
        .copy(origin)
        .applyMatrix4(camera.matrixWorldInverse).z;
      const close = data.facts[i].place
        ? THREE.MathUtils.clamp(130 / Math.max(1, depth), 1, 4)
        : 1;
      let size = sizes[i] * point.light * close;
      if (rank >= 0) {
        scratch.lerp(raised[rank + 1], point.lift);
        scratch.y += Math.sin(point.lift * Math.PI) * 18;
        size = THREE.MathUtils.lerp(size, width < 700 ? 48 : 70, point.lift);
        if (rank === 0) size += 20 * f.labels + 26 * f.valley + 20 * preview;
        const path = ties[rank];
        path.mesh.visible = point.lift > 0.012;
        path.uniforms.start.value.copy(origin);
        path.uniforms.end.value.copy(scratch);
        path.uniforms.reach.value = 1;
        const link = links[rank];
        link.mesh.visible = f.labels > 0.01;
        link.uniforms.start.value.copy(raised[0]);
        link.uniforms.end.value.copy(scratch);
        link.uniforms.reach.value = f.labels;
        const mark = screen(scratch);
        marks[rank] = { x: mark.x * width, y: mark.y * height };
      }
      lamps.set(i, scratch, size);
    });
    lamps.set(n, redPoint, (width < 700 ? 76 : 116) * queryLight, 2);
    lamps.set(n + 1, origins[hits[0]], 145 * f.valley, 3);
    lamps.update();
    renderer.render(scene, camera);
    const red = screen(redPoint);
    onFrame({
      frame: f,
      question: { x: red.x * width, y: red.y * height },
      hits: marks,
      width,
      height,
      margins,
    });
  }
  function resize(
    w: number,
    h: number,
    safe: Margins = margins,
    force = false,
  ) {
    if (
      !force &&
      width === w &&
      height === h &&
      viewport.x > 0 &&
      margins.top === safe.top &&
      margins.bottom === safe.bottom &&
      margins.film === safe.film
    )
      return;
    width = Math.max(1, w);
    height = Math.max(1, h);
    margins = safe;
    renderer.setSize(width, height, false);
    renderer.getDrawingBufferSize(viewport);

    dirty = true;
  }
  return {
    seek,
    resize,
    setQuestion(id: string) {
      const q = data.questions.find((q) => q.id === id);
      if (!q) throw Error("Unknown question");
      query = q;
      ground.invalidateLighting();
      dirty = true;
    },
    setQuery(q: Query) {
      if (query !== q) {
        query = q;
        ground.invalidateLighting();
        dirty = true;
      }
    },
    setTheme(dark: boolean) {
      const morning = dark ? 0 : 1;
      if (ground.mesh.material.uniforms.morning.value === morning) return;
      ground.invalidateLighting();
      ground.mesh.material.uniforms.morning.value =
        ground.backdrop.material.uniforms.morning.value = morning;
    },
    setQuality(q: { pixelRatio?: number; detail?: number | string }) {
      const density = q.pixelRatio ?? (q.detail === "low" ? 0.7 : 1);
      ground.quality(q.detail === "low" || Number(q.detail) < 1 || density < 1);
      if (density === ratio) return;
      ratio = density;
      renderer.setPixelRatio(density);
      lamps.points.material.uniforms.density.value = density;
      [...ties, ...links, openingTether].forEach((t) => (t.uniforms.density.value = density));
      resize(width, height, margins, true);
    },
    dispose() {
      [...ties, ...links, openingTether].forEach((t) => t.dispose());
      lamps.dispose();
      ground.dispose();
      sky.geometry.dispose();
      sky.material.dispose();

      renderer.dispose();
    },
  };
}
