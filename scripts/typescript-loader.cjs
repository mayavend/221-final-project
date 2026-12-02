/* eslint-disable @typescript-eslint/no-require-imports -- Webpack loads this function as a CommonJS loader. */
const ts = require("typescript");

module.exports = function typescriptLoader(source) {
  return ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    fileName: this.resourcePath,
  }).outputText;
};
