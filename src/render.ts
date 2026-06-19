import type { Pt, Racer, Track } from "./types";
import { EMOJI_FONT } from "./constants";
import { buildEdges } from "./sim";

export const VIEW_W = 1000;
export const VIEW_H = 600;

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private oc: HTMLCanvasElement | null = null;
  private octx: CanvasRenderingContext2D | null = null;
  private grass: CanvasPattern | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = VIEW_W * dpr;
    canvas.height = VIEW_H * dpr;
    canvas.style.aspectRatio = VIEW_W + " / " + VIEW_H;
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx = ctx;
  }

  private trace(points: Pt[]): void {
    const ctx = this.ctx;
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
  }

  draw(track: Track | null, racers: Racer[], isPet: (r: Racer) => boolean, hasBet: (r: Racer) => boolean = () => false): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, VIEW_W, VIEW_H);
    ctx.fillStyle = "#214d2b";
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    this.drawGrass();
    if (!track) return;

    const { left, right } = buildEdges(track);
    ctx.beginPath();
    this.trace(left);
    this.trace(right);
    ctx.fillStyle = "#3a3f47";
    ctx.fill("evenodd");

    this.drawCurb(left);
    this.drawCurb(right);

    ctx.beginPath();
    this.trace(track.points);
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 16]);
    ctx.stroke();
    ctx.setLineDash([]);

    this.drawStartLine(left[0], right[0]);
    for (const r of racers) this.drawRacer(r, isPet(r), hasBet(r));
  }

  private drawCurb(edge: Pt[]): void {
    const ctx = this.ctx;
    ctx.lineWidth = 6;
    ctx.lineCap = "butt";
    for (let i = 0; i < edge.length; i++) {
      const a = edge[i];
      const b = edge[(i + 1) % edge.length];
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = Math.floor(i / 3) % 2 === 0 ? "#d63b3b" : "#f2f2f2";
      ctx.stroke();
    }
    ctx.lineWidth = 1;
  }

  private drawStartLine(a: Pt, b: Pt): void {
    const ctx = this.ctx;
    const squares = 6;
    for (let i = 0; i < squares; i++) {
      const t0 = i / squares, t1 = (i + 1) / squares;
      const x0 = a.x + (b.x - a.x) * t0, y0 = a.y + (b.y - a.y) * t0;
      const x1 = a.x + (b.x - a.x) * t1, y1 = a.y + (b.y - a.y) * t1;
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const ox = (-dy / len) * 9, oy = (dx / len) * 9;
      ctx.beginPath();
      ctx.moveTo(x0 - ox, y0 - oy);
      ctx.lineTo(x1 - ox, y1 - oy);
      ctx.lineTo(x1 + ox, y1 + oy);
      ctx.lineTo(x0 + ox, y0 + oy);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? "#101216" : "#f2f2f2";
      ctx.fill();
    }
  }

  private drawGrass(): void {
    const ctx = this.ctx;
    if (!this.grass) {
      const tile = document.createElement("canvas");
      tile.width = tile.height = 24;
      const tctx = tile.getContext("2d")!;
      tctx.fillStyle = "#214d2b";
      tctx.fillRect(0, 0, 24, 24);
      tctx.fillStyle = "rgba(255,255,255,0.025)";
      tctx.fillRect(0, 0, 12, 12);
      tctx.fillRect(12, 12, 12, 12);
      this.grass = ctx.createPattern(tile, "repeat");
    }
    ctx.fillStyle = this.grass!;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  private emojiTinted(emoji: string, size: number, color: string): number {
    const dpr = window.devicePixelRatio || 1;
    const pad = Math.ceil(size * 1.7);
    if (!this.oc) {
      this.oc = document.createElement("canvas");
      this.octx = this.oc.getContext("2d");
    }
    if (this.oc.width !== pad * dpr) {
      this.oc.width = pad * dpr;
      this.oc.height = pad * dpr;
    }
    const o = this.octx!;
    o.setTransform(dpr, 0, 0, dpr, 0, 0);
    o.clearRect(0, 0, pad, pad);
    o.filter = "grayscale(1) contrast(1.15)";
    o.textAlign = "center";
    o.textBaseline = "middle";
    o.font = `${size}px ${EMOJI_FONT}`;
    o.fillText(emoji, pad / 2, pad / 2);
    o.filter = "none";
    o.globalCompositeOperation = "source-atop";
    o.globalAlpha = 0.62;
    o.fillStyle = color;
    o.fillRect(0, 0, pad, pad);
    o.globalAlpha = 1;
    o.globalCompositeOperation = "source-over";
    return pad;
  }

  private drawPoof(r: Racer): void {
    const ctx = this.ctx;
    const hx = Math.cos(r.heading), hy = Math.sin(r.heading);
    ctx.save();
    for (let k = 0; k < 3; k++) {
      const back = 11 + k * 6 + Math.random() * 3;
      const px = r.x - hx * back, py = r.y - hy * back;
      const rad = 7 - k * 1.6 + Math.random() * 2;
      ctx.globalAlpha = 0.5 - k * 0.13;
      ctx.fillStyle = "rgba(225,230,240,0.9)";
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  private drawRacer(r: Racer, mine: boolean, betted = false): void {
    const ctx = this.ctx;
    if (r.boosting && r.spin <= 0) this.drawPoof(r);
    const size = 22 * (mine ? 1.15 : 1);
    const pad = this.emojiTinted(r.emoji, size, r.color);
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.rotate(r.spinAngle + (r.spin <= 0 ? (r.steer || 0) * 0.6 : 0)); // subtle lean into lane changes
    if (mine) {
      ctx.beginPath();
      ctx.arc(0, 0, pad * 0.42, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (betted) {
      // grey ring marks a racer you've bet on
      ctx.beginPath();
      ctx.arc(0, 0, pad * 0.44, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(180,188,200,0.95)";
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    ctx.drawImage(this.oc!, -pad / 2, -pad / 2, pad, pad);
    ctx.restore();
    if (r.spin > 0) {
      ctx.fillStyle = "#fff";
      ctx.font = "bold 11px system-ui";
      ctx.textAlign = "center";
      ctx.fillText("SPIN!", r.x, r.y - 18);
      ctx.textAlign = "start";
    }
  }
}
