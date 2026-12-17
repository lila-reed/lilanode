/** Check and install only missing npm dependencies for the selected workspace. */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const REPO = path.resolve(__dirname, "../../..");
const WINDOWS = process.platform === "win32";
const CHECK_ONLY = process.argv.includes("--check");
const SHARED = path.resolve(__dirname, "..");

function npmCommand(args, cwd) {
  const bundledCli = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  if (fs.existsSync(bundledCli)) return spawnSync(process.execPath, [bundledCli, ...args], options(cwd));
  return spawnSync(WINDOWS ? "npm.cmd" : "npm", args, { ...options(cwd), shell: WINDOWS });
}

function options(cwd) {
  const env = { ...process.env, PATH: path.dirname(process.execPath) + path.delimiter + process.env.PATH };
  // npm 12 拒绝将父进程导出的 allow-scripts 用于项目安装，改由目标项目声明。
  delete env.npm_config_allow_scripts;
  return { cwd, env, stdio: "inherit", windowsHide: true };
}

function packageExists(name, directory) {
  let current = directory;
  while (true) {
    if (fs.existsSync(path.join(current, "node_modules", ...name.split("/"), "package.json"))) return true;
    const parent = path.dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

function prepare(directory, required = {}) {
  const packageJson = JSON.parse(fs.readFileSync(path.join(directory, "package.json"), "utf8"));
  const dependencies = { ...packageJson.dependencies, ...packageJson.devDependencies };
  const names = Object.keys({ ...required, ...dependencies });
  const missing = names.filter(name => !packageExists(name, directory));
  const additions = missing.filter(name => !Object.hasOwn(dependencies, name));
  const label = path.relative(REPO, directory) || ".";
  if (!missing.length) {
    console.log(`[ready] ${label}: declared packages are available`);
    return;
  }
  if (CHECK_ONLY) {
    console.error(`[missing] ${label}: ${missing.join(", ")}`);
    process.exitCode = 1;
    return;
  }
  console.log(`[install] ${label}: installing declared npm dependencies`);
  const result = npmCommand(["install", "--include=dev", "--no-audit", "--no-fund",
    ...additions.map(name => name + "@" + required[name])], directory);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`npm install failed in ${label}`);
  const unresolved = names.filter(name => !packageExists(name, directory));
  if (unresolved.length) throw new Error(`Still missing in ${label}: ${unresolved.join(", ")}`);
}

function initialize(directory, required) {
  if (Number(process.versions.node.split(".")[0]) !== 26) {
    throw new Error('Node.js 26 is required, found ' + process.version);
  }
  if (!fs.existsSync(path.join(directory, "package.json"))) throw new Error("Missing package.json in " + directory);
  prepare(directory, required);
  if (directory !== SHARED) prepare(SHARED);
}

module.exports = { initialize };
if (require.main === module) {
  const project = process.argv.indexOf("--project");
  const directory = project < 0 ? process.cwd() : path.resolve(REPO, process.argv[project + 1]);
  initialize(directory);
}
