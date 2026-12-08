/** Queue for breadth-first traversal. Advancing the head avoids shifting all pending cells. */
export class CellQueue {
  private readonly cells: number[][] = [];
  private head = 0;

  add(cell: number[]): void {
    this.cells.push(cell);
  }

  poll(): number[] {
    return this.cells[this.head++];
  }

  isEmpty(): boolean {
    return this.head === this.cells.length;
  }
}

/** Small numeric min-heap for the packed cost and tile keys used by Dijkstra. */
export class MinHeap {
  private readonly keys: number[] = [];

  add(key: number): void {
    const keys = this.keys;
    let index = keys.length;
    keys.push(key);
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (keys[parent] <= key) break;
      keys[index] = keys[parent];
      index = parent;
    }
    keys[index] = key;
  }

  poll(): number {
    const keys = this.keys;
    const first = keys[0];
    const last = keys.pop()!;
    if (!keys.length) return first;
    let index = 0;
    while (2 * index + 1 < keys.length) {
      const left = 2 * index + 1;
      const right = left + 1;
      const child = right < keys.length && keys[right] < keys[left] ? right : left;
      if (keys[child] >= last) break;
      keys[index] = keys[child];
      index = child;
    }
    keys[index] = last;
    return first;
  }

  isEmpty(): boolean {
    return this.keys.length === 0;
  }
}
