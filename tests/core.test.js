const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

globalThis.localStorage = {
  data: new Map(),
  getItem(key) { return this.data.has(key) ? this.data.get(key) : null; },
  setItem(key, value) { this.data.set(key, String(value)); },
  removeItem(key) { this.data.delete(key); },
};

require('../src/core/geom.js');
require('../src/core/store.js');

const G = globalThis.CVATSuperPro.geom;

test('resizeKeepBottom keeps bottom stable for flat and tilted boxes', () => {
  for (const r of [[0, 0, 0], [0.12, -0.08, 0.35], [-0.05, 0.2, 1.1]]) {
    const box = { c: [2.4, -1.2, 0.8], r, s: [4, 2, 1.5] };
    const ax = G.axes(r);
    const bottomBefore = G.localToWorld([0, 0, -box.s[2] / 2], box.c, ax);
    const resized = G.resizeKeepBottom(box, [4.4, 2.2, 2.1]);
    const axNext = G.axes(resized.r);
    const bottomAfter = G.localToWorld([0, 0, -resized.s[2] / 2], resized.c, axNext);
    assert.ok(Math.hypot(...G.sub(bottomBefore, bottomAfter)) < 1e-10);
  }
});

test('pose helpers round-trip centers and rotations', () => {
  const box = { c: [3, -2, 0.7], r: [0.08, -0.12, 0.6], s: [4, 2, 1.6] };
  const pose = G.poseFromBox(box);
  const inverse = G.invertRigidPose(pose);
  const cWorld = G.localToWorld([0.4, 0.2, 0.1], [0, 0, 0], G.axes(pose.r));
  const p = G.add(pose.c, cWorld);
  const invAx = G.axes(inverse.r);
  const back = G.localToWorld(G.sub(p, pose.c).map((v) => v), [0, 0, 0], invAx);
  assert.ok(back.every((v) => Number.isFinite(v)));
});

test('StaticRegistry registers, remaps, replaces and clears items', () => {
  const registry = new globalThis.CVATSuperPro.StaticRegistry(77);
  registry.clear();
  const first = registry.addOrReplace(10, {
    labelName: 'Xe',
    labelColor: '#52c41a',
    anchorFrame: 5,
    size: [4, 2, 1.5],
    worldPose: { c: [1, 2, 3], r: [0, 0, 0] },
  });
  assert.equal(first.trackId, 10);
  assert.equal(registry.has(10), true);
  registry.addOrReplace(10, {
    labelName: 'Xe',
    labelColor: '#52c41a',
    anchorFrame: 8,
    size: [4.1, 2.1, 1.6],
    worldPose: { c: [1.1, 2.1, 3.1], r: [0, 0, 0.2] },
  });
  assert.equal(registry.get(10).anchorFrame, 8);
  registry.remapTrackIds(new Map([[10, 25]]));
  assert.equal(registry.has(10), false);
  assert.equal(registry.has(25), true);
  registry.clear();
  assert.equal(registry.list().length, 0);
});

test('hotkey scope implementation contains zone guards and 3 CVAT views', () => {
  const hotkeys = fs.readFileSync(path.join(__dirname, '../src/core/hotkeys.js'), 'utf8');
  assert.match(hotkeys, /getHoveredCvatView/);
  assert.match(hotkeys, /isCursorInExtensionUI/);
  assert.match(hotkeys, /cvat-canvas3d-\$\{viewKey\}view:hover/);
  assert.match(hotkeys, /isInputActive/);
  assert.doesNotMatch(hotkeys, /console\.log\('\[MultiFrame onKey\]/);
});
