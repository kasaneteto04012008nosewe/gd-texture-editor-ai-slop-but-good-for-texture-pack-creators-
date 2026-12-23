import { PlistFrame, Rect } from '../models/texture-pack';

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function hexToRgba(hex: string, opacity = 1): Rgba {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.slice(0, 6).padEnd(6, '0');
  const num = parseInt(full, 16) || 0;
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
    a: Math.max(0, Math.min(255, Math.round(opacity * 255))),
  };
}

export function rgbaToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function cloneCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = source.width;
  c.height = source.height;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.drawImage(source, 0, 0);
  }
  return c;
}

/**
 * Extracts a single frame from an atlas canvas into an upright working canvas.
 * Handles Cocos2d rotated frames (stored rotated 90° clockwise in the atlas).
 */
export function extractFrameCanvas(atlas: HTMLCanvasElement, frame: PlistFrame): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = frame.rect.w;
  out.height = frame.rect.h;
  const ctx = out.getContext('2d');
  if (!ctx) {
    return out;
  }

  ctx.imageSmoothingEnabled = false;
  if (frame.rotated) {
    // Frame is stored rotated +90° CW on atlas with footprint (h x w).
    // Rotate -90° CCW so the user edits it upright (w x h).
    ctx.save();
    ctx.translate(0, frame.rect.h);
    ctx.rotate(-Math.PI / 2);
    ctx.drawImage(
      atlas,
      frame.atlasRect.x,
      frame.atlasRect.y,
      frame.atlasRect.w,
      frame.atlasRect.h,
      0,
      0,
      frame.rect.h,
      frame.rect.w
    );
    ctx.restore();
  } else {
    ctx.drawImage(
      atlas,
      frame.atlasRect.x,
      frame.atlasRect.y,
      frame.atlasRect.w,
      frame.atlasRect.h,
      0,
      0,
      frame.rect.w,
      frame.rect.h
    );
  }
  return out;
}

/**
 * Writes an edited upright sprite canvas back into its exact rectangle on the atlas canvas,
 * leaving every pixel outside the frame rectangle completely untouched.
 */
export function commitFrameToAtlas(
  atlas: HTMLCanvasElement,
  spriteCanvas: HTMLCanvasElement,
  frame: PlistFrame
): void {
  const ctx = atlas.getContext('2d');
  if (!ctx) {
    return;
  }

  ctx.save();
  ctx.clearRect(frame.atlasRect.x, frame.atlasRect.y, frame.atlasRect.w, frame.atlasRect.h);
  ctx.beginPath();
  ctx.rect(frame.atlasRect.x, frame.atlasRect.y, frame.atlasRect.w, frame.atlasRect.h);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;

  if (frame.rotated) {
    // Rotate upright sprite +90° CW to fit back into (atlasRect.w x atlasRect.h)
    ctx.translate(frame.atlasRect.x + frame.atlasRect.w, frame.atlasRect.y);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(spriteCanvas, 0, 0, frame.rect.w, frame.rect.h);
  } else {
    ctx.drawImage(
      spriteCanvas,
      frame.atlasRect.x,
      frame.atlasRect.y,
      frame.atlasRect.w,
      frame.atlasRect.h
    );
  }

  ctx.restore();
}

function colorDist(r1: number, g1: number, b1: number, a1: number, r2: number, g2: number, b2: number, a2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const da = a1 - a2;
  return Math.sqrt(dr * dr + dg * dg + db * db + da * da);
}

/**
 * Flood fill (contiguous BFS) or global color replace.
 */
export function applyFloodFill(
  ctx: CanvasRenderingContext2D,
  startX: number,
  startY: number,
  fillColor: Rgba,
  tolerance: number,
  contiguous: boolean,
  transparentMode = false
): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) {
    return;
  }

  const img = ctx.getImageData(0, 0, w, h);
  const data = img.data;
  const seedIdx = (sy * w + sx) * 4;
  const sr = data[seedIdx];
  const sg = data[seedIdx + 1];
  const sb = data[seedIdx + 2];
  const sa = data[seedIdx + 3];

  if (transparentMode && sa === 0) {
    return;
  }

  // Max Euclidean distance in RGBA space is sqrt(4 * 255^2) = 510
  const maxDist = (tolerance / 100) * 440;

  if (!transparentMode && tolerance === 0) {
    if (sr === fillColor.r && sg === fillColor.g && sb === fillColor.b && sa === fillColor.a) {
      return;
    }
  }

  const setPixel = (i: number) => {
    if (transparentMode) {
      data[i + 3] = 0;
    } else {
      const alpha = fillColor.a / 255;
      if (alpha >= 0.999) {
        data[i] = fillColor.r;
        data[i + 1] = fillColor.g;
        data[i + 2] = fillColor.b;
        data[i + 3] = 255;
      } else {
        const dstA = data[i + 3] / 255;
        const outA = alpha + dstA * (1 - alpha);
        if (outA > 0) {
          data[i] = Math.round((fillColor.r * alpha + data[i] * dstA * (1 - alpha)) / outA);
          data[i + 1] = Math.round((fillColor.g * alpha + data[i + 1] * dstA * (1 - alpha)) / outA);
          data[i + 2] = Math.round((fillColor.b * alpha + data[i + 2] * dstA * (1 - alpha)) / outA);
          data[i + 3] = Math.round(outA * 255);
        }
      }
    }
  };

  if (!contiguous) {
    for (let p = 0; p < data.length; p += 4) {
      if (transparentMode && data[p + 3] === 0) {
        continue;
      }
      if (colorDist(data[p], data[p + 1], data[p + 2], data[p + 3], sr, sg, sb, sa) <= maxDist) {
        setPixel(p);
      }
    }
    ctx.putImageData(img, 0, 0);
    return;
  }

  const visited = new Uint8Array(w * h);
  const stackX = new Int32Array(w * h);
  const stackY = new Int32Array(w * h);
  let sp = 0;
  stackX[sp] = sx;
  stackY[sp] = sy;
  sp++;
  visited[sy * w + sx] = 1;

  while (sp > 0) {
    sp--;
    const cx = stackX[sp];
    const cy = stackY[sp];
    const pIdx = (cy * w + cx) * 4;
    if (colorDist(data[pIdx], data[pIdx + 1], data[pIdx + 2], data[pIdx + 3], sr, sg, sb, sa) > maxDist) {
      continue;
    }
    setPixel(pIdx);

    if (cx > 0 && !visited[cy * w + cx - 1]) {
      visited[cy * w + cx - 1] = 1;
      stackX[sp] = cx - 1;
      stackY[sp] = cy;
      sp++;
    }
    if (cx + 1 < w && !visited[cy * w + cx + 1]) {
      visited[cy * w + cx + 1] = 1;
      stackX[sp] = cx + 1;
      stackY[sp] = cy;
      sp++;
    }
    if (cy > 0 && !visited[(cy - 1) * w + cx]) {
      visited[(cy - 1) * w + cx] = 1;
      stackX[sp] = cx;
      stackY[sp] = cy - 1;
      sp++;
    }
    if (cy + 1 < h && !visited[(cy + 1) * w + cx]) {
      visited[(cy + 1) * w + cx] = 1;
      stackX[sp] = cx;
      stackY[sp] = cy + 1;
      sp++;
    }
  }

  ctx.putImageData(img, 0, 0);
}

/**
 * Automatically removes solid background starting from all four corners.
 */
export function autoRemoveCornerBackground(ctx: CanvasRenderingContext2D, tolerance: number): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  if (w === 0 || h === 0) {
    return;
  }
  const corners = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ];
  const fill: Rgba = { r: 0, g: 0, b: 0, a: 0 };
  for (const [cx, cy] of corners) {
    applyFloodFill(ctx, cx, cy, fill, tolerance, true, true);
  }
}

/**
 * Stamps a brush or eraser dab at (x, y) — pixel-crisp or soft radial.
 */
export function stampBrush(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: Rgba,
  hardness: 'pixel' | 'soft',
  erase: boolean
): void {
  ctx.save();
  if (erase) {
    ctx.globalCompositeOperation = 'destination-out';
  }

  const r = Math.max(0.5, size / 2);

  if (hardness === 'pixel') {
    const px = Math.floor(x - r + 0.5);
    const py = Math.floor(y - r + 0.5);
    const d = Math.max(1, Math.round(size));
    ctx.fillStyle = erase
      ? `rgba(0,0,0,${(color.a / 255).toFixed(3)})`
      : `rgba(${color.r},${color.g},${color.b},${(color.a / 255).toFixed(3)})`;
    if (d <= 2) {
      ctx.fillRect(px, py, d, d);
    } else {
      // Crisp circular pixel stamp
      const cx = px + d / 2;
      const cy = py + d / 2;
      const rr = (d / 2) * (d / 2);
      for (let iy = py; iy < py + d; iy++) {
        for (let ix = px; ix < px + d; ix++) {
          const dx = ix + 0.5 - cx;
          const dy = iy + 0.5 - cy;
          if (dx * dx + dy * dy <= rr) {
            ctx.fillRect(ix, iy, 1, 1);
          }
        }
      }
    }
  } else {
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    const alpha = color.a / 255;
    if (erase) {
      grad.addColorStop(0, `rgba(0,0,0,${alpha.toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(0,0,0,${(alpha * 0.7).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
    } else {
      grad.addColorStop(0, `rgba(${color.r},${color.g},${color.b},${alpha.toFixed(3)})`);
      grad.addColorStop(0.6, `rgba(${color.r},${color.g},${color.b},${(alpha * 0.72).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${color.r},${color.g},${color.b},0)`);
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function drawBrushLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  size: number,
  color: Rgba,
  hardness: 'pixel' | 'soft',
  erase: boolean
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const step = Math.max(0.5, hardness === 'pixel' ? 1 : size * 0.22);
  const steps = Math.max(1, Math.ceil(dist / step));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    stampBrush(ctx, x0 + dx * t, y0 + dy * t, size, color, hardness, erase);
  }
}

/**
 * Pixelates an entire region (or whole canvas) using average RGBA blocks.
 */
export function applyPixelateRect(ctx: CanvasRenderingContext2D, rect: Rect, blockSize: number): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const bs = Math.max(2, Math.round(blockSize));
  const rx = Math.max(0, Math.floor(rect.x));
  const ry = Math.max(0, Math.floor(rect.y));
  const rw = Math.min(w - rx, Math.ceil(rect.w));
  const rh = Math.min(h - ry, Math.ceil(rect.h));
  if (rw <= 0 || rh <= 0) {
    return;
  }

  const img = ctx.getImageData(rx, ry, rw, rh);
  const d = img.data;

  for (let by = 0; by < rh; by += bs) {
    for (let bx = 0; bx < rw; bx += bs) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let weightSum = 0;
      let count = 0;
      const maxY = Math.min(rh, by + bs);
      const maxX = Math.min(rw, bx + bs);
      for (let y = by; y < maxY; y++) {
        for (let x = bx; x < maxX; x++) {
          const i = (y * rw + x) * 4;
          const pa = d[i + 3];
          a += pa;
          if (pa > 0) {
            r += d[i] * pa;
            g += d[i + 1] * pa;
            b += d[i + 2] * pa;
            weightSum += pa;
          }
          count++;
        }
      }
      const avgA = count > 0 ? Math.round(a / count) : 0;
      const avgR = weightSum > 0 ? Math.round(r / weightSum) : 0;
      const avgG = weightSum > 0 ? Math.round(g / weightSum) : 0;
      const avgB = weightSum > 0 ? Math.round(b / weightSum) : 0;

      for (let y = by; y < maxY; y++) {
        for (let x = bx; x < maxX; x++) {
          const i = (y * rw + x) * 4;
          d[i] = avgR;
          d[i + 1] = avgG;
          d[i + 2] = avgB;
          d[i + 3] = avgA;
        }
      }
    }
  }

  ctx.putImageData(img, rx, ry);
}

/**
 * Pixelates under a circular brush position snapped to the block grid.
 */
export function applyPixelateBrush(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  brushSize: number,
  blockSize: number
): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const bs = Math.max(2, Math.round(blockSize));
  const r = Math.max(bs / 2, brushSize / 2);

  const startBx = Math.max(0, Math.floor((cx - r) / bs) * bs);
  const startBy = Math.max(0, Math.floor((cy - r) / bs) * bs);
  const endBx = Math.min(w, Math.ceil((cx + r) / bs) * bs);
  const endBy = Math.min(h, Math.ceil((cy + r) / bs) * bs);

  if (endBx <= startBx || endBy <= startBy) {
    return;
  }

  applyPixelateRect(
    ctx,
    { x: startBx, y: startBy, w: endBx - startBx, h: endBy - startBy },
    bs
  );
}

/**
 * Applies a premultiplied-alpha box blur over a rectangular region.
 * Using premultiplied RGB avoids dark fringes when blurring next to transparent pixels!
 */
export function applyBlurRect(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  radius: number,
  passes = 2
): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const rad = Math.max(1, Math.min(12, Math.round(radius)));
  const pad = rad * passes;
  const rx = Math.max(0, Math.floor(rect.x - pad));
  const ry = Math.max(0, Math.floor(rect.y - pad));
  const rw = Math.min(w - rx, Math.ceil(rect.w + pad * 2));
  const rh = Math.min(h - ry, Math.ceil(rect.h + pad * 2));
  if (rw <= 0 || rh <= 0) {
    return;
  }

  const srcImg = ctx.getImageData(rx, ry, rw, rh);
  const src = srcImg.data;
  const buf = new Float32Array(src.length);
  const tmp = new Float32Array(src.length);

  // Premultiply alpha
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3] / 255;
    buf[i] = src[i] * a;
    buf[i + 1] = src[i + 1] * a;
    buf[i + 2] = src[i + 2] * a;
    buf[i + 3] = src[i + 3];
  }

  const runPass = () => {
    // Horizontal
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        let cnt = 0;
        const x0 = Math.max(0, x - rad);
        const x1 = Math.min(rw - 1, x + rad);
        for (let kx = x0; kx <= x1; kx++) {
          const idx = (y * rw + kx) * 4;
          r += buf[idx];
          g += buf[idx + 1];
          b += buf[idx + 2];
          a += buf[idx + 3];
          cnt++;
        }
        const out = (y * rw + x) * 4;
        tmp[out] = r / cnt;
        tmp[out + 1] = g / cnt;
        tmp[out + 2] = b / cnt;
        tmp[out + 3] = a / cnt;
      }
    }
    // Vertical
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        let cnt = 0;
        const y0 = Math.max(0, y - rad);
        const y1 = Math.min(rh - 1, y + rad);
        for (let ky = y0; ky <= y1; ky++) {
          const idx = (ky * rw + x) * 4;
          r += tmp[idx];
          g += tmp[idx + 1];
          b += tmp[idx + 2];
          a += tmp[idx + 3];
          cnt++;
        }
        const out = (y * rw + x) * 4;
        buf[out] = r / cnt;
        buf[out + 1] = g / cnt;
        buf[out + 2] = b / cnt;
        buf[out + 3] = a / cnt;
      }
    }
  };

  for (let p = 0; p < passes; p++) {
    runPass();
  }

  // Write back only inside target rect
  const tx0 = Math.max(0, Math.floor(rect.x) - rx);
  const ty0 = Math.max(0, Math.floor(rect.y) - ry);
  const tx1 = Math.min(rw, Math.ceil(rect.x + rect.w) - rx);
  const ty1 = Math.min(rh, Math.ceil(rect.y + rect.h) - ry);

  for (let y = ty0; y < ty1; y++) {
    for (let x = tx0; x < tx1; x++) {
      const i = (y * rw + x) * 4;
      const a = buf[i + 3] / 255;
      if (a > 0.004) {
        src[i] = Math.min(255, Math.round(buf[i] / a));
        src[i + 1] = Math.min(255, Math.round(buf[i + 1] / a));
        src[i + 2] = Math.min(255, Math.round(buf[i + 2] / a));
        src[i + 3] = Math.min(255, Math.round(buf[i + 3]));
      } else {
        src[i] = 0;
        src[i + 1] = 0;
        src[i + 2] = 0;
        src[i + 3] = 0;
      }
    }
  }

  ctx.putImageData(srcImg, rx, ry);
}

/**
 * Applies a soft circular blur dab at (cx, cy).
 */
export function applyBlurBrush(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  brushSize: number,
  radius: number,
  strength: number
): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const r = Math.max(3, Math.round(brushSize / 2));
  const x0 = Math.max(0, Math.floor(cx - r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const rw = Math.min(w - x0, Math.ceil(cx + r) - x0);
  const rh = Math.min(h - y0, Math.ceil(cy + r) - y0);
  if (rw <= 0 || rh <= 0) {
    return;
  }

  const orig = ctx.getImageData(x0, y0, rw, rh);
  const tempCanvas = cloneCanvas(ctx.canvas);
  const tctx = tempCanvas.getContext('2d');
  if (!tctx) {
    return;
  }
  applyBlurRect(tctx, { x: x0, y: y0, w: rw, h: rh }, Math.max(1, radius), 1);
  const blurred = tctx.getImageData(x0, y0, rw, rh);

  const od = orig.data;
  const bd = blurred.data;
  const mixBase = Math.max(0.15, Math.min(1, strength / 100));

  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const dist = Math.hypot(x0 + x + 0.5 - cx, y0 + y + 0.5 - cy);
      if (dist > r) {
        continue;
      }
      const falloff = 1 - dist / r;
      const m = mixBase * Math.min(1, falloff * 1.4);
      const i = (y * rw + x) * 4;
      od[i] = Math.round(od[i] * (1 - m) + bd[i] * m);
      od[i + 1] = Math.round(od[i + 1] * (1 - m) + bd[i + 1] * m);
      od[i + 2] = Math.round(od[i + 2] * (1 - m) + bd[i + 2] * m);
      od[i + 3] = Math.round(od[i + 3] * (1 - m) + bd[i + 3] * m);
    }
  }

  ctx.putImageData(orig, x0, y0);
}

/**
 * Generates a small crisp thumbnail data URL from a canvas.
 */
export function makeThumbnailUrl(canvas: HTMLCanvasElement, maxSize = 64): string {
  const thumb = document.createElement('canvas');
  const ratio = Math.min(maxSize / Math.max(1, canvas.width), maxSize / Math.max(1, canvas.height), 1);
  thumb.width = Math.max(1, Math.round(canvas.width * ratio));
  thumb.height = Math.max(1, Math.round(canvas.height * ratio));
  const ctx = thumb.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = canvas.width > maxSize || canvas.height > maxSize;
    ctx.drawImage(canvas, 0, 0, thumb.width, thumb.height);
  }
  return thumb.toDataURL('image/png');
}

/**
 * Compares two canvases byte-by-byte to check if edits differ from original.
 */
export function canvasesEqual(a: HTMLCanvasElement, b: HTMLCanvasElement): boolean {
  if (a.width !== b.width || a.height !== b.height) {
    return false;
  }
  const ca = a.getContext('2d');
  const cb = b.getContext('2d');
  if (!ca || !cb) {
    return true;
  }
  const da = ca.getImageData(0, 0, a.width, a.height).data;
  const db = cb.getImageData(0, 0, b.width, b.height).data;
  for (let i = 0; i < da.length; i++) {
    if (da[i] !== db[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Resizes a canvas cleanly to target dimensions using progressive downsampling
 * and high-quality smoothing so UHD -> HD sprites stay sharp without aliasing.
 */
export function resizeCanvasHighQuality(
  source: HTMLCanvasElement,
  targetWidth: number,
  targetHeight: number
): HTMLCanvasElement {
  const tw = Math.max(1, Math.round(targetWidth));
  const th = Math.max(1, Math.round(targetHeight));

  if (source.width === tw && source.height === th) {
    return cloneCanvas(source);
  }

  let current = source;
  let cw = source.width;
  let ch = source.height;

  // Step down by half whenever shrinking by more than 2x to reduce aliasing
  while (cw * 0.5 > tw && ch * 0.5 > th) {
    const nw = Math.max(tw, Math.round(cw * 0.5));
    const nh = Math.max(th, Math.round(ch * 0.5));
    const step = document.createElement('canvas');
    step.width = nw;
    step.height = nh;
    const sctx = step.getContext('2d');
    if (sctx) {
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(current, 0, 0, cw, ch, 0, 0, nw, nh);
    }
    current = step;
    cw = nw;
    ch = nh;
  }

  const out = document.createElement('canvas');
  out.width = tw;
  out.height = th;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(current, 0, 0, cw, ch, 0, 0, tw, th);
  }
  return out;
}

