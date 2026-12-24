"""
 * 尔塔阿雷火山 · 博物馆级地质剖面标本
 * Blender 4.5 后台脚本：blender -b -P scripts/build-erta-ale-specimen.py
 *
 * 严格依据 GVP 数据：50 km 盾状火山体、0.7x1.6 km 椭圆山顶破火山口、
 * 坑中坑与长期熔岩湖、东南 1.8x3.1 km 弧形断层凹陷、南缘熔岩流溢出、
 * 北坡裂隙喷发、Rift zone / Intermediate crust (15-25 km)。
 * 外观 + 内部半剖（地壳分层、岩浆房、火山通道、岩脉、断层），
 * 融合真实熔岩湖实拍照片与阿法尔卫星影像贴图。
"""
import bpy
import json
import math
import os
import random
import sys
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TEX_DIR = os.path.join(ROOT, "public", "models", "specimens", "textures")
OUT = os.path.join(ROOT, "public", "models", "specimens", "erta-ale.glb")

RINGS = 240
SECTORS = 400
CUT_START = math.radians(32.0)
CUT_END = math.radians(102.0)
BOTTOM = -0.56
BASE_R = 1.0

fbm_cache = {}

def hash01(text):
    h = 2166136261
    for ch in str(text):
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h / 0xFFFFFFFF

def make_fbm(seed):
    if seed in fbm_cache: return fbm_cache[seed]
    grid = {}
    def val(ix, iy):
        k = (ix, iy)
        if k not in grid: grid[k] = hash01(f"{seed}:{ix}:{iy}")
        return grid[k]
    def sm(t): return t * t * (3 - 2 * t)
    def noise(x, y):
        ix, iy = math.floor(x), math.floor(y)
        fx, fy = sm(x - ix), sm(y - iy)
        a = val(ix, iy) * (1 - fx) + val(ix + 1, iy) * fx
        b = val(ix, iy + 1) * (1 - fx) + val(ix + 1, iy + 1) * fx
        return a * (1 - fy) + b * fy
    def fbm(x, y, oct=5):
        v, amp, freq, norm = 0.0, 0.5, 1.0, 0.0
        for _ in range(oct):
            v += amp * noise(x * freq, y * freq)
            norm += amp; amp *= 0.5; freq *= 2.03
        return v / norm
    fbm_cache[seed] = fbm
    return fbm

FBM = make_fbm("erta-ale-221080")
FBM2 = make_fbm("erta-ale-detail")

def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)

def ellipse_dist(x, y, cx, cy, a, b, rot=0.0):
    dx, dy = x - cx, y - cy
    cr, sr = math.cos(rot), math.sin(rot)
    u = (dx * cr + dy * sr) / a
    v = (-dx * sr + dy * cr) / b
    return math.hypot(u, v)

def is_cut(theta):
    return CUT_START < theta < CUT_END

def geological_units(x, y, theta, u):
    """按地质单元逐处雕刻，返回 (高度增量, 材质权重 lava/scoria/sulfur/rope)"""
    dh = 0.0
    lava = scoria = sulfur = rope = 0.0
    # 1. 中央坑火口内壁塌陷台阶 + 熔岩湖岸堤（levee）
    d_lake = ellipse_dist(x, y, 0.015, -0.012, 0.105, 0.048, math.radians(32))
    if d_lake < 1.75:
        for r0, amp in [(1.02, 0.007), (1.18, 0.005), (1.36, 0.004)]:
            dh += amp * math.exp(-pow((d_lake - r0) / 0.045, 2))
        levee = math.exp(-pow((d_lake - 0.98) / 0.055, 2))
        dh += 0.006 * levee * (0.7 + 0.3 * math.sin(theta * 11 + 1.2))
        scoria = max(scoria, math.exp(-pow((d_lake - 1.22) / 0.22, 2)) * 0.65)
        sulfur = max(sulfur, math.exp(-pow((d_lake - 1.05) / 0.10, 2)) * 0.5 * (0.5 + 0.5 * FBM2(x * 40, y * 40)))
    # 2. 南缘熔岩流：绳状褶皱（pāhoehoe）+ 块状熔岩前锋（ʻaʻā）
    for k, ang0 in enumerate([math.radians(-78), math.radians(-96), math.radians(-62)]):
        d = math.atan2(math.sin(theta - ang0), math.cos(theta - ang0))
        band = math.exp(-pow(d / (0.095 + k * 0.012), 2))
        reach = smoothstep(0.10, 0.19, u) * (1.0 - smoothstep(0.58 + k * 0.06, 0.80, u))
        rope_w = 0.5 + 0.5 * math.sin(u * 155 + k * 2.4 + FBM2(x * 16, y * 16) * 5.0)
        flow = band * reach
        dh += 0.0032 * flow * rope_w
        front = math.exp(-pow((u - (0.64 + k * 0.06)) / 0.055, 2)) * band
        dh += 0.008 * front * (FBM2(x * 55, y * 55) - 0.35)
        lava = max(lava, flow * (0.55 + 0.45 * rope_w))
        rope = max(rope, flow * rope_w)
        scoria = max(scoria, front * 0.7)
    # 3. 东南断层崖阶地
    d_se = ellipse_dist(x, y, 0.30, -0.27, 0.25, 0.145, math.radians(38))
    if 0.75 < d_se < 1.25:
        terr = 0.5 + 0.5 * math.sin((d_se - 0.75) * math.pi * 6)
        dh += 0.0045 * terr * math.exp(-pow((d_se - 1.0) / 0.18, 2))
        scoria = max(scoria, math.exp(-pow((d_se - 1.0) / 0.14, 2)) * 0.4)
    # 4. 北坡喷气孔锥与硫磺沉积带
    for k in range(6):
        cx = -0.14 + k * 0.055
        cy = 0.055 + (k % 2) * 0.03 + 0.02 * math.sin(k * 2.1)
        dist = math.hypot(x - cx, y - cy)
        dh += 0.005 * math.exp(-pow(dist / 0.014, 2))
        sulfur = max(sulfur, 0.8 * math.exp(-pow(dist / 0.032, 2)))
    # 5. 放射状侵蚀沟（低坡）
    gully = pow(abs(math.sin(18 * theta + 0.3 * math.sin(u * 6))), 5)
    dh -= 0.004 * gully * smoothstep(0.25, 0.55, u) * (1 - smoothstep(0.80, 0.96, u))
    return dh, (min(1.0, lava), min(1.0, scoria), min(1.0, sulfur), min(1.0, rope))

# 真实 Copernicus GLO-30 DEM（Open-Meteo Elevation API 采样）
DEM_PATH = os.path.join(ROOT, "public", "models", "specimens", "erta-dem.json")
DEM_DATA = json.load(open(DEM_PATH, encoding="utf-8"))["points"] if os.path.exists(DEM_PATH) else []
def _grid(name):
    g = [[0.0] * 24 for _ in range(24)]
    for p in DEM_DATA:
        if p["g"] == name: g[p["j"]][p["i"]] = p["z"]
    return g
DEM_OUTER = _grid("outer")
DEM_INNER = _grid("inner")

def dem_height(lat, lon):
    """双线性插值真实 DEM 高程（米）"""
    if abs(lat - 13.601) <= 0.0249 and abs(lon - 40.666) <= 0.0249:
        g, half = DEM_INNER, 0.025
    else:
        g, half = DEM_OUTER, 0.225
    fx = (lon - (40.666 - half)) / (2 * half) * 23
    fy = (lat - (13.601 - half)) / (2 * half) * 23
    fx = max(0.0, min(22.999, fx)); fy = max(0.0, min(22.999, fy))
    i, j = int(fx), int(fy)
    tx, ty = fx - i, fy - j
    a = g[j][i] * (1 - tx) + g[j][i + 1] * tx
    b = g[j + 1][i] * (1 - tx) + g[j + 1][i + 1] * tx
    return a * (1 - ty) + b * ty

def terrain_height(x, y, theta=None):
    """严格按 GVP 形态构造尔塔阿雷地表（归一化半径 1.0 = 25 km）"""
    u = min(1.0, math.hypot(x, y) / BASE_R)
    if theta is None: theta = math.atan2(y, x)
    # 宏观基底：真实 Copernicus GLO-30 DEM 高程（50 km 实测盾状形态）
    h_gvp = 0.335 * pow(max(0.0, 1.0 - u), 0.72) + 0.012 * (1 - u * u)
    if DEM_DATA:
        z_real = dem_height(13.601 + y * 0.225, 40.666 + x * 0.225)
        h_dem = max(0.0, min(1.02, (z_real + 107.0) / 691.0)) * 0.335
        # 真实 DEM 提供中段山脊起伏；火口与边缘回归 GVP 精雕，消除外围邻近尖峰
        edge_w = 1.0 - smoothstep(0.52, 0.82, u)
        d_summit_blend = ellipse_dist(x, y, 0.0, 0.0, 0.205, 0.090, math.radians(32))
        w_dem = smoothstep(1.05, 1.65, d_summit_blend) * edge_w
        h_fused = h_dem * 0.52 + h_gvp * 0.48
        h = h_fused * w_dem + h_gvp * (1.0 - w_dem)
    else:
        h = h_gvp
    # 山顶 0.7 x 1.6 km 椭圆破火山口（沿 Erta Ale 山链 NE-SW 走向，长宽比 2.29）
    d_summit = ellipse_dist(x, y, 0.0, 0.0, 0.205, 0.090, math.radians(32))
    rim = math.exp(-pow((d_summit - 1.0) / 0.16, 2)) * 0.042
    floor = 1.0 - smoothstep(0.78, 1.02, d_summit)
    h = h * (1.0 - floor * 0.86) + rim
    # 坑中坑：中央熔岩湖坑（深陡壁）+ 北侧喷气坑
    d_lake = ellipse_dist(x, y, 0.015, -0.012, 0.105, 0.048, math.radians(32))
    lake_floor = 1.0 - smoothstep(0.72, 1.0, d_lake)
    h -= 0.048 * lake_floor
    d_north = ellipse_dist(x, y, -0.075, 0.042, 0.045, 0.032, math.radians(32))
    h -= 0.036 * (1.0 - smoothstep(0.65, 1.0, d_north))
    # 东南侧 1.8 x 3.1 km 更大凹陷（弧形断层崖）
    d_se = ellipse_dist(x, y, 0.30, -0.27, 0.25, 0.145, math.radians(38))
    scarp = math.exp(-pow((d_se - 1.0) / 0.09, 2)) * 0.028
    h -= 0.042 * (1.0 - smoothstep(0.72, 1.02, d_se))
    h += scarp
    # 南缘熔岩流溢出：从火口南缘沿斜坡流下，带绳状褶皱
    for k, ang0 in enumerate([math.radians(-78), math.radians(-96), math.radians(-62)]):
        d = math.atan2(math.sin(theta - ang0), math.cos(theta - ang0))
        band = math.exp(-pow(d / (0.10 + k * 0.015), 2))
        reach = smoothstep(0.08, 0.18, u) * (1.0 - smoothstep(0.52 + k * 0.08, 0.82, u))
        rope = 0.5 + 0.5 * math.sin(u * 78 + k * 2.1 + FBM2(x * 8, y * 8) * 4)
        h += 0.011 * band * reach * (0.65 + 0.35 * rope)
    # 北坡裂隙喷发带（线状裂隙与小型喷口锥）
    for k in range(3):
        cx, cy = -0.18 + k * 0.10, 0.34 + k * 0.07
        d = math.hypot(x - cx, y - cy)
        h += 0.014 * math.exp(-pow(d / 0.030, 2))
        h -= 0.006 * math.exp(-pow(d / 0.012, 2))
    # 多尺度玄武岩流表面粗糙、风蚀纹理（随半径衰减到边缘）
    n1 = (FBM(x * 5.5 + 7, y * 5.5 + 7) - 0.5) * 0.028
    n2 = (FBM2(x * 19 + 13, y * 19 + 13) - 0.5) * 0.008
    h += (n1 + n2) * smoothstep(0.02, 0.12, u) * (1.0 - smoothstep(0.86, 1.0, u))
    # 地质单元逐处雕刻
    dh, _ = geological_units(x, y, theta, u)
    h += dh * smoothstep(0.02, 0.12, u) * (1.0 - smoothstep(0.90, 1.0, u))
    # 边缘平滑落地
    h *= 1.0 - smoothstep(0.90, 1.0, u)
    return 0.005 + max(0.0, h)

def surface_lava_mask(x, y, theta):
    """熔岩流/熔岩湖发光区域强度 0..1"""
    u = math.hypot(x, y) / BASE_R
    d_lake = ellipse_dist(x, y, 0.015, -0.012, 0.105, 0.048, math.radians(32))
    if d_lake < 0.96: return 0.95
    mask = 0.0
    for ang0 in [math.radians(-78), math.radians(-96), math.radians(-62)]:
        d = math.atan2(math.sin(theta - ang0), math.cos(theta - ang0))
        band = math.exp(-pow(d / 0.085, 2))
        reach = smoothstep(0.08, 0.16, u) * (1.0 - smoothstep(0.45, 0.72, u))
        crack = smoothstep(0.45, 0.78, FBM2(x * 36, y * 36))
        mask = max(mask, band * reach * crack * 0.85)
    return mask

def new_material(name, base=(0.2,0.2,0.2,1), rough=0.9, emission=None, estr=0, tex=None, emit_tex=None, vertex_color=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = base
    bsdf.inputs["Roughness"].default_value = rough
    if vertex_color:
        attr = nt.nodes.new("ShaderNodeVertexColor")
        attr.layer_name = "Col"
        nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    if tex:
        img = bpy.data.images.load(tex, check_existing=True)
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = img
        nt.links.new(node.outputs["Color"], bsdf.inputs["Base Color"])
    if emission:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = estr
    if emit_tex:
        img = bpy.data.images.load(emit_tex, check_existing=True)
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = img
        nt.links.new(node.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = estr
    return mat

def create_mesh(name, verts, faces, mat, uvs=None, colors=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for poly in mesh.polygons: poly.use_smooth = True
    if uvs:
        layer = mesh.uv_layers.new(name="UVMap")
        for poly in mesh.polygons:
            for li in poly.loop_indices:
                vi = mesh.loops[li].vertex_index
                layer.data[li].uv = uvs[vi]
    if colors:
        cl = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
        for poly in mesh.polygons:
            for li in poly.loop_indices:
                vi = mesh.loops[li].vertex_index
                cl.data[li].color = colors[vi]
    if mat: obj.data.materials.append(mat)
    return obj

def build_surface(mat):
    """高分辨率盾状火山外观（带 114° 剖面缺口）"""
    # 保留角度从 CUT_END 到 CUT_START + 2π
    total_ang = math.tau - (CUT_END - CUT_START)
    active_sectors = int(SECTORS * total_ang / math.tau)
    def theta_at(si): return CUT_END + si * total_ang / active_sectors
    verts, uvs, cols, geo_cols = [], [], [], []
    h0 = terrain_height(0, 0)
    verts.append((0, 0, h0)); uvs.append((0.5, 0.5)); cols.append((0.25,0.20,0.16,1)); geo_cols.append((0,0,0,0))
    for ri in range(1, RINGS + 1):
        u = ri / RINGS
        for si in range(active_sectors + 1):
            theta = theta_at(si)
            x, y = u * BASE_R * math.cos(theta), u * BASE_R * math.sin(theta)
            z = terrain_height(x, y, theta)
            verts.append((x, y, z))
            uvs.append((0.5 + x * 0.48, 0.5 + y * 0.48))
            # 真实卫星棕黄荒漠 + 玄武岩暗壳 + 熔岩流暖色分层
            n = FBM(x * 11 + 2, y * 11 + 2)
            n2 = FBM2(x * 34 + 5, y * 34 + 5)
            sat = (0.17, 0.125, 0.085)     # 阿法尔卫星荒漠色调（线性空间）
            basalt = (0.016, 0.015, 0.017) # 玄武岩暗壳
            ash = (0.055, 0.042, 0.032)    # 氧化火山灰
            k = smoothstep(0.10, 0.78, u) * 0.68 + (n - 0.5) * 0.55
            k = max(0.0, min(1.0, k))
            c = [sat[i] * (1 - k) + basalt[i] * k for i in range(3)]
            # 绳状熔岩流纹理对比
            ridge = smoothstep(0.35, 0.75, n2)
            c = [c[i] * (0.86 + ridge * 0.28) for i in range(3)]
            c = [c[i] * (1 - 0.25 * smoothstep(0.0, 0.15, u)) + ash[i] * 0.25 * smoothstep(0.0, 0.15, u) for i in range(3)]
            lava = surface_lava_mask(x, y, theta) * 0.28
            c = [c[i] * (1 - lava) + (0.42, 0.11, 0.02)[i] * lava for i in range(3)]
            cols.append((c[0], c[1], c[2], 1.0))
            _, g = geological_units(x, y, theta, u)
            geo_cols.append(g)
    faces = []
    stride = active_sectors + 1
    for si in range(active_sectors):
        faces.append((0, 1 + si, 1 + si + 1))
    for ri in range(1, RINGS):
        a = 1 + (ri - 1) * stride
        b = 1 + ri * stride
        for si in range(active_sectors):
            faces.append((a + si, b + si, b + si + 1, a + si + 1))
    obj = create_mesh("VolcanoSurface", verts, faces, mat, uvs, cols)
    # 第二顶点色层 Col1：r=熔岩冷却壳 g=氧化火山渣 b=硫磺盐华 a=绳状褶皱
    cl2 = obj.data.color_attributes.new(name="Col1", type="FLOAT_COLOR", domain="CORNER")
    for poly in obj.data.polygons:
        for li in poly.loop_indices:
            vi = obj.data.loops[li].vertex_index
            cl2.data[li].color = geo_cols[vi]
    return obj

def strata_color(depth, x, y):
    """10 层精细地质剖面：阿法尔裂谷玄武岩流/火山碎屑/沉积互层 + 过渡型地壳"""
    z = -depth
    # 平滑层理起伏（地层产状倾斜 + 低幅波状，无锯齿）
    w = 0.006 * math.sin(x * 5.2 + y * 4.1) + 0.003 * math.sin(depth * 42 + x * 3)
    t = z + w
    layers = [
        (-0.018, (0.030, 0.028, 0.032)),  # 近期绳状玄武岩流壳
        (-0.046, (0.068, 0.058, 0.056)),  # 玄武岩熔岩席
        (-0.076, (0.240, 0.105, 0.055)),  # 氧化红色火山渣
        (-0.106, (0.105, 0.095, 0.100)),  # 灰黑凝灰岩
        (-0.146, (0.320, 0.215, 0.135)),  # 达纳基尔湖相沉积
        (-0.186, (0.070, 0.068, 0.078)),  # 老玄武岩墙
        (-0.232, (0.205, 0.115, 0.072)),  # 火山碎屑与熔岩互层
        (-0.295, (0.165, 0.155, 0.165)),  # 地壳上部片麻岩
        (-0.560, (0.105, 0.115, 0.145)),  # 过渡型地壳（15-25 km）
    ]
    c = layers[-1][1]
    for bound, col in layers:
        if t > bound:
            c = col
            break
    # 细密沉积纹与矿物颗粒
    lam = 0.5 + 0.5 * math.sin(t * 210 + x * 2.5 - y * 1.8)
    grain = (FBM2(x * 42 + depth * 30, y * 42) - 0.5) * 0.28
    k = 0.84 + lam * 0.20 + grain
    return (min(1, max(0, c[0] * k * 1.45)), min(1, max(0, c[1] * k * 1.45)), min(1, max(0, c[2] * k * 1.45)), 1.0)

def build_cut_face(name, theta, mat):
    """径向剖面切面：从地表到地壳底部，带层理与颗粒"""
    verts, cols, uvs = [], [], []
    depth_steps = 120
    for ri in range(0, RINGS + 1):
        u = ri / RINGS
        x, y = u * BASE_R * math.cos(theta), u * BASE_R * math.sin(theta)
        top = terrain_height(x, y, theta)
        for di in range(depth_steps + 1):
            f = di / depth_steps
            z = top * (1 - f) + BOTTOM * f
            verts.append((x, y, z))
            cols.append(strata_color(max(0.0, -z), x, y))
            uvs.append((u, f))
    faces = []
    stride = depth_steps + 1
    for ri in range(RINGS):
        for di in range(depth_steps):
            a = ri * stride + di
            b = (ri + 1) * stride + di
            faces.append((a, a + 1, b + 1, b))
    return create_mesh(name, verts, faces, mat, uvs, cols)

def build_bottom(mat):
    """底部封闭扇形（与外观同角度范围）"""
    total_ang = math.tau - (CUT_END - CUT_START)
    active = int(SECTORS * total_ang / math.tau)
    verts = [(0, 0, BOTTOM)]
    uvs = [(0.5, 0.5)]
    cols = [(0.04, 0.045, 0.055, 1)]
    for si in range(active + 1):
        th = CUT_END + si * total_ang / active
        verts.append((BASE_R * math.cos(th), BASE_R * math.sin(th), BOTTOM))
        uvs.append((0.5 + 0.5 * math.cos(th), 0.5 + 0.5 * math.sin(th)))
        cols.append((0.04, 0.045, 0.055, 1))
    faces = [(0, 1 + si, 1 + si + 1) for si in range(active)]
    return create_mesh("SpecimenBottom", verts, faces, mat, uvs, cols)

def build_lava_flow(name, ang0, u0, u1, width, mat):
    """南缘溢出的玄武岩熔岩流带：7 段横向细分逐点贴合地形，贴真实照片裂纹"""
    verts, uvs, faces = [], [], []
    steps, across = 72, 6
    for i in range(steps + 1):
        f = i / steps
        u = u0 + (u1 - u0) * f
        th = ang0 + 0.08 * math.sin(f * math.pi * 1.3)
        w = width * pow(max(0.0, math.sin(math.pi * f)), 0.55) * (1.0 - 0.25 * f)
        for j in range(across + 1):
            side = -1.0 + 2.0 * j / across
            a = th + side * w / max(0.12, u)
            x, y = u * BASE_R * math.cos(a), u * BASE_R * math.sin(a)
            z = terrain_height(x, y, a) + 0.004
            verts.append((x, y, z))
            uvs.append((f * 2.0, 0.5 + side * 0.42))
    stride = across + 1
    for i in range(steps):
        for j in range(across):
            a = i * stride + j
            b = (i + 1) * stride + j
            faces.append((a, b, b + 1, a + 1))
    return create_mesh(name, verts, faces, mat, uvs)

def build_lava_lake(mat):
    """中央坑熔岩湖：直接映射真实 GVP 实拍照片与发光裂纹"""
    verts, uvs, cols = [], [], []
    N = 64
    cx, cy, a, b, rot = 0.015, -0.012, 0.112, 0.050, math.radians(32)
    cr, sr = math.cos(rot), math.sin(rot)
    # 熔岩湖接近满溢（真实尔塔阿雷长期熔岩湖几乎与坑缘齐平）
    rim_h = 0.0
    for k in range(12):
        tt = k * math.tau / 12
        lx, ly = a * 1.25 * math.cos(tt), b * 1.25 * math.sin(tt)
        rim_h = max(rim_h, terrain_height(cx + lx * cr - ly * sr, cy + lx * sr + ly * cr))
    z = rim_h - 0.006
    verts.append((cx, cy, z)); uvs.append((0.5, 0.5)); cols.append((1,0.35,0.08,1))
    for i in range(N):
        t = i * math.tau / N
        lx, ly = a * math.cos(t), b * math.sin(t)
        x, y = cx + lx * cr - ly * sr, cy + lx * sr + ly * cr
        verts.append((x, y, z))
        uvs.append((0.5 + 0.5 * math.cos(t), 0.5 + 0.5 * math.sin(t)))
        cols.append((1,0.35,0.08,1))
    faces = [(0, 1 + i, 1 + (i + 1) % N) for i in range(N)]
    return create_mesh("LavaLakePhoto", verts, faces, mat, uvs, cols)

def build_magma_chamber(mat):
    """深部岩浆房：扁透镜状，带对流表面起伏"""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=72, ring_count=36, radius=1, location=(0, 0, -0.375))
    obj = bpy.context.object
    obj.name = "MagmaChamber"
    for v in obj.data.vertices:
        x, y, z = v.co.x, v.co.y, v.co.z
        v.co.x = x * 0.28
        v.co.y = y * 0.22
        v.co.z = z * 0.065 * (1.0 - 0.25 * abs(z)) + (FBM(x * 5 + 3, y * 5 + 3) - 0.5) * 0.016
    uv = obj.data.uv_layers.active
    for poly in obj.data.polygons:
        poly.use_smooth = True
        for li in poly.loop_indices:
            v = obj.data.vertices[obj.data.loops[li].vertex_index].co
            uv.data[li].uv = (0.5 + v.x * 1.4, 0.5 + v.y * 1.4)
    obj.data.materials.append(mat)
    return obj

def build_conduit(mat):
    """主火山通道：岩浆房 → 熔岩湖，微弯曲，上窄下宽"""
    verts, uvs, faces = [], [], []
    levels = 36
    sides = 28
    for li in range(levels + 1):
        f = li / levels
        z = -0.31 + f * (terrain_height(0.015, -0.012) + 0.02 + 0.31)
        cx = 0.015 * f + 0.012 * math.sin(f * 4.2)
        cy = -0.012 * f + 0.008 * math.cos(f * 3.4)
        r = 0.052 * (1 - f) + 0.030 * f
        for si in range(sides):
            t = si * math.tau / sides
            verts.append((cx + r * math.cos(t), cy + r * math.sin(t), z))
            uvs.append((si / sides, f))
    for li in range(levels):
        for si in range(sides):
            a = li * sides + si
            b = li * sides + (si + 1) % sides
            c = (li + 1) * sides + (si + 1) % sides
            d = (li + 1) * sides + si
            faces.append((a, b, c, d))
    return create_mesh("MainConduit", verts, faces, mat, uvs)

def build_dike(name, theta, u0, u1, z0, z1, mat):
    """岩脉：紧贴剖面内侧的锥形侵入体，沿裂谷拉张方向切穿地层"""
    c, s = math.cos(theta), math.sin(theta)
    # 法向指向剖面开口内部
    inward = 1.0 if theta < math.radians(67) else -1.0
    nx, ny = -s * inward, c * inward
    verts, uvs, faces = [], [], []
    steps = 18
    for i in range(steps + 1):
        f = i / steps
        u = u0 + (u1 - u0) * f
        z = z0 + (z1 - z0) * f + 0.010 * math.sin(f * math.pi * 1.6)
        w = 0.024 * math.sin(math.pi * f) ** 0.65  # 两端收尖，中部厚实
        bx, by = u * BASE_R * c, u * BASE_R * s
        for side in (-1, 1):
            verts.append((bx + nx * w * side + nx * 0.004, by + ny * w * side + ny * 0.004, z))
            uvs.append((f, 0.5 + side * 0.5))
    for i in range(steps):
        a = i * 2
        faces.append((a, a + 2, a + 3, a + 1))
    return create_mesh(name, verts, faces, mat, uvs)

def build_base(mat):
    bpy.ops.mesh.primitive_cylinder_add(vertices=160, radius=BASE_R * 1.018, depth=0.055, location=(0, 0, BOTTOM - 0.0275))
    obj = bpy.context.object
    obj.name = "MuseumPlinth"
    obj.data.materials.append(mat)
    return obj

def main():
    global CUT_START, CUT_END, OUT
    full = "--full" in sys.argv
    if full:
        CUT_START = 0.0
        CUT_END = 0.0
        OUT = os.path.join(ROOT, "public", "models", "specimens", "erta-ale-full.glb")
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for m in list(bpy.data.materials): bpy.data.materials.remove(m)

    lava_photo = os.path.join(TEX_DIR, "lava-photo.png")
    lava_emit = os.path.join(TEX_DIR, "lava-emission.png")
    lava_cracks = os.path.join(TEX_DIR, "lava-cracks.png")

    mat_surface = new_material("BasaltShieldSurface", vertex_color=True, rough=0.88)
    # 显式引用 Col1，确保 glTF 导出器写入 COLOR_1 属性
    nt = mat_surface.node_tree
    vcol1 = nt.nodes.new("ShaderNodeVertexColor"); vcol1.layer_name = "Col1"
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(vcol1.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Red"], nt.nodes.get("Principled BSDF").inputs["Roughness"])
    mat_strata = new_material("GeologicalStrata", vertex_color=True, rough=0.96)
    mat_lake = new_material("LavaLakeRealPhoto", tex=lava_photo, emit_tex=lava_emit, estr=3.2, rough=0.45)
    mat_flow = new_material("LavaFlowCracks", tex=lava_cracks, emit_tex=lava_cracks, estr=2.2, rough=0.55)
    mat_magma = new_material("MagmaChamberGlow", tex=lava_photo, emit_tex=lava_emit, estr=3.4, rough=0.42)
    mat_dike = new_material("DikeGlow", base=(0.55,0.12,0.02,1), emit_tex=lava_cracks, estr=2.6, rough=0.5)
    mat_plinth = new_material("MuseumPlinth", base=(0.025,0.030,0.042,1), rough=0.75)

    build_surface(mat_surface)
    build_lava_lake(mat_lake)
    # 从火口南缘溢出的三条熔岩流（真实照片裂纹贴图）
    build_lava_flow("LavaFlowSouth1", math.radians(-78), 0.18, 0.74, 0.055, mat_flow)
    build_lava_flow("LavaFlowSouth2", math.radians(-96), 0.19, 0.68, 0.048, mat_flow)
    build_lava_flow("LavaFlowSouth3", math.radians(-60), 0.17, 0.58, 0.038, mat_flow)
    if not full:
        build_cut_face("CutFaceA", CUT_START, mat_strata)
        build_cut_face("CutFaceB", CUT_END, mat_strata)
        build_bottom(mat_strata)
        build_magma_chamber(mat_magma)
        build_conduit(mat_magma)
        build_dike("DikeFaceA", CUT_START, 0.06, 0.72, -0.37, -0.12, mat_dike)
        build_dike("DikeFaceB", CUT_END, 0.08, 0.66, -0.36, -0.15, mat_dike)
        build_dike("SillFaceA", CUT_START, 0.14, 0.58, -0.23, -0.20, mat_dike)
        build_base(mat_plinth)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_apply=True, export_yup=True, export_image_format="AUTO")
    size = os.path.getsize(OUT)
    tris = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
    print(f"ERTA_ALE_SPECIMEN_DONE: {size // 1024} KB, {tris} polygons, {len(bpy.data.objects)} objects", flush=True)

if __name__ == "__main__":
    main()