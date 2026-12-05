import { useEffect, useRef } from "react";
import * as THREE from "three";

export interface RingPreviewProps {
  radius: number;
  color: string;
  density: number;
  particleScale: number;
  rotationSpeed: number;
  mode: "follow" | "burst";
  lifetime: number;
}

interface Runtime {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  root: THREE.Group;
  glow: THREE.Texture;
  points: THREE.Points | null;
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

/** 近似还原 AuraRenderer 的环形光点效果（非精确渲染，仅用于参数预览） */
export default function RingPreview(props: RingPreviewProps) {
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
    const camera = new THREE.PerspectiveCamera(42, (host.clientWidth || 1) / (host.clientHeight || 1), 0.1, 120);
    camera.position.set(0, 6.1, 3.5);
    camera.lookAt(0, 0.2, 0);

    const grid = new THREE.GridHelper(12, 24, 0x2a3f58, 0x16212e);
    const gridMaterial = grid.material as THREE.Material;
    gridMaterial.transparent = true;
    gridMaterial.opacity = 0.55;
    scene.add(grid);

    const root = new THREE.Group();
    scene.add(root);

    const glow = makeGlowTexture();
    const runtime: Runtime = {
      renderer,
      scene,
      camera,
      root,
      glow,
      points: null,
      rotationSpeed: 0.02,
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
      root.rotation.y += runtime.rotationSpeed * 20 * delta;

      if (runtime.points) {
        const material = runtime.points.material as THREE.PointsMaterial;
        if (runtime.mode === "burst") {
          const cycle = Math.max(0.6, runtime.lifetime / 20);
          const t = (runtime.elapsed % cycle) / cycle;
          runtime.points.scale.setScalar(0.62 + t * 0.6);
          material.opacity = Math.sin(Math.PI * Math.min(1, t * 1.1)) * 0.95;
        } else {
          runtime.points.scale.setScalar(1);
          material.opacity = 0.68 + 0.24 * Math.sin(runtime.elapsed * 2.4);
        }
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
      if (runtime.points) {
        runtime.points.geometry.dispose();
        (runtime.points.material as THREE.Material).dispose();
      }
      glow.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === host) {
        host.removeChild(renderer.domElement);
      }
      runtimeRef.current = null;
    };
  }, []);

  // 参数变化时重建光点
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    if (runtime.points) {
      runtime.root.remove(runtime.points);
      runtime.points.geometry.dispose();
      (runtime.points.material as THREE.Material).dispose();
      runtime.points = null;
    }

    const count = Math.max(1, Math.round(props.density));
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2;
      const r = props.radius * (1 + 0.04 * Math.sin(angle * 5));
      positions[i * 3] = Math.cos(angle) * r;
      positions[i * 3 + 1] = 0.35 + Math.sin(angle * 7) * 0.05;
      positions[i * 3 + 2] = Math.sin(angle) * r;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));

    const material = new THREE.PointsMaterial({
      color: new THREE.Color(props.color),
      size: Math.max(0.06, props.particleScale * 3),
      map: runtime.glow,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });

    const points = new THREE.Points(geometry, material);
    runtime.points = points;
    runtime.root.add(points);

    // 半径较大时拉远相机，避免光环超出视野；俯视角度让水平光环保持清晰的平躺观感
    const distance = Math.max(6.4, props.radius * 3.2);
    runtime.camera.position.set(0, distance * 0.95, distance * 0.55);
    runtime.camera.lookAt(0, 0.2, 0);
  }, [props.radius, props.color, props.density, props.particleScale]);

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
