import { expect, test, vi } from "vite-plus/test";

import { generateTraceId } from "./app-context.ts";

/** UUID v7：第 13 位是版本号 7，第 17 位是变体 8、9、a 或 b。 */
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// 中间件把请求对象传给 generateTraceId，由请求测试覆盖。这里连续生成，覆盖不受 Date 控制的实现：
// Node 的 randomUUIDv7() 自己读时钟，同一毫秒内的顺序是随机的。
test("同一毫秒内生成的追踪 id 是 UUID v7，按生成顺序递增", ({ onTestFinished }) => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T00:00:00Z") });
  onTestFinished(() => {
    vi.useRealTimers();
  });

  const traceIds = Array.from({ length: 1000 }, () => generateTraceId());

  for (const traceId of traceIds) {
    expect(traceId).toMatch(UUID_V7);
  }
  // 小写十六进制与位置固定的连字符，字符串顺序即生成顺序。
  expect(traceIds).toEqual(traceIds.toSorted());
  expect(new Set(traceIds).size).toBe(traceIds.length);
});
