"""
UnoPizza 3D Asset Builder (Blender Python / bpy)
------------------------------------------------
Generates true 3D sculpted, photorealistic PBR meshes for all 11 pizza toppings
(including bell_pepper_red variant) and an artisan beveled wooden serving peel.

Outputs:
  - assets/blender/unopizza_assets.blend
  - frontend/public/models/pizza-assets.glb
  - assets/blender/preview_assets.png (studio render for visual verification)

Run headless:
  blender --background --python scripts/blender/build_pizza_assets.py
"""

from __future__ import annotations

import math
import os
import random
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector, noise

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
BLEND_OUT = REPO_ROOT / "assets" / "blender" / "unopizza_assets.blend"
PREVIEW_OUT = REPO_ROOT / "assets" / "blender" / "preview_assets.png"
GLB_OUT = REPO_ROOT / "frontend" / "public" / "models" / "pizza-assets.glb"

BLEND_OUT.parent.mkdir(parents=True, exist_ok=True)
GLB_OUT.parent.mkdir(parents=True, exist_ok=True)


# ---------------------------------------------------------------------------
# Helpers (Blender 4.x / 5.x safe)
# ---------------------------------------------------------------------------
def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_bsdf_input(bsdf, names: tuple[str, ...], value) -> None:
    for n in names:
        if n in bsdf.inputs:
            bsdf.inputs[n].default_value = value
            return


def make_vcol_material(
    name: str,
    roughness: float = 0.4,
    coat: float = 0.25,
    coat_roughness: float = 0.3,
    subsurface: float = 0.0,
    metallic: float = 0.0,
) -> bpy.types.Material:
    """Create a glTF-compatible Principled BSDF driven by the 'Col' vertex color attribute."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Col"

    nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    set_bsdf_input(bsdf, ("Roughness",), roughness)
    set_bsdf_input(bsdf, ("Metallic",), metallic)
    set_bsdf_input(bsdf, ("Coat Weight", "Clearcoat"), coat)
    set_bsdf_input(bsdf, ("Coat Roughness", "Clearcoat Roughness"), coat_roughness)
    if subsurface > 0:
        set_bsdf_input(bsdf, ("Subsurface Weight", "Subsurface"), subsurface)

    return mat


def srgb_to_linear(c: float) -> float:
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def rgb(r: float, g: float, b: float) -> tuple[float, float, float, float]:
    """Convert 0..1 sRGB triplet to linear RGBA for Blender vertex colors."""
    return (srgb_to_linear(max(0.0, min(1.0, r))),
            srgb_to_linear(max(0.0, min(1.0, g))),
            srgb_to_linear(max(0.0, min(1.0, b))),
            1.0)


def lerp_rgb(
    a: tuple[float, float, float],
    b: tuple[float, float, float],
    t: float,
) -> tuple[float, float, float]:
    t = max(0.0, min(1.0, t))
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def finalize_mesh(
    name: str,
    bm: bmesh.types.BMesh,
    color_fn,
    mat: bpy.types.Material,
    subsurf: int = 0,
) -> bpy.types.Object:
    """Create object, seat bottom at Z=0, smooth shade, optionally subdivide, and paint vertex colors."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    # Seat bottom cleanly at Z=0 and center X/Y
    bpy.context.view_layer.update()
    verts = [v.co for v in mesh.vertices]
    if verts:
        min_z = min(v.z for v in verts)
        cx = 0.5 * (min(v.x for v in verts) + max(v.x for v in verts))
        cy = 0.5 * (min(v.y for v in verts) + max(v.y for v in verts))
        for v in mesh.vertices:
            v.co.x -= cx
            v.co.y -= cy
            v.co.z -= min_z
        mesh.update()

    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.select_set(False)
        mesh = obj.data

    # Generate clean top-down planar UVs (0..1) so Three.js can map real photo Albedo + Normal maps onto 3D meshes!
    uv_layer = mesh.uv_layers.new(name="UVMap")
    xs = [v.co.x for v in mesh.vertices]
    ys = [v.co.y for v in mesh.vertices]
    if xs and ys:
        min_x, max_x = min(xs), max(xs)
        min_y, max_y = min(ys), max(ys)
        span = max(max_x - min_x, max_y - min_y, 0.001)
        cx_uv = 0.5 * (min_x + max_x)
        cy_uv = 0.5 * (min_y + max_y)
        # Leave small 8% margin so alpha-cutout photo textures align cleanly inside silhouette
        pad_span = span * 1.16
        for poly in mesh.polygons:
            is_side_wall = abs(poly.normal.z) < 0.45
            for loop_idx in poly.loop_indices:
                v = mesh.vertices[mesh.loops[loop_idx].vertex_index]
                u = 0.5 + (v.co.x - cx_uv) / pad_span
                v_coord = 0.5 + (v.co.y - cy_uv) / pad_span
                if is_side_wall:
                    # Pull side-wall UV slightly inward toward meat/crust body to avoid vertical border-pixel stretching
                    u = 0.5 + (u - 0.5) * 0.86
                    v_coord = 0.5 + (v_coord - 0.5) * 0.86
                uv_layer.data[loop_idx].uv = (max(0.0, min(1.0, u)), max(0.0, min(1.0, v_coord)))

    # Smooth shading
    for poly in mesh.polygons:
        poly.use_smooth = True

    # Vertex colors (CORNER / BYTE_COLOR for glTF 2.0)
    col_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            v = mesh.vertices[mesh.loops[loop_idx].vertex_index]
            col_attr.data[loop_idx].color = color_fn(v.co, v.normal)

    obj.data.materials.append(mat)
    return obj


# ---------------------------------------------------------------------------
# 1. Cupped Crispy Pepperoni Slice (Quad-grid topology = ZERO center starburst!)
# ---------------------------------------------------------------------------
def build_pepperoni() -> bpy.types.Object:
    bm = bmesh.new()
    radius = 0.255
    n = 18
    thickness = 0.042

    # Build a clean square quad grid projected onto a smooth organic circle (zero pole vertex!)
    top_g: list[list[bmesh.types.BMVert]] = []
    bot_g: list[list[bmesh.types.BMVert]] = []
    for ix in range(n + 1):
        u = (ix / n) * 2.0 - 1.0
        t_row, b_row = [], []
        for iy in range(n + 1):
            v = (iy / n) * 2.0 - 1.0
            # Elliptical square-to-disc mapping (uniform quad density, zero radial pinch!)
            dx = u * math.sqrt(max(0.0, 1.0 - 0.5 * v * v))
            dy = v * math.sqrt(max(0.0, 1.0 - 0.5 * u * u))
            ang = math.atan2(dy, dx)
            r_norm = math.hypot(dx, dy)
            wobble = 1.0 + 0.03 * math.sin(ang * 3 + 0.5) + 0.02 * math.cos(ang * 5)
            x = dx * radius * wobble
            y = dy * radius * wobble
            # Plump crispy curled cup profile
            cup = (r_norm ** 2.4) * 0.068 + 0.012 * math.sin(ang * 4 + r_norm * 2.0) * r_norm
            bump = noise.noise(Vector((x * 10.0, y * 10.0, 1.3))) * 0.01
            z_bot = cup + bump
            # Slightly rounded plump cross-section
            edge_round = math.sqrt(max(0.15, 1.0 - (r_norm ** 6) * 0.65))
            z_top = z_bot + thickness * edge_round
            b_row.append(bm.verts.new((x, y, z_bot)))
            t_row.append(bm.verts.new((x, y, z_top)))
        top_g.append(t_row)
        bot_g.append(b_row)

    for ix in range(n):
        for iy in range(n):
            bm.faces.new((top_g[ix][iy], top_g[ix + 1][iy], top_g[ix + 1][iy + 1], top_g[ix][iy + 1]))
            bm.faces.new((bot_g[ix][iy], bot_g[ix][iy + 1], bot_g[ix + 1][iy + 1], bot_g[ix + 1][iy]))

    # Perimeter rim walls
    for ix in range(n):
        bm.faces.new((bot_g[ix][0], bot_g[ix + 1][0], top_g[ix + 1][0], top_g[ix][0]))
        bm.faces.new((bot_g[ix + 1][n], bot_g[ix][n], top_g[ix][n], top_g[ix + 1][n]))
    for iy in range(n):
        bm.faces.new((bot_g[0][iy + 1], bot_g[0][iy], top_g[0][iy], top_g[0][iy + 1]))
        bm.faces.new((bot_g[n][iy], bot_g[n][iy + 1], top_g[n][iy + 1], top_g[n][iy]))

    def color_fn(co: Vector, _no: Vector):
        r_norm = math.hypot(co.x, co.y) / radius
        base = (0.62, 0.11, 0.07)
        charred_edge = (0.24, 0.04, 0.03)
        fat_speck = (0.92, 0.72, 0.56)
        c = lerp_rgb(base, charred_edge, max(0.0, (r_norm - 0.74) / 0.26) ** 1.4)
        speck = noise.noise(Vector((co.x * 36.0, co.y * 36.0, 4.2)))
        if speck > 0.35 and r_norm < 0.88:
            c = lerp_rgb(c, fat_speck, min(1.0, (speck - 0.35) * 3.0))
        return rgb(*c)

    mat = make_vcol_material("Mat_Pepperoni", roughness=0.52, coat=0.14, coat_roughness=0.45)
    return finalize_mesh("Topping_pepperoni", bm, color_fn, mat, subsurf=1)


# ---------------------------------------------------------------------------
# 2. Angled Smoked German Sausage Slice (Quad-grid = ZERO radial pie spokes!)
# ---------------------------------------------------------------------------
def build_sausage() -> bpy.types.Object:
    bm = bmesh.new()
    rx, ry = 0.25, 0.175
    n = 16
    depth = 0.105

    top_g: list[list[bmesh.types.BMVert]] = []
    bot_g: list[list[bmesh.types.BMVert]] = []
    for ix in range(n + 1):
        u = (ix / n) * 2.0 - 1.0
        t_row, b_row = [], []
        for iy in range(n + 1):
            v = (iy / n) * 2.0 - 1.0
            dx = u * math.sqrt(max(0.0, 1.0 - 0.5 * v * v))
            dy = v * math.sqrt(max(0.0, 1.0 - 0.5 * u * u))
            r_norm = math.hypot(dx, dy)
            x = dx * rx
            y = dy * ry
            # Soft dome bevel near outer rim so sausage looks plump and juicy
            bevel_drop = (max(0.0, r_norm - 0.82) / 0.18) ** 2 * 0.022
            n_z = noise.noise(Vector((x * 14.0, y * 14.0, 2.7))) * 0.006
            b_row.append(bm.verts.new((x, y, bevel_drop)))
            t_row.append(bm.verts.new((x, y, depth - bevel_drop + n_z)))
        top_g.append(t_row)
        bot_g.append(b_row)

    for ix in range(n):
        for iy in range(n):
            bm.faces.new((top_g[ix][iy], top_g[ix + 1][iy], top_g[ix + 1][iy + 1], top_g[ix][iy + 1]))
            bm.faces.new((bot_g[ix][iy], bot_g[ix][iy + 1], bot_g[ix + 1][iy + 1], bot_g[ix + 1][iy]))

    for ix in range(n):
        bm.faces.new((bot_g[ix][0], bot_g[ix + 1][0], top_g[ix + 1][0], top_g[ix][0]))
        bm.faces.new((bot_g[ix + 1][n], bot_g[ix][n], top_g[ix][n], top_g[ix + 1][n]))
    for iy in range(n):
        bm.faces.new((bot_g[0][iy + 1], bot_g[0][iy], top_g[0][iy], top_g[0][iy + 1]))
        bm.faces.new((bot_g[n][iy], bot_g[n][iy + 1], top_g[n][iy + 1], top_g[n][iy]))

    def color_fn(co: Vector, no: Vector):
        is_side = abs(no.z) < 0.62
        if is_side:
            n_val = noise.noise(co * 16.0) * 0.5 + 0.5
            c = lerp_rgb((0.44, 0.18, 0.09), (0.68, 0.34, 0.18), n_val)
            return rgb(*c)
        # Authentic smoked pork meat + organic white fat marbling
        meat = (0.74, 0.43, 0.36)
        dark_meat = (0.58, 0.31, 0.26)
        fat = (0.94, 0.84, 0.76)
        n_grain = noise.noise(co * 28.0 + Vector((2.1, 3.4, 0.0))) * 0.5 + 0.5
        n_fat = noise.noise(co * 46.0 + Vector((5.7, 1.2, 0.0)))
        c = lerp_rgb(dark_meat, meat, n_grain)
        if n_fat > 0.28:
            c = lerp_rgb(c, fat, min(1.0, (n_fat - 0.28) * 3.0))
        return rgb(*c)

    mat = make_vcol_material("Mat_Sausage", roughness=0.58, coat=0.10, coat_roughness=0.50)
    return finalize_mesh("Topping_sausage", bm, color_fn, mat, subsurf=1)


# ---------------------------------------------------------------------------
# 3. Sliced Cremini / Shiitake Mushroom (True T-silhouette cross-section)
# ---------------------------------------------------------------------------
def build_mushroom() -> bpy.types.Object:
    bm = bmesh.new()
    # 2D outline of a classic sliced mushroom (cap + gills + tapered stem)
    profile = [
        (-0.06, -0.22),
        (0.06, -0.22),
        (0.075, -0.05),
        (0.11, -0.02),
        (0.22, -0.04),
        (0.26, 0.04),
        (0.22, 0.14),
        (0.12, 0.21),
        (0.0, 0.23),
        (-0.12, 0.21),
        (-0.22, 0.14),
        (-0.26, 0.04),
        (-0.22, -0.04),
        (-0.11, -0.02),
        (-0.075, -0.05),
    ]
    verts = [bm.verts.new((x, y, 0.0)) for (x, y) in profile]
    face = bm.faces.new(verts)
    extruded = bmesh.ops.extrude_face_region(bm, geom=[face])
    top_verts = [g for g in extruded["geom"] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=top_verts, vec=(0.0, 0.0, 0.055))

    # Bevel all edges for plump organic mushroom slice
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.015, segments=3, affect="EDGES")

    for v in bm.verts:
        v.co.z += 0.008 * math.sin(v.co.x * 10.0) + 0.004 * noise.noise(v.co * 14.0)

    def color_fn(co: Vector, no: Vector):
        # Cap skin (outer top edge), dark gills under cap, cream flesh inside
        dist_top = math.hypot(co.x * 0.9, (co.y - 0.05) * 1.1)
        if co.y > 0.06 and (abs(no.z) < 0.65 or dist_top > 0.19):
            c = lerp_rgb((0.42, 0.28, 0.19), (0.28, 0.17, 0.11), noise.noise(co * 18.0) * 0.5 + 0.5)
            return rgb(*c)
        if -0.05 < co.y < 0.04 and abs(co.x) > 0.09:
            return rgb(0.32, 0.22, 0.17)  # Dark gill pocket
        n = noise.noise(co * 22.0) * 0.5 + 0.5
        c = lerp_rgb((0.86, 0.79, 0.69), (0.76, 0.67, 0.56), n)
        return rgb(*c)

    mat = make_vcol_material("Mat_Mushroom", roughness=0.82, coat=0.02)
    return finalize_mesh("Topping_mushroom", bm, color_fn, mat, subsurf=1)


# ---------------------------------------------------------------------------
# 4 & 5. Crisp Bell Pepper Crescent (Green & Red)
# ---------------------------------------------------------------------------
def build_bell_pepper(name: str, is_red: bool) -> bpy.types.Object:
    bm = bmesh.new()
    segs = 22
    arc_start = -0.35
    arc_end = math.pi * 1.18
    r_inner = 0.17
    r_outer = 0.24
    h = 0.058

    rings = []
    for i in range(segs + 1):
        t = i / segs
        ang = arc_start + t * (arc_end - arc_start)
        # Taper slightly at the two ends of the strip
        taper = math.sin(t * math.pi) ** 0.35
        ri = r_inner + (r_outer - r_inner) * 0.25 * (1.0 - taper)
        ro = r_outer - (r_outer - r_inner) * 0.25 * (1.0 - taper)
        wave_z = 0.014 * math.sin(t * math.pi * 2.0)
        v0 = bm.verts.new((math.cos(ang) * ri, math.sin(ang) * ri, wave_z))
        v1 = bm.verts.new((math.cos(ang) * ro, math.sin(ang) * ro, wave_z))
        v2 = bm.verts.new((math.cos(ang) * ro, math.sin(ang) * ro, wave_z + h * (0.7 + 0.3 * taper)))
        v3 = bm.verts.new((math.cos(ang) * ri, math.sin(ang) * ri, wave_z + h * (0.7 + 0.3 * taper)))
        rings.append((v0, v1, v2, v3))

    for i in range(segs):
        a = rings[i]
        b = rings[i + 1]
        for k in range(4):
            kn = (k + 1) % 4
            bm.faces.new((a[k], a[kn], b[kn], b[k]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])

    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.011, segments=2, affect="EDGES")

    def color_fn(co: Vector, no: Vector):
        r = math.hypot(co.x, co.y)
        is_skin = r > 0.205 and abs(no.z) < 0.7
        if is_red:
            skin = (0.78, 0.09, 0.07)
            flesh = (0.90, 0.22, 0.14)
        else:
            skin = (0.12, 0.44, 0.13)
            flesh = (0.38, 0.68, 0.26)
        n = noise.noise(co * 18.0) * 0.5 + 0.5
        c = lerp_rgb(skin if is_skin else flesh, flesh if is_skin else skin, n * 0.22)
        return rgb(*c)

    mat = make_vcol_material(f"Mat_{name}", roughness=0.46, coat=0.16, coat_roughness=0.38)
    return finalize_mesh(name, bm, color_fn, mat, subsurf=1)


# ---------------------------------------------------------------------------
# 6. Sliced Black Olive Ring
# ---------------------------------------------------------------------------
def build_olive() -> bpy.types.Object:
    bm = bmesh.new()
    segs = 28
    r_in = 0.072
    r_out = 0.155
    h = 0.056

    rings = []
    for i in range(segs):
        ang = (i / segs) * math.tau
        wob = 1.0 + 0.04 * math.sin(ang * 2 + 0.7)
        c, s = math.cos(ang), math.sin(ang)
        rings.append((
            bm.verts.new((c * r_in * wob, s * r_in * wob, 0.0)),
            bm.verts.new((c * r_out * wob, s * r_out * wob, 0.0)),
            bm.verts.new((c * r_out * wob, s * r_out * wob, h)),
            bm.verts.new((c * r_in * wob, s * r_in * wob, h)),
        ))

    for i in range(segs):
        a = rings[i]
        b = rings[(i + 1) % segs]
        for k in range(4):
            kn = (k + 1) % 4
            bm.faces.new((a[k], a[kn], b[kn], b[k]))

    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.012, segments=3, affect="EDGES")

    def color_fn(co: Vector, no: Vector):
        r = math.hypot(co.x, co.y)
        outer = (0.07, 0.06, 0.09)
        flesh = (0.14, 0.11, 0.13)
        c = outer if (r > 0.135 and abs(no.z) < 0.7) else flesh
        return rgb(*c)

    mat = make_vcol_material("Mat_Olive", roughness=0.42, coat=0.18, coat_roughness=0.36)
    return finalize_mesh("Topping_olive", bm, color_fn, mat, subsurf=1)


# ---------------------------------------------------------------------------
# 7. Red / Purple Onion Ring
# ---------------------------------------------------------------------------
def build_onion() -> bpy.types.Object:
    bm = bmesh.new()
    segs = 32
    arc = math.pi * 1.65
    r_in = 0.19
    r_out = 0.228
    h = 0.042

    rings = []
    for i in range(segs + 1):
        t = i / segs
        ang = t * arc
        c, s = math.cos(ang), math.sin(ang)
        z_off = 0.012 * math.sin(t * math.pi * 2.0)
        rings.append((
            bm.verts.new((c * r_in, s * r_in, z_off)),
            bm.verts.new((c * r_out, s * r_out, z_off)),
            bm.verts.new((c * r_out, s * r_out, z_off + h)),
            bm.verts.new((c * r_in, s * r_in, z_off + h)),
        ))

    for i in range(segs):
        a = rings[i]
        b = rings[i + 1]
        for k in range(4):
            kn = (k + 1) % 4
            bm.faces.new((a[k], a[kn], b[kn], b[k]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])

    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.008, segments=2, affect="EDGES")

    def color_fn(co: Vector, _no: Vector):
        r = math.hypot(co.x, co.y)
        t = max(0.0, min(1.0, (r - r_in) / (r_out - r_in)))
        inner_white = (0.94, 0.88, 0.92)
        outer_purple = (0.48, 0.12, 0.34)
        return rgb(*lerp_rgb(inner_white, outer_purple, t ** 1.6))

    mat = make_vcol_material("Mat_Onion", roughness=0.52, coat=0.12, subsurface=0.15)
    return finalize_mesh("Topping_onion", bm, color_fn, mat, subsurf=1)


# ---------------------------------------------------------------------------
# 8. Curled Roasted Tail-On Shrimp (True 3D C-Curve Segmented Body!)
# ---------------------------------------------------------------------------
def build_shrimp() -> bpy.types.Object:
    bm = bmesh.new()
    segs_along = 26
    segs_radial = 16
    rings = []

    for i in range(segs_along + 1):
        t = i / segs_along  # 0 = thick head end, 1 = tapered tail tip
        # C-curve path in XY plane
        ang = -0.5 + t * (math.pi * 1.48)
        path_r = 0.165 - 0.03 * t
        cx = math.cos(ang) * path_r
        cy = math.sin(ang) * path_r

        # Tangent & radial frame
        tx = -math.sin(ang)
        ty = math.cos(ang)
        nx = math.cos(ang)
        ny = math.sin(ang)

        # Segmented plump radius tapering toward tail + fan flare at very end
        base_rad = 0.095 * ((1.0 - t * 0.72) ** 0.75)
        if t < 0.08:
            base_rad *= (t / 0.08) ** 0.4 + 0.15
        seg_rib = 1.0 + 0.09 * math.sin(t * math.pi * 11.0)
        rad_h = base_rad * seg_rib * 0.76
        rad_w = base_rad * seg_rib * 1.08

        # Tail fan flare
        if t > 0.86:
            ft = (t - 0.86) / 0.14
            rad_w *= 1.0 + ft * 1.4
            rad_h *= 1.0 - ft * 0.65

        # Ground shrimp belly snugly onto z=0 so it never floats above the pizza!
        cz = rad_h * 0.82 + 0.012 * math.sin(t * math.pi)

        ring = []
        for j in range(segs_radial):
            phi = (j / segs_radial) * math.tau
            px = cx + nx * (math.cos(phi) * rad_w)
            py = cy + ny * (math.cos(phi) * rad_w)
            pz = cz + math.sin(phi) * rad_h
            ring.append(bm.verts.new((px, py, pz)))
        rings.append(ring)

    for i in range(segs_along):
        for j in range(segs_radial):
            jn = (j + 1) % segs_radial
            bm.faces.new((rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j]))

    # Cap ends
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])

    def color_fn(co: Vector, no: Vector):
        ang = math.atan2(co.y, co.x)
        # Coral orange outer back + creamy peach belly + red-orange tail bands
        band = math.sin(ang * 5.5) * 0.5 + 0.5
        outer_back = (0.94, 0.36, 0.18)
        flesh = (0.98, 0.82, 0.72)
        char_tip = (0.76, 0.22, 0.10)
        r = math.hypot(co.x, co.y)
        t_back = max(0.0, min(1.0, (r - 0.11) / 0.14 + no.z * 0.35))
        c = lerp_rgb(flesh, outer_back, t_back * (0.45 + 0.55 * band))
        if co.z > 0.095:
            c = lerp_rgb(c, char_tip, 0.25)
        return rgb(*c)

    mat = make_vcol_material("Mat_Shrimp", roughness=0.48, coat=0.18, coat_roughness=0.38, subsurface=0.15)
    return finalize_mesh("Topping_shrimp", bm, color_fn, mat, subsurf=1)


# ---------------------------------------------------------------------------
# 9. Folded Smoked Ham Ribbon
# ---------------------------------------------------------------------------
def build_ham() -> bpy.types.Object:
    bm = bmesh.new()
    nx, ny = 14, 10
    w, d = 0.44, 0.30
    thick = 0.022

    top_grid = []
    bot_grid = []
    for ix in range(nx + 1):
        u = ix / nx - 0.5
        t_row, b_row = [], []
        for iy in range(ny + 1):
            v = iy / ny - 0.5
            # Soft rounded rectangle
            x = u * w * (1.0 - 0.14 * (v * 2) ** 2)
            y = v * d * (1.0 - 0.10 * (u * 2) ** 2)
            # Natural wavy fold
            z = 0.042 * math.sin(u * math.pi * 2.2) * math.cos(v * math.pi * 0.9) + 0.03
            b_row.append(bm.verts.new((x, y, z)))
            t_row.append(bm.verts.new((x, y, z + thick)))
        top_grid.append(t_row)
        bot_grid.append(b_row)

    for ix in range(nx):
        for iy in range(ny):
            bm.faces.new((top_grid[ix][iy], top_grid[ix + 1][iy],
                          top_grid[ix + 1][iy + 1], top_grid[ix][iy + 1]))
            bm.faces.new((bot_grid[ix][iy], bot_grid[ix][iy + 1],
                          bot_grid[ix + 1][iy + 1], bot_grid[ix + 1][iy]))

    # Side walls
    for ix in range(nx):
        bm.faces.new((bot_grid[ix][0], bot_grid[ix + 1][0], top_grid[ix + 1][0], top_grid[ix][0]))
        bm.faces.new((bot_grid[ix + 1][ny], bot_grid[ix][ny], top_grid[ix][ny], top_grid[ix + 1][ny]))
    for iy in range(ny):
        bm.faces.new((bot_grid[0][iy + 1], bot_grid[0][iy], top_grid[0][iy], top_grid[0][iy + 1]))
        bm.faces.new((bot_grid[nx][iy], bot_grid[nx][iy + 1], top_grid[nx][iy + 1], top_grid[nx][iy]))

    def color_fn(co: Vector, _no: Vector):
        n = noise.noise(co * 18.0) * 0.5 + 0.5
        pink = (0.86, 0.48, 0.47)
        deep = (0.72, 0.34, 0.34)
        fat = (0.96, 0.88, 0.84)
        c = lerp_rgb(deep, pink, n)
        if co.y > 0.11:
            c = lerp_rgb(c, fat, min(1.0, (co.y - 0.11) / 0.04))
        return rgb(*c)

    mat = make_vcol_material("Mat_Ham", roughness=0.62, coat=0.08, subsurface=0.10)
    return finalize_mesh("Topping_ham", bm, color_fn, mat, subsurf=1)


# ---------------------------------------------------------------------------
# 10. Golden Caramelized Pineapple Wedge
# ---------------------------------------------------------------------------
def build_pineapple() -> bpy.types.Object:
    bm = bmesh.new()
    # Trapezoidal juicy chunk
    pts = [
        (-0.10, -0.14),
        (0.10, -0.14),
        (0.16, 0.13),
        (-0.16, 0.13),
    ]
    base = [bm.verts.new((x, y, 0.0)) for (x, y) in pts]
    face = bm.faces.new(base)
    ext = bmesh.ops.extrude_face_region(bm, geom=[face])
    top_v = [g for g in ext["geom"] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=top_v, vec=(0.0, 0.0, 0.088))
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.018, segments=3, affect="EDGES")

    def color_fn(co: Vector, _no: Vector):
        n = noise.noise(Vector((co.x * 26.0, co.y * 8.0, co.z * 14.0))) * 0.5 + 0.5
        gold = (0.97, 0.78, 0.16)
        deep = (0.88, 0.62, 0.09)
        caramel = (0.62, 0.32, 0.06)
        c = lerp_rgb(deep, gold, n)
        if co.z > 0.072 and abs(co.y) > 0.09:
            c = lerp_rgb(c, caramel, 0.55)
        return rgb(*c)

    mat = make_vcol_material("Mat_Pineapple", roughness=0.44, coat=0.18, coat_roughness=0.36, subsurface=0.18)
    return finalize_mesh("Topping_pineapple", bm, color_fn, mat, subsurf=1)


# ---------------------------------------------------------------------------
# 11. Fresh Italian Sweet Basil Leaf (Cupped Blade + Central Vein)
# ---------------------------------------------------------------------------
def build_basil() -> bpy.types.Object:
    bm = bmesh.new()
    nu, nv = 14, 10
    length = 0.44
    max_w = 0.27
    thick = 0.009

    top_g, bot_g = [], []
    for iu in range(nu + 1):
        u = iu / nu  # 0 = stem base, 1 = leaf tip
        width_profile = math.sin(u * math.pi) ** 0.78 * (1.0 - 0.18 * u)
        t_row, b_row = [], []
        for iv in range(nv + 1):
            v = (iv / nv) * 2.0 - 1.0  # -1 .. +1 across width
            x = (u - 0.5) * length
            y = v * (max_w * 0.5) * width_profile
            # Natural basil cupping (edges curl gently upward, slight arch along length)
            arch = 0.045 * math.sin(u * math.pi)
            cup = 0.032 * (v * v) * width_profile
            vein = -0.008 * math.exp(-((v * 5.0) ** 2)) * width_profile
            z = arch + cup + vein
            b_row.append(bm.verts.new((x, y, z)))
            t_row.append(bm.verts.new((x, y, z + thick)))
        top_g.append(t_row)
        bot_g.append(b_row)

    for iu in range(nu):
        for iv in range(nv):
            bm.faces.new((top_g[iu][iv], top_g[iu + 1][iv], top_g[iu + 1][iv + 1], top_g[iu][iv + 1]))
            bm.faces.new((bot_g[iu][iv], bot_g[iu][iv + 1], bot_g[iu + 1][iv + 1], bot_g[iu + 1][iv]))

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0008)

    def color_fn(co: Vector, _no: Vector):
        vein_t = math.exp(-((co.y * 28.0) ** 2))
        n = noise.noise(co * 18.0) * 0.5 + 0.5
        leaf_dark = (0.09, 0.34, 0.09)
        leaf_bright = (0.18, 0.52, 0.14)
        vein_col = (0.34, 0.64, 0.22)
        c = lerp_rgb(leaf_dark, leaf_bright, n)
        c = lerp_rgb(c, vein_col, vein_t * 0.45)
        return rgb(*c)

    mat = make_vcol_material("Mat_Basil", roughness=0.68, coat=0.06, subsurface=0.12)
    return finalize_mesh("Topping_basil", bm, color_fn, mat, subsurf=1)


# ---------------------------------------------------------------------------
# 12. Melted Bubbling Mozzarella Puddle (Replaces ugly spheres!)
# ---------------------------------------------------------------------------
def build_extra_cheese() -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=0.22)
    for v in bm.verts:
        # Organic melted puddle silhouette (irregular lobes, flat bottom, bubbling top)
        ang = math.atan2(v.co.y, v.co.x)
        lobe = 1.0 + 0.24 * math.sin(ang * 3.0 + 0.6) + 0.14 * math.cos(ang * 5.0 - 0.4)
        v.co.x *= lobe * 1.15
        v.co.y *= lobe * 0.95
        if v.co.z < 0:
            v.co.z *= 0.08
        else:
            bubble = max(0.0, noise.noise(v.co * 11.0 + Vector((1.7, 0.9, 2.3)))) * 0.055
            v.co.z = v.co.z * 0.22 + bubble

    def color_fn(co: Vector, _no: Vector):
        # Creamy ivory mozzarella with golden-brown oven-toasted blisters on peaks
        cream = (0.98, 0.93, 0.78)
        golden = (0.86, 0.62, 0.24)
        blister = (0.58, 0.30, 0.09)
        h_norm = max(0.0, min(1.0, (co.z - 0.025) / 0.055))
        n = noise.noise(co * 16.0) * 0.5 + 0.5
        c = lerp_rgb(cream, golden, (h_norm * n) ** 1.3)
        if h_norm > 0.72 and n > 0.58:
            c = lerp_rgb(c, blister, min(1.0, (h_norm - 0.72) * 3.2))
        return rgb(*c)

    mat = make_vcol_material("Mat_ExtraCheese", roughness=0.46, coat=0.18, coat_roughness=0.38, subsurface=0.18)
    return finalize_mesh("Topping_extra_cheese", bm, color_fn, mat, subsurf=1)


# ---------------------------------------------------------------------------
# 13. Artisan Beveled Wooden Serving Peel (Replaces raw Cylinder + Box!)
# ---------------------------------------------------------------------------
def build_wooden_peel() -> bpy.types.Object:
    bm = bmesh.new()
    # Continuous smooth paddle + tapered handle outline in XY plane
    # Note: In Blender +Y maps to -Z in Three.js, so handle along -Y maps to +Z (front) in Three.js!
    paddle_r = 2.52
    pts = []
    # Main circular paddle arc (leave gap at -Y for ergonomic tapered handle)
    handle_half_neck = 0.42
    neck_angle = math.asin(handle_half_neck / paddle_r)  # ~0.167 rad
    start_ang = -math.pi * 0.5 + neck_angle
    end_ang = math.pi * 1.5 - neck_angle
    arc_segs = 56
    for i in range(arc_segs + 1):
        ang = start_ang + (i / arc_segs) * (end_ang - start_ang)
        pts.append((math.cos(ang) * paddle_r, math.sin(ang) * paddle_r))

    # Ergonomic tapered handle extending toward -Y (becomes +Z in Three.js!)
    pts.extend([
        (-0.36, -2.72),
        (-0.28, -3.15),
        (-0.30, -3.55),
        (-0.22, -3.72),
        (0.0, -3.78),
        (0.22, -3.72),
        (0.30, -3.55),
        (0.28, -3.15),
        (0.36, -2.72),
    ])

    verts = [bm.verts.new((x, y, 0.0)) for (x, y) in pts]
    face = bm.faces.new(verts)
    ext = bmesh.ops.extrude_face_region(bm, geom=[face])
    top_v = [g for g in ext["geom"] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=top_v, vec=(0.0, 0.0, 0.13))

    # Chamfer / bevel the board edges nicely
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.028, segments=3, affect="EDGES")

    # Subdivide top & bottom faces slightly by triangulating/remeshing? Better: poke/subdivide for wood grain vertex colors
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    # Refine long edges so wood grain vertex colors look crisp
    for _ in range(3):
        long_edges = [e for e in bm.edges if e.calc_length() > 0.28]
        if not long_edges:
            break
        bmesh.ops.subdivide_edges(bm, edges=long_edges, cuts=1, use_grid_fill=True)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("Peel_Wood")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("Peel_Wood", mesh)
    bpy.context.collection.objects.link(obj)

    # Position so top surface of peel is at Z = -0.005 (pizza sits cleanly at Z=0!)
    # Keep X=0, Y=0 centered on the circular paddle (NOT including handle offset!)
    max_z = max(v.co.z for v in mesh.vertices)
    for v in mesh.vertices:
        v.co.z -= (max_z + 0.004)
    mesh.update()

    # Smooth shading on curved bevel, crisp flat top/bottom via Edge Split (zero crease artifacts!)
    for poly in mesh.polygons:
        poly.use_smooth = True
    edge_split = obj.modifiers.new("EdgeSplit", "EDGE_SPLIT")
    edge_split.split_angle = math.radians(28.0)
    edge_split.use_edge_angle = True
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=edge_split.name)
    obj.select_set(False)
    mesh = obj.data

    col_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            co = mesh.vertices[mesh.loops[loop_idx].vertex_index].co
            # Warm acacia/walnut wood plank grain along Y axis
            grain = math.sin(co.x * 18.0 + noise.noise(Vector((co.x * 1.8, co.y * 0.45, 0.0))) * 4.5) * 0.5 + 0.5
            plank = ((int(math.floor((co.x + 3.0) / 0.85)) % 3) - 1) * 0.045
            dark_wood = (0.25 + plank, 0.14 + plank * 0.5, 0.07)
            light_wood = (0.45 + plank, 0.27 + plank * 0.5, 0.14)
            c = lerp_rgb(dark_wood, light_wood, grain)
            col_attr.data[loop_idx].color = rgb(*c)

    mat = make_vcol_material("Mat_WoodPeel", roughness=0.78, coat=0.05, coat_roughness=0.55)
    obj.data.materials.append(mat)
    return obj


# ---------------------------------------------------------------------------
# 14. Brushed Dark-Steel Italian Pizza Baking Pan (La Luminara studio style)
# ---------------------------------------------------------------------------
def build_metal_pan() -> bpy.types.Object:
    bm = bmesh.new()
    segs = 72
    r_inner = 2.04
    r_rim_in = 2.08
    r_rim_out = 2.19
    h_base = 0.055
    h_rim = 0.105

    # Profile of a rolled-lip circular baking pan
    profile = [
        (0.0, 0.0),
        (r_inner, 0.0),
        (r_rim_out, 0.015),
        (r_rim_out, h_rim * 0.85),
        (r_rim_in + 0.04, h_rim),
        (r_rim_in, h_rim * 0.82),
        (r_inner, h_base),
        (0.0, h_base),
    ]

    rings = []
    for (rad, z) in profile:
        if rad <= 0.0001:
            v = bm.verts.new((0.0, 0.0, z))
            rings.append([v] * segs)
        else:
            ring = []
            for i in range(segs):
                ang = (i / segs) * math.tau
                ring.append(bm.verts.new((math.cos(ang) * rad, math.sin(ang) * rad, z)))
            rings.append(ring)

    for p_i in range(len(profile) - 1):
        r0 = rings[p_i]
        r1 = rings[p_i + 1]
        for i in range(segs):
            inext = (i + 1) % segs
            verts = [r0[i], r0[inext], r1[inext], r1[i]]
            # Deduplicate pole vertices
            uniq = []
            for v in verts:
                if v not in uniq:
                    uniq.append(v)
            if len(uniq) >= 3:
                try:
                    bm.faces.new(uniq)
                except ValueError:
                    pass

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("Pan_Metal")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("Pan_Metal", mesh)
    bpy.context.collection.objects.link(obj)

    # Seat inner pan surface right at Z = -0.004 so pizza rests cleanly inside
    for v in mesh.vertices:
        v.co.z -= (h_base + 0.004)
    mesh.update()

    for poly in mesh.polygons:
        poly.use_smooth = True
    edge_split = obj.modifiers.new("EdgeSplit", "EDGE_SPLIT")
    edge_split.split_angle = math.radians(32.0)
    edge_split.use_edge_angle = True
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=edge_split.name)
    obj.select_set(False)
    mesh = obj.data

    col_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            co = mesh.vertices[mesh.loops[loop_idx].vertex_index].co
            r = math.hypot(co.x, co.y)
            brushed = math.sin(r * 45.0) * 0.025 + noise.noise(co * 6.0) * 0.02
            base = 0.16 + brushed + (0.06 if r > r_inner else 0.0)
            col_attr.data[loop_idx].color = rgb(base, base * 0.98, base * 0.96)

    mat = make_vcol_material("Mat_MetalPan", roughness=0.36, metallic=0.82, coat=0.18, coat_roughness=0.3)
    obj.data.materials.append(mat)
    return obj


# ---------------------------------------------------------------------------
# 15 & 16. Hinged Kraft Cardboard Pizza Box (Base + Lid for Bake & Box 3D!)
# ---------------------------------------------------------------------------
def build_pizza_box() -> tuple[bpy.types.Object, bpy.types.Object]:
    half = 2.28
    wall_h = 0.56
    thick = 0.045

    def make_kraft_box_part(name: str, is_lid: bool) -> bpy.types.Object:
        bm = bmesh.new()
        if not is_lid:
            # Bottom plate
            bmesh.ops.create_cube(
                bm,
                size=1.0,
                matrix=Matrix.Translation((0.0, 0.0, -thick * 0.5))
                @ Matrix.Diagonal((half * 2, half * 2, thick, 1.0)),
            )
            # 4 side walls
            wall_specs = [
                ((0.0, half - thick * 0.5, wall_h * 0.5), (half * 2, thick, wall_h)),
                ((0.0, -half + thick * 0.5, wall_h * 0.5), (half * 2, thick, wall_h)),
                ((half - thick * 0.5, 0.0, wall_h * 0.5), (thick, half * 2, wall_h)),
                ((-half + thick * 0.5, 0.0, wall_h * 0.5), (thick, half * 2, wall_h)),
            ]
            for pos, scl in wall_specs:
                bmesh.ops.create_cube(
                    bm,
                    size=1.0,
                    matrix=Matrix.Translation(pos) @ Matrix.Diagonal((scl[0], scl[1], scl[2], 1.0)),
                )
        else:
            # Lid with pivot at back hinge (Y = +half in Blender -> -Z back in Three.js!)
            # Shift vertices so hinge sits at local (0, 0, 0) and lid extends toward -Y (front)
            lid_half = half + 0.02
            lip_h = 0.14
            bmesh.ops.create_cube(
                bm,
                size=1.0,
                matrix=Matrix.Translation((0.0, -lid_half, thick * 0.5))
                @ Matrix.Diagonal((lid_half * 2, lid_half * 2, thick, 1.0)),
            )
            # Front & side tuck flaps
            flaps = [
                ((0.0, -lid_half * 2 + thick * 0.5, -lip_h * 0.5), (lid_half * 2, thick, lip_h)),
                ((lid_half - thick * 0.5, -lid_half, -lip_h * 0.5), (thick, lid_half * 2, lip_h)),
                ((-lid_half + thick * 0.5, -lid_half, -lip_h * 0.5), (thick, lid_half * 2, lip_h)),
            ]
            for pos, scl in flaps:
                bmesh.ops.create_cube(
                    bm,
                    size=1.0,
                    matrix=Matrix.Translation(pos) @ Matrix.Diagonal((scl[0], scl[1], scl[2], 1.0)),
                )

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
        bm.free()

        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        if not is_lid:
            for v in mesh.vertices:
                v.co.z -= 0.012
            mesh.update()
        else:
            # Place hinge at back edge top of box (Y = +half, Z = wall_h)
            obj.location = (0.0, half, wall_h - 0.012)

        col_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
        for poly in mesh.polygons:
            for loop_idx in poly.loop_indices:
                co = mesh.vertices[mesh.loops[loop_idx].vertex_index].co
                n = noise.noise(co * 6.5) * 0.5 + 0.5
                # Warm artisan kraft cardboard + subtle red brand stripe on lid top
                kraft_a = (0.68, 0.52, 0.35)
                kraft_b = (0.58, 0.43, 0.28)
                c = lerp_rgb(kraft_b, kraft_a, n)
                if is_lid and abs(co.x) < 0.72 and abs(co.y + half) < 0.22 and co.z > 0.01:
                    c = (0.76, 0.14, 0.10)  # UnoPizza red stamp band on lid
                col_attr.data[loop_idx].color = rgb(*c)

        mat = make_vcol_material(f"Mat_{name}", roughness=0.86, coat=0.02)
        obj.data.materials.append(mat)
        return obj

    return make_kraft_box_part("PizzaBox_Base", False), make_kraft_box_part("PizzaBox_Lid", True)


# ---------------------------------------------------------------------------
# Build All + Export GLB + Render Verification Preview
# ---------------------------------------------------------------------------
def main() -> None:
    random.seed(42)
    clear_scene()

    box_base, box_lid = build_pizza_box()
    assets = [
        build_pepperoni(),
        build_sausage(),
        build_mushroom(),
        build_bell_pepper("Topping_bell_pepper", is_red=False),
        build_bell_pepper("Topping_bell_pepper_red", is_red=True),
        build_olive(),
        build_onion(),
        build_shrimp(),
        build_ham(),
        build_pineapple(),
        build_basil(),
        build_extra_cheese(),
        build_wooden_peel(),
        build_metal_pan(),
        box_base,
        box_lid,
    ]

    # Save editable .blend source with all assets at origin (ready for GLB export)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_OUT))

    # Export clean modular GLB (all objects at origin so Three.js can clone each by name!)
    bpy.ops.export_scene.gltf(
        filepath=str(GLB_OUT),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_texcoords=True,
        export_materials="EXPORT",
    )

    # Arrange toppings in a neat showcase grid on top of the peel ONLY for the verification render
    toppings = [a for a in assets if a.name.startswith("Topping_")]
    cols = 4
    spacing = 0.88
    for idx, obj in enumerate(toppings):
        r = idx // cols
        c = idx % cols
        obj.location = ((c - (cols - 1) / 2.0) * spacing, (1.0 - r) * spacing, 0.01)

    # Studio lighting & camera for preview PNG
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.render.resolution_x = 960
    scene.render.resolution_y = 640
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(PREVIEW_OUT)

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.04, 0.025, 0.02, 1.0)
        bg.inputs["Strength"].default_value = 0.8

    # Key + Rim lights
    key_data = bpy.data.lights.new("KeyLight", type="AREA")
    key_data.energy = 320
    key_data.size = 3.5
    key_data.color = (1.0, 0.94, 0.86)
    key_obj = bpy.data.objects.new("KeyLight", key_data)
    bpy.context.collection.objects.link(key_obj)
    key_obj.location = (3.0, -3.2, 4.5)
    key_obj.rotation_euler = Euler((math.radians(42), 0.0, math.radians(40)), "XYZ")

    rim_data = bpy.data.lights.new("RimLight", type="AREA")
    rim_data.energy = 160
    rim_data.size = 2.5
    rim_data.color = (1.0, 0.72, 0.45)
    rim_obj = bpy.data.objects.new("RimLight", rim_data)
    bpy.context.collection.objects.link(rim_obj)
    rim_obj.location = (-3.2, 3.0, 2.8)
    rim_obj.rotation_euler = Euler((math.radians(-48), 0.0, math.radians(-135)), "XYZ")

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 45
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (0.0, -4.6, 3.6)
    direction = Vector((0.0, -0.2, 0.0)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    bpy.ops.render.render(write_still=True)

    size_kb = os.path.getsize(GLB_OUT) / 1024.0
    print(f"BUILT_OK: {len(assets)} assets | GLB={GLB_OUT} ({size_kb:.1f} KB) | PREVIEW={PREVIEW_OUT}")


if __name__ == "__main__":
    main()
