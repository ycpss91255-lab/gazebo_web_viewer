import { InstancedMesh } from 'three';

export function batchExampleFloor(scene, world) {
  if (world !== 'pendulum') return;
  const link = scene.getObjectByName('ground_plane')?.getObjectByName('link');
  if (!link) return;

  const batches = new Map();
  for (let i = 0; i < 12; i++) {
    for (let j = 0; j < 12; j++) {
      const tile = link.getObjectByName(`tile_${i}_${j}`);
      const mesh = tile?.children[0];
      if (tile?.parent !== link || tile.children.length !== 1 || !mesh.isMesh) return;
      if (!mesh.material?.color || mesh.material.map || !mesh.geometry.isBufferGeometry) return;
      const size = mesh.geometry.parameters;
      if (mesh.geometry.type !== 'BoxGeometry' || size?.width !== 1 || size.height !== 1 || size.depth !== 0.02) return;
      const color = mesh.material.color.getHex();
      if (!batches.has(color)) batches.set(color, []);
      batches.get(color).push(mesh);
    }
  }

  for (const meshes of batches.values()) {
    const [first] = meshes;
    const batch = new InstancedMesh(first.geometry, first.material, meshes.length);
    batch.receiveShadow = first.receiveShadow;
    batch.castShadow = first.castShadow;
    meshes.forEach((mesh, index) => {
      const tile = mesh.parent;
      tile.updateMatrix();
      mesh.updateMatrix();
      batch.setMatrixAt(index, tile.matrix.multiply(mesh.matrix));
      link.remove(tile);
    });
    link.add(batch);
  }
}
