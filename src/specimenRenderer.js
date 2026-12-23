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

const BASE = import.meta.env.BASE_URL;
const TEX = `${BASE}models/specimens/textures/`;
const GLB_FULL = `${BASE}models/specimens/erta-ale-full.glb`;
const GLB_CUT = `${BASE}models/specimens/erta-ale.glb`;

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
  uniforms: { uSunDir: { value: new THREE.Vector3(-0.6,0.24,-0.76).normalize() } },
  vertexShader: "varying vec3 vDir; void main(){ vDir=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
  fragmentShader: [
    "uniform vec3 uSunDir; varying vec3 vDir;",
    "void main(){",
    "  vec3 d=normalize(vDir); float h=clamp(d.y,-0.2,1.0);",
    "  vec3 horizon=vec3(0.62,0.42,0.32),mid=vec3(0.28,0.31,0.44),zenith=vec3(0.08,0.11,0.22);",
    "  vec3 col=mix(horizon,mid,smoothstep(-0.02,0.22,h));",
    "  col=mix(col,zenith,smoothstep(0.18,0.75,h));",
    "  float sun=max(dot(d,normalize(uSunDir)),0.0);",
    "  col+=vec3(1.0,0.62,0.32)*pow(sun,28.0)*0.55;",
    "  col+=vec3(1.0,0.82,0.60)*pow(sun,650.0)*1.6;",
    "  float band=sin(d.x*7.0+d.z*3.0)*sin(d.z*5.0-d.x*2.0);",
    "  col+=vec3(0.18,0.13,0.14)*smoothstep(0.25,0.85,band)*smoothstep(0.0,0.12,h)*(1.0-smoothstep(0.28,0.55,h));",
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
    "  gl_FragColor=vec4(col+molten*mask*1.45*pulse*uIntensity,1.0);",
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
  "  vAlpha=sin(life*3.14159)*0.075*(1.0-life*0.35); vHeat=1.0-life;",
  "  vec4 mv=modelViewMatrix*vec4(p,1.0);",
  "  gl_PointSize=(26.0+life*95.0)*uPixelRatio/max(0.5,-mv.z);",
  "  gl_Position=projectionMatrix*mv;",
  "}"
].join("\n");
const STEAM_FS = [
  "varying float vAlpha; varying float vHeat;",
  "void main(){",
  "  float d=length(gl_PointCoord-0.5);",
  "  float a=smoothstep(0.5,0.05,d)*vAlpha;",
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
  scene.fog = new THREE.FogExp2(0x6b574f, 0.11);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(24,96), new THREE.MeshStandardMaterial({
    map: tex.saltAlbedo, normalMap: tex.saltNormal, normalScale: new THREE.Vector2(0.45,0.45),
    roughness: 0.98, color: 0x9a8068
  }));
  ground.rotation.x = -Math.PI/2; ground.position.y = groundY; ground.receiveShadow = true;
  scene.add(ground);
  const rv=[], ri=[], segs=96;
  for (let i=0;i<=segs;i++) {
    const a=i*Math.PI*2/segs, r=12.0;
    const h=groundY+0.45+0.28*Math.sin(a*3+0.5)+0.18*Math.sin(a*7-1.2)+0.10*Math.cos(a*13);
    rv.push(r*Math.cos(a),groundY,r*Math.sin(a), r*Math.cos(a),h,r*Math.sin(a));
  }
  for (let i=0;i<segs;i++){ const a=i*2; ri.push(a,a+1,a+3, a,a+3,a+2); }
  const rg=new THREE.BufferGeometry();
  rg.setAttribute("position", new THREE.Float32BufferAttribute(rv,3));
  rg.setIndex(ri); rg.computeVertexNormals();
  const ridge=new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ color:0x5b4944, roughness:1, side:THREE.DoubleSide }));
  scene.add(ridge);
  return { ground, ridge };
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
  for (let i=0;i<N*5 && (kf<N||kc<N);i++) {
    const bx=rand()*2-1, by=rand()*2-1, u=Math.hypot(bx,by);
    if (u<0.10||u>0.96) continue;
    const th=Math.atan2(by,bx), inCut=th>0.558&&th<1.780;
    const s=0.0012+Math.pow(rand(),3.0)*0.0052;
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
  scene.add(full,cut);
  return { full, cut };
}

function buildSteam(scene) {
  const N=340, pos=new Float32Array(N*3), seed=new Float32Array(N*3);
  for (let i=0;i<N;i++){
    const fromLake=i<N*0.65;
    pos[i*3]=(fromLake?0.015:-0.075)+(Math.random()-0.5)*0.07;
    pos[i*3+1]=0.29+Math.random()*0.02;
    pos[i*3+2]=(fromLake?0.012:-0.042)+(Math.random()-0.5)*0.05;
    seed[i*3]=Math.random(); seed[i*3+1]=Math.random(); seed[i*3+2]=Math.random();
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

export async function createSpecimenRenderer(canvas, mode = 'full') {
  const isCut = mode === 'cut';
  const GLB = isCut ? GLB_CUT : GLB_FULL;
  const loader=new THREE.TextureLoader();
  const [basaltAlbedo,basaltNormal,basaltRough,strataAlbedo,strataNormal,saltAlbedo,saltNormal,lavaPhoto,lavaCracks] = await Promise.all([
    loadTex(loader,TEX+"basalt-albedo.png",14,true), loadTex(loader,TEX+"basalt-normal.png",28),
    loadTex(loader,TEX+"basalt-rough.png",14), loadTex(loader,TEX+"strata-albedo.png",1,true),
    loadTex(loader,TEX+"strata-normal.png",1), loadTex(loader,TEX+"salt-albedo.png",18,true),
    loadTex(loader,TEX+"salt-normal.png",18), loadTex(loader,TEX+"lava-photo.png",1,true),
    loadTex(loader,TEX+"lava-cracks.png",1,true)
  ]);
  const tex={basaltAlbedo,basaltNormal,basaltRough,strataAlbedo,strataNormal,saltAlbedo,saltNormal,lavaPhoto,lavaCracks};

  const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:"high-performance"});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
  renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.08;
  renderer.outputColorSpace=THREE.SRGBColorSpace;

  const scene=new THREE.Scene();
  const camera=new THREE.PerspectiveCamera(36,1,0.01,120);
  const controls=new OrbitControls(camera,canvas);
  controls.enableDamping=true; controls.dampingFactor=0.06;
  controls.minDistance=1.0; controls.maxDistance=5.0; controls.maxPolarAngle=Math.PI*0.49;
  controls.target.set(0,-0.04,0); controls.autoRotate=false; controls.autoRotateSpeed=0.45;

  const env=buildEnvironment(scene,tex,isCut?-0.61:0.0);
  const scree=buildScree(scene,tex);
  (isCut?scree.cut:scree.full).visible=true;
  (isCut?scree.full:scree.cut).visible=false;
  const steamMat=buildSteam(scene);

  scene.add(new THREE.HemisphereLight(0x9cb4dc,0x4a3326,0.95));
  const sun=new THREE.DirectionalLight(0xffd0a0,2.8); sun.position.set(-2.6,2.2,-3.1);
  sun.castShadow=true; sun.shadow.mapSize.set(2048,2048);
  sun.shadow.camera.left=sun.shadow.camera.bottom=-1.8;
  sun.shadow.camera.right=sun.shadow.camera.top=1.8;
  sun.shadow.camera.near=0.1; sun.shadow.camera.far=10;
  sun.shadow.bias=-0.0006; sun.shadow.normalBias=0.008; scene.add(sun);
  const rim=new THREE.DirectionalLight(0x7896d8,0.55); rim.position.set(2.4,1.2,2.2); scene.add(rim);
  // 专门照亮 70° 剖口的柔光，保证 10 层地层清晰可读
  const cutFill=new THREE.DirectionalLight(0xffe4c8,1.55); cutFill.position.set(0.75,0.55,-2.1); cutFill.visible=isCut; scene.add(cutFill);
  const lavaLight=new THREE.PointLight(0xff5a18,0.42,0.60,2); lavaLight.position.set(0.015,0.34,0.012); scene.add(lavaLight);

  const composer=new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene,camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(1280,720),0.18,0.45,1.02));
  composer.addPass(new OutputPass());
  const film=new ShaderPass(FILM_SHADER); composer.addPass(film);

  const gltf=await new GLTFLoader().loadAsync(GLB);
  const model=gltf.scene;
  const lavaMat=new THREE.ShaderMaterial({
    uniforms:{ uPhoto:{value:lavaPhoto}, uCracks:{value:lavaCracks}, uTime:{value:0}, uIntensity:{value:1.0} },
    vertexShader:LAVA_SHADER.vertexShader, fragmentShader:LAVA_SHADER.fragmentShader, toneMapped:true
  });
  const conduitMat=new THREE.ShaderMaterial({
    uniforms:{ uCracks:{value:lavaCracks}, uTime:{value:0} },
    vertexShader:CONDUIT_SHADER.vertexShader, fragmentShader:CONDUIT_SHADER.fragmentShader, toneMapped:true
  });
  const glowMats=[];
  model.traverse((o)=>{
    if (!o.isMesh) return;
    o.castShadow=true; o.receiveShadow=true;
    const name=o.name||"";
    if (name==="LavaLakePhoto") { o.scale.set(1.22,1,1.22); o.material=lavaMat; return; }
    if (/LavaFlow/.test(name)) {
      const m=new THREE.MeshStandardMaterial({ map:basaltAlbedo, normalMap:basaltNormal,
        normalScale:new THREE.Vector2(0.9,0.9), roughness:0.72,
        emissiveMap:lavaCracks, emissive:new THREE.Color(0xff6a18), emissiveIntensity:2.2 });
      o.material=m; glowMats.push(m); return;
    }
    if (/Conduit|Dike|Sill/.test(name)) { o.material=conduitMat; return; }
    if (/Magma/.test(name)) {
      const m=new THREE.MeshStandardMaterial({ map:lavaPhoto, emissiveMap:lavaCracks,
        emissive:new THREE.Color(0xff5a12), emissiveIntensity:2.4, roughness:0.45, color:0x441105 });
      o.material=m; glowMats.push(m); return;
    }
    if (/CutFace|Bottom/.test(name)) {
      const m=new THREE.MeshStandardMaterial({ map:strataAlbedo, normalMap:strataNormal,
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
      computeAO(o.geometry); o.material=m; return;
    }
    if (name==="MuseumPlinth") {
      o.material=new THREE.MeshStandardMaterial({ color:0x1a1d26, roughness:0.65, metalness:0.15 }); return;
    }
    const m=new THREE.MeshStandardMaterial({ map:basaltAlbedo, normalMap:basaltNormal,
      normalScale:new THREE.Vector2(0.85,0.85), roughnessMap:basaltRough, roughness:0.95,
      metalness:0.02, vertexColors:true });
    computeAO(o.geometry); injectAO(m,true); o.material=m;
  });
  scene.add(model);

  const clock=new THREE.Clock(); let raf=0;
  function resize(){
    const rect=canvas.parentElement.getBoundingClientRect();
    if (rect.width<2||rect.height<2) return;
    renderer.setSize(rect.width,rect.height,false);
    composer.setSize(rect.width,rect.height);
    film.uniforms.uResolution.value.set(rect.width,rect.height);
    camera.aspect=rect.width/rect.height; camera.updateProjectionMatrix();
  }
  function render(){
    raf=requestAnimationFrame(render);
    const t=clock.getElapsedTime();
    lavaMat.uniforms.uTime.value=t; conduitMat.uniforms.uTime.value=t; steamMat.uniforms.uTime.value=t;
    steamMat.uniforms.uPixelRatio.value=Math.min(window.devicePixelRatio||1,2);
    film.uniforms.uTime.value=t;
    lavaLight.intensity=0.40+0.10*Math.sin(t*1.7);
    for (const m of glowMats) m.emissiveIntensity=1.45+0.25*Math.sin(t*1.3);
    controls.update(); composer.render();
  }
  resize(); window.addEventListener("resize",resize); render();
  if (!isCut) camera.position.set(0.88,0.56,-1.72);
  else camera.position.set(1.0,0.55,-2.05);
  controls.update();
  return { scene, camera, controls, renderer, model, mode,
    stop:()=>{ cancelAnimationFrame(raf); raf=0; },
    start:()=>{ if (!raf) render(); },
    setView:(p)=>{ camera.position.set(...p); controls.update(); } };
}