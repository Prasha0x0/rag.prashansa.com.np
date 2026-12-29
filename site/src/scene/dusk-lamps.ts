import * as THREE from "three";

// The clay lip, oil, wick and flame share one camera-facing silhouette.
// A larger sprite reveals the same vessel when a passage rises above the relief.
export function makeDiyos(count: number) {
  const geometry = new THREE.BufferGeometry();
  const pos = new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3);
  const sizes = new THREE.Float32BufferAttribute(new Float32Array(count), 1);
  const kinds = new THREE.Float32BufferAttribute(new Float32Array(count), 1);
  geometry.setAttribute("position", pos);
  geometry.setAttribute("diameter", sizes);
  geometry.setAttribute("kind", kinds);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    uniforms: { density: { value: 1 } },
    vertexShader: `attribute float diameter,kind; uniform float density; varying float role;
      void main(){role=kind; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=diameter*density; if(diameter<.1)gl_Position=vec4(2.,2.,2.,1.);}`,
    fragmentShader: `varying float role;
      float ellipse(vec2 p,vec2 radii){return length(p/radii)-1.;}
      float ink(float d){float aa=max(fwidth(d),.018);return 1.-smoothstep(-aa,aa,d);}
      void main(){
        vec2 p=gl_PointCoord*2.-1.; p.y=-p.y;
        float r=length(p);
        float glow=exp(-4.4*r*r)*exp(-2.1*r)*(1.-smoothstep(.75,1.,r));
        vec3 amber=role>1.5?vec3(1.,.12,.055):vec3(1.,.56,.145);
        float alpha=.68*glow; vec3 rgb=amber*alpha;
        if(role>2.5){
          float pool=exp(-8.*dot(p*vec2(1.,1.8),p*vec2(1.,1.8)))*(1.-smoothstep(.65,1.,r));
          gl_FragColor=vec4(1.,.67,.23,.54*pool);return;
        }else if(role>1.5){
          float core=ink(ellipse(p,vec2(.19)));
          rgb=mix(rgb,vec3(1.,.32,.20),core);alpha=max(alpha,core);
        }else{
          float bowl=ink(max(ellipse(p-vec2(0.,-.08),vec2(.40,.24)),p.y+.10));
          vec3 clay=mix(vec3(.32,.095,.032),vec3(.9,.47,.13),smoothstep(-.31,-.08,p.y));
          rgb=mix(rgb,clay,bowl); alpha=max(alpha,bowl);
          float rim=ink(ellipse(p-vec2(0.,-.105),vec2(.405,.072)));
          float oil=ink(ellipse(p-vec2(0.,-.098),vec2(.345,.040)));
          rgb=mix(rgb,mix(vec3(1.,.74,.33),vec3(.49,.195,.055),oil),rim);alpha=max(alpha,rim);
          float y=clamp((p.y+.09)/.64,0.,1.);
          float width=.155*(1.-y)*sqrt(y)*2.8;
          float flame=ink(max(abs(p.x-.11-.12*y*y)-width,max(-.09-p.y,p.y-.55)));
          vec3 fire=mix(vec3(1.,.96,.71),vec3(1.,.52,.11),y);
          rgb=mix(rgb,fire,flame);alpha=max(alpha,flame);
        }
        if(alpha<.003)discard;
        gl_FragColor=vec4(rgb/max(alpha,.001),alpha);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 4;
  function set(i: number, p: THREE.Vector3, size: number, kind = 0) {
    pos.setXYZ(i, p.x, p.y, p.z);
    sizes.setX(i, size);
    kinds.setX(i, kind);
  }
  return {
    points,
    set,
    update() {
      for (const a of [pos, sizes, kinds]) a.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
