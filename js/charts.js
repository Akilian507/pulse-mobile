import { alphaColor, cssVar, roundRect, fmtInt } from './utils.js';

function prepare(canvas, cssHeight = null) {
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(0, rect.width || canvas.parentElement?.clientWidth || 300);
  const height = Math.max(0, cssHeight || rect.height || 200);
  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

function font(size, weight = 500) {
  return `${weight} ${size}px Inter, "Segoe UI", system-ui, sans-serif`;
}

export function drawBarChart(canvas, values, labels, options = {}) {
  const prepared = prepare(canvas);
  if (!prepared) return;
  const { ctx, width, height } = prepared;
  const accent = options.color || cssVar('--accent', '#c6ff3d');
  const dim = cssVar('--muted', '#93a1b6');
  const grid = cssVar('--border', 'rgba(255,255,255,.08)');
  const pad = { top: 22, right: 6, bottom: 30, left: 6 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const maxValue = Math.max(1, ...values, options.goal || 0) * 1.12;
  const count = Math.max(1, values.length);

  ctx.strokeStyle = grid;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 5]);
  for (let i = 0; i <= 3; i++) {
    const y = pad.top + (plotH / 3) * i;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  if (options.goal) {
    const goalY = pad.top + plotH - (options.goal / maxValue) * plotH;
    ctx.strokeStyle = alphaColor(accent.startsWith('#') ? accent : '#c6ff3d', 0.55);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(pad.left, goalY);
    ctx.lineTo(width - pad.right, goalY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = dim;
    ctx.font = font(9, 600);
    ctx.textAlign = 'right';
    ctx.fillText(`GOAL ${fmtInt(options.goal)}`, width - pad.right, goalY - 5);
  }

  const slot = plotW / count;
  const barW = Math.min(42, Math.max(6, slot * (count > 14 ? 0.62 : 0.5)));
  const radius = Math.min(8, barW / 2);

  values.forEach((value, i) => {
    const x = pad.left + slot * i + (slot - barW) / 2;
    const h = Math.max(value > 0 ? 3 : 0, (value / maxValue) * plotH);
    const y = pad.top + plotH - h;
    const isLast = i === values.length - 1;
    const gradient = ctx.createLinearGradient(0, y, 0, pad.top + plotH);
    if (isLast) {
      gradient.addColorStop(0, accent);
      gradient.addColorStop(1, alphaColor(accent.startsWith('#') ? accent : '#c6ff3d', 0.18));
    } else {
      gradient.addColorStop(0, alphaColor(accent.startsWith('#') ? accent : '#c6ff3d', 0.8));
      gradient.addColorStop(1, alphaColor(accent.startsWith('#') ? accent : '#c6ff3d', 0.14));
    }
    ctx.fillStyle = gradient;
    roundRect(ctx, x, y, barW, h, radius);
    ctx.fill();

    if (isLast && value > 0) {
      ctx.shadowColor = alphaColor(accent.startsWith('#') ? accent : '#c6ff3d', 0.5);
      ctx.shadowBlur = 14;
      roundRect(ctx, x, y, barW, h, radius);
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    ctx.fillStyle = i === values.length - 1 ? dim : alphaColor(dim.startsWith('#') ? dim : '#93a1b6', 0.7);
    ctx.font = font(count > 14 ? 9 : 10, 600);
    ctx.textAlign = 'center';
    const label = labels[i] ?? '';
    if (count <= 10 || i % 5 === 0 || isLast) {
      ctx.fillText(label, x + barW / 2, height - 8);
    }
  });

  if (!values.some((v) => v > 0)) {
    ctx.fillStyle = dim;
    ctx.font = font(12, 600);
    ctx.textAlign = 'center';
    ctx.fillText(options.emptyText || 'No data yet', width / 2, pad.top + plotH / 2);
  }
}

export function drawLineChart(canvas, points, labels, options = {}) {
  const prepared = prepare(canvas);
  if (!prepared) return;
  const { ctx, width, height } = prepared;
  const accent = options.color || cssVar('--cyan', '#4dd8ff');
  const dim = cssVar('--muted', '#93a1b6');
  const grid = cssVar('--border', 'rgba(255,255,255,.08)');
  const pad = { top: 22, right: 12, bottom: 30, left: 12 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  ctx.strokeStyle = grid;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 5]);
  for (let i = 0; i <= 3; i++) {
    const y = pad.top + (plotH / 3) * i;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  if (!points.length) {
    ctx.fillStyle = dim;
    ctx.font = font(12, 600);
    ctx.textAlign = 'center';
    ctx.fillText(options.emptyText || 'No entries yet', width / 2, pad.top + plotH / 2);
    return;
  }

  const values = points.map((p) => p.value);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max - min < 1) {
    min -= 0.8;
    max += 0.8;
  }
  const range = max - min;
  const xFor = (i) => pad.left + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
  const yFor = (v) => pad.top + plotH - ((v - min) / range) * plotH;

  const gradient = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
  gradient.addColorStop(0, alphaColor(accent, 0.28));
  gradient.addColorStop(1, alphaColor(accent, 0));

  ctx.beginPath();
  ctx.moveTo(xFor(0), pad.top + plotH);
  points.forEach((p, i) => ctx.lineTo(xFor(i), yFor(p.value)));
  ctx.lineTo(xFor(points.length - 1), pad.top + plotH);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();

  ctx.beginPath();
  points.forEach((p, i) => {
    const x = xFor(i);
    const y = yFor(p.value);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.shadowColor = alphaColor(accent, 0.6);
  ctx.shadowBlur = 10;
  ctx.stroke();
  ctx.shadowBlur = 0;

  points.forEach((p, i) => {
    const x = xFor(i);
    const y = yFor(p.value);
    ctx.fillStyle = cssVar('--bg', '#06090f');
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(x, y, 2.4, 0, Math.PI * 2);
    ctx.fill();
  });

  const last = points[points.length - 1];
  ctx.fillStyle = accent;
  ctx.font = font(11, 700);
  ctx.textAlign = 'right';
  ctx.fillText(options.valueFormatter ? options.valueFormatter(last.value) : String(last.value), width - pad.right, Math.max(14, yFor(last.value) - 10));

  ctx.fillStyle = dim;
  ctx.font = font(10, 600);
  ctx.textAlign = 'left';
  ctx.fillText(labels[0] || '', pad.left, height - 8);
  ctx.textAlign = 'right';
  ctx.fillText(labels[labels.length - 1] || '', width - pad.right, height - 8);
}

export function drawTrack(canvas, points) {
  const prepared = prepare(canvas);
  if (!prepared) return;
  const { ctx, width, height } = prepared;
  const accent = cssVar('--accent', '#c6ff3d');
  const dim = cssVar('--muted', '#93a1b6');
  const grid = cssVar('--border', 'rgba(255,255,255,.08)');

  ctx.strokeStyle = grid;
  ctx.lineWidth = 1;
  const step = 34;
  for (let x = 0; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  if (!points || points.length < 2) {
    ctx.fillStyle = dim;
    ctx.font = font(12, 600);
    ctx.textAlign = 'center';
    ctx.fillText(points?.length === 1 ? 'Waiting for movement...' : 'Your route will appear here', width / 2, height / 2);
    if (points?.length === 1) {
      const p = points[0];
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(width / 2, height / 2, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  const midLat = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const cos = Math.cos((midLat * Math.PI) / 180);
  const projected = points.map((p) => ({ x: p.lng * cos, y: p.lat }));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of projected) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const spanX = Math.max(1e-9, maxX - minX);
  const spanY = Math.max(1e-9, maxY - minY);
  const pad = 26;
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY);
  const drawW = spanX * scale;
  const drawH = spanY * scale;
  const offsetX = (width - drawW) / 2;
  const offsetY = (height - drawH) / 2;
  const xy = (p) => ({
    x: offsetX + (p.x - minX) * scale,
    y: offsetY + (maxY - p.y) * scale,
  });

  const path = projected.map(xy);
  ctx.beginPath();
  path.forEach((p, i) => {
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.strokeStyle = alphaColor(accent, 0.18);
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.5;
  ctx.shadowColor = alphaColor(accent, 0.65);
  ctx.shadowBlur = 12;
  ctx.stroke();
  ctx.shadowBlur = 0;

  const start = path[0];
  const end = path[path.length - 1];
  ctx.fillStyle = cssVar('--bg', '#06090f');
  ctx.beginPath();
  ctx.arc(start.x, start.y, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(start.x, start.y, 3.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = cssVar('--orange', '#ff9f43');
  ctx.beginPath();
  ctx.arc(end.x, end.y, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = cssVar('--bg', '#06090f');
  ctx.beginPath();
  ctx.arc(end.x, end.y, 3, 0, Math.PI * 2);
  ctx.fill();
}

export function drawRing(canvas, percent, options = {}) {
  const prepared = prepare(canvas);
  if (!prepared) return;
  const { ctx, width, height } = prepared;
  const accent = options.color || cssVar('--accent', '#c6ff3d');
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) / 2 - 10;
  ctx.lineCap = 'round';
  ctx.strokeStyle = alphaColor(accent, 0.13);
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  const progress = Math.min(1, Math.max(0, percent));
  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.shadowColor = alphaColor(accent, 0.6);
  ctx.shadowBlur = 16;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
  ctx.stroke();
}
