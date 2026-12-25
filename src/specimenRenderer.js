/**
 * 尔塔阿雷 · 照片级实时写实渲染器
 * 借鉴 Dario Horse 的方法论：几何只承载形态，质感由 PBR 微表面、
 * 顶点 AO、实景环境、动态熔岩与电影级光照/后期共同构建。
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { injectGeologicalShader } from "./geoShader.js";

const BASE = import.meta.env.BASE_URL;
const TEX = `${BASE}models/specimens/textures/`;
export const SPECIMENS = {
  '221080': {
    full: `${BASE}models/specimens/erta-ale-full.glb`,
    cut: `${BASE}models/specimens/erta-ale.glb`,
    demShade: 'dem-hillshade.png',
    demData: 'dem-slope.png',
    morphology: '50 km 盾状 · 0.7×1.6 km 椭圆破火山口',
    pipeline: 'Copernicus GLO-30 DEM · 摄影测量着色 · 实拍纹理'
  }
};
export const SPECIMEN_IDS = Object.keys(SPECIMENS);
export function isSpecimenId(id) {
  return Object.prototype.hasOwnProperty.call(SPECIMENS, String(id));
}

const FILM_SHADER = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uResolution: { value: new THREE.Vector2(1280,720) } },
  vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
  fragmentShader: [
    "uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uResolution; varying vec2 vUv;",
    "float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }",
    "void main(){",
    "  vec2 c=vUv-0.5; float r2=dot(c,c);",
    "  vec2 off=c*r2*0.0025;",
    "  vec3 col=vec3(texture2D(tDiffuse,vUv+off).r,texture2D(tDiffuse,vUv).g,texture2D(tDiffuse,vUv-off).b);",
    "  float lum=dot(col,vec3(0.2126,0.7152,0.0722));",
    "  col*=mix(vec3(0.96,0.99,1.05),vec3(1.06,1.01,0.94),smoothstep(0.1,0.8,lum));",
    "  col*=1.0-smoothstep(0.20,0.85,r2)*0.42;",
    "  float g=(hash(vUv*uResolution+fract(uTime)*97.0)-0.5)*0.018;",
    "  col+=g*(0.4+(1.0-lum)*0.6);",
    "  gl_FragColor=vec4(col,1.0);",
    "}"
  ].join("\n")
};

const SKY_SHADER = {
  uniforms: { uSunDir: { value: new THREE.Vector3(-0.6,0.24,-0.76).normalize() }, uTime: { value: 0 } },
  vertexShader: "varying vec3 vDir; void main(){ vDir=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
  fragmentShader: [
    "uniform vec3 uSunDir; uniform float uTime; varying vec3 vDir;",
    "float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }",
    "float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }",
    "float fbm(vec2 p){ float v=0.0,a=0.5; for(int i=0;i<5;i++){ v+=a*noise(p); p*=2.03; a*=0.5; } return v; }",
    "void main(){",
    "  vec3 d=normalize(vDir); float h=clamp(d.y,-0.2,1.0);",
    "  vec3 horizon=vec3(0.78,0.48,0.32),mid=vec3(0.36,0.32,0.40),zenith=vec3(0.07,0.10,0.22);",
    "  vec3 col=mix(horizon,mid,smoothstep(-0.02,0.24,h));",
    "  col=mix(col,zenith,smoothstep(0.18,0.78,h));",
    "  float sun=max(dot(d,normalize(uSunDir)),0.0);",
    "  col+=vec3(1.0,0.55,0.26)*pow(sun,10.0)*0.45;",
    "  col+=vec3(1.0,0.70,0.40)*pow(sun,90.0)*0.75;",
    "  col+=vec3(1.0,0.90,0.72)*pow(sun,900.0)*1.8;",
    "  vec2 cuv=d.xz/max(0.08,h+0.18)*0.55;",
    "  float c1=fbm(cuv+vec2(uTime*0.004,0.0));",
    "  float c2=fbm(cuv*2.2-vec2(uTime*0.002,0.0));",
    "  float cloud=smoothstep(0.48,0.78,c1*0.7+c2*0.3)*smoothstep(0.02,0.18,h)*(1.0-smoothstep(0.55,0.9,h));",
    "  vec3 cc=mix(vec3(0.32,0.24,0.26),vec3(0.95,0.62,0.38),pow(sun,3.0));",
    "  col=mix(col,cc,cloud*0.55);",
    "  col=mix(col,vec3(0.62,0.42,0.32),(1.0-smoothstep(0.0,0.06,abs(h)))*0.35);",
    "  gl_FragColor=vec4(col,1.0);",
    "}"
  ].join("\n")
};

const LAVA_SHADER = {
  uniforms: { uPhoto: { value: null }, uCracks: { value: null }, uTime: { value: 0 }, uIntensity: { value: 1.0 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
  fragmentShader: [
    "uniform sampler2D uPhoto; uniform sampler2D uCracks; uniform float uTime; uniform float uIntensity; varying vec2 vUv;",
    "float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }",
    "float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }",
    "void main(){",
    "  vec2 uv=vUv;",
    "  float flow=noise(uv*6.0+vec2(uTime*0.035,-uTime*0.022));",
    "  vec2 wuv=uv+vec2(flow-0.5,0.0)*0.035;",
    "  vec3 photo=texture2D(uPhoto,wuv).rgb;",
    "  vec3 cracks=texture2D(uCracks,wuv*1.3+vec2(uTime*0.012,0.0)).rgb;",
    "  float pulse=0.86+0.14*sin(uTime*1.3+flow*6.0);",
    "  float heat=clamp(cracks.r*1.4+photo.r*0.35,0.0,1.0);",
    "  vec3 crust=photo*0.55;",
    "  vec3 molten=mix(vec3(0.85,0.14,0.02),vec3(1.0,0.72,0.22),pow(heat,1.6));",
    "  float mask=smoothstep(0.18,0.78,heat);",
    "  vec3 col=mix(crust,molten,mask);",
    "  gl_FragColor=vec4(col+molten*mask*0.85*pulse*uIntensity,1.0);",
    "}"
  ].join("\n")
};

const CONDUIT_SHADER = {
  uniforms: { uCracks: { value: null }, uTime: { value: 0 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
  fragmentShader: [
    "uniform sampler2D uCracks; uniform float uTime; varying vec2 vUv;",
    "void main(){",
    "  float c=texture2D(uCracks,vUv*vec2(2.0,3.0)+vec2(0.0,uTime*0.05)).r;",
    "  float pulse=0.92+0.08*sin(uTime*2.0+vUv.y*8.0);",
    "  vec3 col=mix(vec3(0.42,0.06,0.01),vec3(0.95,0.32,0.06),smoothstep(0.12,0.88,c));",
    "  gl_FragColor=vec4(col*(0.72+0.42*c)*pulse,1.0);",
    "}"
  ].join("\n")
};

const STEAM_VS = [
  "attribute vec3 aSeed; uniform float uTime; uniform float uPixelRatio; varying float vAlpha; varying float vHeat;",
  "void main(){",
  "  float life=fract(aSeed.x+uTime*(0.045+aSeed.y*0.03));",
  "  vec3 p=position; p.y+=life*0.62;",
  "  p.x+=sin(life*5.0+aSeed.z*6.28)*0.045*life+life*0.09;",
  "  p.z+=cos(life*4.0+aSeed.y*6.28)*0.035*life;",
  "  vAlpha=sin(life*3.14159)*0.045*(1.0-life*0.35); vHeat=1.0-life;",
  "  vec4 mv=modelViewMatrix*vec4(p,1.0);",
  "  gl_PointSize=(26.0+life*95.0)*uPixelRatio/max(0.5,-mv.z);",
  "  gl_Position=projectionMatrix*mv;",
  "}"
].join("\n");
const STEAM_FS = [
  "varying float vAlpha; varying float vHeat;",
  "void main(){",
  "  float d=length(gl_PointCoord-0.5);",
  "  float a=exp(-d*d*11.0)*smoothstep(0.5,0.1,d)*vAlpha;",
  "  vec3 col=mix(vec3(0.52,0.48,0.46),vec3(0.92,0.48,0.22),pow(vHeat,2.0)*0.55);",
  "  gl_FragColor=vec4(col,a);",
  "}"
].join("\n");

function loadTex(loader, url, repeat = 1, srgb = false) {
  return new Promise((resolve, reject) => loader.load(url, (t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
    t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; resolve(t);
  }, undefined, reject));
}

const SHARED_TEX = [
  ['basaltAlbedo', 'basalt-albedo.png', 14, true],
  ['basaltNormal', 'basalt-normal.png', 28, false],
  ['basaltRough', 'basalt-rough.png', 14, false],
  ['strataAlbedo', 'strata-albedo.png', 1, true],
  ['strataNormal', 'strata-normal.png', 1, false],
  ['saltAlbedo', 'salt-albedo.png', 60, true],
  ['saltNormal', 'salt-normal.png', 60, false],
  ['lavaPhoto', 'lava-photo.png', 1, true],
  ['lavaCracks', 'lava-cracks.png', 1, true]
];
let sharedTexPromise = null;
const demCache = new Map();

/** 公共 PBR 贴图全站只解码一次，供所有标本复用 */
function sharedTextures() {
  if (!sharedTexPromise) {
    const loader = new THREE.TextureLoader();
    sharedTexPromise = Promise.all(SHARED_TEX.map(([, file, repeat, srgb]) =>
      loadTex(loader, TEX + file, repeat, srgb)))
      .then((list) => {
        const tex = {};
        SHARED_TEX.forEach(([key], i) => { tex[key] = list[i]; });
        return tex;
      })
      .catch((err) => { sharedTexPromise = null; throw err; });
  }
  return sharedTexPromise;
}

/** DEM 衍生贴图按标本缓存，同一标本的外观/剖面共享 */
function demMaps(spec) {
  const key = `${spec.demShade}|${spec.demData}`;
  if (!demCache.has(key)) {
    const loader = new THREE.TextureLoader();
    demCache.set(key, Promise.all([
      loadTex(loader, TEX + spec.demShade, 1, true),
      loadTex(loader, TEX + spec.demData, 1, true)
    ]).catch((err) => { demCache.delete(key); throw err; }));
  }
  return demCache.get(key);
}

function disposeMaterial(mat, keep) {
  const seen = new Set();
  const drop = (v) => { if (v && v.isTexture && !keep.has(v) && !seen.has(v)) { seen.add(v); v.dispose(); } };
  for (const v of Object.values(mat)) drop(v);
  if (mat.uniforms) for (const u of Object.values(mat.uniforms)) drop(u?.value);
  mat.dispose();
}

function disposeSceneGraph(root, keep) {
  const geo = new Set(), mats = new Set();
  root.traverse((o) => {
    if (o.geometry && !geo.has(o.geometry)) { geo.add(o.geometry); o.geometry.dispose(); }
    if (o.material) {
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of list) if (m && !mats.has(m)) { mats.add(m); disposeMaterial(m, keep); }
    }
    if (o.isLight && o.shadow) {
      o.shadow.map?.dispose();
      o.shadow.mapPass?.dispose();
    }
  });
}

const smooth = (a,b,x) => { const t=Math.max(0,Math.min(1,(x-a)/(b-a))); return t*t*(3-2*t); };

/** 预计算顶点 AO：基于局部凹陷与法线朝向（参考 Dario horse 的 visibility()） */
function computeAO(geo) {
  const pos = geo.attributes.position, nrm = geo.attributes.normal;
  if (!pos || !nrm) return;
  const n = pos.count, ao = new Float32Array(n), cells = new Map(), cell = 0.04;
  for (let i=0;i<n;i++) {
    const key = `${Math.round(pos.getX(i)/cell)},${Math.round(pos.getZ(i)/cell)}`;
    if (pos.getY(i) > (cells.get(key) ?? -10)) cells.set(key, pos.getY(i));
  }
  for (let i=0;i<n;i++) {
    const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i);
    const ix=Math.round(x/cell), iz=Math.round(z/cell);
    let maxN=y;
    for (let dx=-2;dx<=2;dx++) for (let dz=-2;dz<=2;dz++) {
      const v=cells.get(`${ix+dx},${iz+dz}`); if (v!==undefined && v>maxN) maxN=v;
    }
    const cavity=Math.max(0,Math.min(1,(maxN-y)*4.5));
    const up=Math.max(0,nrm.getY(i));
    ao[i]=Math.max(0.38,1.0-cavity*0.52-(1-up)*0.12);
  }
  geo.setAttribute("aAO", new THREE.BufferAttribute(ao,1));
}

function injectAO(mat, brighten = false) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aAO;\nvarying float vAO;\nvarying vec3 vLocalPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvAO = aAO;\nvLocalPos = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vAO;\nvarying vec3 vLocalPos;");
    if (brighten) sh.fragmentShader = sh.fragmentShader
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 2.6 + vec3(0.045,0.032,0.026), 0.78);\nfloat craterWall = 1.0 - smoothstep(0.085,0.155,length(vLocalPos.xz));\ndiffuseColor.rgb *= mix(1.0,0.10,craterWall);");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <dithering_fragment>", "gl_FragColor.rgb *= vAO;\n#include <dithering_fragment>");
  };
  mat.customProgramCacheKey = () => brighten ? "volcano-surface-ao-v2" : "volcano-ao-v2";
}

function buildEnvironment(scene, tex, groundY) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(42,48,32), new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.clone(SKY_SHADER.uniforms),
    vertexShader: SKY_SHADER.vertexShader, fragmentShader: SKY_SHADER.fragmentShader,
    side: THREE.BackSide, depthWrite: false, fog: false
  }));
  scene.add(sky);
  scene.fog = new THREE.FogExp2(0x7a5a4b, 0.095);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(26,96), new THREE.MeshStandardMaterial({
    map: tex.saltAlbedo, normalMap: tex.saltNormal, normalScale: new THREE.Vector2(0.18,0.18),
    roughness: 0.99, color: 0x9a8878
  }));
  ground.rotation.x = -Math.PI/2; ground.position.y = groundY; ground.receiveShadow = true;
  scene.add(ground);
  // 三层阿法尔断崖剪影，随距离变淡融入热霾
  const layers = [
    { r: 8.5,  base: 0.24, amp: [0.20,0.13,0.07], color: 0x6b5147 },
    { r: 11.5, base: 0.52, amp: [0.28,0.16,0.09], color: 0x5c4a48 },
    { r: 15.0, base: 0.88, amp: [0.34,0.20,0.11], color: 0x4d4249 },
  ];
  const ridges = [];
  for (const L of layers) {
    const rv=[], ri=[], segs=120;
    for (let i=0;i<=segs;i++) {
      const a=i*Math.PI*2/segs;
      const h=groundY+L.base+L.amp[0]*Math.sin(a*3+0.5)+L.amp[1]*Math.sin(a*7-1.2)+L.amp[2]*Math.cos(a*13);
      rv.push(L.r*Math.cos(a),groundY,L.r*Math.sin(a), L.r*Math.cos(a),h,L.r*Math.sin(a));
    }
    for (let i=0;i<segs;i++){ const a=i*2; ri.push(a,a+1,a+3, a,a+3,a+2); }
    const rg=new THREE.BufferGeometry();
    rg.setAttribute("position", new THREE.Float32BufferAttribute(rv,3));
    rg.setIndex(ri); rg.computeVertexNormals();
    const mesh = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ color:L.color, roughness:1, side:THREE.DoubleSide }));
    scene.add(mesh); ridges.push(mesh);
  }
  return { ground, sky, ridges };
}

function buildScree(scene, tex) {
  const N=1900, geo=new THREE.DodecahedronGeometry(1,0);
  const mat=new THREE.MeshStandardMaterial({ map:tex.basaltAlbedo, normalMap:tex.basaltNormal,
    normalScale:new THREE.Vector2(0.5,0.5), roughness:0.94, color:0x7b746e });
  const full=new THREE.InstancedMesh(geo,mat,N), cut=new THREE.InstancedMesh(geo,mat,N);
  full.castShadow=cut.castShadow=true; full.receiveShadow=cut.receiveShadow=true;
  const dummy=new THREE.Object3D(), color=new THREE.Color();
  let seed=221080; const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const h=(x,z)=>{
    const u=Math.min(1,Math.hypot(x,z));
    let y=0.335*Math.pow(Math.max(0,1-u),0.72)+0.012*(1-u*u);
    const dSum=Math.hypot((x*Math.cos(0.558)+z*Math.sin(0.558))/0.205,(-x*Math.sin(0.558)+z*Math.cos(0.558))/0.090);
    y=y*(1-(1-smooth(0.78,1.02,dSum))*0.86);
    return 0.005+Math.max(0,y)*(1-smooth(0.90,1.0,u));
  };
  let kf=0, kc=0;
  for (let i=0;i<N*6 && (kf<N||kc<N);i++) {
    const zone=rand(); let bx,by;
    if (zone<0.38) { // 火口缘角砾堆积
      const a=rand()*Math.PI*2, r=0.14+rand()*0.10;
      bx=r*Math.cos(a); by=r*Math.sin(a);
    } else if (zone<0.68) { // 熔岩流两侧天然堤
      const ang0=[-78,-96,-62][Math.floor(rand()*3)]*Math.PI/180;
      const u2=0.16+rand()*0.62, a=ang0+(rand()<0.5?-1:1)*(0.065+rand()*0.055);
      bx=u2*Math.cos(a); by=u2*Math.sin(a);
    } else if (zone<0.88) { // 坡脚倒石堆
      const a=rand()*Math.PI*2, u2=0.72+rand()*0.24;
      bx=u2*Math.cos(a); by=u2*Math.sin(a);
    } else { bx=rand()*2-1; by=rand()*2-1; }
    const u=Math.hypot(bx,by);
    if (u<0.10||u>0.96) continue;
    const th=Math.atan2(by,bx), inCut=th>0.558&&th<1.780;
    const s=(zone<0.38?0.0018:0.0010)+Math.pow(rand(),3.0)*0.0055;
    dummy.position.set(bx,h(bx,by)+s*0.35,-by);
    dummy.rotation.set(rand()*Math.PI,rand()*Math.PI,rand()*Math.PI);
    dummy.scale.set(s*(0.7+rand()*0.9),s*(0.35+rand()*0.55),s*(0.7+rand()*0.9));
    dummy.updateMatrix();
    const t=0.40+rand()*0.36; color.setRGB(t*1.05,t*0.94,t*0.88);
    if (kf<N) { full.setMatrixAt(kf,dummy.matrix); full.setColorAt(kf,color); kf++; }
    if (kc<N && !inCut) { cut.setMatrixAt(kc,dummy.matrix); cut.setColorAt(kc,color); kc++; }
  }
  full.count=kf; cut.count=kc;
  full.instanceMatrix.needsUpdate=cut.instanceMatrix.needsUpdate=true;
  if (full.instanceColor) full.instanceColor.needsUpdate=true;
  if (cut.instanceColor) cut.instanceColor.needsUpdate=true;
  // 硫磺与盐华晶簇：火口缘与北坡喷气孔带
  const SN=340, sg=new THREE.OctahedronGeometry(1,0);
  const sm=new THREE.MeshStandardMaterial({ color:0xd6b234, roughness:0.7, emissive:0x3a2400, emissiveIntensity:0.14 });
  const sulfur=new THREE.InstancedMesh(sg,sm,SN);
  sulfur.castShadow=true;
  let ks=0;
  for (let i=0;i<SN*4 && ks<SN;i++) {
    let bx,by;
    if (rand()<0.55) { const a=rand()*Math.PI*2, r=0.105+rand()*0.045; bx=r*Math.cos(a); by=r*Math.sin(a); }
    else { bx=-0.14+rand()*0.30; by=0.04+rand()*0.06; }
    const s=0.0012+rand()*0.0028;
    dummy.position.set(bx,h(bx,by)+s*0.5,-by);
    dummy.rotation.set(rand()*3,rand()*3,rand()*3);
    dummy.scale.set(s,s*(0.8+rand()*1.4),s);
    dummy.updateMatrix(); sulfur.setMatrixAt(ks++,dummy.matrix);
  }
  sulfur.count=ks; sulfur.instanceMatrix.needsUpdate=true;
  scene.add(full,cut,sulfur);
  return { full, cut, sulfur };
}

function buildSteam(scene) {
  const N=720, pos=new Float32Array(N*3), seed=new Float32Array(N*3);
  const sources=[
    {x:0.015,y:0.29,z:0.012,s:0.06,h:0.85, w:0.34},
    {x:-0.075,y:0.28,z:-0.042,s:0.04,h:0.15, w:0.24},
    ...Array.from({length:6},(_,k)=>({x:-0.14+k*0.055,y:0.265,
      z:-(0.055+(k%2)*0.03+0.02*Math.sin(k*2.1)),s:0.014,h:0.0,w:0.07}))
  ];
  for (let i=0;i<N;i++){
    let r=Math.random(), src=sources[sources.length-1];
    for (const s of sources){ if (r<s.w){ src=s; break; } r-=s.w; }
    pos[i*3]=src.x+(Math.random()-0.5)*src.s;
    pos[i*3+1]=src.y+(Math.random()-0.5)*0.012;
    pos[i*3+2]=src.z+(Math.random()-0.5)*src.s;
    seed[i*3]=Math.random(); seed[i*3+1]=Math.random(); seed[i*3+2]=src.h;
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.BufferAttribute(pos,3));
  geo.setAttribute("aSeed",new THREE.BufferAttribute(seed,3));
  const mat=new THREE.ShaderMaterial({
    uniforms:{ uTime:{value:0}, uPixelRatio:{value:1} },
    vertexShader:STEAM_VS, fragmentShader:STEAM_FS, transparent:true, depthWrite:false
  });
  scene.add(new THREE.Points(geo,mat));
  return mat;
}

const PRESETS_CUT = {
  standard: { p:[1.0,0.55,-2.05], t:[0,-0.04,0] },
  horizon: { p:[1.25,0.30,-2.10], t:[0,0.04,0] },
  crater: { p:[0.45,0.82,-0.62], t:[0,0.22,0] },
  aerial: { p:[0.35,1.70,-0.95], t:[0,0,0] }
};
const PRESETS_FULL = {
  standard: { p:[0.88,0.56,-1.72], t:[0,-0.04,0] },
  horizon: { p:[1.15,0.28,-1.85], t:[0,0.06,0] },
  crater: { p:[0.45,0.82,-0.62], t:[0,0.22,0] },
  aerial: { p:[0.35,1.65,-0.90], t:[0,0,0] }
};

async function buildSpecimenScene(id, mode, tex) {
  const spec = SPECIMENS[id];
  const isCut = mode === 'cut';
  const [demShade, demData] = await demMaps(spec);
  const gltf = await new GLTFLoader().loadAsync(isCut ? spec.cut : spec.full);
  const scene = new THREE.Scene();
  const env = buildEnvironment(scene, tex, isCut ? -0.61 : 0.0);
  const skyUniforms = env.sky.material.uniforms;
  const scree = buildScree(scene, tex);
  (isCut ? scree.cut : scree.full).visible = true;
  (isCut ? scree.full : scree.cut).visible = false;
  const steamMat = buildSteam(scene);

  scene.add(new THREE.HemisphereLight(0x9cb4dc,0x4a3326,0.95));
  const sun = new THREE.DirectionalLight(0xffd0a0,2.8); sun.position.set(-2.6,2.2,-3.1);
  sun.castShadow = true; sun.shadow.mapSize.set(2048,2048);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -1.8;
  sun.shadow.camera.right = sun.shadow.camera.top = 1.8;
  sun.shadow.camera.near = 0.1; sun.shadow.camera.far = 10;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.008; scene.add(sun);
  const rim = new THREE.DirectionalLight(0x7896d8,0.55); rim.position.set(2.4,1.2,2.2); scene.add(rim);
  const cutFill = new THREE.DirectionalLight(0xffe4c8,1.55); cutFill.position.set(0.75,0.55,-2.1); cutFill.visible = isCut; scene.add(cutFill);
  const lavaLight = new THREE.PointLight(0xff5a18,0.42,0.60,2); lavaLight.position.set(0.015,0.34,0.012); scene.add(lavaLight);

  const model = gltf.scene;
  const lavaMat = new THREE.ShaderMaterial({
    uniforms: { uPhoto:{value:tex.lavaPhoto}, uCracks:{value:tex.lavaCracks}, uTime:{value:0}, uIntensity:{value:1.0} },
    vertexShader: LAVA_SHADER.vertexShader, fragmentShader: LAVA_SHADER.fragmentShader, toneMapped: true
  });
  const conduitMat = new THREE.ShaderMaterial({
    uniforms: { uCracks:{value:tex.lavaCracks}, uTime:{value:0} },
    vertexShader: CONDUIT_SHADER.vertexShader, fragmentShader: CONDUIT_SHADER.fragmentShader, toneMapped: true
  });
  const geoTime = { value: 0 };
  const glowMats = [];
  const oldMats = new Set();
  model.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material) {
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of list) if (m) oldMats.add(m);
    }
    o.castShadow = true; o.receiveShadow = true;
    const name = o.name || "";
    if (name === "LavaLakePhoto") { o.scale.set(1.04,1,1.04); o.material = lavaMat; return; }
    if (/LavaFlow/.test(name)) {
      const m = new THREE.MeshStandardMaterial({ map:tex.basaltAlbedo, normalMap:tex.basaltNormal,
        normalScale:new THREE.Vector2(0.9,0.9), roughness:0.72,
        emissiveMap:tex.lavaCracks, emissive:new THREE.Color(0xff6a18), emissiveIntensity:2.2 });
      o.material = m; glowMats.push(m); return;
    }
    if (/Conduit|Dike|Sill/.test(name)) { o.material = conduitMat; return; }
    if (/Magma/.test(name)) {
      const m = new THREE.MeshStandardMaterial({ map:tex.lavaPhoto, emissiveMap:tex.lavaCracks,
        emissive:new THREE.Color(0xff5a12), emissiveIntensity:2.4, roughness:0.45, color:0x441105 });
      o.material = m; glowMats.push(m); return;
    }
    if (/CutFace|Bottom/.test(name)) {
      const m = new THREE.MeshStandardMaterial({ map:tex.strataAlbedo, normalMap:tex.strataNormal,
        normalScale:new THREE.Vector2(0.32,0.32), roughness:0.94, vertexColors:true, side:THREE.DoubleSide,
        emissive:new THREE.Color(0x3a2e26), emissiveIntensity:0.70 });
      m.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", "#include <common>\nattribute float aAO;\nvarying float vAO;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvAO = aAO;");
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", "#include <common>\nvarying float vAO;")
          .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = clamp(vColor*2.1+vec3(0.08),0.0,1.1) * mix(vec3(1.0),diffuseColor.rgb,0.55) * 1.35;")
          .replace("#include <dithering_fragment>", "gl_FragColor.rgb *= mix(0.72,1.0,vAO);\n#include <dithering_fragment>");
      };
      m.customProgramCacheKey = () => "volcano-strata-v3";
      computeAO(o.geometry); o.material = m; return;
    }
    if (name === "MuseumPlinth") {
      o.material = new THREE.MeshStandardMaterial({ color:0x1a1d26, roughness:0.65, metalness:0.15 }); return;
    }
    if (o.geometry.attributes.COLOR_1 && !o.geometry.attributes.geo1)
      o.geometry.setAttribute("geo1", o.geometry.attributes.COLOR_1);
    const m = new THREE.MeshStandardMaterial({ roughness:0.94, metalness:0.02, vertexColors:true });
    computeAO(o.geometry);
    injectGeologicalShader(m, {
      uBaseMap:{value:tex.basaltAlbedo}, uBaseNrm:{value:tex.basaltNormal},
      uStrataMap:{value:tex.strataAlbedo}, uCracksMap:{value:tex.lavaCracks},
      uSaltMap:{value:tex.saltAlbedo}, uDemShade:{value:demShade}, uDemData:{value:demData}, uTime:geoTime
    });
    o.material = m;
  });
  const keep = new Set([...Object.values(tex), demShade, demData]);
  oldMats.forEach((m) => disposeMaterial(m, keep));
  scene.add(model);

  return {
    scene, model, keep,
    presets: isCut ? PRESETS_CUT : PRESETS_FULL,
    tick(t, pixelRatio) {
      geoTime.value = t; skyUniforms.uTime.value = t;
      lavaMat.uniforms.uTime.value = t; conduitMat.uniforms.uTime.value = t;
      steamMat.uniforms.uTime.value = t;
      steamMat.uniforms.uPixelRatio.value = pixelRatio;
      lavaLight.intensity = 0.26 + 0.07 * Math.sin(t * 1.7);
      for (const m of glowMats) m.emissiveIntensity = 1.45 + 0.25 * Math.sin(t * 1.3);
    }
  };
}

/** 单个 WebGL 上下文 + 共享后处理；切换标本只替换场景并释放旧场景 GPU 资源 */
export function createSpecimenRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.18;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const camera = new THREE.PerspectiveCamera(36, 1, 0.01, 120);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.06;
  controls.minDistance = 1.0; controls.maxDistance = 5.0; controls.maxPolarAngle = Math.PI * 0.49;
  controls.target.set(0, -0.04, 0); controls.autoRotate = false; controls.autoRotateSpeed = 0.45;

  let built = null, keep = new Set(), raf = 0, loadSeq = 0, disposed = false;
  const renderPass = new RenderPass(new THREE.Scene(), camera);
  const composer = new EffectComposer(renderer);
  composer.addPass(renderPass);
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.24, 0.52, 0.96));
  composer.addPass(new OutputPass());
  const film = new ShaderPass(FILM_SHADER);
  composer.addPass(film);

  const clock = new THREE.Clock();
  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    renderer.setSize(rect.width, rect.height, false);
    composer.setSize(rect.width, rect.height);
    film.uniforms.uResolution.value.set(rect.width, rect.height);
    camera.aspect = rect.width / rect.height; camera.updateProjectionMatrix();
  }
  function render() {
    raf = requestAnimationFrame(render);
    if (!built) return;
    const t = clock.getElapsedTime();
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    built.tick(t, pr);
    film.uniforms.uTime.value = t;
    controls.update();
    composer.render();
  }
  function stop() { cancelAnimationFrame(raf); raf = 0; }
  function start() { if (!disposed && !raf) render(); }
  function clear() {
    if (built) { disposeSceneGraph(built.scene, keep); built = null; }
    renderPass.scene = new THREE.Scene();
  }
  window.addEventListener("resize", resize);
  resize();

  return {
    renderer, camera, controls, mode: 'full', id: null,
    get scene() { return built?.scene || null; },
    get model() { return built?.model || null; },
    get presets() { return built?.presets || PRESETS_FULL; },
    async load(volcanoId, mode = 'full') {
      if (disposed || !isSpecimenId(volcanoId)) return null;
      const seq = ++loadSeq;
      const tex = await sharedTextures();
      const [ds, dd] = await demMaps(SPECIMENS[volcanoId]);
      const sharedKeep = new Set([...Object.values(tex), ds, dd]);
      const next = await buildSpecimenScene(String(volcanoId), mode, tex);
      if (disposed || seq !== loadSeq) {
        disposeSceneGraph(next.scene, sharedKeep);
        return null;
      }
      clear();
      built = next; keep = next.keep;
      this.mode = mode; this.id = String(volcanoId);
      renderPass.scene = built.scene;
      const q = built.presets.standard;
      camera.position.set(...q.p); controls.target.set(...q.t); controls.update();
      resize(); start();
      return built;
    },
    setPreset(name) {
      const q = built?.presets?.[name];
      if (q) { camera.position.set(...q.p); controls.target.set(...q.t); controls.update(); }
    },
    setView(p) { camera.position.set(...p); controls.update(); },
    stop, start, clear,
    dispose() {
      disposed = true; stop(); clear();
      window.removeEventListener("resize", resize);
      controls.dispose();
      composer.dispose();
      renderer.dispose();
    }
  };
}