import { PlistData, PlistFrame, Rect } from '../models/texture-pack';

type PlistValue =
  | string
  | number
  | boolean
  | PlistValue[]
  | { [key: string]: PlistValue };

function parseElement(el: Element): PlistValue {
  const tag = el.tagName.toLowerCase();
  if (tag === 'dict') {
    const obj: Record<string, PlistValue> = {};
    const children = Array.from(el.children);
    for (let i = 0; i < children.length; i++) {
      if (children[i].tagName.toLowerCase() === 'key') {
        const key = children[i].textContent?.trim() ?? '';
        const valEl = children[i + 1];
        if (valEl) {
          obj[key] = parseElement(valEl);
          i++;
        }
      }
    }
    return obj;
  }
  if (tag === 'array') {
    return Array.from(el.children).map(parseElement);
  }
  if (tag === 'string') {
    return el.textContent ?? '';
  }
  if (tag === 'integer') {
    return parseInt(el.textContent ?? '0', 10) || 0;
  }
  if (tag === 'real') {
    return parseFloat(el.textContent ?? '0') || 0;
  }
  if (tag === 'true') {
    return true;
  }
  if (tag === 'false') {
    return false;
  }
  return el.textContent ?? '';
}

function parseRectString(str: unknown): Rect {
  if (typeof str !== 'string') {
    return { x: 0, y: 0, w: 0, h: 0 };
  }
  const nums = str.match(/-?\d+(\.\d+)?/g);
  if (!nums || nums.length < 4) {
    return { x: 0, y: 0, w: 0, h: 0 };
  }
  return {
    x: Math.round(parseFloat(nums[0])),
    y: Math.round(parseFloat(nums[1])),
    w: Math.round(parseFloat(nums[2])),
    h: Math.round(parseFloat(nums[3])),
  };
}

function parsePointString(str: unknown): { x: number; y: number } {
  if (typeof str !== 'string') {
    return { x: 0, y: 0 };
  }
  const nums = str.match(/-?\d+(\.\d+)?/g);
  if (!nums || nums.length < 2) {
    return { x: 0, y: 0 };
  }
  return {
    x: Math.round(parseFloat(nums[0])),
    y: Math.round(parseFloat(nums[1])),
  };
}

/**
 * Parses Cocos2d XML .plist files (formats 2 and 3) used by Geometry Dash gamesheets.
 */
export function parsePlist(xmlText: string): PlistData | null {
  if (typeof DOMParser === 'undefined') {
    return null;
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    return null;
  }
  const rootDictEl = doc.querySelector('plist > dict');
  if (!rootDictEl) {
    return null;
  }

  const root = parseElement(rootDictEl);
  if (typeof root !== 'object' || root === null || Array.isArray(root)) {
    return null;
  }

  const framesObj = root['frames'];
  const metadataObj = root['metadata'];
  if (typeof framesObj !== 'object' || framesObj === null || Array.isArray(framesObj)) {
    return null;
  }

  const meta =
    typeof metadataObj === 'object' && metadataObj !== null && !Array.isArray(metadataObj)
      ? metadataObj
      : {};

  const format = typeof meta['format'] === 'number' ? meta['format'] : 2;
  const textureFileName =
    typeof meta['textureFileName'] === 'string'
      ? meta['textureFileName']
      : typeof meta['realTextureFileName'] === 'string'
        ? meta['realTextureFileName']
        : '';
  const size = parsePointString(meta['size']);

  const frames: PlistFrame[] = [];
  for (const [name, raw] of Object.entries(framesObj)) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      continue;
    }

    let rect: Rect;
    let rotated = false;
    let offset = { x: 0, y: 0 };
    let sourceSize = { x: 0, y: 0 };

    if (format === 3 || typeof raw['textureRect'] === 'string') {
      rect = parseRectString(raw['textureRect']);
      rotated = Boolean(raw['textureRotated']);
      offset = parsePointString(raw['spriteOffset']);
      sourceSize = parsePointString(raw['spriteSourceSize']);
      const spriteSize = parsePointString(raw['spriteSize']);
      if (rect.w === 0 && spriteSize.x > 0) {
        rect.w = spriteSize.x;
        rect.h = spriteSize.y;
      }
    } else if (typeof raw['frame'] === 'string') {
      rect = parseRectString(raw['frame']);
      rotated = Boolean(raw['rotated']);
      offset = parsePointString(raw['offset']);
      sourceSize = parsePointString(raw['sourceSize']);
    } else {
      // Fallback for older format 0/1 plists
      rect = {
        x: typeof raw['x'] === 'number' ? raw['x'] : 0,
        y: typeof raw['y'] === 'number' ? raw['y'] : 0,
        w: typeof raw['width'] === 'number' ? raw['width'] : 0,
        h: typeof raw['height'] === 'number' ? raw['height'] : 0,
      };
      offset = {
        x: typeof raw['offsetX'] === 'number' ? raw['offsetX'] : 0,
        y: typeof raw['offsetY'] === 'number' ? raw['offsetY'] : 0,
      };
      sourceSize = {
        x: typeof raw['originalWidth'] === 'number' ? raw['originalWidth'] : rect.w,
        y: typeof raw['originalHeight'] === 'number' ? raw['originalHeight'] : rect.h,
      };
    }

    if (rect.w <= 0 || rect.h <= 0) {
      continue;
    }

    const atlasRect: Rect = rotated
      ? { x: rect.x, y: rect.y, w: rect.h, h: rect.w }
      : { x: rect.x, y: rect.y, w: rect.w, h: rect.h };

    frames.push({
      name,
      rect,
      atlasRect,
      rotated,
      offsetX: offset.x,
      offsetY: offset.y,
      sourceWidth: sourceSize.x > 0 ? sourceSize.x : rect.w,
      sourceHeight: sourceSize.y > 0 ? sourceSize.y : rect.h,
    });
  }

  frames.sort((a, b) => a.name.localeCompare(b.name));

  return {
    format,
    textureFileName,
    sizeWidth: size.x,
    sizeHeight: size.y,
    frames,
  };
}
