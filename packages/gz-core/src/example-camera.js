export function frameExampleWorld(scene, world) {
  if (world !== 'pendulum') return;
  scene.defaultCameraPosition.set(1.2, -4, 2.4);
  scene.defaultCameraLookAt.set(0, 0, 1.45);
  scene.resetView();
}
