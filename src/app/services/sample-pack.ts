import JSZip from 'jszip';
import { resizeCanvasHighQuality } from './image-ops';

interface SpriteDef {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotated?: boolean;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function buildPlistXml(textureFileName: string, width: number, height: number, sprites: SpriteDef[]): string {
  const framesXml = sprites
    .map(
      (s) => `        <key>${s.name}</key>
        <dict>
            <key>aliases</key>
            <array/>
            <key>spriteOffset</key>
            <string>{0,0}</string>
            <key>spriteSize</key>
            <string>{${s.w},${s.h}}</string>
            <key>spriteSourceSize</key>
            <string>{${s.w},${s.h}}</string>
            <key>textureRect</key>
            <string>{{${s.x},${s.y}},{${s.w},${s.h}}}</string>
            <key>textureRotated</key>
            <${s.rotated ? 'true' : 'false'}/>
        </dict>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple Computer//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
    <dict>
        <key>frames</key>
        <dict>
${framesXml}
        </dict>
        <key>metadata</key>
        <dict>
            <key>format</key>
            <integer>3</integer>
            <key>realTextureFileName</key>
            <string>${textureFileName}</string>
            <key>size</key>
            <string>{${width},${height}}</string>
            <key>textureFileName</key>
            <string>${textureFileName}</string>
        </dict>
    </dict>
</plist>`;
}

function renderSheetCanvas(width: number, height: number, sprites: SpriteDef[]): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  for (const s of sprites) {
    const tmp = document.createElement('canvas');
    tmp.width = s.w;
    tmp.height = s.h;
    const tctx = tmp.getContext('2d')!;
    s.draw(tctx, s.w, s.h);

    ctx.save();
    if (s.rotated) {
      // Cocos2d stores rotated frames +90° clockwise with footprint (h x w)
      ctx.translate(s.x + s.h, s.y);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(tmp, 0, 0);
    } else {
      ctx.drawImage(tmp, s.x, s.y);
    }
    ctx.restore();
  }

  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('No se pudo generar el PNG de ejemplo.'));
      }
    }, 'image/png');
  });
}

function drawButtonBase(ctx: CanvasRenderingContext2D, w: number, h: number, top: string, bottom: string, border: string) {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, top);
  grad.addColorStop(1, bottom);
  roundedRectPath(ctx, 4, 4, w - 8, h - 8, 22);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = border;
  ctx.stroke();

  // Inner highlight
  roundedRectPath(ctx, 11, 11, w - 22, h / 2 - 12, 14);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fill();
}

function drawDifficultyFace(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  colorA: string,
  colorB: string,
  mouth: 'smile' | 'grin' | 'flat' | 'angry'
) {
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) * 0.42;
  const grad = ctx.createLinearGradient(0, cy - r, 0, cy + r);
  grad.addColorStop(0, colorA);
  grad.addColorStop(1, colorB);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();

  // Eyes
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(cx - r * 0.34, cy - r * 0.16, r * 0.15, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.34, cy - r * 0.16, r * 0.15, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(cx - r * 0.39, cy - r * 0.21, r * 0.05, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.29, cy - r * 0.21, r * 0.05, 0, Math.PI * 2);
  ctx.fill();

  // Mouth
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (mouth === 'smile') {
    ctx.arc(cx, cy + r * 0.08, r * 0.38, 0.2 * Math.PI, 0.8 * Math.PI);
  } else if (mouth === 'grin') {
    ctx.arc(cx, cy + r * 0.05, r * 0.42, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.closePath();
    ctx.fillStyle = '#0f172a';
    ctx.fill();
  } else if (mouth === 'flat') {
    ctx.moveTo(cx - r * 0.32, cy + r * 0.34);
    ctx.lineTo(cx + r * 0.32, cy + r * 0.34);
  } else {
    ctx.arc(cx, cy + r * 0.56, r * 0.35, 1.2 * Math.PI, 1.8 * Math.PI);
  }
  ctx.stroke();

  if (mouth === 'angry') {
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.55, cy - r * 0.45);
    ctx.lineTo(cx - r * 0.15, cy - r * 0.28);
    ctx.moveTo(cx + r * 0.55, cy - r * 0.45);
    ctx.lineTo(cx + r * 0.15, cy - r * 0.28);
    ctx.stroke();
  }
}

export async function createSamplePackZip(): Promise<File> {
  const zip = new JSZip();

  const sheet1Sprites: SpriteDef[] = [
    {
      name: 'GJ_playBtn_001.png',
      x: 12,
      y: 12,
      w: 140,
      h: 140,
      draw: (ctx, w, h) => {
        drawButtonBase(ctx, w, h, '#4ade80', '#16a34a', '#052e16');
        ctx.beginPath();
        ctx.moveTo(w * 0.37, h * 0.27);
        ctx.lineTo(w * 0.75, h * 0.5);
        ctx.lineTo(w * 0.37, h * 0.73);
        ctx.closePath();
        ctx.fillStyle = '#fef08a';
        ctx.fill();
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#052e16';
        ctx.stroke();
      },
    },
    {
      name: 'GJ_garageBtn_001.png',
      x: 168,
      y: 12,
      w: 112,
      h: 112,
      draw: (ctx, w, h) => {
        drawButtonBase(ctx, w, h, '#60a5fa', '#2563eb', '#172554');
        // Mini cube icon
        ctx.fillStyle = '#fde047';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 5;
        ctx.fillRect(30, 30, 52, 52);
        ctx.strokeRect(30, 30, 52, 52);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(42, 42, 10, 10);
        ctx.fillRect(60, 42, 10, 10);
        ctx.fillRect(42, 62, 28, 8);
      },
    },
    {
      name: 'GJ_creatorBtn_001.png',
      x: 296,
      y: 12,
      w: 112,
      h: 112,
      draw: (ctx, w, h) => {
        drawButtonBase(ctx, w, h, '#facc15', '#ea580c', '#431407');
        // Hammer/wrench silhouette
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 4;
        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.rotate(-Math.PI / 4);
        ctx.fillRect(-7, -28, 14, 56);
        ctx.strokeRect(-7, -28, 14, 56);
        ctx.fillRect(-20, -32, 40, 16);
        ctx.strokeRect(-20, -32, 40, 16);
        ctx.restore();
      },
    },
    {
      name: 'GJ_arrow_01_001.png',
      x: 424,
      y: 12,
      w: 96,
      h: 64,
      rotated: true, // Tests rotated Cocos2d round-trip!
      draw: (ctx, w, h) => {
        ctx.beginPath();
        ctx.moveTo(10, h / 2);
        ctx.lineTo(w * 0.45, 8);
        ctx.lineTo(w * 0.45, h * 0.3);
        ctx.lineTo(w - 10, h * 0.3);
        ctx.lineTo(w - 10, h * 0.7);
        ctx.lineTo(w * 0.45, h * 0.7);
        ctx.lineTo(w * 0.45, h - 8);
        ctx.closePath();
        const g = ctx.createLinearGradient(0, 0, w, 0);
        g.addColorStop(0, '#38bdf8');
        g.addColorStop(1, '#22c55e');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#0f172a';
        ctx.stroke();
      },
    },
    {
      name: 'difficulty_01_btn_001.png',
      x: 12,
      y: 170,
      w: 96,
      h: 96,
      draw: (ctx, w, h) => drawDifficultyFace(ctx, w, h, '#38bdf8', '#0284c7', 'smile'),
    },
    {
      name: 'difficulty_02_btn_001.png',
      x: 124,
      y: 170,
      w: 96,
      h: 96,
      draw: (ctx, w, h) => drawDifficultyFace(ctx, w, h, '#4ade80', '#16a34a', 'grin'),
    },
    {
      name: 'difficulty_03_btn_001.png',
      x: 236,
      y: 170,
      w: 96,
      h: 96,
      draw: (ctx, w, h) => drawDifficultyFace(ctx, w, h, '#fde047', '#ca8a04', 'flat'),
    },
    {
      name: 'difficulty_04_btn_001.png',
      x: 348,
      y: 170,
      w: 96,
      h: 96,
      draw: (ctx, w, h) => drawDifficultyFace(ctx, w, h, '#fb7185', '#e11d48', 'angry'),
    },
    {
      name: 'GJ_starsIcon_001.png',
      x: 12,
      y: 288,
      w: 84,
      h: 84,
      draw: (ctx, w, h) => {
        const cx = w / 2;
        const cy = h / 2;
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const ang = -Math.PI / 2 + (i * Math.PI) / 5;
          const rad = i % 2 === 0 ? 34 : 15;
          const px = cx + Math.cos(ang) * rad;
          const py = cy + Math.sin(ang) * rad;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = '#fde047';
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#0f172a';
        ctx.stroke();
      },
    },
    {
      name: 'GJ_coinsIcon_001.png',
      x: 112,
      y: 288,
      w: 84,
      h: 84,
      draw: (ctx, w, h) => {
        const cx = w / 2;
        const cy = h / 2;
        ctx.beginPath();
        ctx.arc(cx, cy, 34, 0, Math.PI * 2);
        const g = ctx.createLinearGradient(0, 8, 0, 76);
        g.addColorStop(0, '#fef08a');
        g.addColorStop(1, '#f59e0b');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#451a03';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, 22, 0, Math.PI * 2);
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#fef3c7';
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const ang = -Math.PI / 2 + (i * Math.PI) / 5;
          const rad = i % 2 === 0 ? 15 : 7;
          const px = cx + Math.cos(ang) * rad;
          const py = cy + Math.sin(ang) * rad;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = '#fef9c3';
        ctx.fill();
      },
    },
    {
      name: 'GJ_optionsBtn_001.png',
      x: 212,
      y: 288,
      w: 96,
      h: 96,
      draw: (ctx, w, h) => {
        drawButtonBase(ctx, w, h, '#94a3b8', '#475569', '#0f172a');
        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
          const ang = (i * Math.PI) / 8;
          const r = i % 2 === 0 ? 27 : 20;
          const px = Math.cos(ang) * r;
          const py = Math.sin(ang) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 9, 0, Math.PI * 2);
        ctx.fillStyle = '#475569';
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      },
    },
    {
      name: 'GJ_closeBtn_001.png',
      x: 324,
      y: 288,
      w: 84,
      h: 84,
      draw: (ctx, w, h) => {
        drawButtonBase(ctx, w, h, '#f87171', '#dc2626', '#450a0a');
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 10;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(26, 26);
        ctx.lineTo(w - 26, h - 26);
        ctx.moveTo(w - 26, 26);
        ctx.lineTo(26, h - 26);
        ctx.stroke();
      },
    },
  ];

  const sheet2Sprites: SpriteDef[] = [
    {
      name: 'player_01_001.png',
      x: 16,
      y: 16,
      w: 112,
      h: 112,
      draw: (ctx, w, h) => {
        // White background on purpose so user can try "Quitar fondo" easily too!
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(6, 6, w - 12, h - 12);
        ctx.fillStyle = '#4ade80';
        ctx.fillRect(14, 14, w - 28, h - 28);
        ctx.fillStyle = '#22d3ee';
        ctx.fillRect(28, 32, 22, 22);
        ctx.fillRect(w - 50, 32, 22, 22);
        ctx.fillRect(28, 68, w - 56, 18);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 5;
        ctx.strokeRect(28, 32, 22, 22);
        ctx.strokeRect(w - 50, 32, 22, 22);
        ctx.strokeRect(28, 68, w - 56, 18);
      },
    },
    {
      name: 'player_04_001.png',
      x: 148,
      y: 16,
      w: 112,
      h: 112,
      draw: (ctx, w, h) => {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(6, 6, w - 12, h - 12);
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(14, 14, w - 28, h - 28);
        ctx.fillStyle = '#f43f5e';
        ctx.beginPath();
        ctx.moveTo(w / 2, 24);
        ctx.lineTo(w - 24, w / 2);
        ctx.lineTo(w / 2, h - 24);
        ctx.lineTo(24, w / 2);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#0f172a';
        ctx.stroke();
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(w / 2 - 12, h / 2 - 12, 24, 24);
      },
    },
    {
      name: 'ship_01_001.png',
      x: 280,
      y: 16,
      w: 148,
      h: 92,
      draw: (ctx, w) => {
        ctx.fillStyle = '#facc15';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(16, 48);
        ctx.lineTo(44, 20);
        ctx.lineTo(108, 28);
        ctx.lineTo(w - 14, 48);
        ctx.lineTo(116, 72);
        ctx.lineTo(24, 72);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(82, 46, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      },
    },
    {
      name: 'jump_orb_01.png',
      x: 16,
      y: 148,
      w: 108,
      h: 108,
      draw: (ctx, w, h) => {
        const cx = w / 2;
        const cy = h / 2;
        ctx.beginPath();
        ctx.arc(cx, cy, 44, 0, Math.PI * 2);
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#fef08a';
        ctx.stroke();

        const g = ctx.createRadialGradient(cx, cy, 6, cx, cy, 34);
        g.addColorStop(0, '#fef9c3');
        g.addColorStop(0.7, '#facc15');
        g.addColorStop(1, '#ea580c');
        ctx.beginPath();
        ctx.arc(cx, cy, 32, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#0f172a';
        ctx.stroke();
      },
    },
    {
      name: 'badge_overlay_test.png',
      x: 144,
      y: 148,
      w: 120,
      h: 120,
      draw: (ctx, w, h) => {
        // Solid light-gray background to demonstrate one-click background removal
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(0, 0, w, h);
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, 42, 0, Math.PI * 2);
        ctx.fillStyle = '#22c55e';
        ctx.fill();
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#052e16';
        ctx.stroke();
        // Sticker on top to demonstrate erasing an element on top
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(46, 20, 56, 30);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 3;
        ctx.strokeRect(46, 20, 56, 30);
      },
    },
  ];

  const s1UhdCanvas = renderSheetCanvas(512, 412, sheet1Sprites);
  const s2UhdCanvas = renderSheetCanvas(512, 288, sheet2Sprites);

  const scaleSpritesHalf = (list: SpriteDef[]): SpriteDef[] =>
    list.map((s) => ({
      ...s,
      x: Math.round(s.x / 2),
      y: Math.round(s.y / 2),
      w: Math.max(1, Math.round(s.w / 2)),
      h: Math.max(1, Math.round(s.h / 2)),
    }));

  const s1HdSprites = scaleSpritesHalf(sheet1Sprites);
  const s2HdSprites = scaleSpritesHalf(sheet2Sprites);
  const s1HdCanvas = resizeCanvasHighQuality(s1UhdCanvas, 256, 206);
  const s2HdCanvas = resizeCanvasHighQuality(s2UhdCanvas, 256, 144);

  const bgUhdCanvas = document.createElement('canvas');
  bgUhdCanvas.width = 512;
  bgUhdCanvas.height = 512;
  const bgCtx = bgUhdCanvas.getContext('2d')!;
  const bgGrad = bgCtx.createLinearGradient(0, 0, 0, 512);
  bgGrad.addColorStop(0, '#0f172a');
  bgGrad.addColorStop(0.55, '#1e3a5f');
  bgGrad.addColorStop(1, '#0f766e');
  bgCtx.fillStyle = bgGrad;
  bgCtx.fillRect(0, 0, 512, 512);
  // Subtle geometric grid pattern
  bgCtx.strokeStyle = 'rgba(255,255,255,0.08)';
  bgCtx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 64) {
    bgCtx.beginPath();
    bgCtx.moveTo(i, 0);
    bgCtx.lineTo(i, 512);
    bgCtx.moveTo(0, i);
    bgCtx.lineTo(512, i);
    bgCtx.stroke();
  }
  const bgHdCanvas = resizeCanvasHighQuality(bgUhdCanvas, 256, 256);

  zip.file('pack.json', JSON.stringify({
    textureldr: '1.0.0',
    name: 'Pack de Ejemplo GD',
    id: 'gd.ejemplo.pack',
    version: '1.0.0',
    author: 'GD Texture Editor',
  }, null, 2));

  zip.file('Resources/GJ_GameSheet-uhd.png', await canvasToBlob(s1UhdCanvas));
  zip.file('Resources/GJ_GameSheet-uhd.plist', buildPlistXml('GJ_GameSheet-uhd.png', 512, 412, sheet1Sprites));
  zip.file('Resources/GJ_GameSheet-hd.png', await canvasToBlob(s1HdCanvas));
  zip.file('Resources/GJ_GameSheet-hd.plist', buildPlistXml('GJ_GameSheet-hd.png', 256, 206, s1HdSprites));

  zip.file('Resources/GJ_GameSheet02-uhd.png', await canvasToBlob(s2UhdCanvas));
  zip.file('Resources/GJ_GameSheet02-uhd.plist', buildPlistXml('GJ_GameSheet02-uhd.png', 512, 288, sheet2Sprites));
  zip.file('Resources/GJ_GameSheet02-hd.png', await canvasToBlob(s2HdCanvas));
  zip.file('Resources/GJ_GameSheet02-hd.plist', buildPlistXml('GJ_GameSheet02-hd.png', 256, 144, s2HdSprites));

  zip.file('Resources/GJ_gradientBG-uhd.png', await canvasToBlob(bgUhdCanvas));
  zip.file('Resources/GJ_gradientBG-hd.png', await canvasToBlob(bgHdCanvas));

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return new File([zipBlob], 'pack-ejemplo-gd.zip', { type: 'application/zip' });
}
