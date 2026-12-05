'use strict';

const vscode = require('vscode');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { StringDecoder } = require('node:string_decoder');
const routing = require('./router');
const { localAnswer } = require('./local-model');

const modes = new Set(['auto', 'coding', 'review', 'automation']);
const name = 'Workbench Task Router';

function execute(command, args, { cwd, output, job }) {
  return new Promise((resolve, reject) => {
    const proc = spawn(command, args, { cwd, shell: false, detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'] });
    if (job) job.child = proc;
    let captured = '';
    for (const stream of [proc.stdout, proc.stderr]) {
      const decoder = new StringDecoder('utf8');
      const append = text => {
        if (!text) return;
        captured = (captured + text).slice(-200000);
        output?.(text);
      };
      stream.on('data', bytes => append(decoder.write(bytes)));
      stream.on('end', () => append(decoder.end()));
    }
    proc.on('error', reject);
    proc.on('close', code => {
      if (job) job.child = null;
      if (code === 0) resolve(captured.trim());
      else reject(new Error(captured.trim() || `Command stopped (exit ${code ?? 'signal'}).`));
    });

  });
}

class RouterView {
  constructor(context) {
    this.context = context;
    this.output = vscode.window.createOutputChannel(name);
    this.job = null;
    this.draft = null;
    this.buffer = '';
    this.status = 'Ready';
    this.route = null;
    this.history = [];
    context.subscriptions.push(this.output);
  }

  resolveWebviewView(view) {
    this.view = view;
    const resource = filename => view.webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, filename));
    view.webview.options = { enableScripts: true, localResourceRoots: [this.context.extensionUri] };
    const nonce = randomBytes(24).toString('hex');
    view.webview.html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${view.webview.cspSource}; script-src 'nonce-${nonce}';">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <link rel="stylesheet" href="${resource('view.css')}">
      <script nonce="${nonce}" src="${resource('view.js')}" defer></script></head>
      <body><form id="task-form">
      <label for="task">Task</label><textarea id="task" required rows="5" maxlength="12000" placeholder="Describe what you want to change or investigate."></textarea>
      <label for="mode">Workflow</label><select id="mode"><option value="auto">Choose automatically</option>
      <option value="coding">Coding</option><option value="review">Review</option>
      <option value="automation">Hermes workflow</option></select>
      <div class="actions"><button id="run" type="submit">Run task</button><button type="button" id="stop" class="secondary" hidden>Stop</button></div>
      </form>
      <div class="panel" aria-live="polite"><p id="status">Ready</p><p id="route" hidden></p>
      <pre id="transcript" aria-label="Task output" hidden></pre>
      <button type="button" id="logs" class="secondary">Open full output</button></div>
      <details><summary>Setup</summary><p>Configure a loopback model for text answers or connect your own coding, review, and automation runners.</p>
      <button type="button" id="settings" class="secondary">Open User Settings</button></details>
      <details><summary>Cloud handoff</summary><p>Build a draft from the task and evidence you paste here. This action keeps it on this Mac.</p>
      <label for="provider">Destination</label><select id="provider"><option value="auto">Choose automatically</option><option value="codex">Codex</option><option value="claude">Claude Code</option></select>
      <label for="evidence">Evidence to include</label><textarea id="evidence" rows="3" maxlength="40000"></textarea>
      <button type="button" id="draft" class="secondary">Prepare draft</button>
      <div id="draft-box" hidden><p id="draft-info"></p><pre id="payload" aria-label="Exact cloud handoff payload"></pre>
      <button type="button" id="copy" class="secondary">Review and copy</button>
      <button type="button" id="open-provider" class="secondary" hidden>Open provider terminal</button></div></details>
      <section class="panel" id="history-panel" hidden><h2>Recent runs</h2><ul id="history"></ul></section>
      </body></html>`;
    const receive = view.webview.onDidReceiveMessage(async message => {
      try { await this.handle(message); }
      catch (error) { this.status = error.message.split('\n').at(-1).slice(0, 300); this.refresh(); }
    });
    view.onDidDispose(() => {
      receive.dispose();
      this.view = null;
    });
  }

  refresh() {
    this.view?.webview.postMessage({ type: 'state', status: this.status, route: this.route,
      output: this.buffer, busy: Boolean(this.job), draft: this.draft, history: this.history });
  }

  append(text) {
    this.output.append(text);
    this.buffer = (this.buffer + text).slice(-14000);
    this.refresh();
  }

  async project() {
    if (!vscode.workspace.isTrusted || vscode.env.remoteName) {
      throw new Error('Use a trusted local desktop workspace for this task.');
    }
    const folders = vscode.workspace.workspaceFolders?.filter(folder => folder.uri.scheme === 'file') || [];
    if (!folders.length) throw new Error('Open a workspace folder first.');
    if (folders.length === 1) return folders[0].uri.fsPath;
    const choice = await vscode.window.showQuickPick(folders.map(folder => ({
      label: folder.name, description: folder.uri.fsPath
    })), { placeHolder: 'Select the project for this task' });
    return choice?.description;
  }

  settings() {
    const config = vscode.workspace.getConfiguration('workbenchRouter');
    const user = (key, fallback) => config.inspect(key)?.globalValue ?? fallback;
    return {
      adapters: user('adapters', {}), providerTerminals: user('providerTerminals', {}),
      localEndpoint: user('localEndpoint', ''), localModel: user('localModel', ''),
      localKeyEnv: user('localKeyEnv', '')
    };
  }

  async run(message) {
    if (this.job) return;
    const task = routing.taskText(message.task);
    const mode = modes.has(message.mode) ? message.mode : 'auto';
    const job = { child: null, cancelled: false, abort: new AbortController() };
    this.job = job;
    this.buffer = '';
    this.route = null;
    this.status = 'Choosing a local route…';
    this.refresh();
    try {
      const project = await this.project();
      if (!project || job.cancelled) { this.status = 'Cancelled'; return; }
      const settings = this.settings();
      this.route = routing.selectRoute(task, mode, settings, project);
      const { run, check, ...display } = this.route;
      this.route = display;
      this.append(`\n${display.engine} · ${display.model || 'adapter model'} · ${display.role}\n${project}\n\n`);
      this.status = display.mode === 'answer' ? 'Waiting for the local model…' : 'Running configured adapter…';
      this.refresh();
      if (display.mode === 'answer') {
        this.append(await localAnswer(settings, task, job.abort.signal));
        this.status = 'Completed · text response';
      } else {
        await execute(run.command, run.args, { cwd: project, job, output: text => this.append(text) });
        if (job.cancelled) return;
        if (check) {
          this.status = 'Running configured verification…';
          this.refresh();
          await execute(check.command, check.args, { cwd: project, job, output: text => this.append(text) });
        }
        this.status = check ? 'Completed · configured check passed' : 'Adapter completed';
      }
      if (job.cancelled) this.status = 'Stop requested';
    } catch (error) {
      if (job.cancelled) this.status = 'Stop requested';
      else {
        this.append(`\n${error.message.slice(-500)}\n`);
        this.status = 'Run failed. See the output for details.';
      }
    } finally {
      if (this.route) {
        this.history.unshift({ route: `${this.route.engine} · ${this.route.model}`, status: this.status });
        this.history = this.history.slice(0, 8);
      }
      this.job = null;
      this.refresh();
    }
  }

  stop() {
    const job = this.job;
    if (!job) return;
    job.cancelled = true;
    job.abort.abort();
    this.status = 'Stopping…';
    if (job.child?.pid) {
      try { process.kill(process.platform === 'win32' ? job.child.pid : -job.child.pid, 'SIGINT'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
      const child = job.child;
      setTimeout(() => {
        if (job.child !== child) return;
        try { process.kill(process.platform === 'win32' ? child.pid : -child.pid, 'SIGTERM'); } catch { /* process already exited */ }
      }, 5000).unref();
    }
    this.refresh();
  }

  async prepare(message) {
    if (!await this.project()) return;
    this.draft = routing.makeHandoff(message.task, message.evidence, message.provider);
    this.refresh();
  }

  async copy() {
    const draft = this.draft;
    if (!draft) return;
    const answer = await vscode.window.showWarningMessage(`Approve this exact draft for ${draft.provider === 'codex' ? 'Codex' : 'Claude Code'}?`,
      { modal: true, detail: `${draft.bytes} bytes. SHA-256 ${draft.hash}. Approval copies the reviewed text only. You decide when to submit it in the provider client.` }, 'Approve and copy');
    if (answer !== 'Approve and copy' || this.draft !== draft) return;
    const dir = path.join(os.homedir(), '.workbench-task-router');
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    await fs.appendFile(path.join(dir, 'decisions.jsonl'), JSON.stringify({
      timestamp: new Date().toISOString(), destination: draft.provider === 'claude' ? 'claude-code' : draft.provider,
      bytes: draft.bytes, sha256: draft.hash, decision: 'approved', sent: false,
      billing: 'subscription_to_be_verified', cost_estimate: null
    }) + '\n', { mode: 0o600 });
    await vscode.env.clipboard.writeText(draft.payload);
    draft.approved = true;
    this.refresh();
    vscode.window.showInformationMessage('Approved draft copied. No model request was sent.');
  }

  async openProvider() {
    const draft = this.draft;
    if (!draft?.approved || !vscode.workspace.isTrusted || vscode.env.remoteName) return;
    const codex = draft.provider === 'codex';
    const spec = routing.commandSpec(this.settings().providerTerminals?.[draft.provider]);
    await fs.access(spec.command);
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'local-ai-provider-'));
    const terminal = vscode.window.createTerminal({
      name: codex ? 'Codex · approved handoff' : 'Claude Code · approved handoff',
      cwd, shellPath: spec.command, shellArgs: spec.args
    });
    terminal.show();
    vscode.window.showInformationMessage('Provider opened in an empty folder. Check the account before pasting or submitting.');
  }

  async handle(message) {
    switch (message?.type) {
      case 'ready': return this.refresh();
      case 'run': return this.run(message);
      case 'stop': return this.stop();
      case 'output': return this.output.show(true);
      case 'settings': return vscode.commands.executeCommand('workbench.action.openSettings', '@ext:shtrived.workbench-task-router');
      case 'draft': return this.prepare(message);
      case 'copy': return this.copy();
      case 'open-provider': return this.openProvider();
      default: return;
    }
  }
}

let view;
function activate(context) {
  view = new RouterView(context);
  context.subscriptions.push(vscode.window.registerWebviewViewProvider('workbenchRouter.tasks', view,
    { webviewOptions: { retainContextWhenHidden: true } }));
  context.subscriptions.push(vscode.commands.registerCommand('workbenchRouter.open',
    () => vscode.commands.executeCommand('workbenchRouter.tasks.focus')));
}

function deactivate() { view?.stop(); }

module.exports = { activate, deactivate, RouterView };
