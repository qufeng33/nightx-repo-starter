import type { DestinationStream } from "pino";

type LogLine = Record<string, unknown>;

/**
 * 代替标准输出接收 pino 的日志。pino 每条日志调用一次 `write()`，内容是一行 JSON。每条日志解析后留作断言，同时原样
 * 交给 `console.log`：Vitest 把 console 输出归到当前执行的用例，按 `test.silent: "passed-only"` 只显示失败用例的输出。
 */
export class LogCapture implements DestinationStream {
  readonly lines: LogLine[] = [];

  write(line: string): void {
    this.lines.push(JSON.parse(line) as LogLine);
    console.log(line.trimEnd());
  }
}

/** `capture` 在创建这个对象之后收到的日志。 */
export class LogView {
  private readonly start: number;

  constructor(private readonly capture: LogCapture) {
    this.start = capture.lines.length;
  }

  /** 每条日志解析为一个对象，按写出的顺序。 */
  get lines(): LogLine[] {
    return this.capture.lines.slice(this.start);
  }

  /** 各条日志中出现的 `req.url`，按写出的顺序：请求日志与 pino-http 之后执行的代码写的日志都带 `req`。 */
  get requestUrls(): string[] {
    return this.lines.flatMap((line) => {
      const url = (line.req as { url?: string } | undefined)?.url;
      return url === undefined ? [] : [url];
    });
  }
}
