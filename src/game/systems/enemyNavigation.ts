import { TILE_SIZE } from '../../types/game';
import type { WorldPoint } from '../types/world';

export type NavigationPoint = WorldPoint;

interface SearchNode {
  x: number;
  y: number;
  key: string;
  cost: number;
  score: number;
}

type IsWalkable = (x: number, y: number) => boolean;

class MinHeap {
  private readonly items: SearchNode[] = [];

  get size(): number {
    return this.items.length;
  }

  push(node: SearchNode): void {
    this.items.push(node);
    let index = this.items.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.items[parent].score <= this.items[index].score) break;
      [this.items[parent], this.items[index]] = [this.items[index], this.items[parent]];
      index = parent;
    }
  }

  pop(): SearchNode | undefined {
    if (this.items.length === 0) return undefined;
    const first = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0 && last) {
      this.items[0] = last;
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        let smallest = index;
        if (left < this.items.length && this.items[left].score < this.items[smallest].score) smallest = left;
        if (right < this.items.length && this.items[right].score < this.items[smallest].score) smallest = right;
        if (smallest === index) break;
        [this.items[index], this.items[smallest]] = [this.items[smallest], this.items[index]];
        index = smallest;
      }
    }
    return first;
  }
}

/** Local A* pathing with cached routes and diagonal-corner checks. */
export class EnemyNavigator {
  private readonly waypoints: NavigationPoint[] = [];
  private goalKey = '';
  private nextRepathAt = 0;

  waypointTo(
    fromX: number,
    fromY: number,
    targetX: number,
    targetY: number,
    nowMs: number,
    isWalkable: IsWalkable,
  ): NavigationPoint | null {
    const startX = Math.floor(fromX / TILE_SIZE);
    const startY = Math.floor(fromY / TILE_SIZE);
    const targetTileX = Math.floor(targetX / TILE_SIZE);
    const targetTileY = Math.floor(targetY / TILE_SIZE);

    if (startX === targetTileX && startY === targetTileY) {
      this.clear();
      return { x: targetX, y: targetY };
    }

    const nextGoalKey = `${targetTileX},${targetTileY}`;
    if (nextGoalKey !== this.goalKey) {
      this.goalKey = nextGoalKey;
    }

    if (nowMs >= this.nextRepathAt) {
      this.rebuildPath(startX, startY, targetTileX, targetTileY, isWalkable);
      this.nextRepathAt = nowMs + 480;
    }

    while (this.waypoints.length > 0) {
      const next = this.waypoints[0];
      if (Math.hypot(next.x - fromX, next.y - fromY) > 4) break;
      this.waypoints.shift();
    }

    return this.waypoints[0] ?? null;
  }

  invalidate(nowMs: number): void {
    this.waypoints.length = 0;
    this.nextRepathAt = Math.min(this.nextRepathAt, nowMs + 120);
  }

  clear(): void {
    this.waypoints.length = 0;
    this.goalKey = '';
    this.nextRepathAt = 0;
  }

  private rebuildPath(
    startX: number,
    startY: number,
    targetX: number,
    targetY: number,
    isWalkable: IsWalkable,
  ): void {
    this.waypoints.length = 0;
    const startKey = this.key(startX, startY);
    const radius = 26;
    const bounds = {
      minX: startX - radius,
      maxX: startX + radius,
      minY: startY - radius,
      maxY: startY + radius,
    };
    const goalX = clamp(targetX, bounds.minX, bounds.maxX);
    const goalY = clamp(targetY, bounds.minY, bounds.maxY);
    const goalKey = this.key(goalX, goalY);
    const walkability = new Map<string, boolean>();
    const canWalk = (x: number, y: number): boolean => {
      const key = this.key(x, y);
      const cached = walkability.get(key);
      if (cached !== undefined) return cached;
      const result = isWalkable(x * TILE_SIZE + TILE_SIZE / 2, y * TILE_SIZE + TILE_SIZE / 2);
      walkability.set(key, result);
      return result;
    };

    const startNode: SearchNode = { x: startX, y: startY, key: startKey, cost: 0, score: this.heuristic(startX, startY, goalX, goalY) };
    const open = new MinHeap();
    open.push(startNode);
    const bestCosts = new Map<string, number>([[startKey, 0]]);
    const parents = new Map<string, string>();
    const closed = new Set<string>();
    const directions = [
      [-1, 0], [1, 0], [0, -1], [0, 1],
      [-1, -1], [1, -1], [-1, 1], [1, 1],
    ] as const;
    let closestKey = startKey;
    let closestScore = startNode.score;
    let visited = 0;

    while (open.size > 0 && visited < 520) {
      const current = open.pop();
      if (!current || closed.has(current.key)) continue;
      if (current.cost !== bestCosts.get(current.key)) continue;
      closed.add(current.key);
      visited++;

      const heuristic = this.heuristic(current.x, current.y, goalX, goalY);
      if (heuristic < closestScore) {
        closestKey = current.key;
        closestScore = heuristic;
      }
      if (current.key === goalKey) {
        closestKey = goalKey;
        break;
      }

      for (const [dx, dy] of directions) {
        const x = current.x + dx;
        const y = current.y + dy;
        if (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY) continue;
        if (!canWalk(x, y)) continue;
        if (dx !== 0 && dy !== 0 && (!canWalk(current.x + dx, current.y) || !canWalk(current.x, current.y + dy))) continue;

        const key = this.key(x, y);
        if (closed.has(key)) continue;
        const cost = current.cost + (dx !== 0 && dy !== 0 ? 1.4142 : 1);
        if (cost >= (bestCosts.get(key) ?? Number.POSITIVE_INFINITY)) continue;

        bestCosts.set(key, cost);
        parents.set(key, current.key);
        open.push({ x, y, key, cost, score: cost + this.heuristic(x, y, goalX, goalY) });
      }
    }

    if (closestKey === startKey) return;
    const reversed: NavigationPoint[] = [];
    let key = closestKey;
    while (key !== startKey) {
      const parent = parents.get(key);
      if (!parent) {
        reversed.length = 0;
        break;
      }
      const [x, y] = this.coordinates(key);
      reversed.push({ x: x * TILE_SIZE + TILE_SIZE / 2, y: y * TILE_SIZE + TILE_SIZE / 2 });
      key = parent;
    }
    this.waypoints.push(...reversed.reverse());
  }

  private heuristic(x: number, y: number, targetX: number, targetY: number): number {
    const dx = Math.abs(targetX - x);
    const dy = Math.abs(targetY - y);
    const diagonal = Math.min(dx, dy);
    return Math.max(dx, dy) + (1.4142 - 1) * diagonal;
  }

  private key(x: number, y: number): string {
    return `${x},${y}`;
  }

  private coordinates(key: string): [number, number] {
    const separator = key.indexOf(',');
    return [Number(key.slice(0, separator)), Number(key.slice(separator + 1))];
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
