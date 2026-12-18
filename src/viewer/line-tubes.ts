import * as THREE from 'three';

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const UNIT_SCALE = new THREE.Vector3(1, 1, 1);
const MIN_SEGMENT_LENGTH = 1e-12;

/**
 * Build a merged cylindrical pick-volume BufferGeometry around non-indexed
 * line-segment vertex pairs `(2k, 2k+1)` in `geometry`, disposing every
 * temporary segment cylinder immediately.
 */
export function buildMergedLineTubes(
  geometry: THREE.BufferGeometry,
  radius = 0.08,
  radialSegments = 6,
): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  if (!Number.isFinite(radius) || radius <= 0) {
    return merged;
  }
  const posAttr = geometry.getAttribute('position');
  if (!posAttr || posAttr.count < 2) {
    return merged;
  }

  const allPositions: number[] = [];
  const allNormals: number[] = [];
  const allIndices: number[] = [];
  let indexOffset = 0;

  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const matrix = new THREE.Matrix4();

  for (let i = 0; i + 1 < posAttr.count; i += 2) {
    p1.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
    p2.set(posAttr.getX(i + 1), posAttr.getY(i + 1), posAttr.getZ(i + 1));
    if (
      !Number.isFinite(p1.x) || !Number.isFinite(p1.y) || !Number.isFinite(p1.z)
      || !Number.isFinite(p2.x) || !Number.isFinite(p2.y) || !Number.isFinite(p2.z)
    ) {
      continue;
    }
    dir.subVectors(p2, p1);
    const len = dir.length();
    if (!Number.isFinite(len) || len <= MIN_SEGMENT_LENGTH) {
      continue;
    }

    mid.addVectors(p1, p2).multiplyScalar(0.5);
    if (!Number.isFinite(mid.x) || !Number.isFinite(mid.y) || !Number.isFinite(mid.z)) {
      continue;
    }
    const unitDir = dir.divideScalar(len);
    if (unitDir.x <= -1 + 1e-12 && Math.abs(unitDir.y) < 1e-12 && Math.abs(unitDir.z) < 1e-12) {
      quaternion.setFromAxisAngle(Y_AXIS, Math.PI);
    } else {
      quaternion.setFromUnitVectors(X_AXIS, unitDir);
    }
    matrix.compose(mid, quaternion, UNIT_SCALE);

    const tubeGeo = new THREE.CylinderGeometry(radius, radius, len, radialSegments);
    try {
      tubeGeo.rotateZ(Math.PI / 2);
      tubeGeo.applyMatrix4(matrix);

      const pos = tubeGeo.getAttribute('position');
      const norm = tubeGeo.getAttribute('normal');
      const idx = tubeGeo.getIndex();
      if (!pos || !idx) continue;

      for (let j = 0; j < pos.count; j++) {
        allPositions.push(pos.getX(j), pos.getY(j), pos.getZ(j));
        if (norm) allNormals.push(norm.getX(j), norm.getY(j), norm.getZ(j));
      }
      for (let j = 0; j < idx.count; j++) {
        allIndices.push(idx.getX(j) + indexOffset);
      }
      indexOffset += pos.count;
    } finally {
      tubeGeo.dispose();
    }
  }

  if (allPositions.length > 0) {
    merged.setAttribute('position', new THREE.Float32BufferAttribute(allPositions, 3));
    if (allNormals.length > 0) {
      merged.setAttribute('normal', new THREE.Float32BufferAttribute(allNormals, 3));
    }
    merged.setIndex(allIndices);
  }
  return merged;
}
