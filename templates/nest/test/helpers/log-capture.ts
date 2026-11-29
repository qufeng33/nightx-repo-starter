import type { DestinationStream } from "pino";

/** 代替标准输出接收 pino 的日志。pino 每条日志调用一次 `write()`，内容是一行 JSON。 */
export class LogCapture implements DestinationStream {
  readonly lines: Record<string, unknown>[] = [];

  /** 请求日志的 `req.url`，按写出的顺序。 */
  get requestUrls(): string[] {
    return this.lines.flatMap((line) => {
      const url = (line.req as { url?: string } | undefined)?.url;
      return url === undefined ? [] : [url];
    });
  }

  write(line: string): void {
    this.lines.push(JSON.parse(line) as Record<string, unknown>);
  }
}
