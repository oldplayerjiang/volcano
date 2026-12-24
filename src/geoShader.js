/**
 * 地质单元三平面着色器 · 注入 MeshStandardMaterial
 * 消费 Blender 导出的 COLOR_0(区域色) 与 COLOR_1(地质权重)，
 * 用三平面映射消除火口陡壁 UV 拉伸，并按材质类型混合 PBR 微表面。
 */
import * as THREE from 'three';

const VERT_HEAD = [
  "attribute float aAO;",
  "attribute vec4 geo1;",
  "varying float vAO;",
  "varying vec4 vGeo;",
  "varying vec3 vWPos;",
  "varying vec3 vWNrm;"
].join("\n");

const VERT_BODY = [
  "vAO = aAO; vGeo = geo1;",
  "vWPos = (modelMatrix * vec4(position,1.0)).xyz;",
  "vWNrm = normalize(mat3(modelMatrix) * normal);"
].join("\n");

const FRAG_HEAD = [
  "uniform sampler2D uBaseMap; uniform sampler2D uBaseNrm;",
  "uniform sampler2D uStrataMap; uniform sampler2D uCracksMap; uniform sampler2D uSaltMap;",
  "uniform sampler2D uDemShade; uniform sampler2D uDemData;",
  "uniform float uTime;",
  "varying float vAO; varying vec4 vGeo; varying vec3 vWPos; varying vec3 vWNrm;",
  "vec3 triW(vec3 n){ vec3 w=pow(abs(normalize(n)),vec3(5.0)); return w/max(0.0001,w.x+w.y+w.z); }",
  "vec3 triC(sampler2D t,vec3 p,float s,vec3 w){",
  "  return texture2D(t,p.zy*s).rgb*w.x + texture2D(t,p.xz*s).rgb*w.y + texture2D(t,p.xy*s).rgb*w.z;",
  "}"
].join("\n");

const FRAG_COLOR = [
  "vec3 tw = triW(vWNrm);",
  "float sBase = 5.8;",
  "vec3 basalt = triC(uBaseMap, vWPos, sBase, tw);",
  "vec3 scoriaTex = triC(uStrataMap, vWPos, 3.2, tw);",
  "vec3 cracks = triC(uCracksMap, vWPos, 1.9, tw);",
  "vec3 salt = triC(uSaltMap, vWPos, 2.4, tw);",
  "float lava = clamp(vGeo.r,0.0,1.0);",
  "float scoria = clamp(vGeo.g,0.0,1.0);",
  "float sulfur = clamp(vGeo.b,0.0,1.0);",
  "float rope = clamp(vGeo.a,0.0,1.0);",
  "vec2 duv = vec2(vWPos.x*0.5+0.5, 0.5-vWPos.z*0.5);",
  "float hill = texture2D(uDemShade,duv).r;",
  "vec3 demData = texture2D(uDemData,duv).rgb;",
  "scoria = max(scoria, smoothstep(0.22,0.72,demData.r)*0.32);",
  "vec3 base = basalt * (5.6 + vColor.r * 6.0) + vec3(0.045,0.036,0.030);",
  "base = mix(base, scoriaTex * vec3(3.6,2.2,1.5) + vec3(0.06,0.03,0.02), scoria * 0.65);",
  "vec3 crust = basalt * 2.6 + vec3(0.028,0.022,0.018) * (0.6 + 0.4*rope);",
  "base = mix(base, crust, lava * 0.82);",
  "base = mix(base, vec3(0.72,0.55,0.14) * (0.72 + 0.28*basalt.r), sulfur * 0.72);",
  "float foot = 1.0 - smoothstep(0.005,0.085,vWPos.y);",
  "base = mix(base, salt * 2.6 + vec3(0.04,0.03,0.02), foot * 0.42);",
  "base *= mix(0.88,1.16,hill) * mix(0.94,1.06,demData.g);",
  "float craterWall = 1.0 - smoothstep(0.085,0.155,length(vWPos.xz));",
  "base *= mix(1.0,0.24,craterWall);",
  "diffuseColor.rgb = base;"
].join("\n");

const FRAG_EMISSIVE = [
  "float flicker = 0.88 + 0.12*sin(uTime*1.6 + vWPos.x*23.0 + vWPos.z*17.0);",
  "float heat = smoothstep(0.32,0.84,cracks.r) * lava * 0.48 * flicker;",
  "totalEmissiveRadiance += vec3(1.0,0.26,0.035) * heat * 0.95;"
].join("\n");

const FRAG_BUMP = [
  "vec3 bw = triW(normal);",
  "float h = dot(triC(uBaseNrm, -vViewPosition, sBase*1.45, bw), vec3(0.333));",
  "float h2 = dot(triC(uBaseNrm, -vViewPosition, sBase*3.1, bw), vec3(0.333));",
  "h = h*0.72 + h2*0.28 + rope*0.012;",
  "vec3 dPdx = dFdx(-vViewPosition), dPdy = dFdy(-vViewPosition);",
  "float dHdx = dFdx(h), dHdy = dFdy(h);",
  "vec3 R1 = cross(dPdy, normal), R2 = cross(normal, dPdx);",
  "float det = dot(dPdx, R1);",
  "normal = normalize(abs(det)*normal - 0.022*sign(det)*(dHdx*R1 + dHdy*R2));"
].join("\n");

export function injectGeologicalShader(mat, uniforms) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\n" + VERT_HEAD)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + VERT_BODY);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\n" + FRAG_HEAD)
      .replace("#include <map_fragment>", FRAG_COLOR)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n" + FRAG_EMISSIVE)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + FRAG_BUMP)
      .replace("#include <dithering_fragment>", "gl_FragColor.rgb *= mix(0.76,1.0,vAO);\n#include <dithering_fragment>");
  };
  mat.customProgramCacheKey = () => "geo-triplanar-v1";
}