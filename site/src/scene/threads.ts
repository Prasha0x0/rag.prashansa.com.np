import * as THREE from "three";

// A screen-space ribbon keeps the thin threads legible on a phone and on a
// high-density canvas. Coordinates along each curve run from the query to a hit.
export function makeThread(rank: number, viewport: THREE.Vector2, groundTether = false) {
  const geometry = new THREE.PlaneGeometry(1, 2, 36, 1);
  const uniforms = {
    start: { value: new THREE.Vector3() },
    end: { value: new THREE.Vector3() },
    viewport: { value: viewport },
    reach: { value: 0 },
    density: { value: 1 },
    opacity: { value: 1 },
    rank: { value: rank },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    defines: groundTether ? { GROUND_TETHER: 1 } : {},
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    vertexShader: `uniform vec3 start,end; uniform vec2 viewport; uniform float reach,density,rank;
      varying float side; varying float t;
      vec4 curve(float u){
        vec3 p=mix(start,end,u);
        p.y+=(2.+rank)*sin(3.14159265*u);
        return projectionMatrix*modelViewMatrix*vec4(p,1.);
      }
      void main(){
        t=(position.x+.5)*reach; side=position.y;
        vec4 p=curve(t), q=curve(t+.001);
        vec2 d=(q.xy/q.w-p.xy/p.w)*viewport;
        vec2 perp=vec2(-d.y,d.x)/max(length(d),.0001);
        #ifdef GROUND_TETHER
        float width=3.1-.26*rank;
        #else
        float width=rank<.5 ? 4.5 : 2.5;
        #endif
        p.xy+=perp*width*side*density/viewport*p.w;
        gl_Position=p;
      }`,
    fragmentShader: `varying float side,t;uniform float reach,rank,opacity;
      void main(){float alpha=(1.-smoothstep(.38,1.,abs(side)))*smoothstep(0.,.2,reach)*opacity;
        #ifdef GROUND_TETHER
        gl_FragColor=vec4(mix(vec3(.89,.54,.22),vec3(1.,.89,.64),t),alpha*(.65+.35*t));
        #else
        gl_FragColor=vec4(mix(vec3(1.,.46,.29),vec3(1.,.85,.48),smoothstep(0.,.35,t)),alpha*(rank<.5 ? 1. : .55));
        #endif
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return {
    mesh,
    uniforms,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
