import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export interface Spin {
  yaw: number;
  pitch: number;
  velYaw: number;
  dragging: boolean;
}

export async function startSpin(
  canvas: HTMLCanvasElement,
  bytes: ArrayBuffer,
  spin: Spin,
  signal: AbortSignal,
  onReady: () => void,
) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene: model } = await loader.parseAsync(bytes, "");
  const releaseModel = () => {
    const textures = new Set<THREE.Texture>();
    model.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        for (const value of Object.values(m)) {
          if (value instanceof THREE.Texture) textures.add(value);
        }
        m.dispose();
      }
    });
    for (const texture of textures) {
      texture.dispose();
      if (typeof ImageBitmap !== "undefined" && texture.image instanceof ImageBitmap) {
        texture.image.close();
      }
    }
  };
  if (signal.aborted) return releaseModel();
  signal.addEventListener("abort", releaseModel, { once: true });

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  signal.addEventListener("abort", () => renderer.dispose(), { once: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.94;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();

  // Bake the softbox reflections once.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envRT = pmrem.fromScene(roomEnv, 0.04);
  scene.environment = envRT.texture;
  roomEnv.dispose();
  pmrem.dispose();
  signal.addEventListener("abort", () => envRT.dispose(), { once: true });

  // Three-point lighting for the white shell.
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.05);
  keyLight.position.set(-2.8, 3.8, 3.8);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xdcebff, 0.52);
  fillLight.position.set(3.5, 1.0, 2.6);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xeef6ff, 1.15);
  rimLight.position.set(0.0, 2.4, -4.2);
  scene.add(rimLight);

  const camera = new THREE.PerspectiveCamera(27, 308 / 224, 0.1, 100);
  camera.position.set(0, 0.08, 4.45);
  camera.lookAt(0, 0, 0);

  const pivot = new THREE.Group();
  scene.add(pivot);

  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const normScale = 1.69 / maxDim;

  model.position.sub(center);
  const modelWrap = new THREE.Group();
  modelWrap.scale.setScalar(normScale);
  modelWrap.add(model);
  pivot.add(modelWrap);

  let startMs = 0;
  let prevMs = 0;
  let rafId = 0;
  let lastW = 0;
  let lastH = 0;
  const renderFrame = (nowMs: number) => {
    if (signal.aborted) return;
    const dt = prevMs ? Math.min(0.05, (nowMs - prevMs) / 1000) : 0;
    prevMs = nowMs;
    if (!spin.dragging) {
      spin.velYaw += (0.72 - spin.velYaw) * Math.min(1, dt * 2.6);
      spin.yaw += spin.velYaw * dt;
      spin.pitch += (0.14 - spin.pitch) * Math.min(1, dt * 4.0);
    }
    pivot.rotation.y = spin.yaw;
    pivot.rotation.x = spin.pitch;
    pivot.position.y = startMs ? Math.sin((nowMs - startMs) * 0.00185) * 0.035 : 0;
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    if (cw > 10 && ch > 10) {
      if (cw !== lastW || ch !== lastH) {
        lastW = cw;
        lastH = ch;
        renderer.setSize(cw, ch, false);
        camera.aspect = cw / ch;
        camera.updateProjectionMatrix();
      }
      renderer.render(scene, camera);
      if (!startMs) {
        startMs = nowMs;
        onReady();
      }
    }
    rafId = requestAnimationFrame(renderFrame);
  };
  signal.addEventListener("abort", () => cancelAnimationFrame(rafId), { once: true });
  renderFrame(performance.now());
}
