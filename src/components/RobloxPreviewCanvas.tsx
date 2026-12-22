import React, { useEffect, useMemo, useRef } from 'react';

export interface RobloxColor {
  r: number;
  g: number;
  b: number;
}

export interface RobloxUDim {
  s: number;
  o: number;
}

export interface RobloxGuiNode {
  id: number;
  className: 'Frame' | 'TextLabel' | 'TextButton' | 'TextBox' | string;
  text: string;
  textSize: number;
  textColor: RobloxColor;
  bgColor: RobloxColor;
  bgTransparency: number;
  borderColor: RobloxColor;
  borderWidth: number;
  sizeX: RobloxUDim;
  sizeY: RobloxUDim;
  posX: RobloxUDim;
  posY: RobloxUDim;
  anchorX: number;
  anchorY: number;
  radius: number;
  zIndex: number;
}

export interface RobloxSnapshot {
  lighting: {
    brightness: number;
    clockTime: number;
    ambient: RobloxColor;
    outdoorAmbient: RobloxColor;
    colorShiftTop: RobloxColor;
    fogColor: RobloxColor;
    fogEnd: number;
    exposure: number;
  };
  effects: {
    ccBrightness: number;
    ccContrast: number;
    ccSaturation: number;
    tint: RobloxColor;
    bloomIntensity: number;
    bloomSize: number;
    blurSize: number;
    sunRaysIntensity: number;
    atmosphereDensity: number;
    atmosphereColor: RobloxColor;
    effectCount: number;
  };
  gui: RobloxGuiNode[];
  notes: string[];
}

interface RobloxPreviewCanvasProps {
  snapshot: RobloxSnapshot;
  lines: string[];
  lang?: 'en' | 'es';
  onGuiClick: (id: number) => void;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

function rgbStr(c: RobloxColor, alpha = 1): string {
  const r = Math.round(clamp01(c.r) * 255);
  const g = Math.round(clamp01(c.g) * 255);
  const b = Math.round(clamp01(c.b) * 255);
  return `rgba(${r}, ${g}, ${b}, ${clamp01(alpha)})`;
}

function mixColor(a: RobloxColor, b: RobloxColor, t: number): RobloxColor {
  const k = clamp01(t);
  return {
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
  };
}

function drawRobloxScene(canvas: HTMLCanvasElement, snapshot: RobloxSnapshot) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  const { lighting, effects } = snapshot;

  // Normalize ClockTime to 0..24
  const hour = ((lighting.clockTime % 24) + 24) % 24;
  // Day factor: 1 at noon, 0 at midnight, smooth twilight transitions
  const sunAngle = ((hour - 6) / 12) * Math.PI; // 0 sunrise, PI/2 noon, PI sunset
  const dayAmount = clamp01(Math.sin(sunAngle) * 1.15 + 0.15);
  const twilight = clamp01(1 - Math.abs(Math.sin(sunAngle)) * 2.2) * (hour >= 4 && hour <= 21 ? 1 : 0);

  // Base sky colors blended with Lighting.ColorShift_Top and OutdoorAmbient
  const nightTop: RobloxColor = { r: 0.015, g: 0.03, b: 0.05 };
  const nightHorizon: RobloxColor = { r: 0.05, g: 0.09, b: 0.12 };
  const dayTop: RobloxColor = mixColor({ r: 0.09, g: 0.25, b: 0.42 }, lighting.colorShiftTop, 0.28);
  const dayHorizon: RobloxColor = mixColor({ r: 0.42, g: 0.62, b: 0.72 }, lighting.outdoorAmbient, 0.35);
  const sunsetHorizon: RobloxColor = mixColor({ r: 0.85, g: 0.38, b: 0.18 }, lighting.colorShiftTop, 0.35);

  let skyTop = mixColor(nightTop, dayTop, dayAmount);
  let skyHorizon = mixColor(nightHorizon, dayHorizon, dayAmount);
  skyHorizon = mixColor(skyHorizon, sunsetHorizon, twilight * 0.75);

  // Subtle atmosphere fog blend
  const fogFactor = clamp01(effects.atmosphereDensity * 0.9 + (lighting.fogEnd < 400 ? (400 - lighting.fogEnd) / 600 : 0));
  skyHorizon = mixColor(skyHorizon, effects.atmosphereColor, fogFactor * 0.45);

  const horizonY = Math.round(h * 0.6);

  // Sky gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
  skyGrad.addColorStop(0, rgbStr(skyTop));
  skyGrad.addColorStop(1, rgbStr(skyHorizon));
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // Stars at dusk / night
  const starAlpha = clamp01(1 - dayAmount * 1.6);
  if (starAlpha > 0.05) {
    ctx.fillStyle = `rgba(225, 255, 235, ${starAlpha * 0.85})`;
    for (let i = 0; i < 42; i++) {
      const sx = ((i * 197.3) % 1) * w;
      const sy = ((i * 83.7) % 1) * (horizonY * 0.82);
      const sr = i % 5 === 0 ? 1.5 : 1;
      ctx.fillRect(sx, sy, sr, sr);
    }
  }

  // Sun / Moon position along arc
  const isDay = hour >= 5.5 && hour <= 18.8;
  const arcProgress = isDay
    ? (hour - 5.5) / (18.8 - 5.5)
    : ((hour > 18.8 ? hour - 18.8 : hour + 5.2) / 10.7);
  const orbX = w * (0.14 + arcProgress * 0.72);
  const orbY = horizonY - Math.sin(clamp01(arcProgress) * Math.PI) * (h * 0.46) + 12;

  const orbColor: RobloxColor = isDay
    ? mixColor({ r: 1, g: 0.96, b: 0.86 }, lighting.colorShiftTop, 0.4)
    : { r: 0.78, g: 0.92, b: 0.95 };

  // Bloom halo around sun/moon
  const bloomBoost = clamp01(effects.bloomIntensity / 1.8);
  const haloRadius = (isDay ? 68 : 44) + bloomBoost * 90 + Math.min(effects.bloomSize, 60) * 0.9;
  const haloGrad = ctx.createRadialGradient(orbX, orbY, 4, orbX, orbY, haloRadius);
  haloGrad.addColorStop(0, rgbStr(orbColor, 0.68 + bloomBoost * 0.25));
  haloGrad.addColorStop(0.3, rgbStr(orbColor, 0.22 + bloomBoost * 0.16));
  haloGrad.addColorStop(1, rgbStr(orbColor, 0));
  ctx.fillStyle = haloGrad;
  ctx.beginPath();
  ctx.arc(orbX, orbY, haloRadius, 0, Math.PI * 2);
  ctx.fill();

  // SunRays volumetric beams
  const rayStrength = clamp01(effects.sunRaysIntensity * 1.4);
  if (rayStrength > 0.02) {
    ctx.save();
    ctx.translate(orbX, orbY);
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + 0.2;
      ctx.rotate(ang);
      const rg = ctx.createLinearGradient(0, 0, w * 0.5, 0);
      rg.addColorStop(0, rgbStr(orbColor, rayStrength * 0.24));
      rg.addColorStop(1, rgbStr(orbColor, 0));
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.lineTo(w * 0.5, -34);
      ctx.lineTo(w * 0.5, 34);
      ctx.lineTo(0, 4);
      ctx.closePath();
      ctx.fill();
      ctx.rotate(-ang);
    }
    ctx.restore();
  }

  // Sun / Moon core disk
  ctx.fillStyle = rgbStr(orbColor, 0.96);
  ctx.beginPath();
  ctx.arc(orbX, orbY, isDay ? 17 : 13, 0, Math.PI * 2);
  ctx.fill();

  // Distant mountain ridge 1
  const mtn1Color = mixColor(mixColor(lighting.ambient, skyHorizon, 0.52), effects.atmosphereColor, fogFactor * 0.6);
  ctx.fillStyle = rgbStr(mtn1Color);
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  const peaks1 = [0, 0.12, 0.24, 0.38, 0.52, 0.66, 0.8, 0.92, 1];
  const heights1 = [24, 52, 28, 70, 36, 62, 30, 48, 22];
  peaks1.forEach((px, idx) => ctx.lineTo(px * w, horizonY - heights1[idx]));
  ctx.lineTo(w, horizonY);
  ctx.closePath();
  ctx.fill();

  // Closer mountain ridge 2
  const mtn2Color = mixColor(mixColor(lighting.ambient, { r: 0.04, g: 0.08, b: 0.06 }, 0.55), lighting.fogColor, fogFactor * 0.35);
  ctx.fillStyle = rgbStr(mtn2Color);
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  const peaks2 = [0, 0.08, 0.22, 0.33, 0.49, 0.61, 0.77, 0.88, 1];
  const heights2 = [14, 34, 16, 40, 20, 32, 14, 36, 12];
  peaks2.forEach((px, idx) => ctx.lineTo(px * w, horizonY - heights2[idx]));
  ctx.lineTo(w, horizonY);
  ctx.closePath();
  ctx.fill();

  // Ground plane
  const groundTop = mixColor(lighting.ambient, lighting.outdoorAmbient, 0.35);
  const groundBottom = mixColor(groundTop, { r: 0.02, g: 0.04, b: 0.03 }, 0.75);
  const groundGrad = ctx.createLinearGradient(0, horizonY, 0, h);
  groundGrad.addColorStop(0, rgbStr(groundTop));
  groundGrad.addColorStop(1, rgbStr(groundBottom));
  ctx.fillStyle = groundGrad;
  ctx.fillRect(0, horizonY, w, h - horizonY);

  // Subtle perspective grid
  const vanishX = w * 0.5;
  ctx.strokeStyle = rgbStr(mixColor(orbColor, { r: 0, g: 1, b: 0.33 }, 0.4), 0.16 + bloomBoost * 0.14);
  ctx.lineWidth = 1;
  for (let i = -8; i <= 8; i++) {
    ctx.beginPath();
    ctx.moveTo(vanishX + i * 24, horizonY);
    ctx.lineTo(vanishX + i * 115, h);
    ctx.stroke();
  }
  for (let j = 1; j <= 6; j++) {
    const t = (j / 6) * (j / 6);
    const gy = horizonY + t * (h - horizonY);
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }

  // Minimalist reflective monoliths showing shadows & lighting response
  const blocks = [
    { x: 0.28, w: 32, h: 48 },
    { x: 0.5, w: 42, h: 66 },
    { x: 0.73, w: 28, h: 42 },
  ];
  for (const b of blocks) {
    const bx = w * b.x - b.w / 2;
    const by = horizonY + 12 - b.h * 0.55;
    // Soft shadow on ground
    const shadowDir = (vanishX - orbX) * 0.08;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.moveTo(bx, horizonY + 12);
    ctx.lineTo(bx + b.w, horizonY + 12);
    ctx.lineTo(bx + b.w + shadowDir, horizonY + 34);
    ctx.lineTo(bx + shadowDir, horizonY + 34);
    ctx.closePath();
    ctx.fill();

    // Monolith body
    const faceGrad = ctx.createLinearGradient(bx, by, bx + b.w, by + b.h);
    faceGrad.addColorStop(0, rgbStr(mixColor(groundTop, orbColor, 0.48 + bloomBoost * 0.22)));
    faceGrad.addColorStop(1, rgbStr(mixColor(groundBottom, lighting.ambient, 0.35)));
    ctx.fillStyle = faceGrad;
    ctx.fillRect(bx, by, b.w, b.h * 0.55 + 12);
    ctx.strokeStyle = rgbStr(orbColor, 0.35 + bloomBoost * 0.3);
    ctx.strokeRect(bx, by, b.w, b.h * 0.55 + 12);
  }

  // Horizon atmospheric glow / haze band
  if (fogFactor > 0.04) {
    const fogGrad = ctx.createLinearGradient(0, horizonY - 40, 0, horizonY + 46);
    fogGrad.addColorStop(0, rgbStr(effects.atmosphereColor, 0));
    fogGrad.addColorStop(0.5, rgbStr(effects.atmosphereColor, fogFactor * 0.5));
    fogGrad.addColorStop(1, rgbStr(effects.atmosphereColor, 0));
    ctx.fillStyle = fogGrad;
    ctx.fillRect(0, horizonY - 40, w, 86);
  }
}

export function RobloxPreviewCanvas({
  snapshot,
  lines,
  lang = 'en',
  onGuiClick,
}: RobloxPreviewCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const render = () => {
      const wrap = wrapRef.current;
      const canvas = canvasRef.current;
      if (!wrap || !canvas) return;
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width));
      const h = Math.max(160, Math.floor(rect.height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      drawRobloxScene(canvas, snapshot);
    };
    render();
    window.addEventListener('resize', render);
    return () => window.removeEventListener('resize', render);
  }, [snapshot]);

  // Post-processing filter approximating ColorCorrectionEffect + Exposure + BlurEffect
  const filterCss = useMemo(() => {
    const { lighting, effects } = snapshot;
    const brightness = Math.max(
      0.3,
      Math.min(2.2, 0.85 + lighting.brightness * 0.1 + lighting.exposure * 0.25 + effects.ccBrightness),
    );
    const contrast = Math.max(0.4, Math.min(2.4, 1 + effects.ccContrast));
    const saturate = Math.max(0, Math.min(2.6, 1 + effects.ccSaturation));
    const blur = Math.max(0, Math.min(12, effects.blurSize * 0.35));
    return `brightness(${brightness.toFixed(2)}) contrast(${contrast.toFixed(2)}) saturate(${saturate.toFixed(2)})${
      blur > 0.1 ? ` blur(${blur.toFixed(1)}px)` : ''
    }`;
  }, [snapshot]);

  const sortedGui = useMemo(
    () => [...snapshot.gui].sort((a, b) => (a.zIndex ?? 1) - (b.zIndex ?? 1)),
    [snapshot.gui],
  );

  const tintActive =
    Math.abs(snapshot.effects.tint.r - 1) > 0.03 ||
    Math.abs(snapshot.effects.tint.g - 1) > 0.03 ||
    Math.abs(snapshot.effects.tint.b - 1) > 0.03;

  const localizedNotes = snapshot.notes.map((n) =>
    lang === 'en' && n.includes('HttpGet omitido')
      ? 'HttpGet skipped in browser (sandbox security).'
      : n,
  );
  const footerItems = [...localizedNotes, ...lines.slice(-3)];

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden bg-black">
      {/* Live procedural Lighting / Shader scene */}
      <canvas
        ref={canvasRef}
        className="block h-full w-full"
        style={{ filter: filterCss }}
      />

      {/* ColorCorrection Tint overlay */}
      {tintActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundColor: rgbStr(snapshot.effects.tint, 0.22),
            mixBlendMode: 'multiply',
          }}
        />
      )}

      {/* Simulated ScreenGui elements */}
      {sortedGui.map((node) => {
        const bgAlpha = 1 - clamp01(node.bgTransparency);
        const left = `calc(${(node.posX.s * 100).toFixed(2)}% + ${node.posX.o}px)`;
        const top = `calc(${(node.posY.s * 100).toFixed(2)}% + ${node.posY.o}px)`;
        const width = `calc(${(node.sizeX.s * 100).toFixed(2)}% + ${node.sizeX.o}px)`;
        const height = `calc(${(node.sizeY.s * 100).toFixed(2)}% + ${node.sizeY.o}px)`;
        const transform =
          node.anchorX || node.anchorY
            ? `translate(${-node.anchorX * 100}%, ${-node.anchorY * 100}%)`
            : undefined;

        const baseStyle: React.CSSProperties = {
          position: 'absolute',
          left,
          top,
          width,
          height,
          transform,
          zIndex: 10 + (node.zIndex ?? 1),
          backgroundColor: rgbStr(node.bgColor, bgAlpha),
          color: rgbStr(node.textColor, 1),
          fontSize: `${Math.max(10, Math.min(28, node.textSize))}px`,
          borderRadius: `${Math.max(0, node.radius)}px`,
          border:
            node.borderWidth > 0 ? `${Math.min(3, node.borderWidth)}px solid ${rgbStr(node.borderColor, 0.85)}` : 'none',
        };

        if (node.className === 'TextButton') {
          return (
            <button
              key={node.id}
              type="button"
              onClick={() => onGuiClick(node.id)}
              style={baseStyle}
              className="flex items-center justify-center px-2 font-mono font-medium transition-opacity hover:opacity-90 active:scale-[0.98] cursor-pointer"
            >
              <span className="truncate">{node.text}</span>
            </button>
          );
        }

        if (node.className === 'TextLabel' || node.className === 'TextBox') {
          return (
            <div
              key={node.id}
              style={baseStyle}
              className="flex items-center justify-center px-2 font-mono pointer-events-none"
            >
              <span className="truncate">{node.text}</span>
            </div>
          );
        }

        return <div key={node.id} style={baseStyle} className="pointer-events-none" />;
      })}

      {/* Compact bottom strip for HttpGet sandbox notes and print/warn output */}
      {footerItems.length > 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#09090b]/82 px-3 py-1.5 font-mono text-[11px] leading-snug text-[#e4e4e7]">
          {footerItems.map((entry, idx) => (
            <div key={idx} className="truncate">
              <span className="mr-1.5 text-[#34d399]/80">&gt;</span>
              {entry}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
