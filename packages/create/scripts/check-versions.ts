// 检查生成器仓库与两套模板的依赖版本是否一致：同一个依赖在任何 package.json 的依赖字段中、同一个选择器在
// pnpm-workspace.yaml 的 overrides 中出现时，实际版本必须相同；各项目根 package.json 的 devEngines 必须相同。
// catalog: 按所在项目的 catalog 解析成实际版本后比较；workspace: 指向工作区内部的包，不参与比较。
// vite-plus 精确依赖 tsrs、vite 内核等包，各项目声明这些包时，版本还必须与已安装的 vite-plus 声明的相同：
// 三个工作区一起偏离时，上面的比较发现不了。
import fs from "node:fs";
import path from "node:path";

import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
// 三个独立工作区的根目录，相对于仓库根目录。
const PROJECTS = [".", "templates/monorepo", "templates/nest"];
const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

interface Workspace {
  packages?: string[];
  catalog?: Record<string, string>;
  catalogs?: Record<string, Record<string, string>>;
  overrides?: Record<string, string>;
}
type Manifest = Partial<Record<(typeof DEPENDENCY_FIELDS)[number], Record<string, string>>> & {
  devEngines?: unknown;
};

const occurrences = new Map<string, Map<string, string[]>>();
function record(key: string, spec: string, where: string): void {
  const specs = occurrences.get(key) ?? new Map<string, string[]>();
  specs.set(spec, [...(specs.get(spec) ?? []), where]);
  occurrences.set(key, specs);
}

// 根工作区安装的 vite-plus。它的版本也参与一致性比较，与各项目声明的不同时报错，下面才能拿它声明的依赖版本作对照。
const vitePlusFile = "node_modules/vite-plus/package.json";
const vitePlus = JSON.parse(fs.readFileSync(path.join(repoRoot, vitePlusFile), "utf8")) as {
  version: string;
  dependencies: Record<string, string>;
};
record("vite-plus", vitePlus.version, `${vitePlusFile}（已安装）`);

const vitePlusMismatches: string[] = [];
function checkAgainstVitePlus(name: string, version: string, where: string): void {
  const required = vitePlus.dependencies[name]?.replace(/^=/, "");
  if (required !== undefined && version !== required) {
    vitePlusMismatches.push(`${where}：${name} 是 ${version}，应为 ${required}`);
  }
}

/** 依赖 name 的版本写法 spec 指向的实际版本；指向工作区内部的包时返回 undefined，catalog 中没有对应条目时报错。 */
function resolve(workspace: Workspace, name: string, spec: string, where: string) {
  if (spec.startsWith("workspace:")) {
    return undefined;
  }
  if (!spec.startsWith("catalog:")) {
    return spec;
  }
  const catalogName = spec.slice("catalog:".length) || "default";
  const catalog =
    catalogName === "default"
      ? (workspace.catalog ?? workspace.catalogs?.default)
      : workspace.catalogs?.[catalogName];
  const resolved = catalog?.[name];
  if (resolved === undefined) {
    throw new Error(`${where}：${name} 的 ${spec} 在 catalog 中没有对应的版本。`);
  }
  return resolved;
}

/** overrides 选择器（如 foo@1>@scope/bar@^2）改写的包名。 */
function overrideTarget(selector: string): string {
  const target = selector.split(">").at(-1) ?? selector;
  const versionAt = target.indexOf("@", 1);
  return versionAt === -1 ? target : target.slice(0, versionAt);
}

for (const project of PROJECTS) {
  const dir = path.join(repoRoot, project);
  const workspaceFile = path.posix.join(project, "pnpm-workspace.yaml");
  const workspace = (parse(fs.readFileSync(path.join(repoRoot, workspaceFile), "utf8")) ??
    {}) as Workspace;
  for (const [selector, spec] of Object.entries(workspace.overrides ?? {})) {
    const where = `${workspaceFile} overrides`;
    const target = overrideTarget(selector);
    const version = resolve(workspace, target, spec, where);
    if (version !== undefined) {
      record(`overrides["${selector}"]`, version, where);
      checkAgainstVitePlus(target, version, `${where} ${selector}`);
    }
  }

  const manifests = [
    "package.json",
    ...(workspace.packages ?? []).flatMap((pattern) =>
      fs.globSync(`${pattern}/package.json`, { cwd: dir }),
    ),
  ];
  for (const manifestPath of manifests) {
    const manifestFile = path.posix.join(project, manifestPath);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, manifestPath), "utf8")) as Manifest;
    for (const field of DEPENDENCY_FIELDS) {
      for (const [name, spec] of Object.entries(manifest[field] ?? {})) {
        const where = `${manifestFile} ${field}`;
        const version = resolve(workspace, name, spec, where);
        if (version !== undefined) {
          const place = spec === version ? where : `${where}（${spec}）`;
          record(name, version, place);
          checkAgainstVitePlus(name, version, place);
        }
      }
    }
    if (manifestPath === "package.json") {
      record("devEngines", JSON.stringify(manifest.devEngines ?? null), manifestFile);
    }
  }
}

const conflicts = [...occurrences].filter(([, specs]) => specs.size > 1);
if (conflicts.length > 0) {
  console.error("以下依赖在各项目中的版本不一致：");
  for (const [key, specs] of conflicts) {
    console.error(`\n${key}`);
    for (const [spec, places] of specs) {
      console.error(`  ${spec}\n${places.map((place) => `    ${place}`).join("\n")}`);
    }
  }
}
if (vitePlusMismatches.length > 0) {
  console.error(
    `以下依赖的版本与 vite-plus ${vitePlus.version} 依赖的版本不同，按模板 README 的「升级」一节同步：`,
  );
  console.error(vitePlusMismatches.map((mismatch) => `  ${mismatch}`).join("\n"));
}
if (conflicts.length > 0 || vitePlusMismatches.length > 0) {
  process.exit(1);
}
console.log(`版本一致：${PROJECTS.length} 个项目，${occurrences.size} 项依赖与 devEngines。`);
