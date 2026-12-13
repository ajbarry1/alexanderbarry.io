const host = document.querySelector('#viewport');
const status = document.querySelector('#status');
const poster = document.querySelector('#poster');
const explode = document.querySelector('#explode');
const spread = document.querySelector('#spread');
const zoomOut = document.querySelector('#zoom-out');
const zoomIn = document.querySelector('#zoom-in');
const reset = document.querySelector('#reset');
const autoRotate = document.querySelector('#auto-rotate');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

async function readAssembly() {
  const response = await fetch('./assembly.bin.gz', { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw Error('Model data is unavailable');
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  const data = await new Response(stream).arrayBuffer();
  const headerLength = new DataView(data).getUint32(0, true);
  const header = new TextDecoder().decode(new Uint8Array(data, 4, headerLength));
  let cursor = 4 + headerLength;
  const parts = JSON.parse(header).map(part => {
    const positions = new Int16Array(data, cursor, part.vertices * 3);
    cursor += positions.byteLength;
    const indices = new Uint16Array(data, cursor, part.indices);
    cursor += indices.byteLength;
    return { ...part, positions, indices };
  });
  if (cursor !== data.byteLength) throw Error('Model data is incomplete');
  return parts;
}

async function loadViewer() {
  const [THREE, { OrbitControls }, data] = await Promise.all([
    import('three'),
    import('../drone-viewer/OrbitControls.js'),
    readAssembly(),
  ]);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 8000);
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearAlpha(0);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.touchAction = 'pan-y';
  host.append(renderer.domElement);

  scene.add(new THREE.HemisphereLight('#ffffff', '#807b76', 2.1));
  const key = new THREE.DirectionalLight('#ffffff', 2.3);
  key.position.set(400, 550, 650);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#fafafa', 1.25);
  rim.position.set(-500, 150, -400);
  scene.add(rim);

  const model = new THREE.Group();
  scene.add(model);
  const materials = new Map();
  const parts = data.map(({ color, move, positions, indices }) => {
    const coords = new Float32Array(positions.length);
    // Convert STEP's Z-up millimeters to the viewer's Y-up axes.
    for (let i = 0; i < coords.length; i += 3) {
      coords[i] = positions[i] / 10;
      coords[i + 1] = positions[i + 2] / 10;
      coords[i + 2] = -positions[i + 1] / 10;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(coords, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeVertexNormals();
    if (!materials.has(color)) {
      materials.set(color, new THREE.MeshStandardMaterial({
        color, roughness: .76, side: THREE.DoubleSide,
      }));
    }
    const mesh = new THREE.Mesh(geometry, materials.get(color));
    model.add(mesh);
    return { mesh, offset: new THREE.Vector3(move[0], move[2], -move[1]) };
  });

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.minZoom = .5;
  controls.maxZoom = 3.5;
  controls.autoRotateSpeed = .65;
  // OrbitControls assigns touch-action in its constructor.
  renderer.domElement.style.touchAction = 'pan-y';

  const assembledSpan = { x: 1140, y: 735, center: -62 };
  const explodedSpan = { x: 1310, y: 1450, center: -48 };
  const viewDirection = new THREE.Vector3(1.25, 1.15, 2.5).normalize();
  let target = 0;
  let separation = 0;
  let lastFrame = performance.now();
  let resumeAt = lastFrame + 3000;
  let rotate = !reducedMotion;
  let interacting = false;
  let aspect = 1;

  function fit() {
    const mix = THREE.MathUtils.lerp;
    const horizontal = mix(assembledSpan.x, explodedSpan.x, separation);
    const vertical = mix(assembledSpan.y, explodedSpan.y, separation);
    const halfHeight = Math.max(vertical, horizontal / aspect) / 2;
    const center = mix(assembledSpan.center, explodedSpan.center, separation);
    camera.position.y += center - controls.target.y;
    controls.target.y = center;
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
  }

  function resize() {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    aspect = width / height;
    renderer.setSize(width, height);
    fit();
  }

  function resetView() {
    camera.zoom = 1;
    camera.position.copy(viewDirection).multiplyScalar(1850).add(controls.target);
    fit();
    controls.update();
  }

  function setSeparation(value) {
    target = value;
    spread.value = Math.round(value * 100);
    const expanded = value > 0;
    explode.textContent = expanded ? 'Normal View' : 'Exploded View';
    explode.setAttribute('aria-pressed', String(expanded));
    resumeAt = performance.now() + 3000;
  }

  function zoomBy(factor) {
    camera.zoom = THREE.MathUtils.clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom);
    camera.updateProjectionMatrix();
  }

  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  renderer.domElement.addEventListener('wheel', event => {
    const bounds = renderer.domElement.getBoundingClientRect();
    pointer.set(2 * (event.clientX - bounds.left) / bounds.width - 1,
      1 - 2 * (event.clientY - bounds.top) / bounds.height);
    ray.setFromCamera(pointer, camera);
    // Let the page scroll when the pointer is over the empty part of the viewer.
    if (!ray.intersectObjects(model.children, false).length) event.stopImmediatePropagation();
  }, { capture: true, passive: true });
  controls.addEventListener('start', () => { interacting = true; });
  controls.addEventListener('end', () => {
    interacting = false;
    resumeAt = performance.now() + 3000;
  });

  explode.addEventListener('click', () => setSeparation(target > 0 ? 0 : 1));
  spread.addEventListener('input', () => setSeparation(Number(spread.value) / 100));
  zoomOut.addEventListener('click', () => zoomBy(1 / 1.2));
  zoomIn.addEventListener('click', () => zoomBy(1.2));
  reset.addEventListener('click', resetView);
  function setRotation(value) {
    rotate = value;
    autoRotate.setAttribute('aria-pressed', String(rotate));
  }
  autoRotate.addEventListener('click', () => {
    setRotation(!rotate);
    resumeAt = performance.now();
  });

  resize();
  setSeparation(0);
  setRotation(rotate);
  resetView();
  renderer.render(scene, camera);
  new ResizeObserver(resize).observe(host);
  poster.hidden = true;
  [explode, spread, zoomOut, zoomIn, reset, autoRotate].forEach(control => {
    control.disabled = false;
  });
  status.textContent = 'Assembly loaded';
  status.classList.add('ready');

  renderer.setAnimationLoop(now => {
    const elapsed = Math.min(.05, (now - lastFrame) / 1000);
    lastFrame = now;
    if (separation !== target) {
      separation = reducedMotion || Math.abs(separation - target) < .001
        ? target : THREE.MathUtils.damp(separation, target, 7, elapsed);
      parts.forEach(({ mesh, offset }) => mesh.position.copy(offset).multiplyScalar(separation));
      fit();
    }
    controls.autoRotate = rotate && !interacting && target === 0 && now >= resumeAt;
    controls.update(elapsed);
    renderer.render(scene, camera);
  });
}

loadViewer().catch(error => {
  host.hidden = true;
  status.textContent = 'The 3D viewer could not load. The photo shows the frame during assembly.';
  console.error(error);
});
