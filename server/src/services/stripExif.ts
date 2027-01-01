/**
 * JPEG EXIF 剥离（已修复 FF00 字节填充 `i += 2` 缺陷）
 * 跳过 APP1(FFE1) EXIF 段，保留 APP2(FFE2) ICC 色彩管理段与压缩图像数据。
 */
export function stripExif(buf: Buffer): Buffer {
  if (!buf || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return buf;
  const out: Buffer[] = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 1 < buf.length) {
    if (buf[i] !== 0xff) return buf;
    const marker = buf[i + 1];
    // 段间出现 FF00：必须按两字节跳过，防止回退保留 EXIF
    if (marker === 0x00) {
      i += 2;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      out.push(buf.subarray(i, i + 2));
      i += 2;
      if (marker === 0xd9) return Buffer.concat(out);
      continue;
    }
    if (i + 3 >= buf.length) return buf;
    const segLen = (buf[i + 2] << 8) | buf[i + 3];
    if (segLen < 2) return buf;
    const end = i + 2 + segLen;
    if (end > buf.length) return buf;
    if (marker !== 0xe1) {
      out.push(buf.subarray(i, end));
    }
    i = end;
    if (marker === 0xda) {
      out.push(buf.subarray(i));
      return Buffer.concat(out);
    }
  }
  return buf;
}
