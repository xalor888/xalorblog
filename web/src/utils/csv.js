/**
 * 前端 CSV 导出工具（友链 / 分类 / 标签共用）：
 * - 对齐后端防公式注入规则：先 trimStart 再检查首字符（= + - @ \t \r），
 *   防止带前导空格的 ` =CMD(...)` 绕过 Excel 公式转义；
 * - 统一加 UTF-8 BOM（\ufeff）与 CRLF，确保 Excel 打开中文不乱码。
 */

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeCsvCell(value) {
  const str = String(value ?? '');
  const safe = FORMULA_PREFIX.test(str.trimStart()) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildCsvBlob(rows) {
  const text = '\ufeff' + rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  return new Blob([text], { type: 'text/csv;charset=utf-8;' });
}
