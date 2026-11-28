/**
 * 一次性「撤销」提示（D3）。
 *
 * 为什么批量操作必须有撤销：批量通过/拒绝/发布一次动几十条，
 * 误点一次就要逐条改回来 —— 而逐条改的过程本身又会再出错。
 * 但**不能**做成无限期撤销：撤销的是「刚才那一次」，
 * 时间久了列表已翻页、数据已被别人改动，再撤销就是拿旧状态覆盖新状态。
 * 所以给一个短窗口（默认 15 秒），过期自动消失。
 *
 * 只保留一个待撤销动作：第二次批量操作会把上一次的撤销机会顶掉，
 * 这也符合直觉 —— 用户关心的是「刚才手滑的那一下」。
 */
import { ref, onUnmounted } from 'vue';

export function useUndo({ ttl = 15000 } = {}) {
  const pending = ref(null);
  let timer = null;

  function clear() {
    if (timer) clearTimeout(timer);
    timer = null;
    pending.value = null;
  }

  /** 登记一个可撤销动作；undo 抛错时由调用方决定怎么提示 */
  function offer({ label, undo }) {
    clear();
    pending.value = { label, undo };
    timer = setTimeout(() => {
      pending.value = null;
      timer = null;
    }, ttl);
  }

  /** 执行撤销。返回 true 表示撤销请求已发出且成功。 */
  async function run() {
    const p = pending.value;
    if (!p) return false;
    // 先清掉：撤销过程中不允许再点第二次（否则两次撤销叠加）
    clear();
    await p.undo();
    return true;
  }

  onUnmounted(clear);

  return { pending, offer, run, dismiss: clear };
}
