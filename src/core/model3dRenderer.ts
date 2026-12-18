import type * as THREE from "three";
import type {
  Model3dBackdropId,
  Model3dLightingId,
  Model3dPresetId,
  Model3dState,
} from "./model3d.ts";

const CLAY_COLOR = 0xe4e2dd;
const ACCENT_CLAY_COLOR = 0xd3d0c9;

function createClayMaterial(THREEMod: typeof THREE, accent = false) {
  return new THREEMod.MeshStandardMaterial({
    color: accent ? ACCENT_CLAY_COLOR : CLAY_COLOR,
    roughness: 0.78,
    metalness: 0.04,
  });
}

function buildProceduralModel(THREEMod: typeof THREE, presetId: Model3dPresetId): THREE.Group {
  const group = new THREEMod.Group();
  const clay = createClayMaterial(THREEMod, false);
  const clayDark = createClayMaterial(THREEMod, true);

  if (presetId === "bottle") {
    // Skincare dropper bottle on a subtle studio plinth
    const points = [
      new THREEMod.Vector2(0.0, 0.0),
      new THREEMod.Vector2(0.42, 0.0),
      new THREEMod.Vector2(0.45, 0.06),
      new THREEMod.Vector2(0.45, 0.92),
      new THREEMod.Vector2(0.42, 1.06),
      new THREEMod.Vector2(0.22, 1.18),
      new THREEMod.Vector2(0.22, 1.28),
      new THREEMod.Vector2(0.0, 1.28),
    ];
    const body = new THREEMod.Mesh(new THREEMod.LatheGeometry(points, 48), clay);
    body.position.y = -0.68;
    group.add(body);

    const collar = new THREEMod.Mesh(new THREEMod.CylinderGeometry(0.24, 0.24, 0.2, 40), clayDark);
    collar.position.y = 0.68;
    group.add(collar);

    const bulb = new THREEMod.Mesh(new THREEMod.CapsuleGeometry(0.12, 0.22, 12, 24), clayDark);
    bulb.position.y = 0.92;
    group.add(bulb);

    const plinth = new THREEMod.Mesh(new THREEMod.CylinderGeometry(0.76, 0.78, 0.14, 48), clayDark);
    plinth.position.y = -0.76;
    group.add(plinth);
  } else if (presetId === "box") {
    // Gift packaging box with subtle lid seam
    const base = new THREEMod.Mesh(new THREEMod.BoxGeometry(1.18, 1.32, 0.88), clay);
    base.position.y = -0.06;
    group.add(base);

    const lid = new THREEMod.Mesh(new THREEMod.BoxGeometry(1.22, 0.24, 0.92), clayDark);
    lid.position.y = 0.52;
    group.add(lid);

    const ribbon = new THREEMod.Mesh(new THREEMod.BoxGeometry(0.14, 1.38, 0.93), clayDark);
    ribbon.position.y = -0.02;
    group.add(ribbon);
  } else if (presetId === "cup") {
    // Tapered coffee tumbler with sleeve & lid
    const body = new THREEMod.Mesh(new THREEMod.CylinderGeometry(0.48, 0.34, 1.32, 48), clay);
    body.position.y = -0.04;
    group.add(body);

    const sleeve = new THREEMod.Mesh(new THREEMod.CylinderGeometry(0.455, 0.405, 0.48, 48), clayDark);
    sleeve.position.y = 0.02;
    group.add(sleeve);

    const lidRim = new THREEMod.Mesh(new THREEMod.CylinderGeometry(0.52, 0.5, 0.12, 48), clayDark);
    lidRim.position.y = 0.66;
    group.add(lidRim);

    const lidTop = new THREEMod.Mesh(new THREEMod.CylinderGeometry(0.47, 0.49, 0.09, 48), clay);
    lidTop.position.y = 0.75;
    group.add(lidTop);
  } else if (presetId === "earbuds") {
    // Rounded wireless earbuds charging case
    const caseBody = new THREEMod.Mesh(new THREEMod.CapsuleGeometry(0.52, 0.38, 16, 32), clay);
    caseBody.rotation.z = Math.PI / 2;
    caseBody.scale.set(1, 0.95, 0.56);
    group.add(caseBody);

    const seam = new THREEMod.Mesh(new THREEMod.BoxGeometry(1.42, 0.025, 0.6), clayDark);
    seam.position.y = 0.14;
    group.add(seam);

    const indicator = new THREEMod.Mesh(new THREEMod.SphereGeometry(0.035, 16, 16), clayDark);
    indicator.position.set(0, -0.02, 0.3);
    group.add(indicator);
  } else if (presetId === "phone") {
    // Minimalist smartphone slab with camera bump
    const body = new THREEMod.Mesh(new THREEMod.BoxGeometry(0.84, 1.66, 0.09), clay);
    group.add(body);

    const screen = new THREEMod.Mesh(new THREEMod.BoxGeometry(0.76, 1.56, 0.02), clayDark);
    screen.position.z = 0.045;
    group.add(screen);

    const camIsland = new THREEMod.Mesh(new THREEMod.BoxGeometry(0.32, 0.32, 0.04), clayDark);
    camIsland.position.set(-0.2, 0.56, -0.06);
    group.add(camIsland);
  } else if (presetId === "tree") {
    const plinth = new THREEMod.Mesh(new THREEMod.CylinderGeometry(0.75, 0.82, 0.14, 40), clayDark);
    plinth.position.y = -0.82;
    group.add(plinth);

    const trunk = new THREEMod.Mesh(new THREEMod.CylinderGeometry(0.11, 0.17, 0.86, 24), clayDark);
    trunk.position.y = -0.36;
    group.add(trunk);

    const crownMain = new THREEMod.Mesh(new THREEMod.SphereGeometry(0.56, 36, 36), clay);
    crownMain.position.set(0, 0.34, 0);
    crownMain.scale.set(1.05, 0.96, 1.05);
    group.add(crownMain);

    const crownTop = new THREEMod.Mesh(new THREEMod.SphereGeometry(0.38, 32, 32), clay);
    crownTop.position.set(0.06, 0.78, 0.04);
    group.add(crownTop);

    const crownLeft = new THREEMod.Mesh(new THREEMod.SphereGeometry(0.36, 32, 32), clay);
    crownLeft.position.set(-0.38, 0.22, 0.14);
    group.add(crownLeft);

    const crownRight = new THREEMod.Mesh(new THREEMod.SphereGeometry(0.34, 32, 32), clay);
    crownRight.position.set(0.4, 0.18, -0.1);
    group.add(crownRight);
  } else if (presetId === "chair") {
    const seat = new THREEMod.Mesh(new THREEMod.BoxGeometry(0.95, 0.1, 0.92), clay);
    seat.position.y = -0.08;
    group.add(seat);

    const back = new THREEMod.Mesh(new THREEMod.BoxGeometry(0.95, 0.82, 0.09), clay);
    back.position.set(0, 0.36, -0.42);
    group.add(back);

    for (const [lx, lz] of [
      [-0.4, -0.38],
      [0.4, -0.38],
      [-0.4, 0.38],
      [0.4, 0.38],
    ]) {
      const leg = new THREEMod.Mesh(new THREEMod.CylinderGeometry(0.045, 0.035, 0.78, 16), clayDark);
      leg.position.set(lx!, -0.5, lz!);
      group.add(leg);
    }
  } else if (presetId === "lamp") {
    const base = new THREEMod.Mesh(new THREEMod.CylinderGeometry(0.36, 0.42, 0.12, 40), clayDark);
    base.position.y = -0.76;
    group.add(base);

    const stem = new THREEMod.Mesh(new THREEMod.CylinderGeometry(0.08, 0.14, 0.92, 32), clayDark);
    stem.position.y = -0.26;
    group.add(stem);

    const shade = new THREEMod.Mesh(
      new THREEMod.SphereGeometry(0.68, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.56),
      clay,
    );
    shade.position.y = 0.24;
    group.add(shade);
  } else if (presetId === "camera") {
    const body = new THREEMod.Mesh(new THREEMod.BoxGeometry(1.42, 0.88, 0.52), clay);
    group.add(body);

    const topPlate = new THREEMod.Mesh(new THREEMod.BoxGeometry(0.54, 0.18, 0.42), clayDark);
    topPlate.position.set(-0.08, 0.52, 0);
    group.add(topPlate);

    const barrel = new THREEMod.Mesh(new THREEMod.CylinderGeometry(0.34, 0.36, 0.44, 40), clayDark);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0.06, -0.02, 0.42);
    group.add(barrel);

    const ring = new THREEMod.Mesh(new THREEMod.TorusGeometry(0.31, 0.04, 16, 40), clay);
    ring.position.set(0.06, -0.02, 0.62);
    group.add(ring);

    const shutter = new THREEMod.Mesh(new THREEMod.CylinderGeometry(0.08, 0.08, 0.1, 20), clayDark);
    shutter.position.set(0.46, 0.48, 0.08);
    group.add(shutter);
  } else if (presetId === "rocket") {
    const body = new THREEMod.Mesh(new THREEMod.CapsuleGeometry(0.34, 0.86, 16, 32), clay);
    body.position.y = 0.06;
    group.add(body);

    const nose = new THREEMod.Mesh(new THREEMod.ConeGeometry(0.34, 0.52, 32), clayDark);
    nose.position.y = 0.82;
    group.add(nose);

    const windowRing = new THREEMod.Mesh(new THREEMod.TorusGeometry(0.14, 0.035, 16, 32), clayDark);
    windowRing.position.set(0, 0.22, 0.33);
    group.add(windowRing);

    const nozzle = new THREEMod.Mesh(new THREEMod.CylinderGeometry(0.2, 0.28, 0.24, 24), clayDark);
    nozzle.position.y = -0.68;
    group.add(nozzle);

    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const fin = new THREEMod.Mesh(new THREEMod.BoxGeometry(0.08, 0.42, 0.36), clayDark);
      fin.position.set(Math.sin(a) * 0.38, -0.44, Math.cos(a) * 0.38);
      fin.rotation.y = a;
      group.add(fin);
    }
  } else if (presetId === "house") {
    const wall = new THREEMod.Mesh(new THREEMod.BoxGeometry(1.18, 0.82, 1.02), clay);
    wall.position.y = -0.26;
    group.add(wall);

    const roof = new THREEMod.Mesh(new THREEMod.ConeGeometry(0.98, 0.68, 4), clayDark);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 0.48;
    group.add(roof);

    const chimney = new THREEMod.Mesh(new THREEMod.BoxGeometry(0.2, 0.42, 0.2), clayDark);
    chimney.position.set(0.32, 0.52, -0.18);
    group.add(chimney);

    const door = new THREEMod.Mesh(new THREEMod.BoxGeometry(0.28, 0.48, 0.06), clayDark);
    door.position.set(0, -0.43, 0.52);
    group.add(door);
  } else {
    // Minimalist blind-box IP figurine blank
    const head = new THREEMod.Mesh(new THREEMod.SphereGeometry(0.52, 36, 36), clay);
    head.position.y = 0.46;
    group.add(head);

    const earL = new THREEMod.Mesh(new THREEMod.ConeGeometry(0.16, 0.28, 24), clay);
    earL.position.set(-0.34, 0.92, 0);
    earL.rotation.z = 0.32;
    group.add(earL);

    const earR = new THREEMod.Mesh(new THREEMod.ConeGeometry(0.16, 0.28, 24), clay);
    earR.position.set(0.34, 0.92, 0);
    earR.rotation.z = -0.32;
    group.add(earR);

    const visor = new THREEMod.Mesh(new THREEMod.SphereGeometry(0.41, 32, 32), clayDark);
    visor.position.set(0, 0.44, 0.18);
    visor.scale.set(1.05, 0.78, 0.75);
    group.add(visor);

    const torso = new THREEMod.Mesh(new THREEMod.CapsuleGeometry(0.3, 0.34, 12, 24), clay);
    torso.position.y = -0.26;
    group.add(torso);

    const footL = new THREEMod.Mesh(new THREEMod.CapsuleGeometry(0.11, 0.16, 10, 16), clayDark);
    footL.position.set(-0.16, -0.68, 0.04);
    group.add(footL);

    const footR = new THREEMod.Mesh(new THREEMod.CapsuleGeometry(0.11, 0.16, 10, 16), clayDark);
    footR.position.set(0.16, -0.68, 0.04);
    group.add(footR);
  }

  return normalizeObjectToUnitFrame(THREEMod, group);
}

function buildModelForState(
  THREEMod: typeof THREE,
  state: Model3dState,
  file?: File,
): Promise<THREE.Group> | THREE.Group {
  if (file) return loadModelFromFile(THREEMod, file);
  return buildProceduralModel(THREEMod, state.presetId);
}

function normalizeObjectToUnitFrame(THREEMod: typeof THREE, root: THREE.Object3D): THREE.Group {
  const wrapper = new THREEMod.Group();
  root.updateMatrixWorld(true);
  const box = new THREEMod.Box3().setFromObject(root);
  const size = new THREEMod.Vector3();
  const center = new THREEMod.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const scale = 1.85 / maxDim;
  root.scale.multiplyScalar(scale);
  root.position.sub(center.multiplyScalar(scale));
  wrapper.add(root);
  return wrapper;
}

function applyClayOverride(THREEMod: typeof THREE, root: THREE.Object3D) {
  const clay = createClayMaterial(THREEMod, false);
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.material = clay;
    }
  });
}

function applyLightingPreset(
  THREEMod: typeof THREE,
  scene: THREE.Scene,
  preset: Model3dLightingId,
  lights: THREE.Light[],
) {
  for (const l of lights) scene.remove(l);
  lights.length = 0;

  const amb = new THREEMod.AmbientLight(0xffffff, preset === "top_dramatic" ? 0.38 : 0.65);
  const key = new THREEMod.DirectionalLight(0xfffaf0, preset === "top_dramatic" ? 2.2 : 1.55);
  const fill = new THREEMod.DirectionalLight(0xdce8ff, preset === "rim" ? 0.55 : 0.7);
  const rim = new THREEMod.DirectionalLight(0xffffff, preset === "rim" ? 2.1 : 0.85);

  if (preset === "left_key") {
    key.position.set(-4.5, 3.0, 2.5);
    fill.position.set(3.5, -0.5, 2.0);
    rim.position.set(1.5, 3.5, -4.0);
  } else if (preset === "rim") {
    key.position.set(1.0, 2.0, 3.0);
    fill.position.set(-2.5, 0.5, 2.5);
    rim.position.set(0.0, 3.2, -4.5);
  } else if (preset === "top_dramatic") {
    key.position.set(0.5, 5.5, 1.5);
    fill.position.set(-3.0, -1.5, 2.0);
    rim.position.set(2.5, 2.0, -3.5);
  } else {
    key.position.set(3.2, 4.2, 3.8);
    fill.position.set(-3.4, 1.2, 2.6);
    rim.position.set(-1.5, 3.0, -4.0);
  }

  lights.push(amb, key, fill, rim);
  for (const l of lights) scene.add(l);
}

function backdropColorHex(backdrop: Model3dBackdropId): number {
  return backdrop === "light" ? 0xf0efeb : 0x191918;
}

async function loadModelFromFile(THREEMod: typeof THREE, file: File): Promise<THREE.Group> {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "glb" || ext === "gltf") {
    const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
    const loader = new GLTFLoader();
    const buffer = await file.arrayBuffer();
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.parse(buffer, "", resolve, reject);
    });
    applyClayOverride(THREEMod, gltf.scene);
    return normalizeObjectToUnitFrame(THREEMod, gltf.scene);
  }
  if (ext === "obj") {
    const { OBJLoader } = await import("three/examples/jsm/loaders/OBJLoader.js");
    const loader = new OBJLoader();
    const text = await file.text();
    const obj = loader.parse(text);
    applyClayOverride(THREEMod, obj);
    return normalizeObjectToUnitFrame(THREEMod, obj);
  }
  throw new Error("仅支持 .glb、.gltf 或 .obj 格式的 3D 模型文件");
}

export interface Model3dViewportHandle {
  setPreset(presetId: Model3dPresetId): void;
  loadFile(file: File): Promise<void>;
  setLighting(lighting: Model3dLightingId): void;
  setBackdrop(backdrop: Model3dBackdropId): void;
  resetCamera(): void;
  getCameraState(): { cameraPos: [number, number, number]; cameraTarget: [number, number, number] };
  captureSnapshot(size?: number): string;
  dispose(): void;
}

let cachedThreePromise: Promise<typeof THREE> | null = null;
function loadThree() {
  if (!cachedThreePromise) cachedThreePromise = import("three");
  return cachedThreePromise;
}

let sharedOffscreenRenderer: THREE.WebGLRenderer | null = null;
function getSharedOffscreenRenderer(THREEMod: typeof THREE, size: number): THREE.WebGLRenderer {
  if (!sharedOffscreenRenderer) {
    sharedOffscreenRenderer = new THREEMod.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    sharedOffscreenRenderer.setPixelRatio(1);
    sharedOffscreenRenderer.toneMapping = THREEMod.ACESFilmicToneMapping;
    sharedOffscreenRenderer.toneMappingExposure = 1.05;
  }
  sharedOffscreenRenderer.setSize(size, size, false);
  return sharedOffscreenRenderer;
}

/**
 * Mounts an interactive Three.js clay-model viewport into a container element.
 * Lazily imports Three.js + OrbitControls only when invoked (0 KB initial bundle cost).
 */
export async function mountModel3dViewport(
  container: HTMLElement,
  initial: Model3dState,
  initialFile?: File,
): Promise<Model3dViewportHandle> {
  const [THREEMod, { OrbitControls }] = await Promise.all([
    loadThree(),
    import("three/examples/jsm/controls/OrbitControls.js"),
  ]);

  const width = Math.max(240, container.clientWidth || 320);
  const height = Math.max(240, container.clientHeight || 320);

  const scene = new THREEMod.Scene();
  scene.background = new THREEMod.Color(backdropColorHex(initial.backdrop));

  const camera = new THREEMod.PerspectiveCamera(34, width / height, 0.1, 100);
  camera.position.set(...initial.cameraPos);

  const renderer = new THREEMod.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: "default",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  renderer.toneMapping = THREEMod.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  container.innerHTML = "";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.display = "block";
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 1.6;
  controls.maxDistance = 6.5;
  controls.target.set(...initial.cameraTarget);
  controls.update();

  const lights: THREE.Light[] = [];
  applyLightingPreset(THREEMod, scene, initial.lighting, lights);

  let currentModel: THREE.Object3D = await buildModelForState(THREEMod, initial, initialFile);
  scene.add(currentModel);

  let rafId = 0;
  let disposed = false;

  const renderFrame = () => {
    if (disposed) return;
    rafId = requestAnimationFrame(renderFrame);
    controls.update();
    renderer.render(scene, camera);
  };
  renderFrame();

  const replaceModel = (next: THREE.Object3D) => {
    scene.remove(currentModel);
    currentModel = next;
    scene.add(currentModel);
    renderer.render(scene, camera);
  };

  return {
    setPreset(presetId) {
      replaceModel(buildProceduralModel(THREEMod, presetId));
    },
    async loadFile(file) {
      const loaded = await loadModelFromFile(THREEMod, file);
      replaceModel(loaded);
    },
    setLighting(lighting) {
      applyLightingPreset(THREEMod, scene, lighting, lights);
      renderer.render(scene, camera);
    },
    setBackdrop(backdrop) {
      scene.background = new THREEMod.Color(backdropColorHex(backdrop));
      renderer.render(scene, camera);
    },
    resetCamera() {
      camera.position.set(0, 0.45, 3.2);
      controls.target.set(0, 0, 0);
      controls.update();
      renderer.render(scene, camera);
    },
    getCameraState() {
      const round = (n: number) => Math.round(n * 100) / 100;
      return {
        cameraPos: [round(camera.position.x), round(camera.position.y), round(camera.position.z)],
        cameraTarget: [round(controls.target.x), round(controls.target.y), round(controls.target.z)],
      };
    },
    captureSnapshot(size = 512) {
      const prevW = renderer.domElement.width;
      const prevH = renderer.domElement.height;
      const prevAspect = camera.aspect;
      renderer.setSize(size, size, false);
      camera.aspect = 1;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL("image/jpeg", 0.92);
      renderer.setSize(prevW / renderer.getPixelRatio(), prevH / renderer.getPixelRatio(), false);
      camera.aspect = prevAspect;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      return url;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      controls.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}

/**
 * Fast offscreen clay snapshot reusing a single shared WebGLRenderer (avoids context-creation stalls).
 */
export async function renderModel3dSnapshot(
  state: Model3dState,
  file?: File,
  size = 512,
): Promise<string> {
  const THREEMod = await loadThree();
  const scene = new THREEMod.Scene();
  scene.background = new THREEMod.Color(backdropColorHex(state.backdrop));

  const camera = new THREEMod.PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(...state.cameraPos);
  camera.lookAt(...state.cameraTarget);

  const renderer = getSharedOffscreenRenderer(THREEMod, size);

  const lights: THREE.Light[] = [];
  applyLightingPreset(THREEMod, scene, state.lighting, lights);

  const model = await buildModelForState(THREEMod, state, file);
  scene.add(model);
  renderer.render(scene, camera);
  return renderer.domElement.toDataURL("image/jpeg", 0.92);
}

export const MODEL3D_SHEET_ANGLES: readonly {
  label: string;
  cameraPos: [number, number, number];
}[] = [
  { label: "正面", cameraPos: [0, 0.35, 3.2] },
  { label: "45°", cameraPos: [2.25, 0.55, 2.25] },
  { label: "侧面", cameraPos: [3.2, 0.35, 0] },
  { label: "俯拍", cameraPos: [1.2, 2.65, 1.85] },
] as const;

export interface Model3dSheetResult {
  views: { label: string; image: string; cameraPos: [number, number, number] }[];
  sheetDataUrl: string;
}

/**
 * FLORA-inspired 4-angle turntable auto-capture (Front / 45° / Side / Top-down)
 * reusing the shared offscreen WebGLRenderer (~25ms total, 0 credits).
 */
export async function renderModel3dSheet(
  state: Model3dState,
  file?: File,
  cellSize = 400,
): Promise<Model3dSheetResult> {
  const THREEMod = await loadThree();
  const scene = new THREEMod.Scene();
  scene.background = new THREEMod.Color(backdropColorHex(state.backdrop));

  const camera = new THREEMod.PerspectiveCamera(34, 1, 0.1, 100);
  const renderer = getSharedOffscreenRenderer(THREEMod, cellSize);

  const lights: THREE.Light[] = [];
  applyLightingPreset(THREEMod, scene, state.lighting, lights);

  const model = await buildModelForState(THREEMod, state, file);
  scene.add(model);

  const views: Model3dSheetResult["views"] = [];
  const composite = document.createElement("canvas");
  composite.width = cellSize * 2;
  composite.height = cellSize * 2;
  const ctx = composite.getContext("2d");

  for (let i = 0; i < MODEL3D_SHEET_ANGLES.length; i++) {
    const angle = MODEL3D_SHEET_ANGLES[i]!;
    camera.position.set(...angle.cameraPos);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
    const image = renderer.domElement.toDataURL("image/jpeg", 0.9);
    views.push({ label: angle.label, image, cameraPos: angle.cameraPos });
    if (ctx) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      ctx.drawImage(renderer.domElement, col * cellSize, row * cellSize, cellSize, cellSize);
    }
  }

  return {
    views,
    sheetDataUrl: composite.toDataURL("image/jpeg", 0.92),
  };
}
