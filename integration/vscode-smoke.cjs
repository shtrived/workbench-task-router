'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const vscode = require('vscode');
const { RouterView } = require('../extension');

exports.run = async function run() {
  const extension = vscode.extensions.getExtension('shtrived.workbench-task-router');
  assert.ok(extension, 'VS Code discovered the extension');
  const fixture = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  assert.ok(fixture && process.env.WTR_SMOKE_RESULT && process.env.WTR_SMOKE_NODE,
    'Use a throwaway workspace and the smoke-test launcher.');
  const marker = path.join(fixture, 'synthetic-output.txt');
  const config = vscode.workspace.getConfiguration('workbenchRouter');
  const scope = vscode.ConfigurationTarget.Global;
  const server = http.createServer((_request, res) => {
    res.end(JSON.stringify({ choices: [{ message: { content: 'LOCAL VERIFIED' } }] }));
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  try {
    await extension.activate();
    await vscode.commands.executeCommand('workbenchRouter.open');
    const view = new RouterView({ subscriptions: [] });
    await config.update('localEndpoint', `http://127.0.0.1:${server.address().port}/v1`, scope);
    await config.update('localModel', 'synthetic', scope);
    await view.run({ task: 'Describe this synthetic case', mode: 'auto' });
    assert.match(view.status, /text response/, view.buffer);
    assert.match(view.buffer, /LOCAL VERIFIED/);
    const node = process.env.WTR_SMOKE_NODE;
    await config.update('adapters', { coding: {
      command: node,
      args: ['-e', 'require("node:fs").writeFileSync("synthetic-output.txt", process.argv[1])', '--', '{task}'],
      check: { command: node, args: ['-e', 'if (!require("node:fs").existsSync("synthetic-output.txt")) process.exit(1)'] }
    } }, scope);
    await view.run({ task: 'Fix the synthetic fixture', mode: 'auto' });
    assert.match(view.status, /configured check passed/, view.buffer);
    assert.equal(await fs.readFile(marker, 'utf8'), 'Fix the synthetic fixture');
    await view.prepare({ task: 'Review a synthetic change', evidence: 'Only the selected evidence', provider: 'auto' });
    assert.equal(view.draft.provider, 'claude');
    assert.match(view.draft.payload, /Only the selected evidence/);
    await fs.writeFile(process.env.WTR_SMOKE_RESULT, 'PASS: VS Code activation, loopback answer, adapter and check, local cloud draft\n');
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
};
