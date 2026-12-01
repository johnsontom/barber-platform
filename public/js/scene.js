/** @file Render and animate the optional decorative homepage scene. */
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
const container = document.querySelector("#barber-scene");
if (container) {
  const fallback = container.querySelector(".scene-fallback");
  try {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    camera.position.set(0, 0, 8.5);
    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    container.appendChild(renderer.domElement);
    if (fallback) fallback.style.display = "none";

    // Luxury lighting: warm gold, soft white and subtle amber.
    scene.add(new THREE.AmbientLight(0xffffff, 1.8));
    const keyLight = new THREE.DirectionalLight(0xfff0d0, 3.5);
    keyLight.position.set(4, 5, 6);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight(0xd6ad67, 24, 10);
    rimLight.position.set(-3, 1, -2);
    scene.add(rimLight);
    const fillLight = new THREE.PointLight(0xc5a66b, 12, 9);
    fillLight.position.set(2, -2, 4);
    scene.add(fillLight);
    const gold = new THREE.MeshStandardMaterial({
      color: 0xc5a05a,
      metalness: 0.88,
      roughness: 0.23
    });
    const darkMetal = new THREE.MeshStandardMaterial({
      color: 0x252620,
      metalness: 0.85,
      roughness: 0.3
    });
    const leather = new THREE.MeshStandardMaterial({
      color: 0x171815,
      metalness: 0.08,
      roughness: 0.34
    });
    const leatherHighlight = new THREE.MeshStandardMaterial({
      color: 0x292a24,
      metalness: 0.05,
      roughness: 0.4
    });
    const silver = new THREE.MeshStandardMaterial({
      color: 0xe0ddd4,
      metalness: 0.95,
      roughness: 0.2
    });
    const chair = new THREE.Group();
    scene.add(chair);

    // Reusable box geometry.
    function box(parent, material, size, position, rotation = [0, 0, 0]) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), material);
      mesh.position.set(...position);
      mesh.rotation.set(...rotation);
      parent.add(mesh);
      return mesh;
    }

    // Reusable cylinder between two points.
    function rod(parent, material, start, end, radius = 0.045) {
      const a = new THREE.Vector3(...start);
      const b = new THREE.Vector3(...end);
      const direction = new THREE.Vector3().subVectors(b, a);
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, direction.length(), 16), material);
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
      parent.add(mesh);
      return mesh;
    }
    function cylinder(parent, material, radiusTop, radiusBottom, height, position, segments = 32) {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments), material);
      mesh.position.set(...position);
      parent.add(mesh);
      return mesh;
    }

    // ---- BARBER CHAIR ----

    // Hydraulic pedestal and circular foot.
    cylinder(chair, darkMetal, 0.19, 0.31, 0.18, [0, -1.72, 0]);
    cylinder(chair, gold, 0.12, 0.16, 0.12, [0, -1.58, 0]);
    cylinder(chair, darkMetal, 0.10, 0.14, 0.75, [0, -1.13, 0]);
    cylinder(chair, gold, 0.15, 0.15, 0.09, [0, -0.72, 0]);

    // Seat frame and padded seat.
    box(chair, darkMetal, [1.65, 0.16, 1.02], [0, -0.48, 0]);
    box(chair, leather, [1.72, 0.27, 1.1], [0, -0.28, 0.02]);
    box(chair, leatherHighlight, [1.48, 0.025, 0.82], [0, -0.13, 0.02]);

    // Seat stitching: fine gold accents along the upholstery.
    for (const x of [-0.65, 0.65]) {
      box(chair, gold, [0.012, 0.008, 0.68], [x, -0.112, 0.02]);
    }

    // Reclined backrest and padded front surface.
    box(chair, darkMetal, [1.48, 1.35, 0.17], [0, 0.55, -0.36], [-0.13, 0, 0]);
    box(chair, leather, [1.4, 1.28, 0.2], [0, 0.57, -0.24], [-0.13, 0, 0]);

    // Upholstery panels add shape and depth.
    box(chair, leatherHighlight, [0.94, 1.04, 0.035], [0, 0.57, -0.125], [-0.13, 0, 0]);
    for (const x of [-0.48, 0.48]) {
      rod(chair, gold, [x, -0.15, -0.32], [x, 1.08, -0.39], 0.025);
    }

    // Headrest and its gold support.
    box(chair, darkMetal, [0.68, 0.43, 0.18], [0, 1.42, -0.37]);
    box(chair, leather, [0.65, 0.39, 0.19], [0, 1.44, -0.25]);
    rod(chair, gold, [0, 1.0, -0.42], [0, 1.25, -0.42], 0.055);

    // Armrest supports.
    for (const side of [-1, 1]) {
      const x = side * 0.91;
      rod(chair, gold, [side * 0.68, -0.55, 0], [x, 0.04, 0.12], 0.045);
      rod(chair, darkMetal, [x, 0.04, 0.12], [x, 0.25, 0.12], 0.055);
      box(chair, leather, [0.24, 0.13, 0.88], [side * 0.91, 0.31, 0.12]);
      box(chair, gold, [0.25, 0.025, 0.88], [side * 0.91, 0.385, 0.12]);
    }

    // Front footrest.
    rod(chair, darkMetal, [-0.49, -0.62, 0.15], [-0.49, -0.92, 0.78], 0.045);
    rod(chair, darkMetal, [0.49, -0.62, 0.15], [0.49, -0.92, 0.78], 0.045);
    box(chair, darkMetal, [1.2, 0.12, 0.28], [0, -0.94, 0.79]);
    box(chair, gold, [1.15, 0.025, 0.23], [0, -0.865, 0.79]);

    // Gold adjustment knobs.
    for (const side of [-1, 1]) {
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 20, 16), gold);
      knob.position.set(side * 0.79, -0.39, -0.12);
      chair.add(knob);
    }

    // ---- FLOATING SCISSORS ----

    const scissors = new THREE.Group();
    scissors.position.set(1.28, 0.9, 0.35);
    scissors.rotation.set(0.25, 0.1, -0.38);
    scene.add(scissors);

    // Two long metallic blades.
    rod(scissors, silver, [-0.02, 0.02, 0], [0.08, 1.05, 0], 0.035);
    rod(scissors, silver, [0.02, -0.02, 0.02], [-0.57, 0.85, 0.02], 0.035);

    // Pivot screw.
    const pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.1, 24), gold);
    pivot.rotation.x = Math.PI / 2;
    scissors.add(pivot);

    // Scissor finger rings.
    for (const [x, y] of [[-0.22, -0.48], [0.28, -0.43]]) {
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.035, 12, 32), gold);
      loop.position.set(x, y, 0);
      scissors.add(loop);
    }

    // ---- FLOATING STRAIGHT RAZOR ----

    const razor = new THREE.Group();
    razor.position.set(-1.43, -0.45, 0.4);
    razor.rotation.set(0.1, 0.1, 0.48);
    scene.add(razor);
    box(razor, leatherHighlight, [0.16, 0.9, 0.07], [0, -0.12, 0]);
    box(razor, gold, [0.18, 0.72, 0.035], [0, -0.12, 0.045]);

    // Razor blade and spine.
    box(razor, silver, [0.11, 0.55, 0.035], [0.11, 0.54, 0.02], [0, 0, -0.18]);
    box(razor, gold, [0.035, 0.54, 0.04], [0.065, 0.54, 0.04], [0, 0, -0.18]);

    // Small pivot detail.
    const razorPivot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), gold);
    razorPivot.position.set(0, 0.31, 0.07);
    razor.add(razorPivot);

    // ---- PREMIUM DISPLAY PLATFORM ----

    const platform = new THREE.Group();
    platform.position.set(0, -1.98, 0);
    scene.add(platform);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.45, 0.09, 64), darkMetal);
    platform.add(disc);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.36, 0.025, 12, 80), gold);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.045;
    platform.add(rim);

    // Subtle warm orbit accents.
    const orbitMaterial = new THREE.MeshStandardMaterial({
      color: 0xc5a66b,
      metalness: 0.9,
      roughness: 0.25,
      transparent: true,
      opacity: 0.65
    });
    const orbit = new THREE.Mesh(new THREE.TorusGeometry(1.95, 0.009, 8, 100), orbitMaterial);
    orbit.rotation.set(1.12, 0.15, 0.1);
    scene.add(orbit);

    // Floating gold dust.
    const particlePositions = [];
    for (let i = 0; i < 100; i++) {
      particlePositions.push((Math.random() - 0.5) * 4.6, (Math.random() - 0.5) * 4.4, (Math.random() - 0.5) * 1.6);
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute("position", new THREE.Float32BufferAttribute(particlePositions, 3));
    const particles = new THREE.Points(particleGeometry, new THREE.PointsMaterial({
      color: 0xc5a66b,
      size: 0.018,
      transparent: true,
      opacity: 0.72
    }));
    scene.add(particles);

    // Mouse interaction.
    let targetX = 0;
    let targetY = 0;
    let frame = 0;
    container.addEventListener("pointermove", event => {
      const rect = container.getBoundingClientRect();
      targetY = ((event.clientX - rect.left) / rect.width - 0.5) * 0.42;
      targetX = ((event.clientY - rect.top) / rect.height - 0.5) * 0.2;
    });
    container.addEventListener("pointerleave", () => {
      targetX = 0;
      targetY = 0;
    });
    function resize() {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (!width || !height) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    }
    window.addEventListener("resize", resize);

    // Animation loop.
    function animate() {
      frame += 0.01;
      chair.rotation.y += (targetY - chair.rotation.y) * 0.035;
      chair.rotation.x += (targetX - chair.rotation.x) * 0.035;
      chair.position.y = Math.sin(frame * 1.1) * 0.045;
      scissors.position.y = 0.9 + Math.sin(frame * 1.4) * 0.09;
      scissors.rotation.z = -0.38 + Math.sin(frame * 0.65) * 0.08;
      razor.position.y = -0.45 + Math.sin(frame * 1.1 + 1.4) * 0.08;
      razor.rotation.z = 0.48 + Math.sin(frame * 0.7) * 0.05;
      orbit.rotation.z += 0.0015;
      particles.rotation.y = frame * 0.018;
      renderer.render(scene, camera);
      requestAnimationFrame(animate);
    }
    resize();
    animate();
  } catch (error) {
    console.error("3D barber scene failed to load:", error);
    if (fallback) fallback.style.display = "grid";
  }
}
