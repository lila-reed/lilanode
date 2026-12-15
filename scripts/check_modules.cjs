/** 按真实路径检查项目边界。依赖清单和额外允许的代码目录由调用方提供。 */
const fs = require('node:fs');
const path = require('node:path');
const { isBuiltin } = require('node:module');
const ts = require('typescript');

const SHARED = path.resolve(__dirname, '..');
const inside = (base, target) => target === base || target.startsWith(base + path.sep);

function checkProject(root, extra = [], validateEdge = () => {}) {
  const folders = [root, ...extra].map(dir => fs.realpathSync(dir));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const packages = { ...manifest.dependencies, ...manifest.devDependencies };
  const errors = [];
  let count = 0;

  function check(file, name) {
    const issue = reason => errors.push(path.relative(root, file) + ' → ' + name + ' ' + reason);
    if (isBuiltin(name)) return;
    if (!name.startsWith('.') && !path.isAbsolute(name)) {
      const pkg = name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/');
      if (!Object.hasOwn(packages, pkg)) issue('未在 package.json 声明');
      return;
    }
    const target = path.resolve(path.dirname(file), name);
    const candidates = [target, target.replace(/\.js$/, '.ts'), target + '.ts', target + '.js'];
    const actual = candidates.find(item => fs.statSync(item, { throwIfNoEntry: false })?.isFile());
    if (!actual) return issue('找不到文件');
    const real = fs.realpathSync(actual);
    if (!folders.some(folder => inside(folder, real))) return issue('跨项目引用');
    const relative = filePath => path.relative(root, filePath).split(path.sep).join('/');
    validateEdge(relative(file), relative(real), issue);
    if (inside(path.join(root, 'server/resources'), file) && !inside(path.join(root, 'server/resources'), real)) {
      issue('静态资源不可导入服务端文件');
    }
  }

  function inspect(file) {
    const text = fs.readFileSync(file, 'utf8');
    if (file.endsWith('.html')) {
      for (const [, url] of text.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)=["'](\/[^"']+)["']/gi)) {
        check(file, path.join(root, 'server/resources', url.split(/[?#]/)[0]));
      }
      return;
    }
    if (!/\.(?:[cm]?js|ts)$/.test(file)) return;
    count++;
    const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
    function visit(node) {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        if (node.moduleSpecifier) check(file, node.moduleSpecifier.text);
      } else if (ts.isCallExpression(node) && node.arguments.length && ts.isStringLiteralLike(node.arguments[0])) {
        const fn = node.expression.getText(tree);
        if (/^(?:import|require|REQUIRE|codexRequire)(?:\.resolve)?$/.test(fn)) check(file, node.arguments[0].text);
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }

  // 内置库由 checkShared 按自己的清单检查，避免再次遍历它及其 npm 依赖。
  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (file !== SHARED && entry.name !== 'node_modules') walk(file);
      } else if (/\.(?:[cm]?js|ts|html)$/.test(entry.name)) inspect(file);
    }
  }
  for (const dir of ['server', 'scripts']) walk(path.join(root, dir));
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('%s 已检查 %d 个源码文件及页面引用。', manifest.name, count);
}

/** 公共层内部也保持自底向上的依赖方向。 */
const layers = {
  contracts: [],
  utility: [],
  sqlite: ['utility', 'contracts'],
  llm_apis: [],
  model_access: ['sqlite', 'llm_apis'],
  agent_tools: ['contracts', 'utility', 'sqlite', 'llm_apis', 'model_access'],
};
function checkShared() {
  checkProject(SHARED, [], (source, target, issue) => {
    if (!source.startsWith('server/scripts/') || !target.startsWith('server/scripts/')) return;
    const layer = source.split('/')[2];
    const dependency = target.split('/')[2];
    if (layer !== dependency && !layers[layer]?.includes(dependency)) issue('公共组件反向引用');
  });
}
module.exports = { checkShared, checkProject };
if (require.main === module) checkShared();
