import * as THREE from "three";
import profile from "../data/relief_profile.json";
import type { Fact } from "./renderer";

// Local kilometres. The texture starts at the NW corner of zoom-8 tile 184/103.
const west = (184 / 256) * 360 - 180;
const east = (192 / 256) * 360 - 180;
const verticalExaggeration = profile.height_exaggeration;
const stretch = verticalExaggeration / 1000;
function uvAt(lon: number, lat: number) {
  const mercator = Math.asinh(Math.tan((lat * Math.PI) / 180));
  return [
    (lon - west) / (east - west),
    ((1 - mercator / Math.PI) * 128 - 103) / 7,
  ];
}

export async function makeDuskGround(facts: Fact[]) {
  const load = async (url: string) => {
    let image: ImageBitmap | HTMLImageElement;
    if (typeof createImageBitmap === "function") {
      const response = await fetch(url);
      if (!response.ok) throw Error("Could not load terrain heights.");
      image = await createImageBitmap(await response.blob(), {
        colorSpaceConversion: "none",
      });
    } else {
      const element = new Image();
      element.src = url;
      await element.decode();
      image = element;
    }
    const texture = new THREE.Texture(image);
    texture.flipY = false;
    texture.generateMipmaps = false;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  };
  const [dem, distant] = await Promise.all([
    load("/terrain/nepal.png"),
    load("/terrain/horizon.png"),
  ]);
  const scratch =
    typeof OffscreenCanvas === "function"
      ? new OffscreenCanvas(dem.image.width, dem.image.height)
      : Object.assign(document.createElement("canvas"), {
          width: dem.image.width,
          height: dem.image.height,
        });
  const ctx = scratch.getContext("2d");
  if (!ctx || !("drawImage" in ctx))
    throw Error("Could not sample terrain heights.");
  ctx.drawImage(dem.image, 0, 0);
  const pixels = ctx.getImageData(0, 0, scratch.width, scratch.height).data;
  function anchor(place: NonNullable<Fact["place"]>) {
    const [u, v] = uvAt(place.lon, place.lat);
    const x = THREE.MathUtils.clamp(
      u * scratch.width - 0.5,
      0,
      scratch.width - 2,
    );
    const y = THREE.MathUtils.clamp(
      v * scratch.height - 0.5,
      0,
      scratch.height - 2,
    );
    const elevation = (dx: number, dy: number) => {
      const i = 4 * ((Math.floor(y) + dy) * scratch.width + Math.floor(x) + dx);
      return (pixels[i] * 256 + pixels[i + 1] - 32768) * stretch;
    };
    const mix = THREE.MathUtils.lerp;
    const h = mix(
      mix(elevation(0, 0), elevation(1, 0), x % 1),
      mix(elevation(0, 1), elevation(1, 1), x % 1),
      y % 1,
    );
    return new THREE.Vector3(
      (place.lon - 84.15) * 98,
      h,
      (28.35 - place.lat) * 111.2,
    );
  }

  // A light field in terrain coordinates follows the folds of the ground.
  const size = 512,
    field = new Uint8Array(size * size);
  for (const fact of facts) {
    if (!fact.place) continue;
    const [u, v] = uvAt(fact.place.lon, fact.place.lat);
    const x = u * size - 0.5,
      y = v * size - 0.5;
    for (
      let j = Math.max(0, Math.floor(y) - 12);
      j <= Math.min(size - 1, y + 12);
      j++
    )
      for (
        let i = Math.max(0, Math.floor(x) - 12);
        i <= Math.min(size - 1, x + 12);
        i++
      ) {
        const r = Math.hypot(i - x, (j - y) * 0.9);
        const intensity =
          230 * Math.exp(-r * 0.45) + 34 * Math.exp((-r * r) / 55);
        field[j * size + i] = Math.min(255, field[j * size + i] + intensity);
      }
  }
  const pools = new THREE.DataTexture(field, size, size, THREE.RedFormat);
  pools.minFilter = pools.magFilter = THREE.LinearFilter;
  pools.needsUpdate = true;
  function grid(
    zoom: number,
    left: number,
    top: number,
    cols: number,
    rows: number,
    detail: number,
  ) {
    const n = 2 ** zoom;
    const geometry = new THREE.PlaneGeometry(
      1,
      1,
      detail,
      Math.round((detail * rows) / cols),
    );
    const verts = geometry.attributes.position,
      uv = geometry.attributes.uv;
    for (let i = 0; i < verts.count; i++) {
      const u = uv.getX(i),
        v = 1 - uv.getY(i);
      const lon = (360 * (left + u * cols)) / n - 180;
      const lat =
        (180 / Math.PI) *
        Math.atan(Math.sinh(Math.PI * (1 - (2 * (top + v * rows)) / n)));
      verts.setXYZ(i, (lon - 84.15) * 98, 0, (28.35 - lat) * 111.2);
      uv.setY(i, v);
    }
    return geometry;
  }
  const geometry = grid(8, 184, 103, 8, 7, 480);
  const lowGrid = grid(8, 184, 103, 8, 7, 112);
  const lowHorizon = grid(5, 21, 11, 5, 5, 48);
  const decode =
    "float metres(vec4 s){return dot(s.rg,vec2(65280.,255.))-32768.;}";
  const material = new THREE.ShaderMaterial({
    uniforms: {
      range: { value: 500 },
      queryLight: { value: new THREE.Vector3() },
      dim: { value: 0 },
      albedo: { value: null as THREE.Texture | null },
      farField: { value: 0 },
      dem: { value: dem },
      pools: { value: pools },
      morning: { value: 0 },
      litPlaces: {
        value: [0, 1, 2].map(() => new THREE.Vector2(-9999, -9999)),
      },
    },
    vertexShader: `uniform sampler2D dem; varying vec2 st,xz; varying float depth;
      ${decode}
      void main(){ st=uv; vec3 p=position; xz=p.xz; p.y=metres(texture2D(dem,uv))*${stretch};
        #ifdef BAKE
        gl_Position=vec4(uv*2.-1.,0.,1.); depth=0.;
        #else
        vec4 eye=modelViewMatrix*vec4(p,1.); depth=-eye.z; gl_Position=projectionMatrix*eye;
        #endif
      }`,
    fragmentShader: `uniform sampler2D dem,pools,albedo; uniform float morning,farField,range; uniform vec2 litPlaces[3]; uniform vec3 queryLight; uniform float dim;
      varying vec2 st,xz; varying float depth;
      ${decode}
      void main(){
        #ifdef BAKE
        vec2 dx=vec2(mix(1./2048.,1./1280.,farField),0.),dy=vec2(0.,mix(1./1792.,1./1280.,farField));
        vec4 sample0=texture2D(dem,st); float h=metres(sample0);
        float sx=(metres(texture2D(dem,st+dx))-metres(texture2D(dem,st-dx)))/mix(1080.,8640.,farField);
        float sz=(metres(texture2D(dem,st+dy))-metres(texture2D(dem,st-dy)))/mix(1080.,8640.,farField);
        vec3 n=normalize(vec3(-2.4*sx,1.,-2.4*sz));
        float sun=max(0.,dot(n,normalize(vec3(-.85,.30,-.36))));
        float direct=sun*(1.-.8*smoothstep(.13,.58,sample0.b));
        float snow=smoothstep(4400.,5650.,h-450.*(1.-n.y)+310.*sz);
        vec3 shadow=mix(vec3(.075,.103,.155),vec3(.30,.39,.53),snow);
        vec3 lit=mix(vec3(.45,.32,.205),vec3(.54,.54,.61),smoothstep(190.,3700.,h));
        lit=mix(lit,vec3(1.,.92,.80),snow);
        vec3 c=mix(shadow,lit,min(1.,direct*1.45));
        vec3 dawnShadow=mix(vec3(.19,.23,.30),vec3(.41,.49,.60),snow);
        vec3 dawnSun=mix(mix(vec3(.68,.48,.31),vec3(.68,.62,.57),smoothstep(190.,3700.,h)),vec3(.99,.93,.82),snow);
        c=mix(c,mix(dawnShadow,dawnSun,min(1.,direct*1.45)),morning);
        float light=(1.-farField)*texture2D(pools,st).r;
        c+=vec3(.94,.49,.14)*light*(.74+.26*n.y);
        for(int i=0;i<3;i++){
          float dist=length(xz-litPlaces[i]);
          c+=vec3(.95,.49,.11)*exp(-dist*.11)*(.5+.5*n.y);
          c+=vec3(.54,.35,.14)*(1.-smoothstep(.15,1.25,abs(dist-7.)));
        }
        gl_FragColor=vec4(c,snow);
        #else
        vec4 surface=texture2D(albedo,st);
        vec3 c=surface.rgb*(1.-.48*dim);
        float snow=surface.a;
        float spill=exp(-dot(xz-queryLight.xy,xz-queryLight.xy)/1500.);
        c+=vec3(1.,.095,.04)*queryLight.z*spill*(.50+.50*snow);
        float haze=smoothstep(-260.,1250.,depth-range);
        c=mix(c,vec3(.47,.46,.54)+morning*.12,haze*.58);
        vec2 edge=min(st,1.-st);
        float fade=smoothstep(.0,.07,min(edge.x,edge.y));
        gl_FragColor=vec4(c,fade);
        #endif
      }`,
    transparent: true,
    side: THREE.FrontSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  // A lower-resolution DEM carries continuous real terrain to the horizon.
  // Draw it first so its coarser ridges cannot obscure the detailed surface.
  const distantMaterial = material.clone();
  distantMaterial.uniforms.dem.value = distant;
  distantMaterial.uniforms.pools.value = pools;
  distantMaterial.uniforms.farField.value = 1;
  distantMaterial.depthWrite = false;
  const backdrop = new THREE.Mesh(grid(5, 21, 11, 5, 5, 260), distantMaterial);
  backdrop.renderOrder = -1;
  backdrop.frustumCulled = false;
  const horizon = backdrop.geometry;
  // Hill shading and the three ground lights stay in terrain coordinates.
  // Render them to a texture once per question or theme. Camera travel
  // then needs only a texture lookup, depth haze and the moving red light.
  const bakeCamera = new THREE.Camera();
  function appearance(
    surface: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>,
    grid: THREE.PlaneGeometry,
    width: number,
    height: number,
  ) {
    const target = new THREE.WebGLRenderTarget(width, height, {
      depthBuffer: false,
    });
    surface.material.uniforms.albedo.value = target.texture;
    const paint = new THREE.ShaderMaterial({
      vertexShader: surface.material.vertexShader,
      fragmentShader: surface.material.fragmentShader,
      uniforms: surface.material.uniforms,
      defines: { BAKE: 1 },
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
    });
    const sheet = new THREE.Mesh(grid, paint);
    sheet.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(sheet);
    return {
      draw(renderer: THREE.WebGLRenderer) {
        renderer.setRenderTarget(target);
        renderer.render(scene, bakeCamera);
      },
      dispose() {
        target.dispose();
        paint.dispose();
      },
    };
  }
  const nearPaint = appearance(mesh, lowGrid, 2048, 1792);
  const farPaint = appearance(backdrop, lowHorizon, 960, 960);
  let lightingChanged = true;
  return {
    invalidateLighting() {
      lightingChanged = true;
    },
    prepare(renderer: THREE.WebGLRenderer) {
      if (!lightingChanged) return;
      const previous = renderer.getRenderTarget();
      nearPaint.draw(renderer);
      farPaint.draw(renderer);
      renderer.setRenderTarget(previous);
      lightingChanged = false;
    },
    quality(low: boolean) {
      mesh.geometry = low ? lowGrid : geometry;
      backdrop.geometry = low ? lowHorizon : horizon;
    },
    mesh,
    backdrop,
    anchor,
    dispose() {
      nearPaint.dispose();
      farPaint.dispose();
      geometry.dispose();
      material.dispose();
      if ("close" in dem.image) dem.image.close();
      if ("close" in distant.image) distant.image.close();
      dem.dispose();
      pools.dispose();
      horizon.dispose();
      lowGrid.dispose();
      lowHorizon.dispose();
      distantMaterial.dispose();
      distant.dispose();
    },
  };
}
