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
const { assembly, impeller, impellerPivot } = document.querySelector('main').dataset;

async function readAssembly() {
  const response = await fetch(assembly ?? './assembly.bin.gz?v=5', {
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Error('Model data is unavailable');
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  const data = await new Response(stream).arrayBuffer();
  const headerLength = new DataView(data).getUint32(0, true);
  const header = new TextDecoder().decode(new Uint8Array(data, 4, headerLength));
  let cursor = 4 + headerLength;
  const { parts: metadata, guides, view } = JSON.parse(header);
  const parts = metadata.map(part => {
    const positions = new Int16Array(data, cursor, part.vertices * 3);
    cursor += positions.byteLength;
    const indices = new Uint16Array(data, cursor, part.indices);
    cursor += indices.byteLength;
    return { ...part, positions, indices };
  });
  if (cursor !== data.byteLength) throw Error('Model data is incomplete');
  return { parts, guides, view };
}

async function loadViewer() {
  const [THREE, { OrbitControls }, { createAssemblyTransition, reserveScrollGutters }, { createAssemblyLabels }, data] = await Promise.all([
    import('three'),
    import('../drone-viewer/OrbitControls.js'),
    import('../assembly-transition.js'),
    import('../drone-viewer/assembly-labels.js?v=26'),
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
  const toWorld = ([x, y, z]) => new THREE.Vector3(x, z, -y);
  const componentGroups = new Map();
  const parts = [];
  const rotors = [];
  for (const { color, move, positions, indices, strapExtension, name, automatic, group, rotor, labelReach } of data.parts) {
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
    let mesh = new THREE.Mesh(geometry, materials.get(color));
    if (rotor) {
      const pivot = toWorld(rotor.pivot);
      geometry.translate(-pivot.x, -pivot.y, -pivot.z);
      mesh.position.copy(pivot);
      const component = new THREE.Group();
      component.add(mesh);
      component.userData.rotor = { spin: mesh, radius: rotor.radius };
      rotors.push({ spin: mesh, axis: new THREE.Vector3(0, 1, 0), speed: 2.6 * rotor.direction });
      mesh = component;
    } else if (group) {
      const existing = componentGroups.get(group);
      if (existing) {
        existing.add(mesh);
        continue;
      }
      const component = new THREE.Group();
      component.add(mesh);
      componentGroups.set(group, component);
      mesh = component;
    }
    model.add(mesh);
    const offset = toWorld(move);
    if (strapExtension) {
      const base = coords.slice();
      const stretch = new Float32Array(coords.length / 3);
      for (let i = 0; i < stretch.length; i++) {
        // The ends follow the tank. The lower loop stays wrapped around the cradle.
        const height = base[3 * i + 1];
        stretch[i] = strapExtension * THREE.MathUtils.smoothstep(-height, 76, 170);
      }
      parts.push({ mesh, offset, name, automatic, labelReach, base, stretch });
    } else {
      parts.push({ mesh, offset, name, automatic, labelReach });
    }
  }

  const bladeGroup = componentGroups.get(impeller);
  if (bladeGroup) {
    const spin = new THREE.Group();
    const pivot = toWorld(impellerPivot.split(',').map(Number));
    spin.position.copy(pivot);
    for (const blade of [...bladeGroup.children]) {
      blade.position.sub(pivot);
      spin.add(blade);
    }
    bladeGroup.add(spin);
    // The fan shaft runs front to back, perpendicular to the drone rotor axes.
    rotors.push({ spin, axis: new THREE.Vector3(0, 0, 1), speed: Math.PI / 3 });
  }

  const decal = data.view?.decal;
  if (decal) {
    const graphic = document.createElement('canvas');
    graphic.width = 512;
    graphic.height = 128;
    const context = graphic.getContext('2d');
    context.font = 'bold 96px Arial, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#f3f2ee';
    context.fillText(decal.text, 256, 64, 494);
    const map = new THREE.CanvasTexture(graphic);
    map.colorSpace = THREE.SRGBColorSpace;
    const badge = new THREE.Mesh(new THREE.PlaneGeometry(...decal.size),
      new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
    badge.position.copy(toWorld(decal.center));
    componentGroups.get(decal.group).add(badge);
  }

  const guideMaterial = new THREE.LineDashedMaterial({
    color: matchMedia('(prefers-color-scheme: light)').matches ? '#384450' : '#dee9f4',
    dashSize: 9, gapSize: 6, transparent: true, opacity: 0, depthWrite: false,
  });
  const guides = data.guides.map(([from, fromMove, to, toMove]) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    geometry.setAttribute('lineDistance', new THREE.BufferAttribute(new Float32Array(2), 1));
    const line = new THREE.Line(geometry, guideMaterial);
    line.frustumCulled = false;
    line.visible = false;
    scene.add(line);
    return { line, from: toWorld(from), fromMove: toWorld(fromMove), to: toWorld(to), toMove: toWorld(toMove) };
  });
  const guideStart = new THREE.Vector3();
  const guideEnd = new THREE.Vector3();

  function separate(amount) {
    for (const { mesh, offset, base, stretch } of parts) {
      mesh.position.copy(offset).multiplyScalar(amount);
      if (stretch) {
        const position = mesh.geometry.attributes.position;
        for (let i = 0; i < stretch.length; i++) {
          position.setY(i, base[3 * i + 1] + stretch[i] * amount);
        }
        position.needsUpdate = true;
        mesh.geometry.computeVertexNormals();
        mesh.geometry.computeBoundingSphere();
      }
    }
    guideMaterial.opacity = .78 * THREE.MathUtils.smoothstep(amount, .15, .5);
    for (const { line, from, fromMove, to, toMove } of guides) {
      line.visible = guideMaterial.opacity > 0;
      if (!line.visible) continue;
      guideStart.copy(from).addScaledVector(fromMove, amount);
      guideEnd.copy(to).addScaledVector(toMove, amount);
      const { position, lineDistance } = line.geometry.attributes;
      position.setXYZ(0, guideStart.x, guideStart.y, guideStart.z);
      position.setXYZ(1, guideEnd.x, guideEnd.y, guideEnd.z);
      lineDistance.setX(1, guideStart.distanceTo(guideEnd));
      position.needsUpdate = true;
      lineDistance.needsUpdate = true;
    }
  }

  const toolbar = document.querySelector('.controls');
  const labels = createAssemblyLabels(host, toolbar, parts.map(({ mesh, name, automatic, labelReach }) => ({
    object: mesh, name, automatic, labelReach,
  })));
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.minZoom = .5;
  controls.maxZoom = 3.5;
  controls.autoRotateSpeed = .65;
  // OrbitControls assigns touch-action in its constructor.
  renderer.domElement.style.touchAction = 'pan-y';

  const assembledSpan = data.view?.assembled ?? { x: 1140, y: 735, center: -62 };
  const explodedSpan = data.view?.exploded ?? { x: 1310, y: 1450, center: -48 };
  const viewDirection = new THREE.Vector3(...(data.view?.direction ?? [1.25, 1.15, 2.5])).normalize();
  const separationMotion = createAssemblyTransition();
  let target = 0;
  let separation = 0;
  let lastFrame = performance.now();
  let resumeAt = lastFrame + 3000;
  let rotate = !reducedMotion && (Boolean(bladeGroup) || (data.view?.autoRotate ?? true));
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

  function setSeparation(value, animate = false) {
    target = value;
    separationMotion.move(value, animate && !reducedMotion);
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

  reserveScrollGutters(renderer.domElement);
  controls.addEventListener('start', () => { interacting = true; });
  controls.addEventListener('end', () => {
    interacting = false;
    resumeAt = performance.now() + 3000;
  });

  explode.addEventListener('click', () => setSeparation(target > 0 ? 0 : 1, true));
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
    const next = separationMotion.sample(now);
    if (next !== separation) {
      separation = next;
      separate(separation);
      fit();
    }
    const canSpin = rotate && !interacting && separation === 0 && target === 0;
    controls.autoRotate = canSpin && now >= resumeAt;
    if (canSpin) {
      for (const { spin, axis, speed } of rotors) spin.rotateOnAxis(axis, speed * elapsed);
    }
    controls.update(elapsed);
    renderer.render(scene, camera);
    labels(camera, separation, now);
  });
}

loadViewer().catch(error => {
  host.hidden = true;
  status.textContent = 'The 3D viewer could not load. The static preview is shown instead.';
  console.error(error);
});
