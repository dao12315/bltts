import type { GenParams } from './genParams.ts';

/** Match Java byte storage while exposing tile IDs as unsigned at the boundary. */
export class GeneratedMap {
  readonly w: number;
  readonly h: number;
  readonly params: GenParams;
  readonly terrain: Int8Array[];
  readonly overlay: Int8Array[];
  readonly habitat: Int8Array[];
  readonly baseX: number[];
  readonly baseY: number[];
  readonly deposits: number[][] = [];
  readonly animals: number[][] = [];
  grazingMeadows = 0;

  constructor(params: GenParams, factions: number) {
    this.params = params;
    this.w = params.width;
    this.h = params.height;
    this.terrain = Array.from({ length: this.h }, () => new Int8Array(this.w));
    this.overlay = Array.from({ length: this.h }, () => new Int8Array(this.w));
    this.habitat = Array.from({ length: this.h }, () => new Int8Array(this.w));
    this.baseX = Array<number>(factions).fill(0);
    this.baseY = Array<number>(factions).fill(0);
  }

  tileAt(x: number, y: number): number {
    return this.terrain[y][x] & 0xff;
  }
}
