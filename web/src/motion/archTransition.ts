/** aipay.alipay.com 启发：81 点半圆弧地平线路径生成器 */
export function buildArchPath(width = 1000, height = 120, lift = 1): string {
  const steps = 80;
  const half = width / 2;
  const depth = Math.max(0, Math.min(1, lift)) * (height - 8);
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * width;
    const norm = x / half - 1; // -1..1
    const arc = Math.sqrt(Math.max(0, 1 - norm * norm));
    const y = height - arc * depth;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return `M0,${height} L${pts.join(' L')} L${width},${height} Z`;
}
