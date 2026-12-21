"""Render the colour parts with Blender (bpy). Usage: python3 render.py outdir prefix"""
import sys, math, os
import bpy
from mathutils import Vector
out, prefix = sys.argv[1], sys.argv[2]
views = sys.argv[3].split(",") if len(sys.argv) > 3 else ["hero", "top", "low"]
COL = {"snow": (0.80, 0.80, 0.78), "green": (0.02, 0.36, 0.09), "blue": (0.01, 0.13, 0.55), "red": (0.62, 0.03, 0.03), "black": (0.012, 0.012, 0.012)}
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 96; sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = 1800, 1200
TRANSPARENT = os.environ.get("FL_TRANSPARENT") == "1"
sc.render.film_transparent = TRANSPARENT
sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"
for name, rgb in COL.items():
    p = os.path.join(out, f"{name}.stl")
    if not os.path.exists(p): continue
    bpy.ops.wm.stl_import(filepath=p)
    ob = bpy.context.selected_objects[0]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = 0.55 if name != "snow" else 0.7
    b.inputs["Specular IOR Level"].default_value = 0.35
    ob.data.materials.append(m)
    for poly in ob.data.polygons: poly.use_smooth = False
# ground
bpy.ops.mesh.primitive_plane_add(size=3000, location=(80, 80, -0.01))
g = bpy.data.materials.new("ground"); g.use_nodes = True
g.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.46, 0.50, 0.55, 1)
g.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.9
bpy.context.object.data.materials.append(g)
bpy.context.object.is_shadow_catcher = TRANSPARENT
# world + lights
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.62, 0.68, 0.76, 1)
w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.35
sun = bpy.data.lights.new("sun", "SUN"); sun.energy = 4.5; sun.angle = math.radians(4)
so = bpy.data.objects.new("sun", sun); sc.collection.objects.link(so)
so.rotation_euler = (math.radians(62), 0, math.radians(-58))
cam = bpy.data.cameras.new("cam"); co = bpy.data.objects.new("cam", cam); sc.collection.objects.link(co); sc.camera = co
snow = bpy.data.objects.get("snow")
bb = [snow.matrix_world @ Vector(c) for c in snow.bound_box]
W = max(v.x for v in bb); D = max(v.y for v in bb); Ht = max(v.z for v in bb)
target = Vector((W / 2, D * 0.5, Ht * 0.3))
def shoot(name, loc, lens=60, tgt=target):
    co.location = Vector(loc); cam.lens = lens
    d = tgt - co.location; co.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = os.path.join(out, f"{prefix}_{name}{'_alpha' if TRANSPARENT else ''}.png"); bpy.ops.render.render(write_still=True)
cam.dof.use_dof = False
if "hero" in views: shoot("hero", (W / 2 - W * 1.02, -D * 1.05, D * 1.0), 50 if not TRANSPARENT else 44)
if "top" in views:
    cam.type = "ORTHO"; cam.ortho_scale = max(W * 1.5, D) * 1.06; shoot("top", (W / 2, D / 2, 400), tgt=Vector((W / 2, D / 2, 0))); cam.type = "PERSP"
if "low" in views: shoot("low", (W * 0.75, -D * 0.35, Ht * 0.55), 32, Vector((W * 0.45, D * 0.6, Ht * 0.45)))
