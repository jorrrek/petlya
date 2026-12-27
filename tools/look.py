# Renders a quick contact sheet of downloaded models so they can be judged by eye.
# blender -b --factory-startup --python tools/look.py -- out.png a.glb b.glb ...
import sys
import bpy
from mathutils import Vector

out, *files = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
x = 0.0
tallest = 0.0
for path in files:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in new if o.type == "MESH" for c in o.bound_box]
    lo = Vector(min(p[i] for p in pts) for i in range(3))
    hi = Vector(max(p[i] for p in pts) for i in range(3))
    tris = sum(len(p.vertices) - 2 for o in new if o.type == "MESH" for p in o.data.polygons)
    print("SIZE", path.split("/")[-1], [round(v, 2) for v in lo], [round(v, 2) for v in hi], "tris", tris)
    for o in new:
        if o.parent is None:
            o.location.x += x - lo.x
    x += hi.x - lo.x + 0.4
    tallest = max(tallest, hi.z)

sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 3
sun.rotation_euler = (0.8, 0.2, 0.5)
scene.collection.objects.link(sun)
scene.world = bpy.data.worlds.new("w")
scene.world.color = (0.35, 0.35, 0.38)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.type = "ORTHO"
cam.data.ortho_scale = x * 1.04
cam.location = (x / 2 - 0.2, -40, tallest / 2)
cam.rotation_euler = (1.5708, 0, 0)
import os
if os.environ.get("TILT"):
    a = 0.75
    from math import cos, sin
    cam.location = (x / 2 - 0.2, -40 * sin(a) , 40 * cos(a) + tallest / 2)
    cam.rotation_euler = (a, 0, 0)
scene.collection.objects.link(cam)
scene.camera = cam
scene.render.engine = "BLENDER_WORKBENCH"
scene.display.shading.color_type = "VERTEX" if any("assets" in f for f in files) else "MATERIAL"
scene.render.resolution_x = 1600
scene.render.resolution_y = max(300, min(900, int(1600 * tallest * 1.15 / (x * 1.04))))
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
