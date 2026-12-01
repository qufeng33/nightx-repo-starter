import { Controller, Get, Header } from "@nestjs/common";
import { describe, expect, vi } from "vite-plus/test";
import { createAppTest } from "./helpers/test-app.ts";

// 模板没有业务路由，测试用这个控制器检查全局前缀、请求日志的字段与出错时的日志。
@Controller("fixture")
class FixtureController {
  @Get()
  @Header("Set-Cookie", "session=secret-session")
  get(): string {
    return "ok";
  }

  @Get("error")
  fail(): never {
    throw new Error("测试用的错误");
  }
}

const test = createAppTest({ controllers: [FixtureController] });

/** 追踪 id 是 UUID v7。 */
const TRACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("路由", () => {
  test("控制器的路由在 /api 下", async ({ app }) => {
    expect((await app.inject({ method: "GET", url: "/api/fixture" })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/fixture" })).statusCode).toBe(404);
  });

  test("/api 与探针以外的路径没有追踪 id，也不记请求日志", async ({ app, logs }) => {
    const response = await app.inject({ method: "GET", url: "/outside-api" });
    expect(response.statusCode).toBe(404);
    expect(response.headers["x-trace-id"]).toBeUndefined();
    expect(logs.requestUrls).not.toContain("/outside-api");
  });
});

describe("请求上下文与请求日志", () => {
  test("响应头 X-Trace-Id 与请求日志的 traceId 相同，不沿用客户端传来的值", async ({
    app,
    logs,
  }) => {
    // 格式合法的 UUID v7（RFC 9562 的示例值）：服务端沿用它时格式断言照样通过，靠 not.toBe 发现。
    const clientTraceId = "017f22e2-79b0-7cc3-98c4-dc0c0c07398f";
    const response = await app.inject({
      method: "GET",
      url: "/api/missing",
      headers: { "x-trace-id": clientTraceId },
    });
    const traceId = response.headers["x-trace-id"];

    expect(traceId).toMatch(TRACE_ID);
    expect(traceId).not.toBe(clientTraceId);
    expect(logs.lines.find((line) => line.traceId === traceId)).toMatchObject({
      req: { url: "/api/missing" },
      res: { statusCode: 404 },
    });
  });

  // 冻结 Date 使全部请求落在同一毫秒，顺序只能来自 uuid 的计数器。中间件直接把 v7 交给 idGenerator 时，
  // v7 收到请求对象就改用随机数，这条用例失败。
  test("同一毫秒内的请求，追踪 id 按请求的先后递增", async ({ app, onTestFinished }) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T00:00:00Z") });
    onTestFinished(() => {
      vi.useRealTimers();
    });

    const traceIds: string[] = [];
    for (let index = 0; index < 20; index++) {
      const response = await app.inject({ method: "GET", url: "/api/missing" });
      traceIds.push(String(response.headers["x-trace-id"]));
    }

    // 小写十六进制与位置固定的连字符，字符串顺序即生成顺序。
    expect(traceIds).toEqual(traceIds.toSorted());
    expect(new Set(traceIds).size).toBe(traceIds.length);
  });

  // app.inject() 的请求来自 127.0.0.1。只信任回环地址时取到的是 10.0.0.2，信任所有来源才取到最左边的地址。
  test("日志的 clientIp 取 X-Forwarded-For 中最左边的地址", async ({ app, logs }) => {
    const response = await app.inject({
      method: "GET",
      url: "/api/missing",
      headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.2" },
    });
    const line = logs.lines.find((line) => line.traceId === response.headers["x-trace-id"]);
    expect(line?.clientIp).toBe("203.0.113.7");
  });

  test("请求日志的 req 与 res 只有列出的字段，请求头与响应头中的凭据都不记", async ({
    app,
    logs,
  }) => {
    const response = await app.inject({
      method: "GET",
      url: "/api/fixture?page=2",
      headers: {
        authorization: "Bearer secret-token",
        cookie: "session=secret-cookie",
        "x-api-key": "secret-key",
        "user-agent": "test-agent",
      },
    });
    // 对照：响应确实带着 Set-Cookie。
    expect(response.headers["set-cookie"]).toBe("session=secret-session");
    const traceId = response.headers["x-trace-id"];
    const line = logs.lines.find((line) => line.traceId === traceId);

    expect(line?.req).toEqual({
      id: traceId,
      method: "GET",
      url: "/api/fixture?page=2",
      headers: { "user-agent": "test-agent" },
    });
    expect(line?.res).toEqual({ statusCode: 200 });
    expect(JSON.stringify(line)).not.toContain("secret");
  });

  test("抛出的错误不是 HttpException 时返回 500，ExceptionsHandler 的日志带 req，traceId 与请求日志相同", async ({
    app,
    logs,
  }) => {
    const response = await app.inject({ method: "GET", url: "/api/fixture/error" });
    expect(response.statusCode).toBe(500);
    const lines = logs.lines.filter((line) => line.traceId === response.headers["x-trace-id"]);

    expect(lines).toContainEqual(
      expect.objectContaining({
        level: "error",
        context: "ExceptionsHandler",
        error: expect.objectContaining({ message: "测试用的错误" }),
        req: expect.objectContaining({ url: "/api/fixture/error" }),
      }),
    );
    expect(lines).toContainEqual(
      expect.objectContaining({ level: "error", res: { statusCode: 500 } }),
    );
  });

  // 只有 5xx 与出错的请求记为 error；4xx 是客户端的错误，与 2xx 一样记为 log。
  test.for([
    ["/api/fixture", 200],
    ["/api/missing", 404],
  ] as const)("%s 返回 %i 时，请求日志记为 log 级别", async ([url, statusCode], { app, logs }) => {
    const response = await app.inject({ method: "GET", url });
    const line = logs.lines.find((line) => line.traceId === response.headers["x-trace-id"]);
    expect(line).toMatchObject({ level: "log", res: { statusCode } });
  });

  // 上下文中间件挂在请求体解析器之前；挂到模块里时，解析失败的请求没有追踪 id。
  // pino-http 由模块注册，在解析器之后执行，解析失败的请求没有请求日志，README 写明了这一点。
  test("请求体的 JSON 无效、返回 400 时仍有 X-Trace-Id，没有请求日志", async ({ app, logs }) => {
    const response = await app.inject({
      method: "POST",
      url: "/api/invalid-body",
      headers: { "content-type": "application/json" },
      payload: '{"oops"',
    });
    expect(response.statusCode).toBe(400);
    expect(response.headers["x-trace-id"]).toMatch(TRACE_ID);
    expect(logs.requestUrls).not.toContain("/api/invalid-body");
  });
});
