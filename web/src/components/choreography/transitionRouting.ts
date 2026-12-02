import { Point, type EdgeStyleFunction, type AbstractGraph } from "@maxgraph/core";
import { moveBendPoints } from "@/lib/choreography";

type Box = { x: number; y: number; width: number; height: number };

function crosses(from: Point, to: Point, box: Box) {
  let enter = 0;
  let leave = 1;
  for (const [a, b, low, high] of [
    [from.x, to.x, box.x, box.x + box.width],
    [from.y, to.y, box.y, box.y + box.height],
  ]) {
    if (a === b) {
      if (a <= low || a >= high) return false;
      continue;
    }
    const p = (low - a) / (b - a);
    const q = (high - a) / (b - a);
    enter = Math.max(enter, Math.min(p, q));
    leave = Math.min(leave, Math.max(p, q));
  }
  return enter < leave - 1e-8;
}

const clear = (from: Point, to: Point, boxes: Box[]) =>
  !boxes.some((box) => crosses(from, to, box));

function vertexBounds(graph: AbstractGraph): Box[] {
  return graph.getChildVertices(graph.getDefaultParent()).flatMap((cell) => {
    const state = graph.getView().getState(cell);
    return state ? [{ x: state.x, y: state.y, width: state.width, height: state.height }] : [];
  });
}

function outside(point: Point, boxes: Box[]) {
  return boxes.every((box) => point.x <= box.x || point.x >= box.x + box.width ||
    point.y <= box.y || point.y >= box.y + box.height);
}

export function resolveWaypoint(graph: AbstractGraph, point: Point, boxes = vertexBounds(graph)) {
  if (outside(point, boxes)) return point;
  const margin = 14 * graph.getView().scale;
  const x = [point.x, ...boxes.flatMap((box) => [box.x - margin, box.x + box.width + margin])];
  const y = [point.y, ...boxes.flatMap((box) => [box.y - margin, box.y + box.height + margin])];
  let nearest = point;
  let distance = Infinity;
  for (const px of x) {
    for (const py of y) {
      const length = Math.hypot(px - point.x, py - point.y);
      if (length >= distance) continue;
      const candidate = new Point(px, py);
      if (outside(candidate, boxes)) {
        nearest = candidate;
        distance = length;
      }
    }
  }
  return nearest;
}

function shortestPath(from: Point, to: Point, boxes: Box[]) {
  if (clear(from, to, boxes)) return [from, to];

  const points = [from, to, ...boxes.flatMap(({ x, y, width, height }) => [
    new Point(x, y), new Point(x + width, y),
    new Point(x, y + height), new Point(x + width, y + height),
  ])];
  const distance = points.map(() => Infinity);
  const previous = points.map(() => -1);
  const visited = new Set<number>();
  distance[0] = 0;

  while (visited.size < points.length) {
    let next = -1;
    for (let i = 0; i < points.length; i++) {
      if (!visited.has(i) && distance[i] < (distance[next] ?? Infinity)) next = i;
    }
    if (next < 0) return null;
    if (next === 1) {
      const path = [];
      for (let i = 1; i >= 0; i = previous[i]) path.push(points[i]);
      return path.reverse();
    }
    visited.add(next);
    for (let i = 1; i < points.length; i++) {
      if (visited.has(i)) continue;
      const length = Math.hypot(points[i].x - points[next].x, points[i].y - points[next].y);
      const candidate = distance[next] + length;
      if (candidate < distance[i] && clear(points[next], points[i], boxes)) {
        distance[i] = candidate;
        previous[i] = next;
      }
    }
  }
  return null;
}

export function routeTransition(graph: AbstractGraph): EdgeStyleFunction {
  return (edge, source, target, points, result) => {
    if (!target) return;
    const start = edge.absolutePoints[0];
    const end = edge.absolutePoints.at(-1);
    if (!start || !end) return;

    const boxes = vertexBounds(graph);
    const scale = edge.view.scale;
    const sourceGeometry = source.cell.getGeometry();
    const targetGeometry = target.cell.getGeometry();
    const previewPosition = (state: typeof source, geometry: { x: number; y: number }) => {
      const dx = state.x / scale - edge.view.translate.x - geometry.x;
      const dy = state.y / scale - edge.view.translate.y - geometry.y;
      return {
        x: geometry.x + (Math.abs(dx) < 1e-6 ? 0 : dx),
        y: geometry.y + (Math.abs(dy) < 1e-6 ? 0 : dy),
      };
    };
    const manual = points ?? [];
    const waypoints = sourceGeometry && targetGeometry
      ? moveBendPoints(manual, sourceGeometry, targetGeometry, previewPosition(source, sourceGeometry), previewPosition(target, targetGeometry))
      : manual;
    const bends = waypoints.flatMap(({ x, y }) => {
      const transformed = edge.view.transformControlPoint(edge, new Point(x, y));
      return transformed ? [resolveWaypoint(graph, transformed, boxes)] : [];
    });

    if (!manual.length) {
      const parallel = source.cell.getEdges(false, true, true)
        .filter((cell) => cell.getTerminal(false) === target.cell)
        .sort((a, b) => (a.getId() ?? "").localeCompare(b.getId() ?? ""));
      const lane = parallel.indexOf(edge.cell);
      if (lane > 0) {
        const offset = Math.ceil(lane / 2) * 44 * scale * (lane % 2 === 1 ? -1 : 1);
        const horizontal = end.x - start.x;
        const vertical = end.y - start.y;
        const length = Math.hypot(horizontal, vertical);
        const waypoint = new Point(
          (start.x + end.x) / 2 - (length ? vertical / length : 0) * offset,
          (start.y + end.y) / 2 + (length ? horizontal / length : 1) * offset,
        );
        bends.push(resolveWaypoint(graph, waypoint, boxes));
      }
    }
    const anchors = [start, ...bends, end];
    for (let i = 1; i < anchors.length; i++) {
      const from = anchors[i - 1];
      const to = anchors[i];
      if (!clear(from, to, boxes) || (source === target && anchors.length === 2)) {
        for (const padding of [14 * edge.view.scale, 3 * edge.view.scale, 0]) {
          const expanded = boxes.map(({ x, y, width, height }) => ({
            x: x - padding, y: y - padding, width: width + 2 * padding, height: height + 2 * padding,
          }));
          const exit = i === 1 ? new Point(from.x + padding, from.y) : from;
          const entry = i === anchors.length - 1 ? new Point(to.x - padding, to.y) : to;
          if (!clear(from, exit, boxes) || !clear(entry, to, boxes)) continue;
          const path = shortestPath(exit, entry, expanded);
          if (!path) continue;
          result.push(...path.filter((point) => !point.equals(from) && !point.equals(to)));
          break;
        }
      }
      if (i < anchors.length - 1) result.push(to);
    }
  };
}
