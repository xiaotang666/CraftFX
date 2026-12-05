import { useEffect, useRef } from "react";
import * as THREE from "three";

export interface BeamPreviewProps {
  offset: [number, number, number];
  yaw: number;
  pitch: number;
  length: number;
  width: number;
  color: string;
  density: number;
  rotationSpeed: number;
  mode: "follow" | "burst";
  lifetime: number;
}

interface Runtime {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  beamGroup: THREE.Group;
  pulsar: THREE.Group;
  mesh: THREE.Mesh | null;
  anchor: THREE.Sprite;
  glow: THREE.Texture;
  rotationSpeed: number;
  mode: "follow" | "burst";
  lifetime: number;
  elapsed: number;
}

/** 用 canvas 生成一张径向渐变光点贴图，避免依赖外部资源 */
function makeGlowTexture(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.32, "rgba(255,255,255,0.65)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** 两端渐隐、中段最亮，与 Java 渲染器的 fadeAt 保持一致 */
function fadeAt(t: number): number {
  return Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.6);
}

/** 近似还原定向光束：两条交叉光带沿局部 +Z 延伸，矩阵顺序与 Java 端一致 */
export default function BeamPreview(props: BeamPreviewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<Runtime | null>(null);

  // 初始化场景，只执行一次
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(host.clientWidth || 1, host.clientHeight || 1);
    renderer.setClearColor(0x000000, 0);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, (host.clientWidth || 1) / (host.clientHeight || 1), 0.1, 200);
    camera.position.set(5, 4.5, 6);
    camera.lookAt(0, 1, 3);

    const grid = new THREE.GridHelper(16, 32, 0x2a3f58, 0x16212e);
    const gridMaterial = grid.material as THREE.Material;
    gridMaterial.transparent = true;
    gridMaterial.opacity = 0.55;
    scene.add(grid);

    // 位移与旋转在外层，滚转/爆发缩放在内层，对应 Java 渲染器的矩阵链。
    const beamGroup = new THREE.Group();
    beamGroup.rotation.order = "YXZ";
    scene.add(beamGroup);
    const pulsar = new THREE.Group();
    beamGroup.add(pulsar);

    const glow = makeGlowTexture();
    const anchor = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glow,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    anchor.scale.setScalar(0.45);
    beamGroup.add(anchor);

    const runtime: Runtime = {
      renderer,
      scene,
      camera,
      beamGroup,
      pulsar,
      mesh: null,
      anchor,
      glow,
      rotationSpeed: 0.05,
      mode: "follow",
      lifetime: 400,
      elapsed: 0,
    };
    runtimeRef.current = runtime;

    const clock = new THREE.Clock();
    let frame = 0;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      const delta = Math.min(clock.getDelta(), 0.1);
      runtime.elapsed += delta;

      const mesh = runtime.mesh;
      if (mesh) {
        const material = mesh.material as THREE.MeshBasicMaterial;
        mesh.rotation.z += runtime.rotationSpeed * 20 * delta;
        if (runtime.mode === "burst") {
          const cycle = Math.max(0.6, runtime.lifetime / 20);
          const t = (runtime.elapsed % cycle) / cycle;
          material.opacity = Math.sin(Math.PI * Math.min(1, t * 1.1)) * 0.95;
          runtime.pulsar.scale.setScalar(0.86 + 0.14 * Math.sin(Math.PI * t));
        } else {
          runtime.pulsar.scale.setScalar(1);
          material.opacity = 0.78 + 0.18 * Math.sin(runtime.elapsed * 2.4);
        }
        (runtime.anchor.material as THREE.SpriteMaterial).opacity =
          runtime.mode === "burst" ? material.opacity * 0.8 : 0.62 + 0.2 * Math.sin(runtime.elapsed * 2.4);
      }
      renderer.render(scene, camera);
    };
    animate();

    const resizeObserver = new ResizeObserver(() => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    });
    resizeObserver.observe(host);

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      if (runtime.mesh) {
        runtime.mesh.geometry.dispose();
        (runtime.mesh.material as THREE.Material).dispose();
      }
      (anchor.material as THREE.Material).dispose();
      glow.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === host) {
        host.removeChild(renderer.domElement);
      }
      runtimeRef.current = null;
    };
  }, []);

  // 密度/颜色变化时重建交叉光带
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    if (runtime.mesh) {
      runtime.pulsar.remove(runtime.mesh);
      runtime.mesh.geometry.dispose();
      (runtime.mesh.material as THREE.Material).dispose();
      runtime.mesh = null;
    }

    const count = Math.max(1, Math.round(props.density));
    const base = new THREE.Color(props.color);
    const positions: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];

    const pushQuad = (
      corners: Array<[number, number, number, number, number]>,
    ) => {
      // corners: [x, y, z, u, fade]
      const order = [0, 1, 2, 0, 2, 3];
      for (const index of order) {
        const [x, y, z, u, fade] = corners[index];
        positions.push(x, y, z);
        uvs.push(u, 0.5);
        colors.push(base.r * fade, base.g * fade, base.b * fade);
      }
    };

    for (let i = 0; i < count; i += 1) {
      const t0 = i / count;
      const t1 = (i + 1) / count;
      const z0 = t0;
      const z1 = t1;
      const f0 = fadeAt(t0);
      const f1 = fadeAt(t1);
      // XZ 面光带
      pushQuad([
        [-0.5, 0, z0, 0, f0],
        [-0.5, 0, z1, 0, f1],
        [0.5, 0, z1, 1, f1],
        [0.5, 0, z0, 1, f0],
      ]);
      // YZ 面光带
      pushQuad([
        [0, -0.5, z0, 0, f0],
        [0, -0.5, z1, 0, f1],
        [0, 0.5, z1, 1, f1],
        [0, 0.5, z0, 1, f0],
      ]);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));

    const material = new THREE.MeshBasicMaterial({
      map: runtime.glow,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.set(props.width, props.width, props.length);
    runtime.mesh = mesh;
    runtime.pulsar.add(mesh);

    (runtime.anchor.material as THREE.SpriteMaterial).color.set(props.color);
  }, [props.density, props.color]);

  // 长度/宽度变化只调整矩阵缩放，不重建几何
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime?.mesh) return;
    runtime.mesh.scale.set(props.width, props.width, props.length);
  }, [props.width, props.length]);

  // 位移与朝向：与 Java 端 translate(offset) -> rotateY(-yaw) -> rotateX(pitch) 对应
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    const [offsetX, offsetY, offsetZ] = props.offset;
    runtime.beamGroup.position.set(offsetX, offsetY, offsetZ);
    runtime.beamGroup.rotation.set(
      THREE.MathUtils.degToRad(props.pitch),
      THREE.MathUtils.degToRad(-props.yaw),
      0,
    );

    // 依据光束方向取侧后方视角，保证光束完整落在视野内
    const yawRad = THREE.MathUtils.degToRad(props.yaw);
    const pitchRad = THREE.MathUtils.degToRad(props.pitch);
    const dir = new THREE.Vector3(
      -Math.sin(yawRad) * Math.cos(pitchRad),
      -Math.sin(pitchRad),
      Math.cos(yawRad) * Math.cos(pitchRad),
    );
    const origin = new THREE.Vector3(offsetX, offsetY, offsetZ);
    const mid = origin.clone().addScaledVector(dir, props.length / 2);
    const distance = Math.max(6, props.length * 1.4 + 3);
    const up = new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(up, dir);
    if (side.lengthSq() < 0.001) {
      side.set(1, 0, 0);
    }
    side.normalize();
    runtime.camera.position
      .copy(mid)
      .addScaledVector(dir, -0.55 * distance)
      .addScaledVector(up, 0.45 * distance)
      .addScaledVector(side, 0.6 * distance);
    runtime.camera.lookAt(mid);
  }, [props.offset[0], props.offset[1], props.offset[2], props.yaw, props.pitch, props.length]);

  // 动画相关参数无需重建几何
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    runtime.rotationSpeed = props.rotationSpeed;
    runtime.mode = props.mode;
    runtime.lifetime = props.lifetime;
  }, [props.rotationSpeed, props.mode, props.lifetime]);

  return <div className="preview-canvas" ref={hostRef} />;
}
