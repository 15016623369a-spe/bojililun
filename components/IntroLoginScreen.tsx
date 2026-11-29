'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BODY_MODEL_COOKIE, parseBodyModel } from '@/lib/body-model-preference';
import '@/app/v-intro.css';

type TrainingSex = 'male' | 'female';
type DbWindow = Window & { __fcSwitchDbMode?: (mode: 'demo' | 'blank') => Promise<void> };

const PERIOD = 6800;
const BLACK = '#020304';
const smooth = (t: number) => t * t * (3 - 2 * t);

// Three-quarter rear view, with grazing light along the neck, deltoid and triceps.
function drawSilhouette(ctx: CanvasRenderingContext2D) {
  const contour = new Path2D('M119 785 Q130 708 116 630 Q90 600 93 532 Q78 474 105 410 Q117 356 157 333 Q204 311 232 264 L238 234 Q214 225 211 205 L202 199 L207 180 L195 176 Q191 173 198 163 L209 140 Q201 113 215 87 Q231 50 276 48 Q328 43 352 80 Q372 111 353 158 Q338 189 346 226 Q352 259 405 284 Q467 303 492 352 Q516 397 504 441 Q529 495 507 554 Q506 597 485 644 L453 775 L396 782 Q397 710 407 650 Q385 679 375 784 Z');
  const metal = ctx.createLinearGradient(95, 200, 511, 245);
  for (const [stop, color] of [[0,'#929899'],[0.035,'#404649'],[0.12,'#1a1e22'],[0.32,'#090b0d'],[0.73,'#0e1013'],[0.92,'#282e32'],[1,'#91999a']] as const)
    metal.addColorStop(stop, color);
  ctx.fillStyle = metal;
  ctx.fill(contour);
  ctx.save();
  ctx.clip(contour);
  const planes = [
    ['M207 149 Q212 62 273 57 Q324 47 350 95 Q313 70 273 94 Q242 110 207 149Z',210,65,310,135],
    ['M338 161 Q310 236 396 282 Q328 267 284 231 Q314 221 338 161Z',348,209,301,245],
    ['M235 256 Q224 311 160 332 Q218 315 271 329 Q273 303 304 268 Q263 287 235 256Z',190,301,211,348],
    ['M342 262 Q373 281 415 294 Q465 310 487 353 Q433 312 380 340 Q365 300 342 262Z',424,292,403,349],
    ['M490 355 Q526 393 499 447 Q481 469 444 481 Q466 443 446 415 Q431 383 402 366 Q449 343 490 355Z',505,365,442,415],
    ['M495 445 Q524 491 499 552 Q488 578 451 609 Q484 537 466 513 Q457 491 495 445Z',517,486,468,510],
    ['M499 559 Q492 632 458 716 L442 768 Q434 683 457 625Z',496,604,458,595],
    ['M155 346 Q122 377 110 441 Q132 400 173 398 Q205 398 241 424 Q224 370 155 346Z',118,368,172,421],
    ['M396 365 Q365 393 335 446 Q315 482 282 490 Q329 496 367 467 Q404 430 396 365Z',383,456,346,427],
    ['M141 430 Q146 512 221 563 Q174 556 132 520 Q108 488 141 430Z',108,500,167,477],
  ] as const;
  for (const [path,x1,y1,x2,y2] of planes) {
    const light = ctx.createLinearGradient(x1,y1,x2,y2);
    light.addColorStop(0,'#879093');
    light.addColorStop(0.25,'#42494c');
    light.addColorStop(1,'rgba(20,23,26,0)');
    ctx.fillStyle = light;
    ctx.fill(new Path2D(path));
  }
  ctx.lineWidth = 3;
  ctx.strokeStyle = metal;
  ctx.stroke(contour);
  ctx.restore();
}

function makePortrait(photo?: HTMLImageElement) {
  const plate = document.createElement('canvas');
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  plate.width = Math.round(640 * ratio);
  plate.height = Math.round(820 * ratio);
  const ctx = plate.getContext('2d')!;
  ctx.scale(ratio,ratio);
  if (photo) {
    const scale = Math.min(628 / photo.naturalWidth, 808 / photo.naturalHeight);
    const w = photo.naturalWidth * scale, h = photo.naturalHeight * scale;
    const ox = (640 - w) / 2, oy = (820 - h) / 2;
    ctx.drawImage(photo, ox, oy, w, h);
    // Balance the right-shoulder chalk mist softly onto the left shoulder (below head y > 265 so hair stays natural)
    const mistPatch = surface(320 * ratio, 360 * ratio);
    const mCtx = mistPatch.getContext('2d')!;
    mCtx.scale(ratio, ratio);
    mCtx.translate(320, 0);
    mCtx.scale(-1, 1);
    mCtx.drawImage(photo, ox - 320, oy - 250, w, h);
    mCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
    mCtx.globalCompositeOperation = 'destination-in';
    const mask = mCtx.createRadialGradient(175, 145, 24, 175, 145, 155);
    mask.addColorStop(0, 'rgba(0,0,0,.62)');
    mask.addColorStop(0.6, 'rgba(0,0,0,.32)');
    mask.addColorStop(1, 'transparent');
    mCtx.fillStyle = mask;
    mCtx.fillRect(0, 0, 320, 360);
    ctx.save();
    ctx.globalCompositeOperation = 'lighten';
    ctx.drawImage(mistPatch, 0, 0, mistPatch.width, mistPatch.height, 0, 250, 320, 360);
    ctx.restore();
    ctx.globalCompositeOperation = 'destination-in';
    const vFade = ctx.createLinearGradient(0, 0, 0, 820);
    vFade.addColorStop(0, 'transparent');
    vFade.addColorStop(0.03, 'black');
    vFade.addColorStop(0.90, 'black');
    vFade.addColorStop(1, 'transparent');
    ctx.fillStyle = vFade;
    ctx.fillRect(0, 0, 640, 820);
  } else drawSilhouette(ctx);
  return plate;
}

const lines = [
  { text: 'BEYOND YESTERDAY,', lang: 'en', start: 0.10, end: 1.50 },
  { text: 'INFINITE PROGRESS.', lang: 'en', start: 0.55, end: 1.95 },
  { text: '无限进步', lang: 'zh-CN', start: 1.00, end: 2.45 },
];

function softLight() {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 64;
  const ctx = sprite.getContext('2d')!;
  const halo = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  halo.addColorStop(0, '#e3edf3');
  halo.addColorStop(0.35, 'rgba(210,225,236,.65)');
  halo.addColorStop(0.72, 'rgba(191,210,225,.18)');
  halo.addColorStop(1, 'rgba(183,204,222,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 64, 64);
  return sprite;
}

function makeDust() {
  const layers = [
    { count: 70, min: 0.5, max: 1.1 },
    { count: 45, min: 1.2, max: 2.2 },
    { count: 14, min: 3.5, max: 7.5 },
  ];
  return layers.map(({ count, min, max }, depth) => Array.from({ length: count }, () => ({
    phase: Math.random(), lane: Math.random(), curl: Math.random() * Math.PI * 2,
    fromRight: Math.random() < 0.46, speed: (0.65 + Math.random()) * (0.007 + depth * 0.002),
    radius: min + Math.random() * (max - min), opacity: 0.06 + Math.random() * 0.08,
  })));
}

function drawDust(ctx: CanvasRenderingContext2D, layers: ReturnType<typeof makeDust>,
  halo: HTMLCanvasElement, depth: number, time: number, width: number, height: number) {
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = '#d8e5ed';
  for (const grain of layers[depth]) {
    const travel = (grain.phase + time * grain.speed) % 1;
    const heading = grain.fromRight ? -1 : 1;
    const angle = grain.curl + time * 0.22 + travel * 8;
    const x = width * ((grain.fromRight ? 1.08 : -0.08) + heading * 1.16 * travel) + 10 * Math.sin(angle);
    const y = height * (-0.18 + grain.lane * 0.74 + travel * 0.38) + 13 * Math.cos(angle);
    const light = Math.min(1, travel * 12, (1 - travel) * 12);
    const radius = grain.radius;
    if (depth === 2) {
      ctx.globalAlpha = light * grain.opacity;
      ctx.drawImage(halo, x - radius, y - radius, radius * 2, radius * 2);
      continue;
    }
    const glint = (0.5 + 0.5 * Math.sin(angle * 3)) ** 5;
    if (depth === 1) {
      ctx.globalAlpha = light * (0.07 + glint * 0.09);
      ctx.lineWidth = radius * 0.68;
      ctx.beginPath();
      ctx.moveTo(x - heading * radius * 2, y - radius * 0.7);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    ctx.globalAlpha = light * (depth === 0 ? grain.opacity * 1.35 : 0.17 + glint * 0.29);
    ctx.beginPath();
    ctx.ellipse(x, y, radius, radius * 0.71, grain.curl, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  return canvas;
}

// Shared arrival field: folded waves break the sweep into small, irregular islands.
function arrival(x: number, y: number, width: number, seed: number) {
  const curl = Math.sin(y * 0.29 + Math.sin(x * 0.13 + seed) * 2.4);
  return clamp(0.13 + 0.74 * x / width + 0.072 * curl +
    0.069 * Math.sin(x * 0.16 + y * 0.23 + seed) + 0.033 * Math.sin(x * 0.74 - y * 0.43));
}

function sampleLine(el: HTMLElement, index: number, origin: DOMRect, dpr: number) {
  const rect = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const fontSize = parseFloat(style.fontSize);
  const width = Math.ceil(rect.width + 4), height = Math.ceil(rect.height + 4);
  const ink = surface(width * dpr, height * dpr);
  const ctx = ink.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(ink.width / width, ink.height / height);
  ctx.font = `400 ${fontSize}px ${style.fontFamily}`;
  ctx.fillStyle = style.color;
  const { text, start, end } = lines[index];
  const metrics = ctx.measureText(text);
  const ascent = metrics.fontBoundingBoxAscent ?? fontSize * 0.8;
  const descent = metrics.fontBoundingBoxDescent ?? fontSize * 0.2;
  const baseline = (height + ascent - descent) / 2;
  const spacing = parseFloat(style.letterSpacing) || 0;
  const glyphs = Array.from(text);
  const totalW = glyphs.reduce((s, g) => s + ctx.measureText(g).width, 0) + spacing * Math.max(0, glyphs.length - 1);
  let pen = style.textAlign === 'center' ? Math.max(2, (width - totalW) / 2) : 2;
  for (const glyph of glyphs) {
    ctx.fillText(glyph, pen, baseline);
    pen += ctx.measureText(glyph).width + spacing;
  }

  const pixels = ctx.getImageData(0, 0, ink.width, ink.height).data;
  const ridge = new Float32Array(ink.width).fill(height);
  let weight = 0;
  for (let i = 3; i < pixels.length; i += 4) weight += pixels[i] * pixels[i - 1];
  const count = [760, 780, 620][index], step = weight / count;
  const anchors: { x: number; y: number; edge: number; seed: number; drift: number; radius: number }[] = [];
  let sum = 0, threshold = Math.random() * step;
  for (let p = 0; p < pixels.length / 4 && step > 0; p++) {
    const alpha = pixels[p * 4 + 3];
    if (!alpha) continue;
    const column = p % ink.width, y = (Math.floor(p / ink.width) + 0.5) * height / ink.height;
    if (alpha > 48) ridge[column] = Math.min(ridge[column], y);
    sum += alpha * pixels[p * 4 + 2];
    while (sum >= threshold && anchors.length < count) {
      const x = (column + 0.5) * width / ink.width;
      anchors.push({ x, y, edge: arrival(x, y, width, index), seed: Math.random() * 6.28,
        drift: 0.35 + Math.random() * 0.65, radius: 0.65 + Math.random() * 1.15 });
      threshold += step;
    }
  }
  const ventCount = anchors.length ? 22 : 0;
  const vents = Array.from({ length: ventCount }, (_, i) => {
    const a = anchors[Math.floor((i + 0.5) / ventCount * anchors.length)];
    const top = ridge[Math.floor(a.x * ink.width / width)];
    return { ...a, y: Math.min(a.y, top), edge: arrival(a.x, Math.min(a.y, top), width, index) };
  });

  // Only the alpha mask is low resolution. The ink underneath stays at display DPR.
  const mask = surface(width / 2, height / 2);
  const maskCtx = mask.getContext('2d')!;
  const field = new Float32Array(mask.width * mask.height);
  const maskPixels = maskCtx.createImageData(mask.width, mask.height);
  for (let p = 0; p < field.length; p++) {
    field[p] = arrival((p % mask.width + 0.5) * width / mask.width,
      (Math.floor(p / mask.width) + 0.5) * height / mask.height, width, index);
  }
  const composite = surface(ink.width, ink.height);
  return { ink, composite, layer: composite.getContext('2d')!, mask, maskCtx, field, maskPixels,
    width, height, x: rect.left - origin.left - 2, y: rect.top - origin.top - 2,
    start, end, anchors, vents };
}

function smokePlume() {
  const sprite = surface(80, 104);
  const ctx = sprite.getContext('2d')!;
  const silver = ctx.createLinearGradient(0, 98, 0, 6);
  silver.addColorStop(0, 'rgba(213,223,228,0)');
  silver.addColorStop(0.28, 'rgba(214,222,228,.52)');
  silver.addColorStop(0.68, 'rgba(205,216,225,.26)');
  silver.addColorStop(1, 'rgba(199,215,227,0)');
  ctx.strokeStyle = silver;
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    ctx.filter = i < 3 ? 'blur(6.5px)' : 'blur(3.5px)';
    ctx.lineWidth = i < 3 ? 9 : 4.5;
    ctx.beginPath();
    ctx.moveTo(38 + i * 1.5, 94);
    ctx.bezierCurveTo(18 + i * 4, 66, 56 - i * 2, 52, 40 + i * 2, 30);
    ctx.quadraticCurveTo(26 + i * 3, 15, 38 + i * 2, 6);
    ctx.stroke();
  }
  return sprite;
}

function drawTitle(ctx: CanvasRenderingContext2D, line: ReturnType<typeof sampleLine>,
  t: number, haze: HTMLCanvasElement, plume: HTMLCanvasElement) {
  const { width, height, start, end } = line;
  const gather = (t - start) / (end - start);
  if (gather <= 0) return;
  const depart = (t - 5.3) / 1.5;
  ctx.save();
  ctx.translate(line.x, line.y);
  ctx.fillStyle = '#e1e6e5';
  for (const vent of line.vents) {
    const warm = clamp((gather - vent.edge * 0.58 - 0.32) * 5);
    const release = clamp((depart - vent.edge * 0.68) / 0.32);
    const cool = 1 - smooth(release);
    const age = (t * (0.35 + vent.drift * 0.15) + vent.seed) % 1;
    const strength = warm * cool * Math.sin(Math.PI * age);
    if (strength < 0.005) continue;
    const lift = age * (16 + 22 * vent.drift) + release * 22;
    const x = vent.x + age * 6 + Math.sin(age * 5.2 + vent.seed) * (3 + age * 6) + release * 36;
    const y = vent.y - lift;
    const size = (8.5 + age * 12.5) * vent.drift;
    ctx.globalAlpha = strength * 0.16;
    ctx.drawImage(haze, x - size * 1.3, y - size * 1.3, size * 2.6, size * 2.6);
    ctx.save();
    ctx.translate(x, vent.y);
    ctx.rotate((vent.drift - 0.65) * 0.42);
    ctx.scale(vent.seed > 3.14 ? -1 : 1, 1);
    ctx.globalAlpha = strength * 0.24;
    ctx.drawImage(plume, -size * 1.15, -lift - size, size * 2.3, lift + size + 4);
    ctx.restore();
    ctx.globalAlpha = strength * 0.36;
    ctx.fillRect(x, y - 2, 1.1, 1.1);
    const settling = clamp((gather - vent.edge * 0.58) / 0.42);
    const eddy = Math.sin(settling * Math.PI) + Math.sin(release * Math.PI);
    if (eddy > 0.01) {
      ctx.globalAlpha = eddy * 0.115;
      ctx.drawImage(haze, x - 18, vent.y - lift - 8, 36, 18);
    }
  }

  ctx.globalAlpha = 1;
  if (gather >= 1 && depart <= 0) {
    ctx.drawImage(line.ink, 0, 0, width, height);
  } else {
    const { field, maskPixels, layer, composite } = line;
    for (let i = 0; i < field.length; i++) {
      const coverage = depart > 0 ? 1 - clamp((depart - field[i] * 0.68) / 0.18)
        : clamp((gather - field[i] * 0.58 - 0.27) / 0.15);
      maskPixels.data[i * 4 + 3] = Math.round(255 * smooth(coverage));
    }
    line.maskCtx.putImageData(maskPixels, 0, 0);
    layer.globalCompositeOperation = 'copy';
    layer.drawImage(line.ink, 0, 0);
    layer.globalCompositeOperation = 'destination-in';
    layer.drawImage(line.mask, 0, 0, composite.width, composite.height);
    ctx.drawImage(composite, 0, 0, width, height);
  }
  if (gather < 1 || depart > 0) {
    for (const grain of line.anchors) {
      const phase = depart > 0 ? (depart - grain.edge * 0.68) / 0.32
        : (gather - grain.edge * 0.58) / 0.42;
      if (phase <= 0 || phase >= 1) continue;
      const spread = smooth(depart > 0 ? phase : 1 - phase);
      const wind = depart > 0 ? 1 : -1;
      const curl = grain.seed + spread * 6;
      const x = grain.x + spread * (wind * (38 + 92 * grain.drift) + 16 * Math.sin(curl));
      const y = grain.y - spread * (14 + 34 * grain.drift + 15 * Math.cos(curl));
      ctx.globalAlpha = Math.sin(phase * Math.PI) * (0.44 + 0.52 * grain.drift);
      ctx.fillRect(x, y, grain.radius, grain.radius);
    }
  }
  ctx.restore();
}

function useLightEngine(sex: TrainingSex) {
  const ref = useRef<HTMLCanvasElement>(null);
  const sexRef = useRef<TrainingSex>(sex);
  sexRef.current = sex;
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const scene = canvas.parentElement!;
    const plates: Record<TrainingSex, HTMLCanvasElement> = {
      male: makePortrait(),
      female: makePortrait(),
    };
    let femaleMix = sexRef.current === 'female' ? 1 : 0;
    let lastTime = performance.now();
    let frame = 0;
    const origin = performance.now();
    const dust = makeDust();
    const haze = softLight(), plume = smokePlume();
    const warp = surface(640, 820), warpCtx = warp.getContext('2d')!;
    const labels = Array.from(scene.querySelectorAll<HTMLElement>('.fc-intro__copy span'));
    let titles: ReturnType<typeof sampleLine>[] = [];
    let needsLayout = true;

    function paint(now: number) {
      if (!canvas || !ctx) return;
      cancelAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      const targetMix = sexRef.current === 'female' ? 1 : 0;
      if (motion.matches) femaleMix = targetMix;
      else femaleMix += (targetMix - femaleMix) * Math.min(1, dt * 7.5);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      const ratio = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(w*ratio) || canvas.height !== Math.round(h*ratio)) {
        needsLayout = true;
        canvas.width = Math.round(w*ratio);
        canvas.height = Math.round(h*ratio);
      }
      if (needsLayout) {
        const origin = canvas.getBoundingClientRect();
        titles = labels.map((label, i) => sampleLine(label, i, origin, ratio));
        needsLayout = false;
      }
      ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
      ctx.fillStyle = BLACK;
      ctx.fillRect(0,0,w,h);
      const elapsed = motion.matches ? 1450 : now-origin;
      const t = (elapsed % PERIOD)/1000;
      const bt = t % 3.4; // Two deep, heavy 3.4s athletic breaths per 6.8s cycle
      const breath = bt < 1.25
        ? Math.pow(smooth(bt / 1.25), 0.82)
        : bt < 1.65
          ? 1 + 0.035 * Math.sin(((bt - 1.25) / 0.4) * Math.PI)
          : bt < 3.10
            ? 1 - smooth((bt - 1.65) / 1.45)
            : 0;
      const exhale = bt > 1.65 && bt < 3.05 ? Math.sin(((bt - 1.65) / 1.4) * Math.PI) : 0;
      const stacked = w <= 980;
      const height = Math.min(h * (stacked ? 0.63 : 0.96), w * (stacked ? 1.46 : 0.80));
      const width = height * 0.77, cx = w * (stacked ? 0.50 : 0.73);
      const top = stacked ? h * 0.89 - height : (h - height) * 0.57;
      // Balanced symmetric backlight halo behind both shoulders
      for (const side of [-0.18, 0.18]) {
        const fog = ctx.createRadialGradient(cx + width * side, top + height * 0.40, 0, cx + width * side, top + height * 0.40, height * 0.52);
        fog.addColorStop(0, `rgba(154,172,190,${(side < 0 ? 0.085 : 0.065) + 0.055 * breath})`);
        fog.addColorStop(0.55, 'rgba(104,124,144,.032)');
        fog.addColorStop(1, 'rgba(100,121,141,0)');
        ctx.fillStyle = fog;
        ctx.fillRect(0, 0, w, h);
      }
      drawDust(ctx, dust, haze, 0, elapsed / 1000, w, h);
      // Render warped breathing figure onto offscreen buffer with source-over (100% seam-free), then screen-composite once
      if (warp.width !== canvas.width || warp.height !== canvas.height) {
        warp.width = canvas.width;
        warp.height = canvas.height;
      }
      warpCtx.setTransform(warp.width / w, 0, 0, warp.height / h, 0, 0);
      warpCtx.clearRect(0, 0, w, h);
      const lift = (v: number) => {
        if (v < 0.24) return (9 + 9 * smooth(v / 0.24)) * breath;
        return 19 * breath * (1 - smooth(clamp((v - 0.33) / 0.55)));
      };
      const strips = 128;
      let y = top - lift(0);
      for (let i = 0; i < strips; i++) {
        const v = i / strips, next = (i + 1) / strips;
        const chestPump = v > 0.21 ? smooth(clamp((v - 0.21) / 0.10)) * Math.exp(-((v - 0.43) ** 2) / 0.036) : 0;
        const waistTight = Math.exp(-((v - 0.78) ** 2) / 0.016);
        const wide = width * (1 + (0.072 * chestPump - 0.016 * waistTight) * breath);
        const bottom = top + height * next - lift(next);
        const dstH = Math.max(1, bottom - y + 0.75);
        if (femaleMix < 0.996) {
          warpCtx.globalAlpha = 1 - femaleMix;
          warpCtx.drawImage(plates.male, 0, v * plates.male.height, plates.male.width, plates.male.height / strips, cx - wide / 2, y, wide, dstH);
        }
        if (femaleMix > 0.004) {
          warpCtx.globalAlpha = femaleMix;
          warpCtx.drawImage(plates.female, 0, v * plates.female.height, plates.female.width, plates.female.height / strips, cx - wide / 2, y, wide, dstH);
        }
        y = bottom;
      }
      warpCtx.globalAlpha = 1;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 1;
      ctx.drawImage(warp, 0, 0);
      if (breath > 0.02) {
        ctx.globalAlpha = 0.34 * breath;
        ctx.drawImage(warp, 0, 0);
      }
      ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
      if (exhale > 0.02) {
        ctx.globalAlpha = exhale * 0.15;
        const bx = cx + 8 + exhale * 18, by = top + height * 0.26 - exhale * 24;
        ctx.drawImage(haze, bx - 46, by - 32, 92, 64);
      }
      ctx.restore();
      drawDust(ctx, dust, haze, 1, elapsed / 1000, w, h);
      for (const title of titles) drawTitle(ctx, title, t, haze, plume);
      drawDust(ctx, dust, haze, 2, elapsed / 1000, w, h);
      if (!motion.matches) frame = requestAnimationFrame(paint);
    }
    const redraw = () => paint(performance.now());
    const malePhoto = new Image();
    malePhoto.onload = () => { plates.male = makePortrait(malePhoto); redraw(); };
    malePhoto.src = '/images/intro-athlete-rim.jpg';
    const femalePhoto = new Image();
    femalePhoto.onload = () => { plates.female = makePortrait(femalePhoto); redraw(); };
    femalePhoto.src = '/images/intro-athlete-female-rim.jpg';
    const layout = () => { needsLayout = true; redraw(); };
    const observer = new ResizeObserver(layout);
    labels.forEach(label => observer.observe(label));
    document.fonts.addEventListener('loadingdone', layout);
    observer.observe(canvas);
    motion.addEventListener('change', redraw);
    redraw();
    return () => {
      malePhoto.onload = null;
      femalePhoto.onload = null;
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', layout);
      motion.removeEventListener('change', redraw);
    };
  }, []);
  return ref;
}

function readInitialSex(): TrainingSex {
  if (typeof window === 'undefined') return 'male';
  try {
    const q = parseBodyModel(new URLSearchParams(window.location.search).get('sex'));
    if (q) return q;
    const cookieMatch = document.cookie.match(new RegExp(`(?:^|;\\s*)${BODY_MODEL_COOKIE}=([^;]+)`));
    const c = parseBodyModel(cookieMatch ? decodeURIComponent(cookieMatch[1]) : null);
    if (c) return c;
    const ls = parseBodyModel(localStorage.getItem('fc_intro_sex'));
    if (ls) return ls;
  } catch { /* Default cleanly to male. */ }
  return 'male';
}

function persistSexChoice(next: TrainingSex, alias?: string) {
  try { localStorage.setItem('fc_intro_sex', next); } catch {}
  try { document.cookie = `${BODY_MODEL_COOKIE}=${next}; path=/; max-age=31536000; SameSite=Lax`; } catch {}
  const cleanName = alias?.trim();
  void fetch('/api/training-profile', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sex: next, ...(cleanName && cleanName.length <= 20 ? { name: cleanName } : {}) }),
  }).catch(() => {});
}

export default function IntroLoginScreen({ onEnter }: { onEnter?: () => void }) {
  const router = useRouter();
  const [sex, setSex] = useState<TrainingSex>(() => readInitialSex());
  const canvas = useLightEngine(sex);
  const [alias, setAlias] = useState('');
  const [action, setAction] = useState<'enter' | 'setup' | null>(null);
  const [error, setError] = useState('');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    try { setAlias(localStorage.getItem('fc_user_alias') ?? ''); } catch { /* Storage can be unavailable. */ }
    return () => window.clearTimeout(timer.current);
  }, []);

  function selectSex(next: TrainingSex) {
    setSex(next);
    persistSexChoice(next);
  }

  function enter(skip = false) {
    if (action) return;
    setAction('enter');
    try { localStorage.setItem('fc_user_alias', alias.trim()); } catch { /* Private browsing. */ }
    persistSexChoice(sex, alias);
    try { sessionStorage.setItem('fc_intro_done', '1'); } catch { /* Continue without session storage. */ }
    const finish = () => onEnter ? onEnter() : router.push('/');
    if (skip) finish();
    else timer.current = window.setTimeout(finish, 360);
  }

  async function setup() {
    if (action) return;
    setAction('setup');
    setError('');
    try { localStorage.setItem('fc_intro_sex', sex); } catch {}
    try { document.cookie = `${BODY_MODEL_COOKIE}=${sex}; path=/; max-age=31536000; SameSite=Lax`; } catch {}
    try { sessionStorage.setItem('fc_intro_done', '1'); } catch {}
    try {
      await (window as DbWindow).__fcSwitchDbMode?.('blank');
      router.push('/setup');
    } catch {
      setAction(null);
      setError('建档未能打开，请重试。');
    }
  }

  return (
    <main className="fc-intro" data-leaving={action === 'enter'}>
      <canvas ref={canvas} className="fc-intro__canvas" aria-hidden="true" />
      <header className="fc-intro__bar">
        <span className="fc-intro__brand">
          <svg width="27" height="30" viewBox="0 0 30 32" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 26C5 15 11 6 26 3c-1 10-5 18-17 20M3 29 21 9M10 20l.4-5m4 1 5-1.4" />
          </svg>FitCheck
        </span>
        <div className="fc-intro__actions">
          <div className="fc-intro__sex" role="group" aria-label="人物版本切换">
            <button type="button" aria-pressed={sex === 'male'} data-on={sex === 'male'} disabled={!!action} onClick={() => selectSex('male')}>男</button>
            <button type="button" aria-pressed={sex === 'female'} data-on={sex === 'female'} disabled={!!action} onClick={() => selectSex('female')}>女</button>
          </div>
          <button className="fc-intro__skip" disabled={!!action} onClick={() => enter(true)}>跳过</button>
        </div>
      </header>
      <h1 className="fc-intro__copy">
        {lines.map(line => <span lang={line.lang} key={line.text}>{line.text}</span>)}
      </h1>
      <form className="fc-intro__portal" onSubmit={e => { e.preventDefault(); enter(); }}>
        <div className="fc-intro__capsule">
          <input aria-label="训练代号（可选）" placeholder="输入训练代号（可选）" autoComplete="nickname" value={alias} onChange={e => setAlias(e.target.value)} />
          <button className="fc-intro__enter" disabled={!!action}>进入手账 <span aria-hidden="true">↗</span></button>
        </div>
        <button className="fc-intro__setup" type="button" disabled={!!action} onClick={setup}>新用户 5 步建档</button>
        {error && <span role="alert">{error}</span>}
      </form>
    </main>
  );
}
