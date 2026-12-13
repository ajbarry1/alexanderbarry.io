import * as THREE from 'three';

const padding = 8;
const anchorRows = [.5, .35, .65, .2, .8];
const leaderLengths = [14, 26, 38];

function overlaps(a, b, gap = padding) {
  return a.left < b.right + gap && a.right > b.left - gap &&
    a.top < b.bottom + gap && a.bottom > b.top - gap;
}

function findPlacement(screen, size, sides, viewport, occupied) {
  const {width, height} = viewport;
  for (const row of anchorRows) {
    const y = Math.round(THREE.MathUtils.lerp(screen.top, screen.bottom, row));
    for (const side of sides) {
      const anchor = side === 1 ? screen.right + 2 : screen.left - 2;
      for (const length of leaderLengths) {
        const end = anchor + side * length;
        const left = side === 1 ? end : end - size.width;
        const top = Math.round(y - size.height / 2);
        const rect = {left, top, right: left + size.width, bottom: top + size.height};
        if (rect.left < padding || rect.right > width - padding ||
            rect.top < padding || rect.bottom > height - padding ||
            occupied.some(other => overlaps(rect, other))) continue;

        const line = {left: Math.min(anchor, end), right: Math.max(anchor, end), top: y, bottom: y + 1};
        if (line.left < padding || line.right > width - padding ||
            occupied.some(other => other !== screen && overlaps(line, other, 2))) continue;

        return {rect, line, length, side};
      }
    }
  }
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

  const partsByItem = new Map(parts.map(part => [part.item, part]));
  const labels = [...names].filter(([item]) => partsByItem.has(item)).map(([item, name]) => {
    const text = document.createElement('span');
    const leader = document.createElement('span');
    text.className = 'assembly-label';
    leader.className = 'assembly-label-line';
    text.textContent = name;
    layer.append(leader, text);
    return {part: partsByItem.get(item), text, leader, side: null};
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
    const viewport = {width, height};
    const limit = width < 600 ? 3 : 4;
    let visible = 0;

    labels.forEach((label, index) => {
      const {screen} = label.part;
      const {text, leader} = label;
      const cx = (screen.left + screen.right) / 2;
      const cy = (screen.top + screen.bottom) / 2;
      const side = label.side ?? (cx < width / 2 ? -1 : 1);
      const onScreen = cx >= 0 && cx <= width && cy >= 0 && cy <= height;
      const placement = visible < limit && onScreen
        ? findPlacement(screen, sizes[index], [side, -side], viewport, occupied)
        : null;

      text.style.visibility = leader.style.visibility = placement ? 'visible' : 'hidden';
      if (!placement) return;
      const {rect, line, length} = placement;
      label.side = placement.side;
      text.style.transform = `translate(${rect.left}px, ${rect.top}px)`;
      leader.style.width = `${length}px`;
      leader.style.transform = `translate(${line.left}px, ${line.top}px)`;
      occupied.push(rect, line);
      visible++;
    });
  };
}
