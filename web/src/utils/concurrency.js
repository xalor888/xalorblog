/**
 * 有上限的并发映射。
 *
 * 为什么不用裸 `Promise.all`：批量 AI 复核一次可能选中一整页，裸 all 会同时
 * 打 N 个模型请求，既可能触发上游限流，也让「部分失败」难以呈现（all 在
 * 第一个 reject 时就抛，后面成功了哪些你并不知道）。这里固定窗口，
 * 且把每条结果都收成 `{ ok, value|error }`，调用方可以准确报告成功/失败数。
 *
 * @param {Array<T>} items
 * @param {number} limit 并发上限（至少 1）
 * @param {(item: T, index: number) => Promise<any>} worker
 * @returns {Promise<Array<{ok: true, value: any} | {ok: false, error: any}>>}
 */
export async function mapLimit(items, limit, worker) {
  if (!Array.isArray(items) || items.length === 0) return [];
  if (typeof worker !== 'function') throw new TypeError('worker 必须是函数');
  const list = items;
  const width = Math.max(1, Math.min(Number.isInteger(limit) ? limit : 1, list.length));
  const results = new Array(list.length);
  let next = 0;

  async function runOne() {
    while (true) {
      const i = next;
      next += 1;
      if (i >= list.length) return;
      try {
        results[i] = { ok: true, value: await worker(list[i], i) };
      } catch (error) {
        results[i] = { ok: false, error };
      }
    }
  }

  await Promise.all(Array.from({ length: width }, runOne));
  return results;
}
