const fs = require("node:fs");
const ts = require("typescript");

// Executa os módulos do jogo no runner nativo do Node, sem gerar arquivos no projeto.
require.extensions[".ts"] = (module, filename) => {
    const result = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
        fileName: filename,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    });
    module._compile(result.outputText, filename);
};
