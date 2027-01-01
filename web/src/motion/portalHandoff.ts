/**
 * dsbot.app 启发：轨道环穿梭展开 + 中央徽标抛物线飞入实时 DOM 席位。
 * 所有几何值均按实时 getBoundingClientRect() 计算，确保任意分辨率精准落座。
 */
export interface PortalMetrics {
  progress: number;    // 0..1 normalized scroll progress
  g: number;           // 0..0.88 effective timeline
  titleY: number;
  titleOpacity: number;
  orbitTurns: number;
  orbitScale: number;
  orbitOpacity: number;
  clipRadiusPx: number;
  clipOpen: boolean;
  workspaceScale: number;
  workspaceBlur: number;
  emblemX: number;
  emblemY: number;
  emblemScale: number;
  emblemRotateDeg: number;
  landed: boolean;
}

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const smooth = (edge0: number, edge1: number, x: number) => {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function computePortalFrame(
  rawProgress: number,
  vw: number,
  vh: number,
  emblemSize: number,
  seatRect?: { cx: number; cy: number; size: number } | null,
): PortalMetrics {
  const progress = clamp(rawProgress);
  const g = 0.88 * progress;

  // 0.00–0.14：标题上浮淡出
  const titleP = smooth(0.0, 0.14, g);
  const titleY = -56 * titleP;
  const titleOpacity = 1 - titleP;

  // 0.00–0.46：6 枚轨道碎片旋转 0.85 圈并舒展扩散（保持视口内清晰可读）
  const ringP = clamp(g / 0.46);
  const orbitTurns = 0.85 * Math.pow(ringP, 1.08);
  const orbitScale = 0.85 + ringP * 1.45;
  const orbitOpacity = 1 - smooth(0.72, 1.0, ringP);

  // 圆形遮罩按平滑曲线扩展到视口对角线
  const maxDiag = Math.hypot(vw, vh) * 0.56;
  const baseRadius = Math.max(68, Math.min(118, Math.min(vw, vh) * 0.14));
  const clipRadiusPx = lerp(baseRadius, maxDiag, Math.pow(ringP, 2.0));
  const clipOpen = ringP >= 0.94;

  // 工作台由 1.08 缩放收敛至 1.0，失焦 14px 清晰化
  const wsP = smooth(0.18, 0.56, g);
  const workspaceScale = lerp(1.08, 1.0, wsP);
  const workspaceBlur = lerp(14, 0, wsP);

  // 0.48–0.78：徽标抛物线飞入真实工作台头像席位
  const flyP = clamp((g - 0.48) / 0.30);
  const easedFly = 1 - Math.pow(1 - flyP, 3);
  const targetCx = seatRect ? seatRect.cx : vw * 0.5;
  const targetCy = seatRect ? seatRect.cy : vh * 0.32;
  const targetScale = seatRect ? seatRect.size / Math.max(1, emblemSize) : 0.46;

  const startCx = vw * 0.5;
  const startCy = vh * 0.5;
  const arcLift = Math.sin(Math.PI * easedFly) * 84;

  const emblemX = lerp(0, targetCx - startCx, easedFly);
  const emblemY = lerp(0, targetCy - startCy, easedFly) - arcLift;
  const emblemScale = lerp(1, targetScale, easedFly);
  const emblemRotateDeg = Math.sin(Math.PI * easedFly) * -14;

  return {
    progress,
    g,
    titleY,
    titleOpacity,
    orbitTurns,
    orbitScale,
    orbitOpacity,
    clipRadiusPx,
    clipOpen,
    workspaceScale,
    workspaceBlur,
    emblemX,
    emblemY,
    emblemScale,
    emblemRotateDeg,
    landed: flyP >= 1,
  };
}
