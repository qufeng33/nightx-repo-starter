import { once } from "node:events";
import net from "node:net";

export interface TcpProxy {
  /** 代理监听的 127.0.0.1 端口。 */
  port: number;
  /** 设为 `true` 时丢弃两个方向的数据，连接保持打开，模拟网络黑洞；设回 `false` 后照常转发新的数据。 */
  blackhole: boolean;
  /** 断开全部连接并停止监听。 */
  close(): Promise<void>;
}

/** 在 127.0.0.1 上启动一个把连接转发到 `host:port` 的 TCP 代理。 */
export async function startTcpProxy(host: string, port: number): Promise<TcpProxy> {
  const pairs = new Set<[net.Socket, net.Socket]>();
  const server = net.createServer((client) => {
    const upstream = net.connect(port, host);
    const pair: [net.Socket, net.Socket] = [client, upstream];
    pairs.add(pair);
    for (const [from, to] of [pair, [upstream, client]] as const) {
      from.on("data", (chunk) => {
        if (!proxy.blackhole) to.write(chunk);
      });
      from.on("error", () => {
        // 监听只为不让错误作为未处理的 error 事件抛出；随后的 close 回调关掉另一端。
      });
      from.on("close", () => {
        pairs.delete(pair);
        to.destroy();
      });
    }
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("TCP 代理没有监听在 TCP 端口上");
  }
  const proxy: TcpProxy = {
    port: address.port,
    blackhole: false,
    async close() {
      for (const pair of pairs) pair[0].destroy();
      await server[Symbol.asyncDispose]();
    },
  };
  return proxy;
}
