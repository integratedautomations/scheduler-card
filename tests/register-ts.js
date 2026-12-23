// lets node's test runner load the card's TypeScript modules directly
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

require.extensions['.ts'] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: 'commonjs', target: 'es2020', esModuleInterop: true, experimentalDecorators: true },
  });
  module._compile(outputText, filename);
};

exports.load = file => require(path.join(__dirname, '../src', file));
