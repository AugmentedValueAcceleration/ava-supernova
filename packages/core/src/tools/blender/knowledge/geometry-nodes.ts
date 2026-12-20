import type { KnowledgePack } from './types.js';

export const GEOMETRY_NODES: KnowledgePack = {
  id: 'geometry-nodes',
  title: 'Geometry Nodes',
  about: 'building a node group from Python, the Nodes modifier and its inputs, fields, attributes and domains, instances and Realize Instances, reading and applying the result',
  text: `
## Building a node group from Python
A node group is data: \`tree = bpy.data.node_groups.new('Scatter', 'GeometryNodeTree')\`. A new tree is EMPTY (tried: 0 nodes, 0 sockets). It has no Group Input, no Group Output and no Geometry socket until you make them.
- Sockets go on the tree's **interface**: \`tree.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')\`, and the same with \`in_out='OUTPUT'\`. Other types: \`NodeSocketInt\`, \`NodeSocketFloat\`, \`NodeSocketVector\`, \`NodeSocketObject\`, \`NodeSocketMaterial\`.
- Each socket gets an **identifier** (\`Socket_0\`, \`Socket_1\`, … tried) that is not its name. Keep the returned socket and use \`sock.identifier\`; do not guess the number.
- Then add the two nodes that show the interface: \`tree.nodes.new('NodeGroupInput')\` and \`tree.nodes.new('NodeGroupOutput')\`. Their sockets are named after the interface sockets (\`gi.outputs['Count']\`).
- Link with \`tree.links.new(from_socket, to_socket)\`. Pick sockets by name, not number: node sockets change between versions.
Node type names tried in 5.3: \`GeometryNodeMeshGrid\` (inputs Size X, Size Y, Vertices X, Vertices Y), \`GeometryNodeMeshCube\`, \`GeometryNodeInstanceOnPoints\` (Points, Selection, Instance, Pick Instance, Instance Index, Rotation, Scale), \`GeometryNodeRealizeInstances\`, \`GeometryNodeSetPosition\` (Geometry, Selection, Position, Offset), \`GeometryNodeInputPosition\`, \`GeometryNodeStoreNamedAttribute\`, \`ShaderNodeSeparateXYZ\`, \`ShaderNodeCombineXYZ\`. Read a node's sockets before you link: \`[s.name for s in node.inputs]\`.

## The Nodes modifier, and setting its inputs (changed in 5.3)
\`mod = ob.modifiers.new('Scatter', 'NODES'); mod.node_group = tree\`. The modifier's input geometry is the object's own mesh; what reaches the Group Output is what the object shows.
**The old way of setting an input is gone.** \`mod['Socket_2'] = 4\` fails in 5.3 with "id properties not supported for this type" (tried). The inputs now live on \`mod.properties.inputs\`, one struct per input socket, by identifier:
- \`getattr(mod.properties.inputs, sock.identifier).value = 4\` (tried: the grid went from 3×3 to 5×5).
- Each one also has \`.type\`: \`'VALUE'\` or \`'ATTRIBUTE'\` (read the input from a named attribute; then set \`.attribute_name\`).
- The value is typed: a string into an int input is refused. The socket's \`min_value\` is NOT enforced from Python (tried: 0 went into a Count whose min was 1, and the grid became empty).
- Changing the interface socket's \`default_value\` later does not change a modifier that already exists (tried).

## Fields: one wire, a value per element
Most wires in Geometry Nodes carry a **field**: not one number, but a recipe evaluated once per element of the geometry it is used on. The node that uses it decides the **context**: which geometry and which domain.
- Tried: Position → Separate XYZ (X) → Combine XYZ (Z) → Set Position's Offset lifted each vertex of a grid by its own x. One wire, nine different offsets.
- The same field means different things on different domains: Position read on the FACE domain is each face's centre (tried: a 3×3 grid's four faces got x = ±0.5, the vertices got -1, 0, 1). The node's domain setting decides it, not the wire. The manual (Attributes page): values move between domains by simple averages, except booleans.
- The manual (Fields page): nodes with diamond sockets are field nodes; a round socket takes a single value.

## Attributes and domains
An attribute is a named value on every element of one **domain**: \`POINT\`, \`EDGE\`, \`FACE\`, \`CORNER\` (one per face corner: UVs live here), plus \`CURVE\`, \`INSTANCE\` and \`LAYER\` (tried, the domain list in 5.3).
- Store Named Attribute writes one: set \`node.data_type\` (\`FLOAT\`, \`INT\`, \`FLOAT_VECTOR\`, \`FLOAT_COLOR\`, \`BOOLEAN\`…) and \`node.domain\`, and its \`Name\` input.
- The attribute exists only on the **evaluated** mesh: tried, \`ev.data.attributes['height']\` was there with nine values, the original \`ob.data.attributes\` had none. Apply the modifier and it becomes real (tried: still there after applying).
- Names starting with a dot (\`.edge_verts\`, \`.corner_vert\`) are Blender's own; leave them alone.
- The manual (Attributes page): named attributes are also used by shaders, painting and UV mapping, so a stored \`height\` can be read by a material. A UV map is a \`CORNER\` attribute (tried: a new UV map showed up in \`me.attributes\` on CORNER).

## Instances are not real geometry
Instance on Points puts a **reference** to one mesh on every point. The manual (Performance page): instancing is significantly more efficient than duplicating geometry. But until you realise them, **the instances are not in the mesh**:
- Tried: nine cubes instanced on a grid. The evaluated mesh had **0 vertices** (\`ev.data.vertices\`), and \`ev.to_mesh()\` gave 0. The cubes were only in \`depsgraph.object_instances\` (9 with \`is_instance\`).
- Through Realize Instances the evaluated mesh had **72 vertices** (9 × 8) and no instances.
- Applying the modifier while it outputs only instances **fails**: "Evaluated geometry from modifier does not contain a mesh" (tried). Realise first.
- A Subdivision modifier after an instances-only Nodes modifier got 0 vertices to work on (tried). Modifiers below it see only real geometry.
- glTF export **dropped** the instanced mesh ("has no primitives and will be omitted", tried) unless \`export_gn_mesh=True\` (an experimental option; with it the file had 10 nodes and the mesh). OBJ export did write all 72 vertices (tried). For a game asset, realise the instances, check the vertex count, then export.

## Reading and applying the result
- Read what the modifier makes: \`ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())\`, then \`ev.data.vertices\`, \`ev.data.attributes\`. After changing an input, get the depsgraph again before reading.
- Make it permanent: \`with bpy.context.temp_override(object=ob, active_object=ob): bpy.ops.object.modifier_apply(modifier='Scatter')\` (tried headless: the mesh got the nine vertices and the stored attribute, the modifier was gone).
- Applying is one-way. Keep the node group (it stays in \`bpy.data.node_groups\`) or a copy of the object if you may need to change it.

## Performance traps
- The manual's advice (Performance page): keep things as instances as long as you can and realise late; Realize Instances on thousands of copies makes all of that geometry real at once.
- The modifier re-runs on every depsgraph update. A heavy tree on a visible object slows every step after it; hide it in the viewport (\`mod.show_viewport = False\`) while you work on something else.
- Big grids grow as the square: Vertices X and Y of 1,000 each is a million points. Start small, measure, then raise.

## How to check
- \`ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()); len(ev.data.vertices)\`: 0 with something on screen means instances.
- \`dg = bpy.context.evaluated_depsgraph_get(); sum(1 for i in dg.object_instances if i.is_instance)\`: how many instances.
- \`[(a.name, a.domain, a.data_type) for a in ev.data.attributes]\`: what was stored, and where.
- \`[(s.name, s.identifier) for s in tree.interface.items_tree]\` and \`getattr(mod.properties.inputs, ident).value\`: the inputs and what the modifier holds.
- \`list(mod.node_warnings)\` if the result is empty: the tree's own warnings.

## The manual
https://docs.blender.org/manual/en/5.3/modeling/modifiers/geometry_nodes.html
https://docs.blender.org/manual/en/5.3/modeling/geometry_nodes/fields.html
https://docs.blender.org/manual/en/5.3/modeling/geometry_nodes/attributes_reference.html
https://docs.blender.org/manual/en/5.3/modeling/geometry_nodes/instances.html
https://docs.blender.org/manual/en/5.3/modeling/geometry_nodes/attribute/store_named_attribute.html
https://docs.blender.org/manual/en/5.3/modeling/geometry_nodes/performance.html
`,
  checks: String.raw`
import os, tempfile, struct, json
fresh()
def base():
    me = bpy.data.meshes.new('base'); me.from_pydata([(0, 0, 0)], [], []); ob = bpy.data.objects.new('base', me)
    bpy.context.scene.collection.objects.link(ob); bpy.context.view_layer.objects.active = ob
    return ob
ev = lambda ob: ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
ob = base()
tree = bpy.data.node_groups.new('Scatter', 'GeometryNodeTree')
check('new tree is empty', len(tree.nodes) == 0 and len(tree.interface.items_tree) == 0)
tree.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
tree.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
cnt = tree.interface.new_socket('Count', in_out='INPUT', socket_type='NodeSocketInt'); cnt.default_value = 3; cnt.min_value = 1
check('socket identifiers are Socket_n', cnt.identifier == 'Socket_2', cnt.identifier)
N = tree.nodes.new; L = tree.links.new
gi = N('NodeGroupInput'); go = N('NodeGroupOutput'); grid = N('GeometryNodeMeshGrid'); inst = N('GeometryNodeInstanceOnPoints'); cube = N('GeometryNodeMeshCube'); real = N('GeometryNodeRealizeInstances')
check('grid sockets', [s.name for s in grid.inputs] == ['Size X', 'Size Y', 'Vertices X', 'Vertices Y'])
check('instance on points sockets', [s.name for s in inst.inputs][:3] == ['Points', 'Selection', 'Instance'])
check('group input shows interface names', 'Count' in gi.outputs)
L(gi.outputs['Count'], grid.inputs['Vertices X']); L(gi.outputs['Count'], grid.inputs['Vertices Y'])
cube.inputs['Size'].default_value = (0.2, 0.2, 0.2)
L(grid.outputs['Mesh'], inst.inputs['Points']); L(cube.outputs['Mesh'], inst.inputs['Instance']); L(inst.outputs['Instances'], go.inputs[0])
mod = ob.modifiers.new('Scatter', 'NODES'); mod.node_group = tree
try:
    mod[cnt.identifier] = 4; old = True
except TypeError:
    old = False
check('mod[identifier] = value fails in 5.3', not old)
dg = bpy.context.evaluated_depsgraph_get()
check('instances: evaluated mesh has 0 vertices', len(ob.evaluated_get(dg).data.vertices) == 0)
check('instances live in object_instances', sum(1 for i in dg.object_instances if i.is_instance) == 9)
m2 = ev(ob).to_mesh(); check('to_mesh of instances is empty', len(m2.vertices) == 0); ev(ob).to_mesh_clear()
sub = ob.modifiers.new('S', 'SUBSURF')
check('modifier after instances sees no mesh', len(ev(ob).data.vertices) == 0)
ob.modifiers.remove(sub)
with bpy.context.temp_override(object=ob, active_object=ob):
    try:
        bpy.ops.object.modifier_apply(modifier='Scatter'); applied = True
    except RuntimeError as e:
        applied = False; msg = str(e)
check('apply with only instances fails', not applied and 'does not contain a mesh' in msg)
d = tempfile.mkdtemp()
bpy.ops.object.select_all(action='SELECT')
def glb(path, gn):
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_gn_mesh=gn)
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; return json.loads(b[20:20 + n])
check('glTF drops instances by default', len(glb(os.path.join(d, 'a.glb'), False).get('meshes', [])) == 0)
check('glTF keeps them with export_gn_mesh', len(glb(os.path.join(d, 'b.glb'), True).get('meshes', [])) == 1)
p = os.path.join(d, 'a.obj'); bpy.ops.wm.obj_export(filepath=p, export_selected_objects=True)
check('OBJ writes instanced vertices', sum(1 for l in open(p) if l.startswith('v ')) == 72)
L(inst.outputs['Instances'], real.inputs[0]); L(real.outputs[0], go.inputs[0])
dg = bpy.context.evaluated_depsgraph_get()
check('realised: 9 cubes x 8 vertices', len(ob.evaluated_get(dg).data.vertices) == 72)
check('realised: no instances left', sum(1 for i in dg.object_instances if i.is_instance) == 0)
s = getattr(mod.properties.inputs, cnt.identifier)
check('input type VALUE or ATTRIBUTE', s.type == 'VALUE' and hasattr(s, 'attribute_name'))
s.value = 5
check('properties.inputs value drives the tree', len(ev(ob).data.vertices) == 200)
try:
    s.value = 'x'; typed = False
except TypeError:
    typed = True
check('input value is typed', typed)
s.value = 0
check('min_value not enforced from Python', s.value == 0 and len(ev(ob).data.vertices) == 0)
cnt.default_value = 7
check('interface default does not change the modifier', s.value == 0)
# Fields and attributes
ob2 = base()
t = bpy.data.node_groups.new('F', 'GeometryNodeTree')
t.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
t.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
N = t.nodes.new; L = t.links.new
go = N('NodeGroupOutput'); g = N('GeometryNodeMeshGrid')
g.inputs['Vertices X'].default_value = 3; g.inputs['Vertices Y'].default_value = 3; g.inputs['Size X'].default_value = 2; g.inputs['Size Y'].default_value = 2
pos = N('GeometryNodeInputPosition'); sep = N('ShaderNodeSeparateXYZ'); comb = N('ShaderNodeCombineXYZ'); setp = N('GeometryNodeSetPosition')
L(pos.outputs[0], sep.inputs[0]); L(sep.outputs['X'], comb.inputs['Z']); L(g.outputs['Mesh'], setp.inputs['Geometry']); L(comb.outputs[0], setp.inputs['Offset'])
st = N('GeometryNodeStoreNamedAttribute'); st.inputs['Name'].default_value = 'height'
check('store defaults FLOAT on POINT', st.data_type == 'FLOAT' and st.domain == 'POINT')
check('domains in 5.3', [e.identifier for e in st.bl_rna.properties['domain'].enum_items] == ['POINT', 'EDGE', 'FACE', 'CORNER', 'CURVE', 'INSTANCE', 'LAYER'])
pos2 = N('GeometryNodeInputPosition'); sep2 = N('ShaderNodeSeparateXYZ'); L(pos2.outputs[0], sep2.inputs[0]); L(sep2.outputs['Z'], st.inputs['Value'])
fx = N('GeometryNodeStoreNamedAttribute'); fx.domain = 'FACE'; fx.inputs['Name'].default_value = 'fx'; L(sep2.outputs['X'], fx.inputs['Value'])
px = N('GeometryNodeStoreNamedAttribute'); px.inputs['Name'].default_value = 'px'; L(sep2.outputs['X'], px.inputs['Value'])
L(setp.outputs[0], st.inputs['Geometry']); L(st.outputs[0], fx.inputs['Geometry']); L(fx.outputs[0], px.inputs['Geometry']); L(px.outputs[0], go.inputs[0])
m = ob2.modifiers.new('F', 'NODES'); m.node_group = t
e = ev(ob2)
check('a field gives each vertex its own offset', sorted(round(v.co.z, 3) for v in e.data.vertices) == [-1, -1, -1, 0, 0, 0, 1, 1, 1])
a = e.data.attributes.get('height')
check('stored attribute on the evaluated mesh', a is not None and a.domain == 'POINT' and len(a.data) == 9)
check('original mesh does not have it', 'height' not in ob2.data.attributes)
check('same field on FACE domain = face centres', sorted(round(x.value, 3) for x in e.data.attributes['fx'].data) == [-0.5, -0.5, 0.5, 0.5])
check('same field on POINT domain = vertex values', sorted({round(x.value, 3) for x in e.data.attributes['px'].data}) == [-1, 0, 1])
with bpy.context.temp_override(object=ob2, active_object=ob2):
    r = bpy.ops.object.modifier_apply(modifier='F')
check('apply makes it real', r == {'FINISHED'} and len(ob2.data.vertices) == 9 and 'height' in ob2.data.attributes and len(ob2.modifiers) == 0)
check('node group survives apply', 'F' in bpy.data.node_groups)
uvm = bpy.data.meshes.new('uv'); uvm.from_pydata([(0,0,0),(1,0,0),(0,1,0)], [], [(0,1,2)]); uvm.uv_layers.new(name='UVMap')
check('a UV map is a CORNER attribute', uvm.attributes['UVMap'].domain == 'CORNER')
check('modifier has node_warnings', hasattr(mod, 'node_warnings') and hasattr(mod, 'execution_time'))
`,
};
