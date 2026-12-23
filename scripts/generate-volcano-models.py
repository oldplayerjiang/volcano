"""
 * 火山体模型生成器 · Blender 4.5 后台脚本
 * 用法：blender -b -P scripts/generate-volcano-models.py -- [--only ID1,ID2] [--limit N]
 *
 * 依据 GVP 火山类型、海拔、岩石与主题标签，程序化生成差异化地貌网格，
 * 导出为 GLB（含顶点色材质 + 熔岩湖发光面 + 地质标本基座）。
 * 纯离线、确定性噪声、可复现，不依赖外部 DEM 服务。
 */
"""
import bpy
import bmesh
import json
import math
import os
import random
import sys
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_DIR = os.path.join(ROOT, "public", "models", "volcanoes")
RINGS = 52
SECTORS = 80
BASE_RADIUS = 1.0


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    opts = {"only": None, "limit": None}
    for i, a in enumerate(argv):
        if a == "--only" and i + 1 < len(argv):
            opts["only"] = set(argv[i + 1].split(","))
        elif a == "--limit" and i + 1 < len(argv):
            opts["limit"] = int(argv[i + 1])
    return opts


def hash01(text, salt=0):
    h = 2166136261
    for ch in str(text):
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    h ^= salt * 2654435761
    h &= 0xFFFFFFFF
    return h / 0xFFFFFFFF


def make_noise(seed):
    """确定性 2D value noise + fBm，避免随机数影响形态可复现性"""
    grid = {}
    def val(ix, iy):
        key = (ix, iy)
        if key not in grid:
            grid[key] = hash01(f"{seed}:{ix}:{iy}")
        return grid[key]
    def smooth(t):
        return t * t * (3.0 - 2.0 * t)
    def noise(x, y):
        ix, iy = math.floor(x), math.floor(y)
        fx, fy = smooth(x - ix), smooth(y - iy)
        a = val(ix, iy) * (1 - fx) + val(ix + 1, iy) * fx
        b = val(ix, iy + 1) * (1 - fx) + val(ix + 1, iy + 1) * fx
        return a * (1 - fy) + b * fy
    def fbm(x, y, octaves=4):
        total, amp, freq, norm = 0.0, 0.5, 1.0, 0.0
        for _ in range(octaves):
            total += amp * noise(x * freq, y * freq)
            norm += amp
            amp *= 0.5
            freq *= 2.07
        return total / norm
    return fbm


def classify_morphology(v, tags):
    t = (v.get("t") or "").lower()
    if "caldera" in t:
        return "caldera"
    if "shield" in t:
        return "shield"
    if "stratovolcano" in t or "composite" in t:
        return "strato"
    if "cinder" in t or "scoria" in t or "cone" in t:
        return "cone"
    if "volcanic field" in t:
        return "field"
    if "maar" in t or "crater" in t:
        return "maar"
    if "dome" in t:
        return "dome"
    if "lava lake" in tags:
        return "shield"
    return "strato"


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for m in list(bpy.data.materials):
        bpy.data.materials.remove(m)


def build_volcano(v, details):
    vid = str(v["id"])
    tags = details.get(vid, {}).get("tg") or []
    morph = classify_morphology(v, tags)
    fbm = make_noise(vid)
    rng = random.Random(hash01(vid, 7))

    # 海拔归一化到展示尺度：真实海拔仍记录在 manifest 与 UI 中
    elev = v.get("el") if isinstance(v.get("el"), (int, float)) else 1500
    peak = 0.58 + min(0.30, max(0.0, elev) / 6200.0 * 0.30)
    if morph == "shield":
        peak *= 0.58
    elif morph == "caldera":
        peak *= 0.72
    elif morph == "cone":
        peak *= 0.68

    # 形态参数
    p = {"strato": 1.55, "shield": 0.72, "caldera": 0.42, "cone": 1.95, "field": 1.3, "maar": 0.9, "dome": 1.8}[morph]
    crater_r = {"strato": 0.085, "shield": 0.11, "caldera": 0.30, "cone": 0.13, "field": 0.06, "maar": 0.24, "dome": 0.07}[morph]
    crater_d = {"strato": 0.17, "shield": 0.06, "caldera": 0.28, "cone": 0.17, "field": 0.05, "maar": 0.16, "dome": 0.05}[morph]
    gully_n = rng.randint(11, 22)
    gully_d = {"strato": 0.055, "shield": 0.018, "caldera": 0.032, "cone": 0.042, "field": 0.02, "maar": 0.012, "dome": 0.025}[morph]
    phase = rng.random() * math.tau
    ridge_phase = rng.random() * math.tau
    lava_lake = "熔岩湖" in tags
    glacier = "冰川" in tags

    def height(u, theta):
        # 基础锥体 / 盾状穹顶
        h = peak * pow(max(0.0, 1.0 - u), p)
        # 火口或破火山口塌陷
        if morph == "caldera":
            # 陡峭环形壁 + 平底 + 中央复活穹丘
            rim = math.exp(-pow((u - crater_r) / 0.075, 2)) * peak * 0.34
            floor = 1.0 / (1.0 + math.exp((u - crater_r) / 0.025))
            h = h * (1.0 - floor * 0.72) + rim
            h += peak * 0.22 * math.exp(-pow(u / 0.075, 2))
        else:
            c = crater_d * math.exp(-pow(u / crater_r, 2.2))
            h -= c
            # 火口缘微隆起
            h += crater_d * 0.28 * math.exp(-pow((u - crater_r * 1.15) / (crater_r * 0.45), 2))
        # 放射状冲沟与山脊（成层火山最显著）
        ang = theta + 0.30 * math.sin(3.0 * theta + phase) + 0.16 * math.sin(u * 5.5 + ridge_phase)
        gully = pow(abs(math.sin(gully_n * ang * 0.5 + phase)), 2.2)
        h -= gully_d * gully * pow(u, 0.9) * pow(max(0.0, 1.0 - u), 0.35)
        ridge = pow(abs(math.cos(gully_n * ang * 0.5 + ridge_phase)), 4.0)
        h += gully_d * 0.55 * ridge * pow(u, 0.8) * (1.0 - u)
        # 熔岩流舌：局部方向的平缓舌状隆起
        for k in range(2):
            a0 = phase + k * 2.6
            d = math.atan2(math.sin(theta - a0), math.cos(theta - a0))
            tongue = math.exp(-pow(d / 0.24, 2)) * math.exp(-pow((u - 0.55) / 0.32, 2))
            h += 0.014 * tongue
        # 多尺度地形噪声，边缘收敛到 0
        nx, ny = math.cos(theta) * u * 3.4, math.sin(theta) * u * 3.4
        n = (fbm(nx + 10, ny + 10) - 0.5) * 0.075
        h += n * pow(u, 0.65) * pow(max(0.0, 1.0 - u), 0.5)
        # 边缘平滑落地
        edge = max(0.0, 1.0 - pow(max(0.0, (u - 0.86) / 0.14), 2))
        return 0.004 + max(0.0, h) * edge

    # ---- 构建极坐标网格 ----
    verts = [(0.0, 0.0, height(0.0, 0.0))]
    for ri in range(1, RINGS + 1):
        u = ri / RINGS
        r = u * BASE_RADIUS
        for si in range(SECTORS):
            theta = si * math.tau / SECTORS
            verts.append((r * math.cos(theta), r * math.sin(theta), height(u, theta)))

    faces = []
    for si in range(SECTORS):
        faces.append((0, 1 + si, 1 + (si + 1) % SECTORS))
    for ri in range(1, RINGS):
        a = 1 + (ri - 1) * SECTORS
        b = 1 + ri * SECTORS
        for si in range(SECTORS):
            sn = (si + 1) % SECTORS
            faces.append((a + si, b + si, b + sn, a + sn))

    mesh = bpy.data.meshes.new("VolcanoTerrain")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("VolcanoTerrain", mesh)
    bpy.context.collection.objects.link(obj)
    for poly in mesh.polygons:
        poly.use_smooth = True

    # ---- 顶点色：按高程与坡度分层 ----
    color_layer = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    rock = (v.get("rock") or "").lower()
    felsic = "rhyolite" in rock or "dacite" in rock or "trachyte" in rock
    mafic = "basalt" in rock or "foidite" in rock
    low = (0.014, 0.018, 0.022) if mafic else (0.024, 0.024, 0.016)
    mid = (0.095, 0.062, 0.042) if felsic else (0.068, 0.052, 0.042)
    high = (0.24, 0.22, 0.20) if felsic else (0.16, 0.15, 0.14)
    snow = (0.86, 0.90, 0.95)
    lava = (1.0, 0.34, 0.08)
    zmax = max(z for _, _, z in verts)
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            x, y, z = verts[vi]
            u = math.hypot(x, y) / BASE_RADIUS
            t = pow(min(1.0, z / max(0.001, zmax)), 0.62)
            jitter = (fbm(x * 9 + 3, y * 9 + 3) - 0.5) * 0.12
            t = max(0.0, min(1.0, t + jitter))
            if t < 0.48:
                k = t / 0.48
                c = tuple(low[i] + (mid[i] - low[i]) * k for i in range(3))
            else:
                k = (t - 0.48) / 0.52
                c = tuple(mid[i] + (high[i] - mid[i]) * k for i in range(3))
            if glacier and t > 0.68 + jitter:
                k = min(1.0, (t - 0.68) / 0.18)
                c = tuple(c[i] + (snow[i] - c[i]) * k for i in range(3))
            if (lava_lake or morph == "caldera") and u < crater_r * 0.72 and z < zmax * 0.86:
                k = 0.72 if lava_lake else 0.28
                c = tuple(c[i] + (lava[i] - c[i]) * k for i in range(3))
            color_layer.data[li].color = (c[0], c[1], c[2], 1.0)

    mat = bpy.data.materials.new("VolcanoRock")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    attr = mat.node_tree.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Col"
    mat.node_tree.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.92
    bsdf.inputs["Metallic"].default_value = 0.02
    obj.data.materials.append(mat)

    # ---- 熔岩湖发光面 ----
    has_lava = lava_lake or morph == "caldera"
    if has_lava:
        bpy.ops.mesh.primitive_circle_add(vertices=48, radius=crater_r * BASE_RADIUS * 0.66, fill_type="NGON", location=(0, 0, height(0.0, 0.0) + 0.002))
        lava_obj = bpy.context.object
        lava_obj.name = "LavaSurface"
        lmat = bpy.data.materials.new("MoltenLava")
        lmat.use_nodes = True
        lbsdf = lmat.node_tree.nodes.get("Principled BSDF")
        lbsdf.inputs["Base Color"].default_value = (1.0, 0.24, 0.04, 1.0)
        lbsdf.inputs["Emission Color"].default_value = (1.0, 0.28, 0.05, 1.0)
        lbsdf.inputs["Emission Strength"].default_value = 3.2 if lava_lake else 0.9
        lbsdf.inputs["Roughness"].default_value = 0.45
        lava_obj.data.materials.append(lmat)

    # ---- 地质标本基座（让模型在查看器中像一块真实地形切片） ----
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=BASE_RADIUS * 1.015, depth=0.09, location=(0, 0, -0.056))
    base_obj = bpy.context.object
    base_obj.name = "SpecimenBase"
    bmat = bpy.data.materials.new("BasaltBase")
    bmat.use_nodes = True
    bbsdf = bmat.node_tree.nodes.get("Principled BSDF")
    bbsdf.inputs["Base Color"].default_value = (0.055, 0.065, 0.085, 1.0)
    bbsdf.inputs["Roughness"].default_value = 0.85
    base_obj.data.materials.append(bmat)

    return {
        "morphology": morph,
        "peak": round(zmax, 4),
        "lavaLake": lava_lake,
        "glacier": glacier,
        "triangles": len(mesh.polygons),
    }


def main():
    opts = parse_args()
    os.makedirs(OUT_DIR, exist_ok=True)
    with open(os.path.join(ROOT, "public", "data", "volcanoes.json"), encoding="utf-8") as f:
        volcanoes = json.load(f)
    with open(os.path.join(ROOT, "public", "data", "details.json"), encoding="utf-8") as f:
        details = json.load(f)
    targets = [v for v in volcanoes if v.get("ft")]
    if opts["only"]:
        targets = [v for v in targets if str(v["id"]) in opts["only"]]
    if opts["limit"]:
        targets = targets[:opts["limit"]]

    manifest = []
    for idx, v in enumerate(targets, 1):
        clear_scene()
        info = build_volcano(v, details)
        vid = str(v["id"])
        filename = f"{vid}.glb"
        out_path = os.path.join(OUT_DIR, filename)
        bpy.ops.object.select_all(action="SELECT")
        bpy.ops.export_scene.gltf(
            filepath=out_path,
            export_format="GLB",
            use_selection=True,
            export_apply=True,
            export_yup=True,
        )
        size = os.path.getsize(out_path)
        manifest.append({
            "id": vid,
            "zh": v.get("zh") or v.get("n"),
            "en": v.get("n"),
            "el": v.get("el"),
            "type": v.get("t"),
            "rock": v.get("rock"),
            "region": v.get("r"),
            "file": filename,
            "size": size,
            **info,
        })
        print(f"[{idx}/{len(targets)}] {vid} {v.get('zh') or v.get('n')} -> {size // 1024} KB ({info['morphology']})", flush=True)

    # 增量更新 manifest：批量时写全量，--only 时合并保留已有条目
    mpath = os.path.join(OUT_DIR, "manifest.json")
    existing = {}
    if opts["only"] and os.path.exists(mpath):
        with open(mpath, encoding="utf-8") as f:
            for item in json.load(f).get("models", []):
                existing[item["id"]] = item
    for item in manifest:
        existing[item["id"]] = item
    merged = sorted(existing.values(), key=lambda x: str(x["id"]))
    with open(mpath, "w", encoding="utf-8") as f:
        json.dump({"generatedBy": "Blender 4.5", "count": len(merged), "models": merged}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"DONE: {len(merged)} models, total {sum(x['size'] for x in merged) // 1024} KB", flush=True)


if __name__ == "__main__":
    main()