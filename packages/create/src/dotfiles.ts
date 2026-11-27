/**
 * 模板中需要在构建时改名的点文件：原名 → 发布包中的文件名。
 *
 * npm 与 pnpm 打包时会丢弃 `.gitignore`。构建时按这张表改名，生成器复制模板时再改回原名。
 */
export const PACKED_DOTFILES: ReadonlyMap<string, string> = new Map([[".gitignore", "_gitignore"]]);
