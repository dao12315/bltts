import { packCustomMap, unpackCustomMap, type CustomMapConfig } from './customMapConfig.ts';

const MAX_MAPS = 12;
const HEADER_SIZE = 2;
const CONFIG_SIZE = 8;
const TRAILER_MAGIC = 1129136464;
const TRAILER_SIZE = 16;

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function readConfig(view: DataView, offset: number): CustomMapConfig {
  return unpackCustomMap(view.getInt32(offset), view.getInt32(offset + 4));
}

function writeConfig(view: DataView, offset: number, config: CustomMapConfig): void {
  view.setInt32(offset, packCustomMap(config));
  view.setInt32(offset + 4, config.seed);
}

/** Decodes record 1 of BLTSCustomMaps after the storage layer has extracted the record bytes. */
export function decodeMapList(bytes: Uint8Array): CustomMapConfig[] {
  if (bytes.length < HEADER_SIZE) return [];
  const view = viewOf(bytes);
  const completeRecords = Math.floor((bytes.length - HEADER_SIZE) / CONFIG_SIZE);
  const length = Math.max(0, Math.min(MAX_MAPS, view.getInt16(0), completeRecords));
  return Array.from({ length }, (_, index) => readConfig(view, HEADER_SIZE + index * CONFIG_SIZE));
}

export function encodeMapList(list: readonly CustomMapConfig[]): Uint8Array {
  const length = Math.min(list.length, MAX_MAPS);
  const bytes = new Uint8Array(HEADER_SIZE + length * CONFIG_SIZE);
  const view = viewOf(bytes);
  view.setInt16(0, length);
  for (let i = 0; i < length; i++) writeConfig(view, HEADER_SIZE + i * CONFIG_SIZE, list[i]);
  return bytes;
}

export function rememberMap(list: readonly CustomMapConfig[], config: CustomMapConfig): CustomMapConfig[] {
  const bits = packCustomMap(config);
  return [{ ...config }, ...list.filter(item => item.seed !== config.seed || packCustomMap(item) !== bits)]
    .slice(0, MAX_MAPS);
}

/** Custom-map metadata at the end of a Java match payload. The match itself stays opaque. */
export function appendMapTrailer(
  payload: Uint8Array, slot: number, config: CustomMapConfig | null,
): Uint8Array {
  if (slot <= 0 || !config) return payload;
  const bytes = new Uint8Array(payload.length + TRAILER_SIZE);
  bytes.set(payload);
  const trailer = viewOf(bytes.subarray(payload.length));
  trailer.setInt32(0, TRAILER_MAGIC);
  writeConfig(trailer, 4, config);
  trailer.setInt32(12, TRAILER_MAGIC);
  return bytes;
}

export function splitMapTrailer(
  bytes: Uint8Array, slot: number,
): { payload: Uint8Array; config: CustomMapConfig | null } {
  if (slot > 0 && bytes.length >= TRAILER_SIZE) {
    const start = bytes.length - TRAILER_SIZE;
    const view = viewOf(bytes.subarray(start));
    if (view.getInt32(0) === TRAILER_MAGIC && view.getInt32(12) === TRAILER_MAGIC) {
      return { payload: bytes.subarray(0, start), config: readConfig(view, 4) };
    }
  }
  return { payload: bytes, config: null };
}
