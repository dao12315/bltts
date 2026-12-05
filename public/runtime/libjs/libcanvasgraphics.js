function instrument(nob) {
  const newobj = {};

  for (const kn of Object.keys(nob)) {
    newobj[kn] = async function() {
      console.log('[callet]', kn, arguments);
      return nob[kn].apply(this, arguments);
    };
  }

  return newobj;
}



/*
whoops.. some of these are async
if another thread uses this dummy canvas, bad things might happen

not impossible, since threds might work on different images
lock could wait on a promise
should unlock resolve it in a microtask?
*/
function createReentryWarningWrapper(obj) {
  const functionStates = {};
  const wrappedFunctions = {}; // Store wrapped functions

  for (const prop in obj) {
    if (typeof obj[prop] === 'function') {
      const originalFunction = obj[prop];

      wrappedFunctions[prop] = async function (...args) {
        const functionKey = prop;

        if (functionStates[functionKey] === 'running') {
          console.warn(`Warning: Function "${prop}" reentered.`);
        }

        functionStates[functionKey] = 'running';

        try {
          const result = await originalFunction.apply(this, args);
          functionStates[functionKey] = 'completed';
          return result;
        } catch (error) {
          functionStates[functionKey] = 'completed';
          throw error;
        } finally {
            if(functionStates[functionKey] === 'completed')
            delete functionStates[functionKey];
        }
      };
    }
  }

  return new Proxy(obj, {
    get: function (target, prop, receiver) {
      return wrappedFunctions[prop] || target[prop]; // Return wrapped function or original property
    },
  });
}


function createSerializedWrapper(methodsObject) {
  let currentTask = null;

  const wrapper = {};

  for (const methodName of Object.keys(methodsObject)) {
    if (typeof methodsObject[methodName] !== "function") {
      continue;
    }

    const originalMethod = methodsObject[methodName];

    wrapper[methodName] = async (...args) => {
      while (currentTask) {
        await currentTask;
        // by the time await returns, another function might have already
        // set currentTask again
        // so we need to verify there's no currentTask while we're executing
        // exclusively synchronously

        // however, the order is actually not guaranteed
        // but we don't care about it here
      }

      const task = originalMethod.apply(methodsObject, args);
      currentTask = task.catch(x => true);

      try {
        return await task;
      } finally {
        currentTask = null;
      }
    };
  }

  return wrapper;
}


const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
ctx.canvas.width = 64; ctx.canvas.height = 64;
ctx.imageSmoothingEnabled = false;

function ensureScratch(w, h) {
  if (ctx.canvas.width < w) ctx.canvas.width = w;
  if (ctx.canvas.height < h) ctx.canvas.height = h;
  ctx.imageSmoothingEnabled = false;
}

async function transformBitmapOrCanvas(src, sx, sy, sw, sh, a90, mirror) {
  if (a90 == 0 && !mirror) {
    return await createImageBitmap(src, sx, sy, sw, sh);
  }

  const swap = a90 & 1;
  const outW = swap ? sh : sw;
  const outH = swap ? sw : sh;

  ensureScratch(outW, outH);
  ctx.clearRect(0, 0, outW, outH);

  ctx.save();
  if (a90 || mirror) {
    ctx.translate(outW / 2, outH / 2);
    if (mirror) {
      ctx.scale(swap ? 1 : -1, swap ? -1 : 1);
    }
    ctx.rotate(a90 * 90 * Math.PI / 180);
    if (swap) {
      ctx.translate(-outH / 2, -outW / 2);
    } else {
      ctx.translate(-outW / 2, -outH / 2);
    }
  }
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
  ctx.restore();

  return await createImageBitmap(ctx.canvas, 0, 0, outW, outH);
}

function castToUint8Clamped(int8) {
  return new Uint8ClampedArray(int8.buffer, int8.byteOffset, int8.byteLength);
}

function castToInt8(uint8) {
  return new Int8Array(uint8.buffer, uint8.byteOffset, uint8.byteLength);
}


const CanvasImage = {
  async Java_pl_zb3_freej2me_bridge_graphics_CanvasImage_bitmapFromColor(lib, width, height, r, g, b, a) {
    ensureScratch(width, height);
    ctx.clearRect(0, 0, width, height);
    setColor(ctx, r, g, b, a);
    ctx.fillRect(0, 0, width, height);

    return await createImageBitmap(ctx.canvas, 0, 0, width, height);
  },
  async Java_pl_zb3_freej2me_bridge_graphics_CanvasImage_bitmapFromBytes(lib, bytes, result) {
    const blob = new Blob([bytes]);

    try {
      const bitmap = await createImageBitmap(blob);
      result[0] = bitmap.width;
      result[1] = bitmap.height;
      return bitmap;
    } catch (e) {
      return null;
    }
  },
  async Java_pl_zb3_freej2me_bridge_graphics_CanvasImage_transformBitmap(lib, bmp, sx, sy, sw, sh, a90, mirror) {
    return await transformBitmapOrCanvas(bmp, sx, sy, sw, sh, a90, mirror);
  },
  async Java_pl_zb3_freej2me_bridge_graphics_CanvasImage_bitmapFromRGBAData(lib, rgba, width, height) {
    const imageData = new ImageData(castToUint8Clamped(rgba), width, height);
    return await createImageBitmap(imageData);
  },
  Java_pl_zb3_freej2me_bridge_graphics_CanvasImage_getRGBAFromBitmap(lib, bmp, sx, sy, width, height) {
    if (width <= 0 || height <= 0) return new Int8Array(0);
    ensureScratch(width, height);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(bmp, sx, sy, width, height, 0, 0, width, height);

    const imageData = ctx.getImageData(0, 0, width, height);

    return castToInt8(imageData.data);
  },
  async Java_pl_zb3_freej2me_bridge_graphics_CanvasImage_setRGBAToBitmap(lib, bmp, rgbaData, x, y, width, height) {
    // set is not draw, we clear the region
    // but putImageData doesn't blend
    ctx.canvas.width = bmp.width; ctx.canvas.height = bmp.height;
    ctx.drawImage(bmp, 0, 0);

    const imageData = new ImageData(castToUint8Clamped(rgbaData), width, height);
    ctx.putImageData(imageData, x, y);

    bmp.close();

    return await createImageBitmap(ctx.canvas);
  },
  Java_pl_zb3_freej2me_bridge_graphics_CanvasImage_closeBitmap(lib, bmp) {
    if (bmp && typeof bmp.close === 'function') bmp.close();
  }
};


function roundRectPath(ctx, x, y, width, height, arcWidth, arcHeight) {
  const radiusX = arcWidth / 2;
  const radiusY = arcHeight / 2;

  ctx.beginPath();

  // Top edge
  ctx.moveTo(x + radiusX, y);
  ctx.lineTo(x + width - radiusX, y);

  // Top-right corner
  ctx.ellipse(x + width - radiusX, y + radiusY, radiusX, radiusY, 0, -Math.PI / 2, 0);

  // Right edge
  ctx.lineTo(x + width, y + height - radiusY);

  // Bottom-right corner
  ctx.ellipse(x + width - radiusX, y + height - radiusY, radiusX, radiusY, 0, 0, Math.PI / 2);

  // Bottom edge
  ctx.lineTo(x + radiusX, y + height);

  // Bottom-left corner
  ctx.ellipse(x + radiusX, y + height - radiusY, radiusX, radiusY, 0, Math.PI / 2, Math.PI);

  // Left edge
  ctx.lineTo(x, y + radiusY);

  // Top-left corner
  ctx.ellipse(x + radiusX, y + radiusY, radiusX, radiusY, 0, Math.PI, -Math.PI / 2);

  ctx.closePath();
}

const colorStrCache = new Map();
const DASH_DOTTED = [2, 2];
const DASH_SOLID = [];

function setColor(targetCtx, r, g, b, a) {
  const key = ((a & 255) << 24) | ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);
  if (targetCtx._colorKey === key) return;
  targetCtx._colorKey = key;
  let css = colorStrCache.get(key);
  if (css === undefined) {
    css = a === 255 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;
    if (colorStrCache.size >= 4096) colorStrCache.clear();
    colorStrCache.set(key, css);
  }
  targetCtx.fillStyle = css;
  targetCtx.strokeStyle = css;
}

const CanvasGraphics = ({
  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_getRGBAFromCtx(lib, ctx, sx, sy, width, height) {
    if (width <= 0 || height <= 0) return new Int8Array(0);
    const imageData = ctx.getImageData(sx, sy, width, height);

    return castToInt8(imageData.data);
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_drawRGBAData(lib, targetCtx, rgba, width, height, x, y, blend) {
    if (width <= 0 || height <= 0) return;
    if (blend) {
      // this is not putImageData, we need to blend here
      ensureScratch(width, height);
      ctx.putImageData(new ImageData(castToUint8Clamped(rgba), width, height), 0, 0);
      targetCtx.drawImage(ctx.canvas, 0, 0, width, height, x, y, width, height);
    } else {
      targetCtx.putImageData(new ImageData(castToUint8Clamped(rgba), width, height), x, y);
    }
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_bitmapToCanvasCtx(lib, bmp) {
    const newCtx = document.createElement('canvas').getContext('2d', { desynchronized: true });
    newCtx.canvas.width = bmp.width; newCtx.canvas.height = bmp.height;
    newCtx.imageSmoothingEnabled = false;

    newCtx.drawImage(bmp, 0, 0);

    if (bmp && typeof bmp.close === 'function') bmp.close();

    return newCtx;
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_getCanvasFromCtx(lib, ctx) {
    return ctx.canvas;
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_createCanvasCtx(lib, width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d', { desynchronized: true });

    // we measure with this baseline
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = "left";
    ctx.imageSmoothingEnabled = false;
    ctx._stateInited = false;

    return ctx;
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_setFullState(lib, targetCtx, fontStr, dotted, r, g, b, a, clipX, clipY, clipWidth, clipHeight, translateX, translateY) {
    const cw = targetCtx.canvas.width;
    const ch = targetCtx.canvas.height;
    if (!targetCtx._stateInited || targetCtx._initW !== cw || targetCtx._initH !== ch) {
      targetCtx.setTransform(1, 0, 0, 1, 0, 0);
      targetCtx.imageSmoothingEnabled = false;
      if (fontStr) {
        targetCtx.font = fontStr;
        targetCtx._fontStr = fontStr;
      }
      targetCtx._savedFontStr = targetCtx._fontStr || '';
      targetCtx._dotted = false;
      targetCtx._colorKey = NaN;
      targetCtx._hasClip = false;
      targetCtx._clipX = 0;
      targetCtx._clipY = 0;
      targetCtx._clipW = cw;
      targetCtx._clipH = ch;
      targetCtx._tx = 0;
      targetCtx._ty = 0;
      targetCtx._initW = cw;
      targetCtx._initH = ch;
      targetCtx._stateInited = true;
      targetCtx.save();
    }

    const needClip = clipX !== 0 || clipY !== 0 || clipWidth !== cw || clipHeight !== ch;
    const sameClip =
      Boolean(targetCtx._hasClip) === needClip &&
      (!needClip ||
        (targetCtx._clipX === clipX &&
          targetCtx._clipY === clipY &&
          targetCtx._clipW === clipWidth &&
          targetCtx._clipH === clipHeight));

    if (!sameClip) {
      if (targetCtx._hasClip) {
        targetCtx.restore();
        targetCtx.save();
        targetCtx._hasClip = false;
        targetCtx._tx = 0;
        targetCtx._ty = 0;
        targetCtx._fontStr = targetCtx._savedFontStr;
        targetCtx._dotted = false;
        targetCtx._colorKey = NaN;
      } else if (targetCtx._tx !== 0 || targetCtx._ty !== 0) {
        targetCtx.setTransform(1, 0, 0, 1, 0, 0);
        targetCtx._tx = 0;
        targetCtx._ty = 0;
      }

      if (needClip) {
        targetCtx.beginPath();
        targetCtx.rect(clipX, clipY, Math.max(0, clipWidth), Math.max(0, clipHeight));
        targetCtx.clip();
        targetCtx._hasClip = true;
        targetCtx._clipX = clipX;
        targetCtx._clipY = clipY;
        targetCtx._clipW = clipWidth;
        targetCtx._clipH = clipHeight;
      } else {
        targetCtx._clipX = 0;
        targetCtx._clipY = 0;
        targetCtx._clipW = cw;
        targetCtx._clipH = ch;
      }
    }

    if (targetCtx._tx !== translateX || targetCtx._ty !== translateY) {
      if (targetCtx._tx !== 0 || targetCtx._ty !== 0) {
        targetCtx.translate(-targetCtx._tx, -targetCtx._ty);
      }
      if (translateX !== 0 || translateY !== 0) {
        targetCtx.translate(translateX, translateY);
      }
      targetCtx._tx = translateX;
      targetCtx._ty = translateY;
    }

    if (targetCtx._fontStr !== fontStr) {
      targetCtx._fontStr = fontStr;
      targetCtx.font = fontStr;
    }
    const wantDotted = Boolean(dotted);
    if (Boolean(targetCtx._dotted) !== wantDotted) {
      targetCtx._dotted = wantDotted;
      targetCtx.setLineDash(wantDotted ? DASH_DOTTED : DASH_SOLID);
    }

    setColor(targetCtx, r, g, b, a);
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_setColor(lib, ctx, r, g, b, a) {
    setColor(ctx, r, g, b, a);
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_setFont(lib, ctx, fontStr) {
    if (ctx._fontStr !== fontStr) {
      ctx._fontStr = fontStr;
      ctx.font = fontStr;
    }
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_setDotted(lib, ctx, dotted) {
    const wantDotted = Boolean(dotted);
    if (Boolean(ctx._dotted) !== wantDotted) {
      ctx._dotted = wantDotted;
      ctx.setLineDash(wantDotted ? DASH_DOTTED : DASH_SOLID);
    }
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_applyTranslate(lib, ctx, x, y) {
    if (x !== 0 || y !== 0) {
      ctx.translate(x, y);
      ctx._tx = (ctx._tx || 0) + x;
      ctx._ty = (ctx._ty || 0) + y;
    }
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_putRGBAData(lib, ctx, rgbaData, x, y, width, height) {
    if (width <= 0 || height <= 0) return;
    const imageData = new ImageData(castToUint8Clamped(rgbaData), width, height);
    ctx.putImageData(imageData, x, y);
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_drawArc(lib, ctx, x, y, width, height, start, arc) {
    if (width <= 0 || height <= 0) return;
    ctx.beginPath();
    ctx.ellipse(x+width/2+0.5, y+height/2+0.5, width/2, height/2, 0, -start*Math.PI/180, -start*Math.PI/180-arc*Math.PI/180, arc > 0);
    ctx.stroke();
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_fillArc(lib, ctx, x, y, width, height, start, arc) {
    if (width <= 0 || height <= 0) return;
    ctx.beginPath();
    ctx.moveTo(x+width/2, y+height/2);
    ctx.ellipse(x+width/2, y+height/2, width/2, height/2, 0, -start*Math.PI/180, -start*Math.PI/180-arc*Math.PI/180, arc > 0);
    ctx.moveTo(x+width/2, y+height/2);
    ctx.fill();
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_drawRect(lib, ctx, x, y, width, height) {
    // 0, 0 doesn't work like in java..
    width = width || 1;
    height = height || 1;

    ctx.strokeRect(x+0.5, y+0.5, width, height);
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_clearRect(lib, ctx, x, y, width, height) {
    ctx.clearRect(x, y, width, height);
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_fillRect(lib, ctx, x, y, width, height) {
    ctx.fillRect(x, y, width, height);
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_drawRoundRect(lib, ctx, x, y, width, height, arcWidth, arcHeight) {
    if (width <= 0 || height <= 0) return;
    roundRectPath(ctx, x+0.5, y+0.5, width, height, arcWidth, arcHeight);
    ctx.stroke();
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_fillRoundRect(lib, ctx, x, y, width, height, arcWidth, arcHeight) {
    if (width <= 0 || height <= 0) return;
    roundRectPath(ctx, x, y, width, height, arcWidth, arcHeight);
    ctx.fill();
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_drawLine(lib, ctx, x1, y1, x2, y2) {
    // we at least try to be sharp..
    if (y1 === y2) {
      y1 = y1 + 0.5;
      y2 = y2 + 0.5;
    }
    else if (x1 === x2) {
      x1 = x1 + 0.5;
      x2 = x2 + 0.5;
    }

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_drawPolygon(lib, ctx, x, y, n) {
    if (n <= 0) return;
    ctx.beginPath();
    ctx.moveTo(x[0]+0.5, y[0]+0.5);
    for (let t=1;t<n;t++) {
      ctx.lineTo(x[t]+0.5, y[t]+0.5);
    }
    ctx.closePath();
    ctx.stroke();
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_fillPolygon(lib, ctx, x, y, n, useSharpFillHack) {
    if (n <= 0) return;
    ctx.beginPath();
    ctx.moveTo(x[0], y[0]);
    for (let t=1;t<n;t++) {
      ctx.lineTo(x[t], y[t]);
    }
    ctx.closePath();
    ctx.fill();

    if (useSharpFillHack) {
      ctx.fill();
      ctx.fill();
      ctx.fill();
    }
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_drawText(lib, ctx, text, x, y) {
    ctx.fillText(text, x, y);
  },

  Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_drawImage2(lib, ctx, source, sx, sy, dx, dy, width, height, flipY, withAlpha) {
    if (!source || width <= 0 || height <= 0) return;
    if (!withAlpha) {
      if (ctx._colorKey !== -16777216) {
        const prevFill = ctx.fillStyle;
        ctx.fillStyle = '#000';
        ctx.fillRect(dx, dy, width, height);
        ctx.fillStyle = prevFill;
      } else {
        ctx.fillRect(dx, dy, width, height);
      }
    }
    if (!flipY) {
      ctx.drawImage(source, sx, sy, width, height, dx, dy, width, height);
    } else {
      ctx.save();
      ctx.translate(dx, dy + height);
      ctx.scale(1, -1);
      ctx.drawImage(source, sx, sy, width, height, 0, 0, width, height);
      ctx.restore();
    }
  },

  async Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_encode(lib, ctx, type) {
    const canvas = ctx.canvas;

    const buffer = await new Promise(resolve => {
      canvas.toBlob(
        async (blob) => {
          resolve(blob ? (await blob.arrayBuffer()) : null);
        },
        type,
        0.9
      );
    });

    if (buffer) {
      return new Int8Array(buffer);
    }
  }

});

export default {
  ...CanvasImage,
  ...CanvasGraphics,
  Java_pl_zb3_freej2me_bridge_graphics_Utils_getCanvasFromCtx(lib, ctx) {
    return ctx.canvas;
  },
}
