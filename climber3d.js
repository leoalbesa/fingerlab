// FingerLab's 3D climber: Quaternius' CC0 base character (assets/climber, see its LICENSE.txt) shaped to your body
// (height, arm span, the thickness of each segment from bodyweight and your body scan) with your look, standing in the
// Profile view and posed on the board by the beta (the joints come from climberPose in index.html).
// index.html loads this module only when a 3D view is shown; if WebGL or the files are missing it keeps its 2D drawings.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// The two base characters: their file and their texture's average skin colour (linear, to recolour the skin)
const MODELS = { male: { file: 'climber.glb', skin: [0.3875, 0.176, 0.0822] }, female: { file: 'climber_f.glb', skin: [0.4025, 0.1854, 0.0853] } };
const REF_H = 1.81, REF_SPAN = 1.86; // the male model's height and span: the clothes' cut lines below are measured on it
// Clothes, cut from where a point sits on the model at rest (metres on the male model, scaled for the other: y up from the
// floor, x to its left, z to its front, arms out along x). low: where the top ends at the waist; sleeve: where the sleeves end along the arm; loose: how far the
// cloth stands off the body. The fabric is smoothed so it hides the muscles under it.
const TOPS = { none: 0, tank: 1, tee: 2, long: 3, hoodie: 4 };
const TOP_FIT = [null, { low: 0.97, sleeve: 0, loose: 0.008 }, { low: 0.96, sleeve: 0.36, loose: 0.013 }, { low: 0.96, sleeve: 0.70, loose: 0.013 }, { low: 0.90, sleeve: 0.70, loose: 0.024 }];
const BOTTOM_FIT = { shorts: { hem: 0.64, loose: 0.05, cuff: 0 }, trousers: { hem: 0.12, loose: 0.024, cuff: 1 } };
const neckLine = (ax, z, top) => 1.505 + (top === 4 ? 0.02 : 0) - 0.022 * THREE.MathUtils.smoothstep(z, -0.02, 0.07) + 0.12 * THREE.MathUtils.smoothstep(ax, 0.07, 0.12); // a crew neck at the base of the neck, lower at the front; a hoodie's is higher
function clothAt(x, y, z, top, bottom) { // [under the top, under the bottoms] for a point at rest (on the male model's scale)
  const ax = Math.abs(x), t = TOP_FIT[top], b = BOTTOM_FIT[bottom] || BOTTOM_FIT.shorts;
  const trunk = !!t && y > t.low && y < neckLine(ax, z, top) && ax < 0.24 && (top !== 1 || !(ax > 0.15 && y > 1.30));
  const sleeve = !!t && t.sleeve > 0 && y > 1.30 && ax >= 0.15 && ax < t.sleeve;
  return [trunk || sleeve ? 1 : 0, y > b.hem && y < WAIST && ax < 0.3 ? 1 : 0];
}
const HAIRS = { short: ['Hair_SimpleParted'], long: ['Hair_Long'], bun: ['Hair_Buns'], shaved: ['Hair_Buzzed', 'Hair_BuzzedFemale'] };
const SHOE_TOP = 0.085; // climbing shoes end below the ankle bone
const WAIST = 1.04; // shorts and trousers come up to the navel
// body parts by bone, for the thickness of each segment and where the t-shirt and shorts go
const PART = { upperarm: 'ua', lowerarm: 'fa', thigh: 'th', calf: 'sh', spine_02: 'chest', spine_03: 'chest', spine_01: 'waist', pelvis: 'hips' };
const partOf = name => PART[name.replace(/_[lr]$/, '')];

const files = {}; // each character's model and the idle animation, fetched once
const fetchFiles = kind => files[kind] || (files[kind] = Promise.all([MODELS[kind].file, 'idle.glb'].map(f => fetch('assets/climber/' + f).then(r => {
  if (!r.ok) throw new Error(f + ' ' + r.status); return r.arrayBuffer();
}))));

// One character: its own copy of the model, so the Profile and the board can each have one.
class Climber {
  static async create(kind = 'male') {
    kind = MODELS[kind] ? kind : 'male';
    const [model, idle] = await fetchFiles(kind), loader = new GLTFLoader();
    const [g, a] = await Promise.all([loader.parseAsync(model.slice(0), 'assets/climber/'), loader.parseAsync(idle.slice(0), 'assets/climber/')]);
    return new Climber(g.scene, a.animations[0], kind);
  }
  constructor(scene, idle, kind) {
    this.root = scene; this.idle = idle; this.kind = kind;
    this.bones = {}; scene.traverse(o => { if (o.isBone) this.bones[o.name] = o; });
    this.rest = new Map(Object.values(this.bones).map(b => [b, { p: b.position.clone(), q: b.quaternion.clone(), p0: b.position.clone() }]));
    scene.updateMatrixWorld(true); // each bone's rest orientation, to know where its front and its bend are
    this.restWQ = new Map(Object.values(this.bones).map(b => [b, b.getWorldQuaternion(new THREE.Quaternion())]));
    this.meshes = {}; scene.traverse(o => { if (o.isSkinnedMesh) { this.meshes[o.name] = o; o.frustumCulled = false; } });
    this.body = Object.values(this.meshes).find(m => m.material.name === 'MI_Skin');
    const box = new THREE.Box3().setFromBufferAttribute(this.body.geometry.attributes.position);
    this.modelH = box.max.y; this.modelSpan = box.max.x - box.min.x; this.k = [this.modelSpan / REF_SPAN, this.modelH / REF_H];
    this.uniforms = { uSkin: { value: new THREE.Color() }, uSkinMean: { value: new THREE.Vector3(...MODELS[kind].skin) }, uK: { value: new THREE.Vector2(...this.k) },
      uShirt: { value: new THREE.Color() }, uShorts: { value: new THREE.Color() }, uTop: { value: 2 }, uTopLow: { value: 0.96 }, uSleeve: { value: 0.36 }, uHem: { value: 0.66 }, uCuff: { value: 0 }, uShoes: { value: 1 } };
    this.prepareBody();
    this.hood = this.makeHood();
    for (const name of Object.values(HAIRS).flat().concat('Hair_Beard')) if (this.meshes[name]) this.meshes[name].material = this.meshes[name].material.clone();
  }
  // per vertex: which body part (bone) it belongs to, for its thickness; and a smoothed copy of the body, for fabric
  prepareBody() {
    const m = this.body, geo = m.geometry, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, n = geo.attributes.position.count;
    const parts = m.skeleton.bones.map(b => partOf(b.name)), weights = [];
    for (let i = 0; i < n; i++) {
      const w = {};
      for (let k = 0; k < 4; k++) { const b = si.getComponent(i, k), wt = sw.getComponent(i, k), pt = parts[b]; if (wt && pt) w[pt] = (w[pt] || 0) + wt; }
      weights.push(w);
    }
    geo.setAttribute('inflate', new THREE.BufferAttribute(new Float32Array(n), 1));
    geo.setAttribute('cover', new THREE.BufferAttribute(new Float32Array(n), 1));
    this.smoothBody();
    this.partWeights = weights;
    this.partRadius = this.measureRadii();
    const u = this.uniforms, mat = m.material = m.material.clone();
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      // under clothes the body takes its smoothed shape and normals (no muscles through the fabric), then stands off by inflate
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float inflate, cover;\nattribute vec3 smoothDelta, smoothNormal;\nvarying vec3 vRest;')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 restNormal = normalize(mix(objectNormal, smoothNormal, cover));\nobjectNormal = restNormal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;\ntransformed += smoothDelta * cover + restNormal * inflate;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSkin, uSkinMean, uShirt, uShorts;\nuniform vec2 uK;\nuniform float uTop, uTopLow, uSleeve, uHem, uCuff, uShoes;\nvarying vec3 vRest;')
        .replace('#include <map_fragment>', `float clothAmt = 0.0, rubber = 0.0;
#ifdef USE_MAP
  vec4 texel = texture2D(map, vMapUv);
  float lum = dot(texel.rgb, vec3(.299, .587, .114)), sat = max(texel.r, max(texel.g, texel.b)) - min(texel.r, min(texel.g, texel.b));
  vec3 skin = uSkin * pow(texel.rgb / uSkinMean, vec3(0.55));
  float painted = (1.0 - smoothstep(0.03, 0.06, sat)) * (1.0 - smoothstep(0.09, 0.14, lum)); // the model's painted underwear
  vec3 P = vec3(vRest.x / uK.x, vRest.y / uK.y, vRest.z / uK.y); // where this point is on the male model, whose lines these are
  float x = abs(P.x), y = P.y, z = P.z, e = fwidth(y) * 1.5 + 0.002;
  #define CUT(v, edge) smoothstep(edge - e, edge + e, v)
  #define LINE(v, c, w) (1.0 - smoothstep(w, w + e, abs(v - c)))
  float knit = fract(sin(dot(floor(vRest * 260.0), vec3(12.9898, 78.233, 45.164))) * 43758.5453); // a fine knit catches the light unevenly
  // the top (the same cut as clothAt in JS): trunk to the neckline, straps for a tank top, sleeves to uSleeve along the arm
  float neck = 1.505 + 0.02 * step(3.5, uTop) - 0.022 * smoothstep(-0.02, 0.07, z) + 0.12 * smoothstep(0.07, 0.12, x);
  float trunk = CUT(y, uTopLow) * (1.0 - CUT(y, neck)) * (1.0 - CUT(x, 0.24));
  float strap = uTop < 1.5 ? 1.0 - CUT(x, 0.15) * CUT(y, 1.30) : 1.0;
  float arm = CUT(y, 1.30) * CUT(x, 0.15), sleeve = uSleeve > 0.0 ? (1.0 - CUT(x, uSleeve)) * arm : 0.0;
  float top = step(0.5, uTop) * max(trunk * strap, sleeve);
  // finishing: ribbed neckline, stitched hems, shoulder seams; long sleeves and hoodies end in ribbed cuffs
  float hood = step(3.5, uTop), longSleeve = step(2.5, uTop);
  float rib = LINE(y, neck - 0.01, 0.01) + longSleeve * CUT(x, uSleeve - 0.05) * arm + hood * (1.0 - CUT(y, uTopLow + 0.05));
  float stitch = (1.0 - hood) * LINE(y, uTopLow + 0.016, 0.0012) + (1.0 - longSleeve) * (uSleeve > 0.0 ? LINE(x, uSleeve - 0.016, 0.0012) * arm : 0.0) + step(1.5, uTop) * LINE(x, 0.19, 0.0012) * CUT(y, 1.40);
  // a hoodie: kangaroo pocket and drawstrings
  float pocket = hood * step(0.04, z) * (1.0 - CUT(x, 0.12)) * CUT(y, 1.0) * (1.0 - CUT(y, 1.14));
  float pocketEdge = pocket * max(LINE(x, 0.113, 0.0015), LINE(y, 1.133, 0.0015));
  float cords = hood * step(0.03, z) * LINE(x, 0.035, 0.0025) * CUT(y, neck - 0.14) * (1.0 - CUT(y, neck));
  vec3 topCol = uShirt * (0.93 + 0.05 * knit) * (1.0 - 0.09 * rib - 0.2 * stitch - 0.08 * pocket - 0.25 * pocketEdge);
  topCol = mix(topCol, vec3(0.82), cords);
  // the bottoms: waist to hem (loose shorts with a small side split, or trousers gathered in a cuff); the model's briefs too
  float briefs = painted * step(0.8, y) * step(y, 1.1), bra = painted * step(1.1, y) * step(y, 1.5);
  skin = mix(skin, uSkin, briefs); // the painted briefs become skin: the shorts or trousers go over them
  float hemY = uHem + (1.0 - uCuff) * 0.035 * smoothstep(0.13, 0.17, x);
  float bottoms = CUT(y, hemY) * (1.0 - CUT(y, ${WAIST})) * (1.0 - CUT(x, 0.3));
  float band = CUT(y, ${WAIST - 0.035}); // the waistband: the top 3.5 cm
  float cuff = uCuff * (1.0 - CUT(y, uHem + 0.05));
  vec3 botCol = uShorts * (0.93 + 0.05 * knit) * (1.0 - 0.1 * band - 0.2 * (1.0 - uCuff) * LINE(y, hemY + 0.016, 0.0012) - 0.16 * cuff);
  // climbing shoes: a slate upper with an orange strap, black rubber rand, toe and heel
  float shoe = uShoes * (1.0 - CUT(y, z < -0.02 ? ${SHOE_TOP + 0.012} : ${SHOE_TOP}));
  float rand = max(1.0 - CUT(y, 0.032), max(step(0.075, z) * (1.0 - CUT(y, 0.07)), step(z, -0.035) * (1.0 - CUT(y, 0.09))));
  float strapBand = LINE(y, 0.062, 0.009) * step(-0.02, z) * step(z, 0.09);
  vec3 shoeCol = mix(mix(vec3(0.11, 0.14, 0.19), vec3(0.85, 0.37, 0.16), strapBand), vec3(0.025), rand);
  vec3 col = mix(skin, vec3(0.05) * (0.9 + 0.2 * knit), bra); // the female character's sports bra, under any top
  col = mix(col, topCol, top);
  col = mix(col, botCol, bottoms);
  col = mix(col, shoeCol, shoe);
  clothAmt = max(max(top, bottoms), shoe); rubber = shoe * rand;
  diffuseColor.rgb *= col;
#endif`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, mix(0.95, 0.55, rubber), clothAmt); // matt cotton, satin rubber')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, clothAmt)); // cloth: no muscle detail');
    };
  }
  // a hoodie's hood lying on the upper back and its collar round the neck, carried by the chest bone (model at rest, metres)
  makeHood() {
    const bone = this.bones.spine_03; if (!bone) return null;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9 }), g = new THREE.Group();
    const [kx, ky] = this.k; // on the male model's scale, then fitted to this one
    const hood = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 14), mat); hood.scale.set(0.115 * kx, 0.085 * ky, 0.04 * ky); hood.position.set(0, 1.42 * ky, -0.175 * ky);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.024, 12, 36), mat); collar.rotation.x = Math.PI / 2; collar.scale.set(1.05 * kx, 1.12 * ky, ky); collar.position.set(0, 1.515 * ky, -0.045 * ky);
    g.add(hood, collar);
    bone.updateWorldMatrix(true, false);
    g.applyMatrix4(bone.matrixWorld.clone().invert()); // from model space into the bone's own space
    bone.add(g); g.visible = false;
    return Object.assign(g, { material: mat });
  }
  // Taubin smoothing (no shrinking) over the welded mesh: where each point would be, and its normal, if the body were smooth
  smoothBody() {
    const geo = this.body.geometry, pos = geo.attributes.position, idx = geo.index, n = pos.count, key = new Map(), weld = new Int32Array(n);
    for (let i = 0; i < n; i++) { const k = [pos.getX(i), pos.getY(i), pos.getZ(i)].map(v => Math.round(v * 1e4)).join(); if (!key.has(k)) key.set(k, key.size); weld[i] = key.get(k); }
    const m = key.size, P = new Float32Array(m * 3), nb = Array.from({ length: m }, () => new Set());
    const at = (i, c) => c === 0 ? pos.getX(i) : c === 1 ? pos.getY(i) : pos.getZ(i); // the positions may be interleaved
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) P[weld[i] * 3 + c] = at(i, c);
    const tri = idx ? idx.array : Array.from({ length: n }, (_, i) => i);
    for (let t = 0; t < tri.length; t += 3) { const [a, b, c] = [weld[tri[t]], weld[tri[t + 1]], weld[tri[t + 2]]]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
    const lists = nb.map(x => [...x]), tmp = new Float32Array(m * 3);
    const pass = f => { for (let v = 0; v < m; v++) { const l = lists[v]; if (!l.length) continue; for (let c = 0; c < 3; c++) { let s = 0; for (const u of l) s += P[u * 3 + c]; tmp[v * 3 + c] = P[v * 3 + c] + f * (s / l.length - P[v * 3 + c]); } } P.set(tmp); };
    for (let k = 0; k < 14; k++) { pass(0.6); pass(-0.63); }
    const delta = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) delta[i * 3 + c] = P[weld[i] * 3 + c] - at(i, c);
    geo.setAttribute('smoothDelta', new THREE.BufferAttribute(delta, 3));
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => P[weld[Math.floor(i / 3)] * 3 + i % 3]), 3));
    if (idx) sg.setIndex(idx); sg.computeVertexNormals();
    const N = sg.attributes.normal, wn = new Float32Array(m * 3); // seams share one normal
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) wn[weld[i] * 3 + c] += N.array[i * 3 + c];
    const out = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const v = new THREE.Vector3(wn[weld[i] * 3], wn[weld[i] * 3 + 1], wn[weld[i] * 3 + 2]).normalize(); out.set([v.x, v.y, v.z], i * 3); }
    geo.setAttribute('smoothNormal', new THREE.BufferAttribute(out, 3));
    this.weld = { map: weld, lists };
  }
  // the model's own radius for each part: mean distance of its vertices from the bone axis (rest pose, metres)
  measureRadii() {
    const pos = this.body.geometry.attributes.position, sum = {}, cnt = {}, v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), line = new THREE.Line3(), q = new THREE.Vector3();
    this.root.updateMatrixWorld(true);
    const axis = {};
    for (const [name, bone] of Object.entries(this.bones)) {
      const pt = partOf(name), child = bone.children.find(c => c.isBone); if (!pt || !child) continue;
      axis[name] = [bone.getWorldPosition(new THREE.Vector3()), child.getWorldPosition(new THREE.Vector3())];
    }
    const bonesOfPart = {}; for (const name of Object.keys(axis)) (bonesOfPart[partOf(name)] = bonesOfPart[partOf(name)] || []).push(name);
    for (let i = 0; i < pos.count; i++) {
      const w = this.partWeights[i], top = Object.entries(w).sort((x, y) => y[1] - x[1])[0]; if (!top || top[1] < 0.8) continue;
      v.fromBufferAttribute(pos, i);
      let d = Infinity; for (const name of bonesOfPart[top[0]] || []) { [a, b].forEach((p, k) => p.copy(axis[name][k])); line.set(a, b); line.closestPointToPoint(v, true, q); d = Math.min(d, q.distanceTo(v)); }
      if (d < 0.3) { sum[top[0]] = (sum[top[0]] || 0) + d; cnt[top[0]] = (cnt[top[0]] || 0) + 1; }
    }
    return Object.fromEntries(Object.keys(sum).map(k => [k, sum[k] / cnt[k]]));
  }
  // body: { h, span (cm), ratio: { ua, fa, th, sh, chest, waist, hips } } ratio = your segment's thickness / a typical one
  shape(body) {
    const h = (body.h || 175) / 100, span = (body.span || body.h || 175) / 100;
    this.scale = h / this.modelH;
    const arm = (span / h) / (this.modelSpan / this.modelH);
    for (const s of ['l', 'r']) for (const n of ['lowerarm_', 'hand_']) { const b = this.bones[n + s]; if (b) { const r = this.rest.get(b); r.p.copy(r.p0).multiplyScalar(arm); b.position.copy(r.p); } }
    this.ratio = body.ratio || {}; this.inflate();
  }
  // each point moves along its normal: your body's thickness, plus how far the clothes over it stand off (metres); cover says
  // which points take the smoothed (fabric) shape, eased over the welded neighbours so the edges blend
  inflate() {
    const geo = this.body.geometry, inf = geo.attributes.inflate, cov = geo.attributes.cover, pos = geo.attributes.position, r = this.partRadius, k = this.ratio || {};
    this.clothes = this.clothes || { top: 0, bottom: 'shorts', shoes: true };
    const { top, bottom } = this.clothes, t = TOP_FIT[top], b = BOTTOM_FIT[bottom] || BOTTOM_FIT.shorts;
    const { map, lists } = this.weld, under = new Float32Array(lists.length), loose = new Float32Array(lists.length);
    for (let i = 0; i < inf.count; i++) {
      const y = pos.getY(i) / this.k[1], v = map[i], [ct, cb] = clothAt(pos.getX(i) / this.k[0], y, pos.getZ(i) / this.k[1], top, bottom);
      const shoe = this.clothes.shoes && y < SHOE_TOP + 0.01 ? 1 : 0; // a shoe smooths the toes into one shape
      under[v] = Math.max(under[v], ct, cb, shoe);
      if (shoe) loose[v] = Math.max(loose[v], 0.004);
      loose[v] = Math.max(loose[v], ct * (t ? t.loose : 0), cb * b.loose * (b.cuff && y < b.hem + 0.06 ? 0.3 : bottom === 'shorts' ? 0.35 + 0.65 * (1 - (y - b.hem) / (WAIST - b.hem)) : 1)); // shorts sit at the waist and flare to the hem
    }
    for (let pass = 0; pass < 3; pass++) for (const arr of [under, loose]) { const c = arr.slice(); for (let v = 0; v < lists.length; v++) { let s = c[v]; for (const u of lists[v]) s += c[u]; arr[v] = s / (lists[v].length + 1); } }
    for (let i = 0; i < inf.count; i++) {
      let d = 0; for (const [pt, wt] of Object.entries(this.partWeights[i])) d += wt * (r[pt] || 0) * ((k[pt] || 1) - 1);
      inf.array[i] = d + loose[map[i]]; cov.array[i] = Math.min(1, under[map[i]] * 1.5);
    }
    inf.needsUpdate = true; cov.needsUpdate = true;
  }
  look(look) {
    const u = this.uniforms, c = new THREE.Color();
    u.uSkin.value.set(look.skinHex); u.uShirt.value.set(look.shirt); u.uShorts.value.set(look.shorts);
    const top = TOPS[look.top] ?? 2, bottom = BOTTOM_FIT[look.bottom] ? look.bottom : 'shorts', t = TOP_FIT[top], bf = BOTTOM_FIT[bottom];
    const shoes = look.feet !== 'bare';
    u.uTop.value = top; u.uTopLow.value = t ? t.low : 2; u.uSleeve.value = t ? t.sleeve : 0; u.uHem.value = bf.hem; u.uCuff.value = bf.cuff; u.uShoes.value = shoes ? 1 : 0;
    if (!this.clothes || this.clothes.top !== top || this.clothes.bottom !== bottom || this.clothes.shoes !== shoes) { this.clothes = { top, bottom, shoes }; this.inflate(); }
    if (this.hood) { this.hood.visible = top === 4; this.hood.material.color.copy(u.uShirt.value).multiplyScalar(0.85); }
    for (const names of Object.values(HAIRS)) for (const name of names) if (this.meshes[name]) this.meshes[name].visible = false;
    const hair = (HAIRS[look.hair] || HAIRS.short).map(n => this.meshes[n]).find(Boolean), beard = this.meshes.Hair_Beard;
    for (const m of [hair, beard]) if (m) m.material.color.copy(c.set(look.hairCol)).multiplyScalar(1 / 0.28); // the strands' texture is grey: tint it
    if (hair) hair.visible = true;
    if (beard) { beard.visible = look.beard !== 'none' && this.kind === 'male'; beard.material.transparent = look.beard === 'stubble'; beard.material.opacity = look.beard === 'stubble' ? 0.45 : 1; }
  }
  resetPose() { for (const [b, r] of this.rest) { b.position.copy(r.p); b.quaternion.copy(r.q); } }
  // close the fingers round a hold: each finger joint bends towards the palm (palms face down in the model's T-pose)
  curlFingers(angle) {
    const palm = new THREE.Vector3(0, -1, 0);
    for (const s of ['l', 'r']) for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) for (const k of ['01', '02', '03']) {
      const b = this.bones[`${f}_${k}_${s}`], c = b && b.children.find(x => x.isBone); if (!c) continue;
      const rq = this.restWQ.get(b), dir = c.position.clone().applyQuaternion(rq).normalize(); // the finger's direction at rest (model axes)
      const axis = new THREE.Vector3().crossVectors(dir, palm).normalize().applyQuaternion(rq.clone().invert());
      b.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(axis, angle * (f === 'thumb' ? 0.4 : k === '01' ? 0.8 : 1)));
    }
  }
  inch(m) { return m * this.scale / 0.0254; } // a length on the model (metres) in board inches
  // turn a bone so that its child bone lands on target (world), stretching it to fit; with a pole, also twist it about its
  // length so that the side that faced restPole (model axes, at rest) faces pole: elbows and knees bend the right way
  aim(name, childName, target, pole, restPole) {
    const b = this.bones[name], c = this.bones[childName]; if (!b || !c) return;
    b.updateWorldMatrix(true, true);
    const bp = b.getWorldPosition(new THREE.Vector3()), cp = c.getWorldPosition(new THREE.Vector3());
    const from = cp.sub(bp), to = target.clone().sub(bp); if (from.lengthSq() < 1e-9 || to.lengthSq() < 1e-9) return;
    const dq = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
    const wq = b.getWorldQuaternion(new THREE.Quaternion()), pq = b.parent.getWorldQuaternion(new THREE.Quaternion());
    b.quaternion.copy(pq.invert().multiply(dq.multiply(wq)));
    const ws = b.getWorldScale(new THREE.Vector3()).x; c.position.setLength(to.length() / ws);
    b.updateWorldMatrix(false, true);
    if (pole) this.twist(b, to.normalize(), pole, restPole);
  }
  twist(b, axis, pole, restPole) {
    const wq = b.getWorldQuaternion(new THREE.Quaternion());
    const local = restPole.clone().applyQuaternion(this.restWQ.get(b).clone().invert()); // the bend side in the bone's own axes
    const cur = local.applyQuaternion(wq), want = pole.clone();
    for (const v of [cur, want]) v.addScaledVector(axis, -v.dot(axis));
    if (cur.lengthSq() < 1e-8 || want.lengthSq() < 1e-8) return;
    cur.normalize(); want.normalize();
    const ang = Math.atan2(new THREE.Vector3().crossVectors(cur, want).dot(axis), cur.dot(want));
    const dq = new THREE.Quaternion().setFromAxisAngle(axis, ang), pq = b.parent.getWorldQuaternion(new THREE.Quaternion());
    b.quaternion.copy(pq.invert().multiply(dq.multiply(wq))); b.updateWorldMatrix(false, true);
  }
  // turn a bone so the side that faced the model's front at rest points at target, at most maxAngle radians
  face(name, target, maxAngle = 1) {
    const b = this.bones[name]; if (!b) return;
    b.updateWorldMatrix(true, false);
    const wq = b.getWorldQuaternion(new THREE.Quaternion()), fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(this.restWQ.get(b).clone().invert()).applyQuaternion(wq), to = target.clone().sub(b.getWorldPosition(new THREE.Vector3())).normalize();
    const dq = new THREE.Quaternion().setFromUnitVectors(fwd, to), ang = 2 * Math.acos(Math.min(1, Math.abs(dq.w)));
    if (ang > maxAngle) dq.slerp(new THREE.Quaternion(), 1 - maxAngle / ang);
    const pq = b.parent.getWorldQuaternion(new THREE.Quaternion());
    b.quaternion.copy(pq.invert().multiply(dq.multiply(wq)));
    b.updateWorldMatrix(false, true);
  }
  wpos(name) { return this.bones[name].getWorldPosition(new THREE.Vector3()); }
  // j (world units, inches): LH RH LF RF (where hands and feet are), lS rS lP rP (shoulders and hips from the beta's body
  // frame, used for where the trunk is), up (up the board), out (off it) and o (a point on the board's face)
  pose(j) {
    this.resetPose(); this.curlFingers(1.0);
    const up = j.up.clone().normalize(), out = j.out.clone().normalize(), off = p => p.clone().sub(j.o).dot(out); // distance off the board
    const hip = j.lP.clone().add(j.rP).multiplyScalar(0.5), sho = j.lS.clone().add(j.rS).multiplyScalar(0.5);
    // the trunk: from the hips to the shoulders, chest to the wall; x is the climber's left (the model's +X)
    const y = sho.clone().sub(hip).normalize(), z = out.clone().negate(); z.addScaledVector(y, -z.dot(y)).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);
    const root = this.root; root.scale.setScalar(this.scale / 0.0254); root.position.set(0, 0, 0);
    root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); root.updateMatrixWorld(true);
    root.position.copy(hip.clone().sub(this.wpos('pelvis'))); root.updateMatrixWorld(true);
    // the trunk turns a little towards the higher hand, as when reaching
    const reach = j.LH.clone().sub(j.RH).dot(up) / this.inch(0.6);
    this.twistTrunk(y, THREE.MathUtils.clamp(reach, -1, 1) * 0.25);
    const FRONT = new THREE.Vector3(0, 0, 1), BACK = new THREE.Vector3(0, 0, -1), PALM = new THREE.Vector3(0, -1, 0);
    for (const [s, k, H, F] of [['l', 1, j.LH, j.LF], ['r', -1, j.RH, j.RF]]) {
      const side = x.clone().multiplyScalar(k);
      // arm: the shoulder rises towards the hand; elbow down and out to the side, a little off the wall
      const sh0 = this.wpos('upperarm_' + s);
      this.aim('clavicle_' + s, 'upperarm_' + s, sh0.clone().addScaledVector(H.clone().sub(sh0).normalize(), this.inch(0.035)));
      const A = this.wpos('upperarm_' + s), ua = A.distanceTo(this.wpos('lowerarm_' + s)), fa = this.wpos('lowerarm_' + s).distanceTo(this.wpos('hand_' + s));
      const wrist = H.clone().addScaledVector(out, this.inch(0.045)).addScaledVector(A.clone().sub(H).normalize(), this.inch(0.07));
      const elbow = bend(A, wrist, ua, fa, up.clone().multiplyScalar(-0.7).addScaledVector(side, 0.65).addScaledVector(out, 0.35));
      this.aim('upperarm_' + s, 'lowerarm_' + s, elbow, wrist.clone().sub(elbow), FRONT); // the forearm folds to the front of the arm
      this.aim('lowerarm_' + s, 'hand_' + s, wrist, out.clone().negate(), PALM); // palm to the wall
      this.aim('hand_' + s, 'middle_01_' + s, H.clone().addScaledVector(out, this.inch(0.015)));
      // leg: knee towards the wall, up and out to the side (a frog), never into the board
      const P = this.wpos('thigh_' + s), th = P.distanceTo(this.wpos('calf_' + s)), sh = this.wpos('calf_' + s).distanceTo(this.wpos('foot_' + s));
      // a foot on a hold: the ankle just off and above it; a foot cut loose hangs straight down from the hip (gravity), above the floor
      const hang = P.clone().add(new THREE.Vector3(0, -(th + sh) * 0.97, 0)).addScaledVector(side, -this.inch(0.02)); if (j.legSwing) hang.add(j.legSwing); hang.y = Math.max(hang.y, j.floorY + this.inch(0.08));
      const on = j.footOn[k > 0 ? 0 : 1], ankle = on ? F.clone().addScaledVector(out, this.inch(0.075)).addScaledVector(up, this.inch(0.05)) : hang;
      const pole = on ? up.clone().multiplyScalar(0.45).addScaledVector(side, 0.55).addScaledVector(out, -0.6) // on a hold: a frog, knee to the wall
        : out.clone().multiplyScalar(-1).addScaledVector(side, 0.12); // hanging: legs together, knees a little towards the wall
      const knee = bend(P, ankle, th, sh, pole);
      const gap = this.inch(0.06) - off(knee); if (gap > 0) knee.addScaledVector(out, gap);
      this.aim('thigh_' + s, 'calf_' + s, knee, ankle.clone().sub(knee), BACK); // the shin folds behind the thigh
      this.aim('calf_' + s, 'foot_' + s, ankle);
      this.aim('foot_' + s, 'ball_' + s, on ? F.clone().addScaledVector(out, this.inch(0.02)).addScaledVector(up, this.inch(0.015)) : ankle.clone().addScaledVector(z, this.inch(0.12)).add(new THREE.Vector3(0, -this.inch(0.08), 0)));
    }
    this.face('Head', j.LH.clone().add(j.RH).multiplyScalar(0.5).addScaledVector(up, this.inch(0.1)), 0.6); // eyes on the hands
  }
  // turn the chest about the trunk's axis (radians), split over the two upper spine bones
  twistTrunk(axis, angle) {
    for (const name of ['spine_02', 'spine_03']) {
      const b = this.bones[name]; b.updateWorldMatrix(true, false);
      const wq = b.getWorldQuaternion(new THREE.Quaternion()), pq = b.parent.getWorldQuaternion(new THREE.Quaternion());
      b.quaternion.copy(pq.invert().multiply(new THREE.Quaternion().setFromAxisAngle(axis, angle / 2).multiply(wq))); b.updateWorldMatrix(false, true);
    }
  }
}

// two-bone IK: where the elbow or knee goes between root A and end T for segment lengths a and c, bent towards pole
function bend(A, T, a, c, pole) {
  const d = T.clone().sub(A), L = Math.max(1e-3, Math.min(d.length(), a + c - 1e-3)), n = d.normalize();
  const along = (a * a - c * c + L * L) / (2 * L), h = Math.sqrt(Math.max(0, a * a - along * along));
  const p = pole.clone().addScaledVector(n, -pole.dot(n)); if (p.lengthSq() < 1e-9) p.set(0, -1, 0);
  return A.clone().addScaledVector(n, along).addScaledVector(p.normalize(), h);
}

// A WebGL canvas with its own scene, lights and camera
class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene(); this.view = new THREE.Group(); this.scene.add(this.view);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a66, 1.6));
    this.key = new THREE.DirectionalLight(0xffffff, 2.2); this.key.position.set(0.6, 1, 1.2); this.scene.add(this.key);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 5000);
  }
  size() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return null;
    if (this.w !== w || this.h !== h) { this.w = w; this.h = h; this.renderer.setSize(w, h, false); }
    return [w, h];
  }
  render() { this.renderer.render(this.scene, this.camera); }
}

let profile = null;
const ready = (async () => { const c = document.createElement('canvas'); if (!c.getContext('webgl2') && !c.getContext('webgl')) throw new Error('no WebGL'); })();

// The Profile character: standing in its idle animation, turning slowly; drag to turn it yourself.
// The Profile character: standing in its idle animation, turning slowly; drag to turn it. Choosing the other character
// swaps the model in the same scene.
function profileStage(canvas) {
  const pr = { canvas, st: new Stage(canvas), c: null, kind: null, making: null, yaw: 0.5, drag: null, last: performance.now() };
  canvas.addEventListener('pointerdown', e => { pr.drag = e.clientX; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (pr.drag == null) return; pr.yaw += (e.clientX - pr.drag) * 0.01; pr.drag = e.clientX; });
  canvas.addEventListener('pointerup', () => { pr.drag = null; });
  const loop = now => {
    if (!canvas.isConnected) return;
    requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - pr.last) / 1000); pr.last = now;
    if (!canvas.offsetParent || !pr.c) return; // hidden view, or the model still loading: nothing to draw
    if (pr.drag == null) pr.yaw += dt * 0.25;
    pr.mixer.update(dt); pr.c.root.rotation.y = pr.yaw;
    const sz = pr.st.size(); if (!sz) return;
    const h = pr.c.scale * pr.c.modelH, cam = pr.st.camera; cam.aspect = sz[0] / sz[1];
    cam.fov = 30; cam.position.set(0, h * 0.55, h * 2.1); cam.lookAt(0, h * 0.5, 0); cam.updateProjectionMatrix();
    pr.st.render();
  };
  requestAnimationFrame(loop);
  return pr;
}
async function showProfile(canvas, body, look) {
  const kind = MODELS[look.body] ? look.body : 'male';
  if (!profile || profile.canvas !== canvas) profile = profileStage(canvas);
  const pr = profile;
  if (pr.kind !== kind) {
    pr.kind = kind;
    pr.making = Climber.create(kind).then(c => {
      if (pr.kind !== kind) return; // another character was chosen meanwhile
      c.idle.tracks = c.idle.tracks.filter(t => !t.name.endsWith('.position') || /^(root|pelvis)\./.test(t.name)); // keep your arm span
      if (pr.c) pr.st.view.remove(pr.c.root);
      pr.c = c; pr.mixer = new THREE.AnimationMixer(c.root); pr.mixer.clipAction(c.idle).play(); pr.st.view.add(c.root);
    });
  }
  await pr.making;
  if (!pr.c || pr.kind !== kind) return;
  pr.c.shape(body); pr.c.root.scale.setScalar(pr.c.scale); pr.c.look(look);
}

// The climber on the board, drawn off screen and copied onto the board canvas (so recordings include it). v is drawBoard's
// view: { w, h, yaw, pitch, k, D }; the joints are already in its world coordinates (inches), so the model lines up with the
// holds drawn underneath. One off-screen stage per character, made on first use.
const boards = {}, boardMaking = {};
const kindOf = look => MODELS[look && look.body] ? look.body : 'male';
function prepareBoard(look) {
  const kind = kindOf(look);
  return boardMaking[kind] || (boardMaking[kind] = Climber.create(kind).then(c => { const canvas = document.createElement('canvas'), st = new Stage(canvas); st.view.add(c.root); boards[kind] = { canvas, st, c }; }));
}
function drawOnBoard(v, joints, body, look) {
  const b = boards[kindOf(look)]; if (!b) return null;
  const { st, c, canvas } = b;
  st.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); st.renderer.setSize(v.w, v.h, false);
  c.shape(body); c.look(look);
  c.pose(Object.fromEntries(Object.entries(joints).map(([k, p]) => [k, Array.isArray(p) && p.length === 3 ? new THREE.Vector3(p[0], p[1], p[2]) : p])));
  // drawBoard's projection: turn by yaw about y, then pitch about x, then look from distance D with k pixels per inch
  st.view.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeRotationX(v.pitch).multiply(new THREE.Matrix4().makeRotationY(v.yaw)));
  const cam = st.camera; cam.aspect = v.w / v.h; cam.fov = 2 * Math.atan(v.h / (2 * v.k * v.D)) * 180 / Math.PI;
  cam.position.set(0, 0, v.D); cam.lookAt(0, 0, 0); cam.near = 1; cam.far = v.D * 4; cam.updateProjectionMatrix();
  st.render();
  return canvas;
}

window.Climber3D = { ready, prefetch: look => fetchFiles(kindOf(look)), showProfile, prepareBoard, boardReady: look => !!boards[kindOf(look)], drawOnBoard };
window.dispatchEvent(new Event('climber3d'));
