// Builds FingerLab's climber assets from Quaternius' CC0 Universal Base Characters and Universal Animation Library:
//   climber.glb  the male base body with the hairstyles bound to its skeleton (one mesh node per style)
//   idle.glb     the idle animation only (three.js binds its tracks to the body's bones by name)
// usage: node build.mjs <src dir with body.gltf + Hair_*.gltf> <UAL1_Standard.glb> <out dir>
import { NodeIO } from '@gltf-transform/core';
import { mergeDocuments, prune, dedup, unpartition } from '@gltf-transform/functions';
import fs from 'node:fs';
import path from 'node:path';

const [src, ual, out] = process.argv.slice(2);
const io = new NodeIO();
const doc = await io.read(path.join(src, 'body.gltf'));
const root = doc.getRoot(), scene = root.listScenes()[0];
const bodySkin = root.listSkins()[0], bones = new Map(bodySkin.listJoints().map(j => [j.getName(), j]));
const armature = root.listNodes().find(n => n.getName() === 'Armature');

for (const style of ['Hair_Buzzed', 'Hair_SimpleParted', 'Hair_Long', 'Hair_Beard']) {
  const before = new Set(root.listNodes());
  mergeDocuments(doc, await io.read(path.join(src, style + '.gltf')));
  const added = root.listNodes().filter(n => !before.has(n));
  const meshNode = added.find(n => n.getMesh() && n.getSkin()), skin = meshNode.getSkin();
  // the hair was rigged on its own copy of the same skeleton: point its joints at the body's bones
  for (const j of skin.listJoints()) skin.removeJoint(j);
  const names = (await io.read(path.join(src, style + '.gltf'))).getRoot().listSkins()[0].listJoints().map(j => j.getName());
  names.forEach(n => skin.addJoint(bones.get(n)));
  skin.setSkeleton(bones.get('root') || null);
  meshNode.setName(style); meshNode.getMesh().setName(style);
  armature.addChild(meshNode);
  for (const s of root.listScenes()) if (s !== scene) s.dispose();
  for (const n of added) if (n !== meshNode) n.dispose();
}
await doc.transform(dedup(), prune(), unpartition());
fs.mkdirSync(out, { recursive: true });
await io.write(path.join(out, 'climber.glb'), doc);

const anim = await io.read(ual), ar = anim.getRoot();
for (const a of ar.listAnimations()) if (a.getName() !== 'Idle_Loop') { a.listChannels().forEach(c => c.dispose()); a.listSamplers().forEach(s => s.dispose()); a.dispose(); }
for (const n of ar.listNodes()) if (n.getMesh()) n.dispose();
for (const m of ar.listMeshes()) m.dispose();
for (const s of ar.listSkins()) s.dispose();
await anim.transform(prune({ keepLeaves: true }), unpartition());
await io.write(path.join(out, 'idle.glb'), anim);
for (const f of ['climber.glb', 'idle.glb']) console.log(f, fs.statSync(path.join(out, f)).size);
