import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Group, Matrix4, Mesh, MeshPhongMaterial } from 'three';
import { batchExampleFloor } from '../src/example-floor.js';

test('the pendulum floor renders in two batches preserving every tile transform and color', () => {
  const ground = new Group();
  ground.name = 'ground_plane';
  const link = new Group();
  link.name = 'link';
  ground.add(link);
  const expected = new Map();
  for (let i = 0; i < 12; i++) {
    for (let j = 0; j < 12; j++) {
      const tile = new Group();
      tile.name = `tile_${i}_${j}`;
      tile.position.set(i - 5.5, j - 5.5, -0.01);
      const color = (i + j) % 2 ? 0x26262b : 0x9e9ea3;
      tile.add(new Mesh(new BoxGeometry(1, 1, 0.02), new MeshPhongMaterial({ color })));
      link.add(tile);
      expected.set(tile.position.toArray().join(), color);
    }
  }
  batchExampleFloor(ground, 'other');
  assert.equal(link.children.length, 144);
  const last = link.children.at(-1);
  last.name = 'other';
  batchExampleFloor(ground, 'pendulum');
  assert.equal(link.children.length, 144);
  last.name = 'tile_11_11';
  batchExampleFloor(ground, 'pendulum');
  assert.equal(link.children.length, 2);
  const actual = new Map();
  for (const mesh of link.children) {
    assert.ok(mesh.isInstancedMesh);
    for (let i = 0; i < mesh.count; i++) {
      const matrix = new Matrix4();
      mesh.getMatrixAt(i, matrix);
      assert.ok(Math.abs(matrix.elements[14] + 0.01) < 1e-8);
      actual.set([matrix.elements[12], matrix.elements[13], -0.01].join(), mesh.material.color.getHex());
    }
  }
  assert.deepEqual(actual, expected);
});
