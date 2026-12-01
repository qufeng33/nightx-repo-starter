import net from "node:net";

export interface TcpProxy {
  /** 代理监听的 127.0.0.1 端口。 */
  port: number;
  /** 经代理的连接中，两端都还开着的个数。 */
  readonly connections: number;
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
      // 一端出错或关闭时关掉另一端；错误本身不用处理，关闭就是结果。
      from.on("error", () => {});
      from.on("close", () => {
        pairs.delete(pair);
        to.destroy();
      });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("TCP 代理没有监听在 TCP 端口上");
  }
  const proxy: TcpProxy = {
    port: address.port,
    get connections() {
      return pairs.size;
    },
    blackhole: false,
    async close() {
      for (const pair of pairs) pair[0].destroy();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
  return proxy;
}
