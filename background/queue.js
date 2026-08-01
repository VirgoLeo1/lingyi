// 并发受限的逐条翻译队列
export async function runPool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  let done = 0;

  async function runOne(idx) {
    try {
      results[idx] = await worker(items[idx], idx);
    } catch (e) {
      results[idx] = null;
    } finally {
      done++;
    }
  }

  const runners = [];
  const n = Math.min(limit || 4, Math.max(1, items.length));
  for (let i = 0; i < n; i++) {
    runners.push((async () => {
      while (true) {
        const idx = next++;
        if (idx >= items.length) return;
        await runOne(idx);
      }
    })());
  }
  await Promise.all(runners);
  return results;
}