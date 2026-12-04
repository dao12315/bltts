// on load we need a context for font stuff..

const ctx = document.createElement('canvas').getContext('2d');
ctx.canvas.width = 10; ctx.canvas.height = 10;

ctx.textBaseline = 'alphabetic'; // useful for measuring ascent

let activeFont = '';
const metricsCache = new Map();
const widthCache = new Map();
const MAX_WIDTH_CACHE = 4096;

function syncFont(fontStr) {
  if (activeFont !== fontStr) {
    activeFont = fontStr;
    ctx.font = fontStr;
  }
}

export default {
  async Java_pl_zb3_freej2me_bridge_graphics_CanvasFont_getTextWidth(lib, fontStr, text) {
    const key = fontStr + '\0' + text;
    let w = widthCache.get(key);
    if (w !== undefined) return w;
    syncFont(fontStr);
    w = Math.round(ctx.measureText(text).width) | 0;
    if (widthCache.size >= MAX_WIDTH_CACHE) {
      widthCache.clear();
    }
    widthCache.set(key, w);
    return w;
  },
  async Java_pl_zb3_freej2me_bridge_graphics_CanvasFont_getFontMetrics(lib, fontStr, result) {
    let cached = metricsCache.get(fontStr);
    if (!cached) {
      syncFont(fontStr);
      const tm = ctx.measureText('0');
      const h = Math.round(Math.abs(tm.fontBoundingBoxAscent) + Math.abs(tm.fontBoundingBoxDescent)) | 0;
      const a = Math.round(Math.abs(tm.fontBoundingBoxAscent)) | 0;
      cached = [h, a];
      metricsCache.set(fontStr, cached);
    }
    result[0] = cached[0];
    result[1] = cached[1];
  },
};