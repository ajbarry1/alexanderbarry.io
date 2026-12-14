import * as THREE from 'three';

const padding = 8;
const anchorRows = [.5, .35, .65, .2, .8];
const leaderOffsets = [0, -14, 14, -25, 25];
const leaderGap = 13;
const maxLeaderLength = 56;

function overlaps(a, b, gap) {
  return a.left < b.right + gap && a.right > b.left - gap &&
    a.top < b.bottom + gap && a.bottom > b.top - gap;
}

function contains(rect, {x, y}) {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

function clearance(a, b) {
  return Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
}

function cross(a, b, c) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsIntersect({start: a, end: b}, {start: c, end: d}) {
  return Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)) <= Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) &&
    Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)) <= Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) &&
    cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0;
}

function lineHitsRect(line, rect) {
  if (contains(rect, line.start) || contains(rect, line.end)) return true;
  const corners = [
    {x: rect.left, y: rect.top}, {x: rect.right, y: rect.top},
    {x: rect.right, y: rect.bottom}, {x: rect.left, y: rect.bottom},
  ];
  return corners.some((start, index) => segmentsIntersect(line, {start, end: corners[(index + 1) % 4]}));
}

function placeLabel(label, size, viewport, occupied, textBlocks, callouts, pick) {
  const {part} = label;
  const {screen} = part;
  const horizontal = screen.left + screen.right < viewport.right ? -1 : 1;
  const vertical = screen.top + screen.bottom < viewport.bottom ? -1 : 1;
  const directions = [[horizontal, 0], [-horizontal, 0], [0, vertical], [0, -vertical]];
  if (label.direction) {
    directions.unshift(...directions.splice(directions.findIndex(([x, y]) =>
      x === label.direction[0] && y === label.direction[1]), 1));
  }
  const reach = part.labelReach ?? maxLeaderLength;
  const gaps = reach > maxLeaderLength ? [leaderGap, 28, 46, 70] : [leaderGap];
  const rows = reach > maxLeaderLength ? [...anchorRows, .1, .9] : anchorRows;
  for (const row of rows) {
    for (const direction of directions) {
      const [dx, dy] = direction;
      const x = dx ? (dx > 0 ? screen.right : screen.left)
        : Math.round(THREE.MathUtils.lerp(screen.left, screen.right, row));
      const y = dy ? (dy > 0 ? screen.bottom : screen.top)
        : Math.round(THREE.MathUtils.lerp(screen.top, screen.bottom, row));
      let start;
      for (const [gap, offset] of gaps.flatMap(gap => leaderOffsets.map(offset => [gap, offset]))) {
        const end = {x: x + dx * gap + dy * offset, y: y + dy * gap + dx * offset};
        const left = end.x - size.width * (1 - dx) / 2;
        const top = end.y - size.height * (1 - dy) / 2;
        const rect = {left, top, right: left + size.width, bottom: top + size.height};
        if (rect.left < viewport.left || rect.right > viewport.right ||
            rect.top < viewport.top || rect.bottom > viewport.bottom ||
            occupied.some(other => overlaps(rect, other, 4)) ||
            callouts.some(line => lineHitsRect(line, rect))) continue;

        if (!start) {
          const span = dx ? screen.right - screen.left : screen.bottom - screen.top;
          start = [2, span * .12, span * .26, span * .42, span * .6]
            .map(inset => ({x: x - dx * inset, y: y - dy * inset}))
            .find(anchor => contains(viewport, anchor) && pick(anchor) === part);
          if (!start) break;
        }
        const line = {start, end};
        const angle = Math.atan2(end.y - start.y, end.x - start.x);
        const length = Math.hypot(end.x - start.x, end.y - start.y);
        if (length > reach ||
            callouts.some(other => segmentsIntersect(line, other)) ||
            textBlocks.some(other => lineHitsRect(line, other))) continue;
        const room = Math.min(rect.left - viewport.left, viewport.right - rect.right,
          rect.top - viewport.top, viewport.bottom - rect.bottom,
          ...occupied.filter(other => other !== screen).map(other => clearance(rect, other)));
        const visibleNeighbors = [-5, 5].filter(delta =>
          pick({x: start.x + dy * delta, y: start.y + dx * delta}) === part).length;
        const clarity = .48 + .52 * THREE.MathUtils.smoothstep(room, 4, 20);
        const opacity = clarity * (.6 + .2 * visibleNeighbors);
        return {rect, line, length, angle, direction, opacity};
      }
    }
  }
}

export function createAssemblyLabels(host, toolbar, components) {
  const layer = document.createElement('div');
  layer.className = 'assembly-labels';
  layer.setAttribute('aria-hidden', 'true');
  layer.hidden = true;
  host.append(layer);

  const readout = document.createElement('span');
  readout.className = 'assembly-part-readout';
  readout.hidden = true;
  toolbar.append(readout);

  const point = new THREE.Vector3();
  const cursor = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  const parts = components.map(component => {
    const {object} = component;
    const bounds = new THREE.Box3().setFromObject(object);
    const rotor = object.userData.rotor;
    if (rotor?.spin) {
      rotor.spin.getWorldPosition(point);
      bounds.min.x = point.x - rotor.radius;
      bounds.max.x = point.x + rotor.radius;
      bounds.min.z = point.z - rotor.radius;
      bounds.max.z = point.z + rotor.radius;
    }
    const corners = [];
    for (const x of [bounds.min.x, bounds.max.x]) {
      for (const y of [bounds.min.y, bounds.max.y]) {
        for (const z of [bounds.min.z, bounds.max.z]) corners.push(new THREE.Vector3(x, y, z));
      }
    }
    return {...component, corners, screen: {}};
  });

  const labels = parts.filter(part => part.name).map(part => {
    const text = document.createElement('span');
    const leader = document.createElement('span');
    text.className = 'assembly-label';
    leader.className = 'assembly-label-line';
    text.textContent = part.name;
    layer.append(leader, text);
    return {part, text, leader, direction: null};
  });
  const partsByObject = new Map(parts.map(part => [part.object, part]));
  const labelsByPart = new Map(labels.map(label => [label.part, label]));
  const automaticLabels = labels.filter(label => label.part.automatic)
    .sort((a, b) => (b.part.labelReach ?? 0) - (a.part.labelReach ?? 0));
  let pointer, press, tap, tappedPart, lastUpdate = -Infinity;
  let lastPointer, lastSeparation, lastWidth, lastHeight, lastToolbarHeight, lastZoom;
  const lastView = new THREE.Matrix4();

  function pointerPosition(event) {
    const box = host.getBoundingClientRect();
    return {x: event.clientX - box.left, y: event.clientY - box.top};
  }

  host.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse') pointer = event.buttons ? undefined : pointerPosition(event);
  });
  host.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse') pointer = undefined;
  });
  host.addEventListener('pointerdown', event => {
    pointer = tap = tappedPart = undefined;
    press = pointerPosition(event);
  });
  host.addEventListener('pointerup', event => {
    const end = pointerPosition(event);
    if (press && Math.hypot(end.x - press.x, end.y - press.y) < 8) tap = end;
    press = undefined;
  });
  host.addEventListener('pointercancel', () => { pointer = press = undefined; });

  return (camera, separation, time) => {
    const opacity = THREE.MathUtils.smoothstep(separation, .5, .78);
    const hidden = opacity === 0;
    const changed = layer.hidden !== hidden;
    if (changed) layer.hidden = hidden;
    if (hidden) {
      if (!readout.hidden) readout.hidden = true;
      if (changed) {
        for (const {text, leader} of labels) text.style.opacity = leader.style.opacity = 0;
      }
      tap = tappedPart = undefined;
      lastSeparation = undefined;
      return;
    }
    layer.style.opacity = opacity;
    if (time - lastUpdate < 30) return;

    const width = host.clientWidth;
    const height = host.clientHeight;
    const toolbarHeight = toolbar.offsetHeight;
    if (!tap && pointer === lastPointer && separation === lastSeparation &&
        width === lastWidth && height === lastHeight && toolbarHeight === lastToolbarHeight &&
        camera.zoom === lastZoom && lastView.equals(camera.matrixWorld)) return;
    lastUpdate = time;
    lastPointer = pointer;
    lastSeparation = separation;
    lastWidth = width;
    lastHeight = height;
    lastToolbarHeight = toolbarHeight;
    lastZoom = camera.zoom;
    lastView.copy(camera.matrixWorld);
    const viewport = {left: padding, top: padding, right: width - padding, bottom: height - padding};
    for (const {object, owner, corners, screen} of parts) {
      screen.left = screen.top = Infinity;
      screen.right = screen.bottom = -Infinity;
      for (const corner of corners) {
        point.copy(corner).add((owner ?? object).position).project(camera);
        const x = (point.x + 1) * width / 2;
        const y = (1 - point.y) * height / 2;
        screen.left = Math.min(screen.left, x);
        screen.right = Math.max(screen.right, x);
        screen.top = Math.min(screen.top, y);
        screen.bottom = Math.max(screen.bottom, y);
      }
    }

    function pick(position) {
      cursor.set(position.x * 2 / width - 1, 1 - position.y * 2 / height);
      raycaster.setFromCamera(cursor, camera);
      const objects = parts.filter(part => contains(part.screen, position)).map(part => part.object);
      let object = raycaster.intersectObjects(objects, true)[0]?.object;
      while (object && !partsByObject.has(object)) object = object.parent;
      return partsByObject.get(object);
    }

    if (tap) {
      tappedPart = pick(tap);
      tap = undefined;
    }
    const selected = pointer ? pick(pointer) : tappedPart;
    const selectedLabel = labelsByPart.get(selected);
    const toolbarRect = {
      left: toolbar.offsetLeft,
      right: toolbar.offsetLeft + toolbar.offsetWidth,
      top: toolbar.offsetTop,
      bottom: toolbar.offsetTop + toolbarHeight,
    };
    const occupied = [...parts.map(({screen}) => screen), toolbarRect];
    const textBlocks = [toolbarRect];
    const callouts = [];
    const candidates = selectedLabel
      ? [selectedLabel, ...automaticLabels.filter(label => label !== selectedLabel)]
      : automaticLabels;
    const activeLabels = new Set();
    const sizes = candidates.map(({text}) => ({width: text.offsetWidth, height: text.offsetHeight}));
    let selectedVisible = false;
    candidates.forEach((label, index) => {
      const {text, leader, part} = label;
      if (!overlaps(part.screen, viewport, 0)) return;
      const placement = placeLabel(label, sizes[index], viewport, occupied, textBlocks, callouts, pick);
      if (!placement) return;
      const {rect, line, length, angle, direction, opacity: visibility} = placement;
      label.direction = direction;
      text.style.transform = `translate(${rect.left}px, ${rect.top}px)`;
      leader.style.width = `${length}px`;
      leader.style.transform = `translate(${line.start.x}px, ${line.start.y}px) rotate(${angle}rad)`;
      occupied.push(rect);
      textBlocks.push(rect);
      callouts.push(line);
      text.style.opacity = visibility;
      leader.style.opacity = visibility * .7;
      activeLabels.add(label);
      if (label === selectedLabel) selectedVisible = true;
    });
    for (const label of labels) {
      if (!activeLabels.has(label)) label.text.style.opacity = label.leader.style.opacity = 0;
    }
    readout.hidden = !selectedLabel || selectedVisible;
    if (!readout.hidden) readout.textContent = selected.name;
  };
}
