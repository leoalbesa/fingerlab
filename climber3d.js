// FingerLab's 3D climber: Quaternius' CC0 base character (assets/climber, see its LICENSE.txt) shaped to your body
// (height, arm span, the thickness of each segment from bodyweight and your body scan) with your look, standing in the
// Profile view and posed on the board by the beta (the joints come from climberPose in index.html).
// index.html loads this module only when a 3D view is shown; if WebGL or the files are missing it keeps its 2D drawings.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const MODEL_H = 1.81, MODEL_SPAN = 1.86; // the base character's height and fingertip span, metres
const SKIN_MEAN = new THREE.Color(0.3875, 0.176, 0.0822); // its texture's average skin colour (linear)
const TOPS = { none: 0, tank: 1, tee: 2, long: 3 };
const HAIRS = { short: 'Hair_SimpleParted', long: 'Hair_Long', bun: 'Hair_Long', shaved: 'Hair_Buzzed' };
// body parts by bone, for the thickness of each segment and where the t-shirt and shorts go
const PART = { upperarm: 'ua', lowerarm: 'fa', thigh: 'th', calf: 'sh', spine_02: 'chest', spine_03: 'chest', spine_01: 'waist', pelvis: 'hips' };
const partOf = name => PART[name.replace(/_[lr]$/, '')];

let files = null; // the model and idle animation, fetched once
const fetchFiles = () => files || (files = Promise.all(['climber.glb', 'idle.glb'].map(f => fetch('assets/climber/' + f).then(r => {
  if (!r.ok) throw new Error(f + ' ' + r.status); return r.arrayBuffer();
}))));

// One character: its own copy of the model, so the Profile and the board can each have one.
class Climber {
  static async create() {
    const [model, idle] = await fetchFiles(), loader = new GLTFLoader();
    const [g, a] = await Promise.all([loader.parseAsync(model.slice(0), 'assets/climber/'), loader.parseAsync(idle.slice(0), 'assets/climber/')]);
    return new Climber(g.scene, a.animations[0]);
  }
  constructor(scene, idle) {
    this.root = scene; this.idle = idle;
    this.bones = {}; scene.traverse(o => { if (o.isBone) this.bones[o.name] = o; });
    this.rest = new Map(Object.values(this.bones).map(b => [b, { p: b.position.clone(), q: b.quaternion.clone(), p0: b.position.clone() }]));
    scene.updateMatrixWorld(true); // each bone's rest orientation, to know where its front and its bend are
    this.restWQ = new Map(Object.values(this.bones).map(b => [b, b.getWorldQuaternion(new THREE.Quaternion())]));
    this.meshes = {}; scene.traverse(o => { if (o.isSkinnedMesh) { this.meshes[o.name] = o; o.frustumCulled = false; } });
    this.uniforms = { uSkin: { value: new THREE.Color() }, uShirt: { value: new THREE.Color() }, uShorts: { value: new THREE.Color() }, uTop: { value: 2 }, uHem: { value: 0.72 } };
    this.body = this.meshes.SuperHero_Male || Object.values(this.meshes).find(m => m.material.name === 'MI_Skin');
    this.prepareBody();
    for (const name of Object.values(HAIRS).concat('Hair_Beard')) if (this.meshes[name]) this.meshes[name].material = this.meshes[name].material.clone();
  }
  // per vertex: which body part (bone) it belongs to, for its thickness; the clothes are cut in the shader from where the
  // point sits on the model at rest (T-pose, metres: y up from the floor, x to its left, arms out along x)
  prepareBody() {
    const m = this.body, geo = m.geometry, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, n = geo.attributes.position.count;
    const parts = m.skeleton.bones.map(b => partOf(b.name)), weights = [];
    for (let i = 0; i < n; i++) {
      const w = {};
      for (let k = 0; k < 4; k++) { const b = si.getComponent(i, k), wt = sw.getComponent(i, k), pt = parts[b]; if (wt && pt) w[pt] = (w[pt] || 0) + wt; }
      weights.push(w);
    }
    geo.setAttribute('inflate', new THREE.BufferAttribute(new Float32Array(n), 1));
    this.partWeights = weights;
    this.partRadius = this.measureRadii();
    const u = this.uniforms, mat = m.material = m.material.clone();
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float inflate;\nvarying vec3 vRest;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;\ntransformed += normalize(objectNormal) * inflate;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSkin, uShirt, uShorts;\nuniform float uTop, uHem;\nvarying vec3 vRest;')
        .replace('#include <map_fragment>', `#ifdef USE_MAP
  vec4 texel = texture2D(map, vMapUv);
  float lum = dot(texel.rgb, vec3(.299, .587, .114)), sat = max(texel.r, max(texel.g, texel.b)) - min(texel.r, min(texel.g, texel.b));
  vec3 skin = uSkin * pow(texel.rgb / vec3(${SKIN_MEAN.r}, ${SKIN_MEAN.g}, ${SKIN_MEAN.b}), vec3(0.55));
  float x = abs(vRest.x), y = vRest.y, e = fwidth(y) * 1.5 + 0.002;
  #define CUT(v, edge) smoothstep(edge - e, edge + e, v)
  // the top: uTop 0 none, 1 tank top, 2 T-shirt, 3 long sleeve. Neckline lower at the front, over the shoulders to the neck
  float neck = 1.47 - 0.03 * step(0.03, vRest.z) + 0.12 * smoothstep(0.07, 0.12, x);
  float trunk = CUT(y, 0.97) * (1.0 - CUT(y, neck)) * (1.0 - CUT(x, 0.215));
  float strap = 1.0 - CUT(x, 0.15) * CUT(y, 1.30); // a tank top leaves the shoulders bare
  float sleeve = (1.0 - CUT(x, uTop > 2.5 ? 0.70 : 0.36)) * CUT(y, 1.30) * CUT(x, 0.15);
  float top = step(0.5, uTop) * max(trunk * (uTop < 1.5 ? strap : 1.0), uTop > 1.5 ? sleeve : 0.0);
  // the bottoms: from the waist down to the hem (mid-thigh shorts or ankle-length trousers); the model's briefs too
  float briefs = (1.0 - smoothstep(0.03, 0.06, sat)) * (1.0 - smoothstep(0.09, 0.14, lum)) * step(0.8, y) * step(y, 1.1);
  float bottoms = max(briefs, CUT(y, uHem) * (1.0 - CUT(y, 1.0)) * (1.0 - CUT(x, 0.3)));
  float cuff = step(uHem, 0.5) * (1.0 - CUT(y, uHem + 0.05));
  float shoe = 1.0 - CUT(y, 0.12);
  vec3 col = mix(skin, uShirt * 0.9, top);
  col = mix(col, uShorts * mix(0.9, 0.7, cuff), bottoms); // trousers end in a darker elastic cuff
  col = mix(col, mix(vec3(0.03), vec3(0.45, 0.06, 0.04), step(0.035, y) * step(y, 0.06)), shoe); // climbing shoes: black, a red rand
  diffuseColor.rgb *= col;
#endif`);
    };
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
    this.scale = h / MODEL_H;
    const arm = (span / h) / (MODEL_SPAN / MODEL_H);
    for (const s of ['l', 'r']) for (const n of ['lowerarm_', 'hand_']) { const b = this.bones[n + s]; if (b) { const r = this.rest.get(b); r.p.copy(r.p0).multiplyScalar(arm); b.position.copy(r.p); } }
    this.ratio = body.ratio || {}; this.inflate();
  }
  // each point moves along its normal: your body's thickness, plus how loose the clothes over it are (metres)
  inflate() {
    const inf = this.body.geometry.attributes.inflate, pos = this.body.geometry.attributes.position, r = this.partRadius, k = this.ratio || {}, c = this.fit || {};
    for (let i = 0; i < inf.count; i++) {
      let d = 0; for (const [pt, wt] of Object.entries(this.partWeights[i])) d += wt * (r[pt] || 0) * ((k[pt] || 1) - 1);
      const x = Math.abs(pos.getX(i)), y = pos.getY(i);
      if (c.top && y > 0.97 && y < 1.5 && (x < 0.2 || (y > 1.3 && x < c.sleeve))) d += c.top * (x < 0.2 ? 1 : 0.7); // the top hangs a little off the chest and arms
      if (y > c.hem && y < 1.0 && x < 0.3) d += c.legs * (y < c.hem + 0.05 && c.cuff ? 0.35 : 1); // shorts, or wide trousers gathered in a cuff at the ankle
      inf.array[i] = d;
    }
    inf.needsUpdate = true;
  }
  look(look) {
    const u = this.uniforms, c = new THREE.Color();
    u.uSkin.value.set(look.skinHex); u.uShirt.value.set(look.shirt); u.uShorts.value.set(look.shorts);
    u.uTop.value = TOPS[look.top] ?? 2; u.uHem.value = look.bottom === 'trousers' ? 0.12 : 0.72;
    const top = u.uTop.value, trousers = look.bottom === 'trousers';
    const fit = { top: [0, 0.006, 0.009, 0.009][top], sleeve: top === 3 ? 0.7 : 0.36, hem: u.uHem.value, legs: trousers ? 0.016 : 0.01, cuff: trousers };
    if (JSON.stringify(fit) !== JSON.stringify(this.fit)) { this.fit = fit; this.inflate(); }
    for (const [key, name] of Object.entries(HAIRS)) if (this.meshes[name]) this.meshes[name].visible = false;
    const hair = this.meshes[HAIRS[look.hair] || HAIRS.short], beard = this.meshes.Hair_Beard;
    for (const m of [hair, beard]) if (m) m.material.color.copy(c.set(look.hairCol)).multiplyScalar(1 / 0.28); // the strands' texture is grey: tint it
    if (hair) hair.visible = true;
    if (beard) { beard.visible = look.beard !== 'none'; beard.material.transparent = look.beard === 'stubble'; beard.material.opacity = look.beard === 'stubble' ? 0.45 : 1; }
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

let profile = null, board = null;
const ready = (async () => { const c = document.createElement('canvas'); if (!c.getContext('webgl2') && !c.getContext('webgl')) throw new Error('no WebGL'); await fetchFiles(); })();

// The Profile character: standing in its idle animation, turning slowly; drag to turn it yourself.
let profileMaking = null;
async function showProfile(canvas, body, look) {
  if (!profileMaking) profileMaking = Climber.create().then(c => {
    const st = new Stage(canvas); st.view.add(c.root);
    c.idle.tracks = c.idle.tracks.filter(t => !t.name.endsWith('.position') || /^(root|pelvis)\./.test(t.name)); // keep your arm span
    const mixer = new THREE.AnimationMixer(c.root); mixer.clipAction(c.idle).play();
    profile = { canvas, st, c, mixer, yaw: 0.5, drag: null, last: performance.now() };
    canvas.addEventListener('pointerdown', e => { profile.drag = e.clientX; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => { if (profile.drag == null) return; profile.yaw += (e.clientX - profile.drag) * 0.01; profile.drag = e.clientX; });
    canvas.addEventListener('pointerup', () => { profile.drag = null; });
    const loop = now => {
      if (!canvas.isConnected) return;
      requestAnimationFrame(loop);
      if (!canvas.offsetParent) { profile.last = now; return; } // hidden view: nothing to draw
      const dt = Math.min(0.1, (now - profile.last) / 1000); profile.last = now;
      if (profile.drag == null) profile.yaw += dt * 0.25;
      profile.mixer.update(dt); profile.c.root.rotation.y = profile.yaw;
      const sz = profile.st.size(); if (!sz) return;
      const h = profile.c.scale * MODEL_H, cam = profile.st.camera; cam.aspect = sz[0] / sz[1];
      cam.fov = 30; cam.position.set(0, h * 0.55, h * 2.1); cam.lookAt(0, h * 0.5, 0); cam.updateProjectionMatrix();
      profile.st.render();
    };
    requestAnimationFrame(loop);
  });
  await profileMaking;
  profile.c.shape(body); profile.c.root.scale.setScalar(profile.c.scale); profile.c.look(look);
}

// The climber on the board, drawn off screen and copied onto the board canvas (so recordings include it). v is drawBoard's
// view: { w, h, yaw, pitch, k, D }; the joints are already in its world coordinates (inches), so the model lines up with the
// holds drawn underneath.
let boardMaking = null;
function prepareBoard() {
  return boardMaking || (boardMaking = Climber.create().then(c => { const canvas = document.createElement('canvas'), st = new Stage(canvas); st.view.add(c.root); board = { canvas, st, c }; }));
}
function drawOnBoard(v, joints, body, look) {
  if (!board) return null;
  const { st, c, canvas } = board;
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

window.Climber3D = { ready, showProfile, prepareBoard, boardReady: () => !!board, drawOnBoard };
window.dispatchEvent(new Event('climber3d'));
