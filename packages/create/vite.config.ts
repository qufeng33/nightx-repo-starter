import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import license, { type Dependency } from "rollup-plugin-license";
import { defineConfig } from "vite-plus";

import { PACKED_DOTFILES } from "./src/dotfiles.ts";

const templatesDir = path.resolve(import.meta.dirname, "../../templates");

// fmt 与 lint 配置在仓库根目录的 vite.config.ts。
export default defineConfig({
  pack: {
    entry: ["src/create.ts"],
    platform: "node",
    dts: false,
    // 运行时依赖全部打进产物，发布的包没有运行时依赖。打进名单以外的依赖时构建失败。
    deps: {
      onlyBundle: [
        "@clack/prompts",
        "@clack/core",
        "sisteransi",
        "fast-wrap-ansi",
        "fast-string-width",
        "fast-string-truncated-width",
        "std-env",
        "validate-npm-package-name",
      ],
    },
    // 模板随构建复制到 dist/templates，构建产物不经打包也能直接运行。
    copy: ({ outDir }) => templateCopies(path.join(outDir, "templates")),
    plugins: [
      license({
        thirdParty: {
          output: {
            file: path.join(import.meta.dirname, "dist/THIRD-PARTY-LICENSES.md"),
            template: renderThirdPartyLicenses,
          },
        },
      }),
    ],
  },
  test: {
    expect: { requireAssertions: true },
    allowOnly: false,
    // 构建把模板复制到 dist/templates，其中有模板自己的测试文件；Vitest 默认不排除 dist，所以只找 test/ 下的测试。
    include: ["test/**/*.test.ts"],
    // 端到端测试要打包、生成项目并真实安装依赖，单个用例可能需要几分钟。
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
});

/**
 * 只复制 git 列出的模板文件：已跟踪的文件，加上未被忽略的新文件。依赖、构建产物和本地环境变量文件由各模板自己的
 * .gitignore 排除，不会复制进 dist。点文件按 PACKED_DOTFILES 改名，生成器复制模板时再改回原名。
 */
function templateCopies(outputDir: string) {
  return (
    execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      cwd: templatesDir,
      encoding: "utf8",
    })
      .split("\0")
      // 工作区里已删除、但删除尚未提交的文件仍在 --cached 列表中。
      .filter((file) => file !== "" && fs.existsSync(path.join(templatesDir, file)))
      .map((file) => {
        const rename = PACKED_DOTFILES.get(path.basename(file));
        return {
          from: path.join(templatesDir, file),
          to: path.join(outputDir, path.dirname(file)),
          ...(rename === undefined ? {} : { rename }),
        };
      })
  );
}

/** 被打包依赖的许可证要求随产物附上版权与许可声明，缺少名称、版本、许可证标识或许可证文件时构建失败。 */
function renderThirdPartyLicenses(dependencies: Dependency[]): string {
  const sections = dependencies.map(({ name, version, license, licenseText }) => {
    if (name === null || version === null || license === null) {
      throw new Error(
        `被打包的依赖缺少 name、version 或 license：${JSON.stringify({ name, version, license })}`,
      );
    }
    if (!licenseText) {
      throw new Error(`被打包的依赖 ${name}@${version} 没有许可证文件。`);
    }
    const quoted = licenseText
      .trim()
      .split("\n")
      .map((line) => (line ? `> ${line}` : ">"))
      .join("\n");
    return `## ${name}@${version}\n\n许可证：${license}\n\n${quoted}`;
  });
  return `# 第三方许可证\n\n\`dist/create.mjs\` 打包了以下依赖的代码。\n\n${sections.join("\n\n")}\n`;
}
