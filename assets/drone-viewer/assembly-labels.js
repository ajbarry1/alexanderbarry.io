import * as THREE from 'three';

const padding = 8;
const directions = [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]];
const distances = [12, 24, 42, 64, 90, 120, 150];

function overlaps(a, b) {
  return a.left < b.right + padding && a.right > b.left - padding &&
    a.top < b.bottom + padding && a.bottom > b.top - padding;
}

export function createAssemblyLabels(host, toolbar, items, names) {
  const layer = document.createElement('div');
  layer.className = 'assembly-labels';
  layer.setAttribute('aria-hidden', 'true');
  layer.hidden = true;
  host.append(layer);

  const point = new THREE.Vector3();
  const parts = items.map(item => {
    const bounds = new THREE.Box3().setFromObject(item);
    const rotor = item.userData.rotor;
    if (rotor?.spin) {
      rotor.spin.getWorldPosition(point);
      bounds.min.x = point.x - rotor.radius;
      bounds.max.x = point.x + rotor.radius;
      bounds.min.z = point.z - rotor.radius;
      bounds.max.z = point.z + rotor.radius;
    }
    return {item, bounds, screen: {}};
  });

  const labels = parts.filter(({item}) => names.has(item)).map(part => {
    const text = document.createElement('span');
    const leader = document.createElement('span');
    text.className = 'assembly-label';
    leader.className = 'assembly-label-line';
    text.textContent = names.get(part.item);
    layer.append(leader, text);
    return {part, text, leader, direction: 0};
  });

  return (camera, separation) => {
    const opacity = THREE.MathUtils.smoothstep(separation, .5, .78);
    const hidden = opacity === 0;
    if (layer.hidden !== hidden) layer.hidden = hidden;
    if (hidden) return;
    layer.style.opacity = opacity;

    const width = host.clientWidth;
    const height = host.clientHeight;
    camera.updateMatrixWorld();
    for (const {item, bounds, screen} of parts) {
      screen.left = screen.top = Infinity;
      screen.right = screen.bottom = -Infinity;
      for (const x of [bounds.min.x, bounds.max.x]) {
        for (const y of [bounds.min.y, bounds.max.y]) {
          for (const z of [bounds.min.z, bounds.max.z]) {
            point.set(x, y, z).add(item.position).project(camera);
            const px = (point.x + 1) * width / 2;
            const py = (1 - point.y) * height / 2;
            screen.left = Math.min(screen.left, px);
            screen.right = Math.max(screen.right, px);
            screen.top = Math.min(screen.top, py);
            screen.bottom = Math.max(screen.bottom, py);
          }
        }
      }
    }

    const occupied = parts.map(({screen}) => screen);
    occupied.push({
      left: toolbar.offsetLeft,
      right: toolbar.offsetLeft + toolbar.offsetWidth,
      top: toolbar.offsetTop,
      bottom: toolbar.offsetTop + toolbar.offsetHeight,
    });
    const sizes = labels.map(({text}) => ({width: text.offsetWidth, height: text.offsetHeight}));

    labels.forEach((label, index) => {
      const {screen} = label.part;
      const {text, leader, direction} = label;
      const size = sizes[index];
      const cx = (screen.left + screen.right) / 2;
      const cy = (screen.top + screen.bottom) / 2;
      let placement;
      if (cx >= 0 && cx <= width && cy >= 0 && cy <= height) {
        for (const distance of distances) {
          for (let i = 0; i < directions.length; i++) {
            const side = (direction + i) % directions.length;
            const [dx, dy] = directions[side];
            const x = cx + dx * (distance + (screen.right - screen.left + size.width) / 2);
            const y = cy + dy * (distance + (screen.bottom - screen.top + size.height) / 2);
            const left = x - size.width / 2;
            const top = y - size.height / 2;
            const rect = {left, top, right: left + size.width, bottom: top + size.height};
            if (rect.left < padding || rect.right > width - padding ||
                rect.top < padding || rect.bottom > height - padding ||
                occupied.some(other => overlaps(rect, other))) continue;
            placement = {rect, x, y, side, dx, dy};
            break;
          }
          if (placement) break;
        }
      }

      text.style.visibility = leader.style.visibility = placement ? 'visible' : 'hidden';
      if (!placement) return;
      const {rect, x, y, side, dx, dy} = placement;
      const ax = dx > 0 ? screen.right : dx < 0 ? screen.left : cx;
      const ay = dy > 0 ? screen.bottom : dy < 0 ? screen.top : cy;
      const ex = x - dx * size.width / 2;
      const ey = y - dy * size.height / 2;
      label.direction = side;
      text.style.transform = `translate(${rect.left}px, ${rect.top}px)`;
      leader.style.width = `${Math.hypot(ex - ax, ey - ay)}px`;
      leader.style.transform = `translate(${ax}px, ${ay}px) rotate(${Math.atan2(ey - ay, ex - ax)}rad)`;
      occupied.push(rect);
    });
  };
}
