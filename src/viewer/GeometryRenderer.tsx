import { parseNativeShapeMetadata } from '@/core/ir/schema/shapes';
import { useAppStore } from '@/state/store';
import * as THREE from 'three';
import { useEffect, useMemo, useRef } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import { generateShape } from '@/geometry/primitives/generators';
import type { AnyShapeParams } from '@/geometry/primitives/types';
import { getSTLGeometry, restoreSTLGeometry, usesImportedPreview } from '@/geometry/import/stl-geometry-cache';
import { groupByBodyId } from '@/geometry/editing';
import { toRadiansTuple } from '@/geometry/transforms';
import type { GeometryAsset, GeometryEdge, GeometryVertex } from '@/core/ir/types';
import type { PickFilterType, ViewMode } from '@/state/store';
import { resolvePickedFace } from './face-picking';
import { buildMergedLineTubes } from './line-tubes';
import { solidMaterialDisplayProps } from './display-mode';

export function GeometryRenderer({ isDark = true }: { isDark?: boolean } = {}) {
  const bodies = useAppStore((s) => s.ir.geometry.bodies);
  const assets = useAppStore((s) => s.ir.assets);
  const faces = useAppStore((s) => s.ir.geometry.faces);
  const edges = useAppStore((s) => s.ir.geometry.edges);
  const vertices = useAppStore((s) => s.ir.geometry.vertices);
  const pickFilter = useAppStore((s) => s.pickFilter);
  const viewMode = useAppStore((s) => s.viewMode);
  const selectedIds = useAppStore((s) => s.selectedEntityIds);
  const hoveredId = useAppStore((s) => s.hoveredEntityId);
  const setSelectedEntities = useAppStore((s) => s.setSelectedEntities);
  const toggleEntitySelection = useAppStore((s) => s.toggleEntitySelection);
  const setHoveredEntity = useAppStore((s) => s.setHoveredEntity);

  const facesByBody = useMemo(() => groupByBodyId(faces), [faces]);
  const edgesByBody = useMemo(() => groupByBodyId(edges), [edges]);
  const verticesByBody = useMemo(() => groupByBodyId(vertices), [vertices]);
  const assetsById = useMemo(() => new Map(assets.map((item) => [item.id, item])), [assets]);

  return (
    <group>
      {bodies.map((body) => {
        if (!body.visible) return null;
        const bodyFaces = facesByBody.get(body.id) ?? [];
        const bodyEdges = edgesByBody.get(body.id) ?? [];
        const bodyVertices = verticesByBody.get(body.id) ?? [];
        const childIds = new Set([...bodyFaces, ...bodyEdges, ...bodyVertices].map((item) => item.id));
        const isSelected = selectedIds.includes(body.id) || selectedIds.some((id) => childIds.has(id));
        const isHovered = hoveredId === body.id;
        const isLineModel = body.category === 'beam_region';

        const selectEntity = (id: string, e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          if (e.nativeEvent.shiftKey || e.nativeEvent.ctrlKey || e.nativeEvent.metaKey) {
            toggleEntitySelection(id);
          } else {
            setSelectedEntities([id]);
          }
        };
        const handleBodyClick = (e: ThreeEvent<MouseEvent>) => {
          if (pickFilter === 'body') selectEntity(body.id, e);
        };
        const handleSolidClick = (e: ThreeEvent<MouseEvent>) => {
          if (pickFilter === 'body') {
            selectEntity(body.id, e);
            return;
          }
          if (pickFilter !== 'face') return;
          const face = resolvePickedFace(body, bodyFaces, {
            faceIndex: e.faceIndex,
            normal: e.face?.normal,
            getLocalPoint: () => e.object.worldToLocal(e.point.clone()),
          });
          if (face) selectEntity(face.id, e);
        };

        if (isLineModel) {
          return (
            <LineMesh
              key={body.id}
              metadata={body.metadata}
              position={body.transform.position}
              rotation={body.transform.rotation}
              scale={body.transform.scale}
              color={body.color}
              isSelected={isSelected}
              isHovered={isHovered}
              onClick={handleBodyClick}
              onHover={(h) => setHoveredEntity(h ? body.id : null)}
              topologyEdges={bodyEdges}
              topologyVertices={bodyVertices}
              pickFilter={pickFilter}
              selectedIds={selectedIds}
              onSelect={selectEntity}
            />
          );
        }

        return (
          <SolidMesh
            key={body.id}
            bodyId={body.id}
            asset={body.asset_ref ? assetsById.get(body.asset_ref) : undefined}
            metadata={body.metadata}
            position={body.transform.position}
            rotation={body.transform.rotation}
            scale={body.transform.scale}
            color={body.color}
            viewMode={viewMode}
            isDark={isDark}
            isSelected={isSelected}
            isHovered={isHovered}
            onClick={handleSolidClick}
            onHover={(h) => setHoveredEntity(h ? body.id : null)}
            topologyEdges={bodyEdges}
            topologyVertices={bodyVertices}
            pickFilter={pickFilter}
            selectedIds={selectedIds}
            onSelect={selectEntity}
          />
        );
      })}

      {/* Click on empty space to deselect */}
      <mesh
        visible={false}
        position={[0, 0, 0]}
        onClick={() => setSelectedEntities([])}
      >
        <planeGeometry args={[1000, 1000]} />
      </mesh>
    </group>
  );
}

interface SolidMeshProps {
  bodyId: string;
  asset?: GeometryAsset;
  metadata: Record<string, unknown>;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  color: string;
  viewMode: ViewMode;
  isDark: boolean;
  isSelected: boolean;
  isHovered: boolean;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
  onHover: (hovered: boolean) => void;
  topologyEdges: GeometryEdge[];
  topologyVertices: GeometryVertex[];
  pickFilter: PickFilterType;
  selectedIds: string[];
  onSelect: (id: string, event: ThreeEvent<MouseEvent>) => void;
}

function SolidMesh({ bodyId, asset, metadata, position, rotation, scale, color, viewMode, isDark, isSelected, isHovered, onClick, onHover, topologyEdges, topologyVertices, pickFilter, selectedIds, onSelect }: SolidMeshProps) {
  const { geometry, owned } = useMemo(() => {
    try {
      const params = metadata as AnyShapeParams;
      if (!params.shapeType) return { geometry: new THREE.BufferGeometry(), owned: true };
      // Imported CAD and STL share the persisted triangulated preview cache.
      if (usesImportedPreview(metadata)) {
        const cached = getSTLGeometry(bodyId);
        if (cached) return { geometry: cached, owned: false };
        if (asset) return { geometry: restoreSTLGeometry(bodyId, asset), owned: false };
        console.error(`Imported body ${bodyId} has no persisted preview asset.`);
        return { geometry: new THREE.BufferGeometry(), owned: true };
      }
      const result = generateShape(parseNativeShapeMetadata(metadata));
      return { geometry: result.threeGeometry, owned: true };
    } catch (e) {
      console.error('Failed to generate solid geometry:', e);
      return { geometry: new THREE.BufferGeometry(), owned: true };
    }
  }, [asset, bodyId, metadata]);

  useEffect(() => () => {
    if (owned) geometry.dispose();
  }, [geometry, owned]);

  const edgesGeometry = useMemo(
    () => (geometry.getAttribute('position') ? new THREE.EdgesGeometry(geometry) : new THREE.BufferGeometry()),
    [geometry],
  );
  useEffect(() => () => {
    edgesGeometry.dispose();
  }, [edgesGeometry]);

  const displayColor = isSelected
    ? '#4a90d9'
    : isHovered
      ? '#5da0e9'
      : color;
  const display = solidMaterialDisplayProps(viewMode, isSelected, isHovered, isDark);
  const materialRef = useRef<THREE.MeshStandardMaterial>(null);
  useEffect(() => {
    if (materialRef.current) {
      materialRef.current.needsUpdate = true;
    }
  }, [display.transparent, display.wireframe, display.depthWrite]);
  const rotationInRadians = useMemo(() => toRadiansTuple(rotation), [rotation]);

  return (
    <group position={position} rotation={rotationInRadians} scale={scale}>
      <mesh
        geometry={geometry}
        onClick={onClick}
        onPointerEnter={() => onHover(true)}
        onPointerLeave={() => onHover(false)}
      >
        <meshStandardMaterial
          ref={materialRef}
          color={displayColor}
          wireframe={display.wireframe}
          transparent={display.transparent}
          opacity={display.opacity}
          depthWrite={display.depthWrite}
          side={THREE.DoubleSide}
        />
      </mesh>
      <lineSegments geometry={edgesGeometry}>
        <lineBasicMaterial
          color={display.edgeColor}
          transparent
          opacity={display.edgeOpacity}
        />
      </lineSegments>
      <TopologyPicker edges={topologyEdges} vertices={topologyVertices} pickFilter={pickFilter} selectedIds={selectedIds} onSelect={onSelect} />
    </group>
  );
}

interface LineMeshProps {
  metadata: Record<string, unknown>;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  color: string;
  isSelected: boolean;
  isHovered: boolean;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
  onHover: (hovered: boolean) => void;
  topologyEdges: GeometryEdge[];
  topologyVertices: GeometryVertex[];
  pickFilter: PickFilterType;
  selectedIds: string[];
  onSelect: (id: string, event: ThreeEvent<MouseEvent>) => void;
}

function LineMesh({ metadata, position, rotation, scale, color, isSelected, isHovered, onClick, onHover, topologyEdges, topologyVertices, pickFilter, selectedIds, onSelect }: LineMeshProps) {
  const geometry = useMemo(() => {
    try {
      const params = metadata as AnyShapeParams;
      if (!params.shapeType) return new THREE.BufferGeometry();
      const result = generateShape(params);
      return result.threeGeometry;
    } catch (e) {
      console.error('Failed to generate line geometry:', e);
      return new THREE.BufferGeometry();
    }
  }, [metadata]);

  useEffect(() => () => {
    geometry.dispose();
  }, [geometry]);

  const mergedGeo = useMemo(() => buildMergedLineTubes(geometry), [geometry]);
  useEffect(() => () => {
    mergedGeo.dispose();
  }, [mergedGeo]);

  const displayColor = isSelected ? '#4a90d9' : isHovered ? '#5da0e9' : color;
  const lineColor = isSelected ? '#ffffff' : isHovered ? '#aaccff' : color;
  const rotationInRadians = useMemo(() => toRadiansTuple(rotation), [rotation]);

  return (
    <group position={position} rotation={rotationInRadians} scale={scale}>
      {/* Visible lines */}
      <lineSegments geometry={geometry}>
        <lineBasicMaterial color={lineColor} linewidth={2} />
      </lineSegments>

      {/* Invisible clickable tubes */}
      <mesh
        geometry={mergedGeo}
        onClick={onClick}
        onPointerEnter={() => onHover(true)}
        onPointerLeave={() => onHover(false)}
      >
        <meshStandardMaterial
          color={displayColor}
          transparent
          opacity={isSelected || isHovered ? 0.6 : 0}
        />
      </mesh>

      {/* Nodes (spheres at vertices) */}
      <NodeSpheres geometry={geometry} color={displayColor} isSelected={isSelected} />
      <TopologyPicker edges={topologyEdges} vertices={topologyVertices} pickFilter={pickFilter} selectedIds={selectedIds} onSelect={onSelect} />
    </group>
  );
}

function TopologyPicker({
  edges,
  vertices,
  pickFilter,
  selectedIds,
  onSelect,
}: {
  edges: GeometryEdge[];
  vertices: GeometryVertex[];
  pickFilter: PickFilterType;
  selectedIds: string[];
  onSelect: (id: string, event: ThreeEvent<MouseEvent>) => void;
}) {
  const vertexMap = useMemo(() => new Map(vertices.map((vertex) => [vertex.id, vertex])), [vertices]);
  return (
    <>
      {edges.map((edge) => {
        const start = vertexMap.get(edge.vertex_ids[0]);
        const end = vertexMap.get(edge.vertex_ids[1]);
        const selected = selectedIds.includes(edge.id);
        if (!start || !end || (pickFilter !== 'edge' && !selected)) return null;
        return <EdgePicker key={edge.id} edge={edge} start={start.position} end={end.position} selected={selected} onSelect={onSelect} />;
      })}
      {vertices.map((vertex) => {
        const selected = selectedIds.includes(vertex.id);
        if (pickFilter !== 'vertex' && !selected) return null;
        return (
          <mesh key={vertex.id} position={vertex.position} onClick={(event) => onSelect(vertex.id, event)}>
            <sphereGeometry args={[0.14, 10, 10]} />
            <meshStandardMaterial color={selected ? '#ffffff' : '#ffca28'} depthTest={false} />
          </mesh>
        );
      })}
    </>
  );
}

function EdgePicker({
  edge,
  start,
  end,
  selected,
  onSelect,
}: {
  edge: GeometryEdge;
  start: [number, number, number];
  end: [number, number, number];
  selected: boolean;
  onSelect: (id: string, event: ThreeEvent<MouseEvent>) => void;
}) {
  const transform = useMemo(() => {
    const from = new THREE.Vector3(...start);
    const to = new THREE.Vector3(...end);
    const direction = new THREE.Vector3().subVectors(to, from);
    const length = direction.length();
    const midpoint = new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5);
    const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    return { length, midpoint, quaternion };
  }, [end, start]);
  if (transform.length <= 1e-12) return null;
  return (
    <mesh position={transform.midpoint} quaternion={transform.quaternion} onClick={(event) => onSelect(edge.id, event)}>
      <cylinderGeometry args={[0.07, 0.07, transform.length, 6]} />
      <meshStandardMaterial color={selected ? '#ffffff' : '#ff9800'} transparent opacity={selected ? 1 : 0.7} depthTest={false} />
    </mesh>
  );
}

function NodeSpheres({ geometry, color, isSelected }: { geometry: THREE.BufferGeometry; color: string; isSelected: boolean }) {
  const positions = useMemo(() => {
    const posAttr = geometry.getAttribute('position');
    if (!posAttr) return [];
    const unique = new Map<string, [number, number, number]>();
    for (let i = 0; i < posAttr.count; i++) {
      const key = `${posAttr.getX(i).toFixed(4)},${posAttr.getY(i).toFixed(4)},${posAttr.getZ(i).toFixed(4)}`;
      if (!unique.has(key)) {
        unique.set(key, [posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i)]);
      }
    }
    return Array.from(unique.values());
  }, [geometry]);

  return (
    <>
      {positions.map((pos, i) => (
        <mesh key={i} position={pos}>
          <sphereGeometry args={[0.12, 8, 8]} />
          <meshStandardMaterial color={isSelected ? '#ffffff' : color} />
        </mesh>
      ))}
    </>
  );
}
