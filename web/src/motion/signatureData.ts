/**
 * Xalor 单笔钢笔手写签名路径（centerline monoline strokes）。
 * viewBox: "0 0 360 110"
 * 按真实运笔顺序：X 第一撇 → X 第二撇 → a → l → o → r 收锋 → 朱砂句点。
 */
export interface SignatureStroke {
  d: string;
  width: number;
  start: number; // 0..1
  end: number;   // 0..1
  isSeal?: boolean;
}

export const SIGNATURE_VIEWBOX = '0 0 360 110';

export const SIGNATURE_STROKES: SignatureStroke[] = [
  // X 第一撇（左上 → 右下，轻盈起势）
  {
    d: 'M 28 24 C 44 38, 60 66, 86 90',
    width: 2.75,
    start: 0.0,
    end: 0.16,
  },
  // X 第二撇（右上 → 左下，穿叉收勾）
  {
    d: 'M 94 20 C 78 39, 52 63, 24 88 C 19 92, 24 96, 32 92',
    width: 2.45,
    start: 0.13,
    end: 0.29,
  },
  // a
  {
    d: 'M 134 56 C 122 48, 102 58, 100 72 C 98 84, 110 88, 122 80 C 129 74, 134 62, 138 54 C 136 66, 134 78, 142 82 C 149 84, 159 75, 166 64',
    width: 2.15,
    start: 0.27,
    end: 0.45,
  },
  // l（高挑连笔环）
  {
    d: 'M 166 64 C 180 42, 198 18, 206 16 C 212 15, 204 34, 194 56 C 184 76, 184 86, 196 84 C 206 82, 216 71, 224 62',
    width: 2.1,
    start: 0.43,
    end: 0.61,
  },
  // o（微斜椭圆收环）
  {
    d: 'M 248 54 C 232 52, 220 66, 222 77 C 224 86, 239 87, 249 77 C 258 67, 256 54, 246 54 C 252 58, 260 60, 269 57',
    width: 2.05,
    start: 0.59,
    end: 0.76,
  },
  // r + 尾笔长横收锋
  {
    d: 'M 269 57 C 272 68, 268 80, 267 84 C 272 70, 283 56, 294 56 C 299 56, 296 68, 296 76 C 297 85, 314 82, 340 72',
    width: 2.1,
    start: 0.74,
    end: 0.93,
  },
  // 朱砂一点收势（印记 dot）
  {
    d: 'M 347 68 L 347.5 68',
    width: 4.4,
    start: 0.93,
    end: 1.0,
    isSeal: true,
  },
];
