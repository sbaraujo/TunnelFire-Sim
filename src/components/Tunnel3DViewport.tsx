import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  EvacuationAgentSnapshot,
  FireScenarioConfig,
  TunnelGeometryConfig,
  VentilationAnalysisResult,
} from '../core/types.ts';

interface Tunnel3DViewportProps {
  geometry: TunnelGeometryConfig;
  scenario: FireScenarioConfig;
  ventilation: VentilationAnalysisResult;
  evacuationAgents?: EvacuationAgentSnapshot[];
}

type CameraPreset = 'isometric' | 'fire' | 'interior' | 'portal';

const _vec3Target = new THREE.Vector3();
const _vec3Pos = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createRoadAsphaltTexture(lanes: number, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#252B33';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle aggregate grain
  for (let i = 0; i < 3200; i++) {
    const x = (i * 73) % 512;
    const y = (i * 137) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Edge lines
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(18, 0, 8, 512);
  ctx.fillRect(486, 0, 8, 512);

  // Lane dividers
  const laneCount = Math.max(1, lanes);
  if (laneCount > 1) {
    ctx.fillStyle = '#F59E0B';
    for (let l = 1; l < laneCount; l++) {
      const x = Math.round((l / laneCount) * 512) - 4;
      for (let y = 16; y < 512; y += 96) {
        ctx.fillRect(x, y, 8, 52);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 18);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createConcreteTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
  ctx.lineWidth = 2;
  for (let y = 0; y <= 256; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  for (let x = 0; x <= 256; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 24);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function buildSectionOuterAndInnerShape(geo: TunnelGeometryConfig): THREE.Shape {
  const W = geo.widthM;
  const H = geo.heightM;
  const t = 0.45; // concrete lining wall thickness (m)
  const shape = new THREE.Shape();

  const traceProfile = (path: THREE.Path | THREE.Shape, w: number, h: number, reverse = false) => {
    const hw = w / 2;
    if (geo.sectionShape === 'rectangular') {
      const pts: Array<[number, number]> = [
        [-hw, 0],
        [hw, 0],
        [hw, h],
        [-hw, h],
      ];
      if (reverse) pts.reverse();
      path.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) path.lineTo(pts[i][0], pts[i][1]);
      path.closePath();
    } else if (geo.sectionShape === 'horseshoe') {
      const r = Math.min(geo.archRadiusM || hw, h * 0.9);
      const wallH = Math.max(0.2, h - r);
      const segs = 28;
      const pts: Array<[number, number]> = [[-hw, 0], [hw, 0], [hw, wallH]];
      for (let i = 1; i < segs; i++) {
        const angle = (i / segs) * Math.PI;
        pts.push([Math.cos(angle) * hw, wallH + Math.sin(angle) * r]);
      }
      pts.push([-hw, wallH]);
      if (reverse) pts.reverse();
      path.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) path.lineTo(pts[i][0], pts[i][1]);
      path.closePath();
    } else {
      // circular TBM bore with flat invert deck
      const R = Math.max(w, h) / 2;
      const cy = h - R;
      const startAngle = Math.asin(Math.max(-0.98, Math.min(0.98, -cy / R)));
      const endAngle = Math.PI - startAngle;
      const segs = 36;
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= segs; i++) {
        const a = startAngle + (i / segs) * (endAngle - startAngle);
        pts.push([Math.cos(a) * R, cy + Math.sin(a) * R]);
      }
      if (reverse) pts.reverse();
      path.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) path.lineTo(pts[i][0], pts[i][1]);
      path.closePath();
    }
  };

  traceProfile(shape, W + t * 2, H + t, false);
  const hole = new THREE.Path();
  traceProfile(hole, W, H, true);
  shape.holes.push(hole);
  return shape;
}

function buildCompositeVehicle(vehicleId: string): THREE.Group {
  const group = new THREE.Group();
  const isBusOrRail = vehicleId.includes('bus') || vehicleId.includes('metro');
  const isTruck = vehicleId.includes('hgv') || vehicleId.includes('tanker');
  const length = isBusOrRail ? 12.5 : isTruck ? 14.0 : 4.8;
  const width = isBusOrRail || isTruck ? 2.5 : 1.9;
  const bodyH = isBusOrRail ? 2.9 : isTruck ? 3.2 : 1.3;

  const paintMat = new THREE.MeshStandardMaterial({
    color: isTruck ? 0x1e3a5f : isBusOrRail ? 0x0284c7 : 0x64748b,
    roughness: 0.35,
    metalness: 0.55,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.6,
    metalness: 0.7,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.9,
    metalness: 0.05,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    roughness: 0.15,
    metalness: 0.85,
  });

  // 1. Primary Chassis
  const chassis = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.92, 0.35, length * 0.96),
    darkMetalMat
  );
  chassis.position.y = 0.45;
  group.add(chassis);

  // 2. Main Body / Cargo
  if (isTruck) {
    const trailer = new THREE.Mesh(
      new THREE.BoxGeometry(width, bodyH - 0.6, length * 0.72),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55, metalness: 0.15 })
    );
    trailer.position.set(0, 0.62 + (bodyH - 0.6) / 2, -length * 0.12);
    group.add(trailer);

    const cab = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.96, bodyH * 0.72, length * 0.22),
      paintMat
    );
    cab.position.set(0, 0.62 + (bodyH * 0.72) / 2, length * 0.36);
    group.add(cab);
  } else {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(width, bodyH, length),
      paintMat
    );
    body.position.y = 0.55 + bodyH / 2;
    group.add(body);
  }

  // 3. Windshield Accent
  const windshield = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.84, bodyH * 0.32, 0.08),
    glassMat
  );
  windshield.position.set(0, 0.62 + bodyH * 0.48, length * 0.48);
  group.add(windshield);

  // 4. Wheels
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.28, 16);
  wheelGeo.rotateZ(Math.PI / 2);
  const axleOffsets = isTruck || isBusOrRail
    ? [-length * 0.36, -length * 0.18, length * 0.34]
    : [-length * 0.3, length * 0.3];

  for (const zOff of axleOffsets) {
    for (const side of [-1, 1]) {
      const wheel = new THREE.Mesh(wheelGeo, rubberMat);
      wheel.position.set(side * (width * 0.46), 0.42, zOff);
      group.add(wheel);
    }
  }

  return group;
}

function buildCompositeJetFan(): THREE.Group {
  const fan = new THREE.Group();
  const housingMat = new THREE.MeshStandardMaterial({
    color: 0x0a2540,
    roughness: 0.35,
    metalness: 0.75,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0x00b4d8,
    roughness: 0.4,
    metalness: 0.6,
  });

  // Shroud tube
  const shroud = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 0.55, 3.2, 20, 1, true),
    housingMat
  );
  shroud.rotation.x = Math.PI / 2;
  shroud.material.side = THREE.DoubleSide;
  fan.add(shroud);

  // Silencer collars
  const collarGeo = new THREE.TorusGeometry(0.56, 0.05, 8, 20);
  const collarFront = new THREE.Mesh(collarGeo, accentMat);
  collarFront.position.z = 1.55;
  const collarBack = new THREE.Mesh(collarGeo, accentMat);
  collarBack.position.z = -1.55;
  fan.add(collarFront, collarBack);

  // Central hub
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.24, 1.2, 14),
    accentMat
  );
  hub.rotation.x = Math.PI / 2;
  fan.add(hub);

  // Mounting brackets
  const strutGeo = new THREE.BoxGeometry(0.08, 0.45, 0.25);
  for (const zPos of [-0.9, 0.9]) {
    for (const xPos of [-0.35, 0.35]) {
      const strut = new THREE.Mesh(strutGeo, housingMat);
      strut.position.set(xPos, 0.68, zPos);
      fan.add(strut);
    }
  }

  return fan;
}

export function Tunnel3DViewport({
  geometry,
  scenario,
  ventilation,
  evacuationAgents,
}: Tunnel3DViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [cutawayMode, setCutawayMode] = useState<'cutaway' | 'solid'>('cutaway');
  const [showSmokePlume, setShowSmokePlume] = useState(true);
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [activePreset, setActivePreset] = useState<CameraPreset>('isometric');

  const sceneRefs = useRef<{
    camera?: THREE.PerspectiveCamera;
    controls?: OrbitControls;
    requestRender?: () => void;
    transition?: {
      active: boolean;
      targetPos: THREE.Vector3;
      targetLook: THREE.Vector3;
    };
    tunnelGroup?: THREE.Group;
    renderer?: THREE.WebGLRenderer;
    isSoftwareGl?: boolean;
  }>({});

  // Initialize Three.js WebGL context once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL indisponível neste navegador. Utilize a vista CAD 2D.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 480;
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1626);
    scene.fog = new THREE.FogExp2(0x0b1626, 0.0018);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(48, width / height, 0.5, 2500);
    camera.position.set(42, 26, 55);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxDistance = 850;
    controls.minDistance = 4;

    // 3-Point Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.75);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.35);
    keyLight.position.set(80, 120, 90);
    keyLight.castShadow = !isSoftwareGl;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
    rimLight.position.set(-80, 40, -100);
    scene.add(rimLight);

    // Subtle ground reference grid
    const gridHelper = new THREE.GridHelper(600, 60, 0x1e3a5f, 0x16243b);
    gridHelper.position.y = -0.15;
    scene.add(gridHelper);

    const tunnelGroup = new THREE.Group();
    scene.add(tunnelGroup);

    const transition = {
      active: false,
      targetPos: new THREE.Vector3(),
      targetLook: new THREE.Vector3(),
    };

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        renderDirty = false;
        const delta = Math.min(0.1, (now - lastTime) / 1000);
        lastTime = now;

        if (transition.active) {
          const lambda = 7.5;
          camera.position.x = THREE.MathUtils.damp(camera.position.x, transition.targetPos.x, lambda, delta);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, transition.targetPos.y, lambda, delta);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, transition.targetPos.z, lambda, delta);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, transition.targetLook.x, lambda, delta);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, transition.targetLook.y, lambda, delta);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, transition.targetLook.z, lambda, delta);

          const dist =
            camera.position.distanceTo(transition.targetPos) +
            controls.target.distanceTo(transition.targetLook);
          if (dist < 0.08) {
            camera.position.copy(transition.targetPos);
            controls.target.copy(transition.targetLook);
            transition.active = false;
          } else {
            renderDirty = true;
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    controls.addEventListener('change', requestRender);
    controls.addEventListener('start', () => {
      transition.active = false;
    });

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 480;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('Contexto WebGL perdido temporariamente.');
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    sceneRefs.current = {
      camera,
      controls,
      requestRender,
      transition,
      tunnelGroup,
      renderer,
      isSoftwareGl,
    };

    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      envTex.dispose();
      renderer.dispose();
    };
  }, []);

  // Rebuild 3D tunnel geometry & scenario elements whenever parameters change
  useEffect(() => {
    const { tunnelGroup, renderer, requestRender, camera, controls } = sceneRefs.current;
    if (!tunnelGroup || !renderer || !requestRender) return;

    // Dispose previous meshes cleanly
    while (tunnelGroup.children.length > 0) {
      const child = tunnelGroup.children[0];
      tunnelGroup.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material?.dispose();
        }
      });
    }

    // Scale display length to keep long 3 km tunnels crisp in Three.js while preserving exact metric coordinates
    const L = Math.min(geometry.lengthM, 360);
    const scaleZ = L / geometry.lengthM;
    const slopeRad = Math.atan(geometry.gradientPct / 100);
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const roadTex = createRoadAsphaltTexture(geometry.lanes, maxAniso);
    const concreteTex = createConcreteTexture(maxAniso);

    const boreGroup = new THREE.Group();
    boreGroup.rotation.x = -slopeRad;

    // 1. Tunnel Concrete Shell
    const shellShape = buildSectionOuterAndInnerShape(geometry);
    const shellGeo = new THREE.ExtrudeGeometry(shellShape, {
      depth: L,
      bevelEnabled: false,
      steps: 1,
    });
    shellGeo.translate(0, 0, -L / 2);

    const shellMat = new THREE.MeshStandardMaterial({
      color: 0xdbe4ee,
      map: concreteTex,
      roughness: 0.78,
      metalness: 0.08,
      transparent: cutawayMode === 'cutaway',
      opacity: cutawayMode === 'cutaway' ? 0.32 : 0.94,
      depthWrite: cutawayMode !== 'cutaway',
      side: THREE.DoubleSide,
    });
    const shellMesh = new THREE.Mesh(shellGeo, shellMat);
    boreGroup.add(shellMesh);

    // 2. Roadway Asphalt Slab
    const roadWidth = Math.max(
      2.0,
      geometry.widthM - geometry.sidewalkLeftWidthM - geometry.sidewalkRightWidthM
    );
    const roadGeo = new THREE.BoxGeometry(roadWidth, 0.14, L);
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.85,
      metalness: 0.05,
    });
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    const roadCenterOffset = (geometry.sidewalkLeftWidthM - geometry.sidewalkRightWidthM) / 2;
    roadMesh.position.set(roadCenterOffset, 0.07, 0);
    boreGroup.add(roadMesh);

    // 3. Elevated Sidewalks
    const swMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.72,
      metalness: 0.1,
    });
    if (geometry.sidewalkLeftWidthM > 0.05) {
      const swL = new THREE.Mesh(
        new THREE.BoxGeometry(geometry.sidewalkLeftWidthM, geometry.sidewalkHeightM, L),
        swMat
      );
      swL.position.set(
        -geometry.widthM / 2 + geometry.sidewalkLeftWidthM / 2,
        geometry.sidewalkHeightM / 2,
        0
      );
      boreGroup.add(swL);
    }
    if (geometry.sidewalkRightWidthM > 0.05) {
      const swR = new THREE.Mesh(
        new THREE.BoxGeometry(geometry.sidewalkRightWidthM, geometry.sidewalkHeightM, L),
        swMat
      );
      swR.position.set(
        geometry.widthM / 2 - geometry.sidewalkRightWidthM / 2,
        geometry.sidewalkHeightM / 2,
        0
      );
      boreGroup.add(swR);
    }

    // 4. Portal Entrance/Exit Frames
    const portalMat = new THREE.MeshStandardMaterial({
      color: 0x0a2540,
      roughness: 0.45,
      metalness: 0.4,
    });
    for (const zSign of [-1, 1]) {
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(geometry.widthM + 1.8, 0.9, 1.4),
        portalMat
      );
      frame.position.set(0, geometry.heightM + 0.45, zSign * (L / 2));
      boreGroup.add(frame);
    }

    // 5. Tunnel Elements (Cross-Passages & Jet Fans)
    const exitSignMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 0.85,
      roughness: 0.3,
    });
    const cpDoorMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.5,
      metalness: 0.6,
    });

    for (const el of geometry.elements) {
      const zPos = (el.chainageM / geometry.lengthM - 0.5) * L;
      if (el.type === 'cross_passage' || el.type === 'emergency_exit' || el.type === 'refuge_area') {
        const door = new THREE.Mesh(
          new THREE.BoxGeometry(0.25, el.heightM, el.widthM),
          el.type === 'refuge_area'
            ? new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4, metalness: 0.4 })
            : cpDoorMat
        );
        door.position.set(-geometry.widthM / 2 + 0.08, el.elevationM + el.heightM / 2, zPos);
        boreGroup.add(door);

        const sign = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.35, 0.9), exitSignMat);
        sign.position.set(-geometry.widthM / 2 + 0.14, el.elevationM + el.heightM + 0.35, zPos);
        boreGroup.add(sign);
      } else if (el.type === 'jet_fan') {
        const fanLeft = buildCompositeJetFan();
        fanLeft.position.set(-geometry.widthM * 0.18, geometry.heightM - 0.95, zPos);
        const fanRight = buildCompositeJetFan();
        fanRight.position.set(geometry.widthM * 0.18, geometry.heightM - 0.95, zPos);
        boreGroup.add(fanLeft, fanRight);
      } else if (el.type === 'obstacle') {
        const obs = new THREE.Mesh(
          new THREE.BoxGeometry(el.widthM, el.heightM, el.lengthM),
          new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.6, metalness: 0.2 })
        );
        obs.position.set(el.lateralOffsetM, el.heightM / 2 + 0.14, zPos);
        boreGroup.add(obs);
      }
    }

    // 6. Fire Vehicle & Thermal / Smoke Plume Visualization
    const fireZ = (scenario.fireChainageM / geometry.lengthM - 0.5) * L;
    const vehicle = buildCompositeVehicle(scenario.vehicleId);
    vehicle.position.set(roadCenterOffset, 0.14, fireZ);
    boreGroup.add(vehicle);

    // Fire glow core at vehicle
    const fireCoreMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 1.5,
      roughness: 0.4,
      transparent: true,
      opacity: 0.9,
    });
    const flameRadius = Math.min(2.4, 0.8 + Math.sqrt(scenario.peakHrrMw) * 0.14);
    const fireCore = new THREE.Mesh(
      new THREE.ConeGeometry(flameRadius, Math.min(geometry.heightM * 0.72, 2.2 + flameRadius), 16),
      fireCoreMat
    );
    fireCore.position.set(roadCenterOffset, 1.4 + flameRadius * 0.5, fireZ);
    boreGroup.add(fireCore);

    if (showSmokePlume) {
      // Downstream smoke layer (Z+ direction of airflow)
      const downstreamLen = Math.max(12, L / 2 - fireZ);
      const smokeDownMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.95,
        transparent: true,
        opacity: 0.46,
        depthWrite: false,
      });
      const smokeDown = new THREE.Mesh(
        new THREE.BoxGeometry(geometry.widthM * 0.9, geometry.heightM * 0.32, downstreamLen),
        smokeDownMat
      );
      smokeDown.position.set(
        0,
        geometry.heightM * 0.78,
        fireZ + downstreamLen / 2
      );
      boreGroup.add(smokeDown);

      // Upstream Back-layering Smoke Layer (only when not controlled)
      if (!ventilation.backlayeringControlled && ventilation.estimatedBacklayeringLengthM > 0.5) {
        const backLenScaled = Math.min(
          L / 2 + fireZ,
          ventilation.estimatedBacklayeringLengthM * scaleZ
        );
        if (backLenScaled > 1) {
          const backMat = new THREE.MeshStandardMaterial({
            color: 0xef4444,
            emissive: 0x991b1b,
            emissiveIntensity: 0.35,
            roughness: 0.9,
            transparent: true,
            opacity: 0.45,
            depthWrite: false,
          });
          const backLayer = new THREE.Mesh(
            new THREE.BoxGeometry(geometry.widthM * 0.88, geometry.heightM * 0.28, backLenScaled),
            backMat
          );
          backLayer.position.set(0, geometry.heightM * 0.80, fireZ - backLenScaled / 2);
          boreGroup.add(backLayer);
        }
      }
    }

    // 7. Evacuating Agents (InstancedMesh)
    if (evacuationAgents && evacuationAgents.length > 0) {
      const activeAgents = evacuationAgents.filter((a) => a.status !== 'evacuated');
      if (activeAgents.length > 0) {
        const agentGeo = new THREE.CapsuleGeometry(0.24, 1.15, 4, 8);
        const agentMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.55,
          metalness: 0.1,
        });
        const instanced = new THREE.InstancedMesh(agentGeo, agentMat, activeAgents.length);
        const dummy = new THREE.Object3D();
        const color = new THREE.Color();

        for (let i = 0; i < activeAgents.length; i++) {
          const ag = activeAgents[i];
          const az = (ag.xM / geometry.lengthM - 0.5) * L;
          dummy.position.set(ag.yM, 0.95, az);
          dummy.scale.set(
            ag.profile === 'child' ? 0.78 : ag.profile === 'wheelchair' ? 1.25 : 1.0,
            ag.profile === 'child' ? 0.78 : ag.profile === 'wheelchair' ? 0.75 : 1.0,
            ag.profile === 'child' ? 0.78 : ag.profile === 'wheelchair' ? 1.25 : 1.0
          );
          dummy.updateMatrix();
          instanced.setMatrixAt(i, dummy.matrix);

          if (ag.status === 'incapacitated') color.setHex(0xdc2626);
          else if (ag.status === 'queued') color.setHex(0xf59e0b);
          else if (ag.profile === 'wheelchair') color.setHex(0x8b5cf6);
          else if (ag.profile === 'staff_emergency') color.setHex(0x10b981);
          else color.setHex(0x00b4d8);
          instanced.setColorAt(i, color);
        }
        instanced.instanceMatrix.needsUpdate = true;
        if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
        instanced.computeBoundingSphere();
        boreGroup.add(instanced);
      }
    }

    tunnelGroup.add(boreGroup);

    // Position camera cleanly on initial preset
    if (camera && controls && activePreset === 'isometric') {
      camera.position.set(geometry.widthM * 2.4, geometry.heightM * 2.8, fireZ + 38);
      controls.target.set(0, geometry.heightM * 0.45, fireZ);
    }

    requestRender();
  }, [geometry, scenario, ventilation, cutawayMode, showSmokePlume, evacuationAgents]);

  const applyCameraPreset = (preset: CameraPreset) => {
    setActivePreset(preset);
    const { camera, controls, requestRender, transition } = sceneRefs.current;
    if (!camera || !controls || !requestRender || !transition) return;

    const L = Math.min(geometry.lengthM, 360);
    const fireZ = (scenario.fireChainageM / geometry.lengthM - 0.5) * L;

    if (preset === 'isometric') {
      _vec3Pos.set(geometry.widthM * 2.4, geometry.heightM * 2.8, fireZ + 38);
      _vec3Target.set(0, geometry.heightM * 0.45, fireZ);
    } else if (preset === 'fire') {
      _vec3Pos.set(geometry.widthM * 0.85, geometry.heightM * 0.65, fireZ - 18);
      _vec3Target.set(0, geometry.heightM * 0.35, fireZ);
    } else if (preset === 'interior') {
      _vec3Pos.set(0, 1.8, fireZ - 42);
      _vec3Target.set(0, 2.0, fireZ + 20);
    } else {
      _vec3Pos.set(geometry.widthM * 1.1, geometry.heightM * 0.9, -L / 2 - 22);
      _vec3Target.set(0, geometry.heightM * 0.45, -L / 2 + 25);
    }

    transition.targetPos.copy(_vec3Pos);
    transition.targetLook.copy(_vec3Target);
    transition.active = true;
    requestRender();
  };

  return (
    <div className="relative w-full h-[500px] bg-[#0B1626] rounded-lg border border-slate-200 overflow-hidden select-none">
      {webglError ? (
        <div className="flex flex-col items-center justify-center h-full text-slate-300 px-6 text-center">
          <p className="text-sm font-medium">{webglError}</p>
        </div>
      ) : (
        <div ref={mountRef} className="w-full h-full" />
      )}

      {/* Minimal Top-Left Specification Overlay */}
      <div className="absolute top-3 left-3 z-10 pointer-events-none bg-[#0A2540]/90 border border-white/15 rounded-md px-3 py-2 text-white">
        <div className="text-xs font-semibold tracking-tight">
          Visualização 3D Paramétrica — {geometry.sectionShape === 'horseshoe' ? 'Ferradura' : geometry.sectionShape === 'circular' ? 'Circular TBM' : 'Retangular'}
        </div>
        <div className="text-[11px] font-mono tabular-nums text-slate-300 mt-0.5">
          L={geometry.lengthM} m · W={geometry.widthM} m · H={geometry.heightM} m · Fogo={scenario.fireChainageM} m ({scenario.peakHrrMw} MW)
        </div>
      </div>

      {/* Collapsible Bottom Control Dock (Zero Viewport Occlusion) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center max-w-[94%]">
        <button
          type="button"
          onClick={() => setControlsCollapsed((v) => !v)}
          className="px-3 py-1 text-[11px] font-medium bg-[#0A2540] text-slate-200 border border-white/15 border-b-0 rounded-t-md hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          {controlsCollapsed ? '▴ Mostrar Controles 3D' : '▾ Ocultar Controles 3D'}
        </button>

        {!controlsCollapsed && (
          <div className="flex flex-wrap items-center gap-2 bg-[#0A2540]/95 border border-white/15 rounded-md px-3 py-2 text-xs text-white shadow-sm">
            <div className="flex items-center gap-1 pr-2 border-r border-white/15">
              {(
                [
                  ['isometric', 'Isométrica'],
                  ['fire', 'Foco Incêndio'],
                  ['interior', 'Interior'],
                  ['portal', 'Portal'],
                ] as Array<[CameraPreset, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => applyCameraPreset(id)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    activePreset === id
                      ? 'bg-[#00B4D8] text-[#0A2540]'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setCutawayMode((m) => (m === 'cutaway' ? 'solid' : 'cutaway'))}
              className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                cutawayMode === 'cutaway'
                  ? 'bg-white/15 text-white'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              {cutawayMode === 'cutaway' ? 'Casca Translúcida' : 'Casca Sólida'}
            </button>

            <button
              type="button"
              onClick={() => setShowSmokePlume((s) => !s)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                showSmokePlume
                  ? 'bg-white/15 text-white'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              {showSmokePlume ? 'Pluma 1D: Visível' : 'Pluma 1D: Oculta'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
