import { describe, expect } from "vite-plus/test";
import { createAppTest } from "./helpers/test-app.ts";

// app.inject() 的请求来自 127.0.0.1，属于 loopback，X-Forwarded-For 因此生效。
const test = createAppTest({ TRUST_PROXY: "loopback" });

const TRACE_ID = /^[0-9a-f]{32}$/;

describe("请求上下文与请求日志", () => {
  test("响应头 X-Trace-Id 与请求日志的 traceId 相同，不沿用客户端传来的值", async ({
    app,
    logs,
  }) => {
    const clientTraceId = "0".repeat(32);
    const response = await app.inject({
      method: "GET",
      url: "/missing",
      headers: { "x-trace-id": clientTraceId },
    });
    const traceId = response.headers["x-trace-id"];

    expect(traceId).toMatch(TRACE_ID);
    expect(traceId).not.toBe(clientTraceId);
    expect(logs.lines.find((line) => line.traceId === traceId)).toMatchObject({
      req: { url: "/missing" },
      res: { statusCode: 404 },
    });
  });

  test("经可信代理的请求，日志的 clientIp 取自 X-Forwarded-For", async ({ app, logs }) => {
    const response = await app.inject({
      method: "GET",
      url: "/missing",
      headers: { "x-forwarded-for": "203.0.113.7" },
    });
    const line = logs.lines.find((line) => line.traceId === response.headers["x-trace-id"]);
    expect(line?.clientIp).toBe("203.0.113.7");
  });

  test("日志中隐藏 Authorization 与 Cookie 请求头", async ({ app, logs }) => {
    const response = await app.inject({
      method: "GET",
      url: "/missing",
      headers: { authorization: "Bearer secret-token", cookie: "session=secret-session" },
    });
    const line = logs.lines.find((line) => line.traceId === response.headers["x-trace-id"]);
    expect(line).toMatchObject({
      req: { headers: { authorization: "[已隐藏]", cookie: "[已隐藏]" } },
    });
    expect(JSON.stringify(line)).not.toMatch(/secret-token|secret-session/);
  });

  // 上下文中间件挂在请求体解析器之前；挂到模块里时，解析失败的请求没有追踪 id。
  test("请求体的 JSON 无效、返回 400 时仍有 X-Trace-Id", async ({ app }) => {
    const response = await app.inject({
      method: "POST",
      url: "/readyz",
      headers: { "content-type": "application/json" },
      payload: '{"oops"',
    });
    expect(response.statusCode).toBe(400);
    expect(response.headers["x-trace-id"]).toMatch(TRACE_ID);
  });
});
