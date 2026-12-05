'use strict';

const vscode = acquireVsCodeApi();
const byId = id => document.getElementById(id);
const task = byId('task');
const send = type => vscode.postMessage({ type });
byId('task-form').addEventListener('submit', event => {
  event.preventDefault();
  vscode.postMessage({ type: 'run', task: task.value, mode: byId('mode').value });
});
byId('stop').addEventListener('click', () => send('stop'));
byId('logs').addEventListener('click', () => send('output'));
byId('settings').addEventListener('click', () => send('settings'));
byId('copy').addEventListener('click', () => send('copy'));
byId('open-provider').addEventListener('click', () => send('open-provider'));
byId('draft').addEventListener('click', () => vscode.postMessage({
  type: 'draft', task: task.value, evidence: byId('evidence').value, provider: byId('provider').value
}));
window.addEventListener('message', ({ data }) => {
  if (data.type !== 'state') return;
  byId('status').textContent = data.status;
  byId('run').disabled = data.busy;
  byId('stop').hidden = !data.busy;
  byId('route').hidden = !data.route;
  byId('route').textContent = data.route ?
    `${data.route.engine} · ${data.route.model || 'adapter model'}\n${data.route.skill ? `Skill: ${data.route.skill}\n` : ''}${data.route.reason}` : '';
  const output = byId('transcript');
  const atBottom = output.scrollHeight - output.scrollTop <= output.clientHeight + 32;
  output.hidden = !data.output;
  output.textContent = data.output;
  if (atBottom) output.scrollTop = output.scrollHeight;
  byId('draft-box').hidden = !data.draft;
  byId('draft-info').textContent = data.draft ? `${data.draft.provider === 'claude' ? 'Claude Code' : 'Codex'} · ${data.draft.bytes} bytes` : '';
  byId('payload').textContent = data.draft?.payload || '';
  byId('open-provider').hidden = !data.draft?.approved;
  const history = byId('history');
  byId('history-panel').hidden = !data.history.length;
  history.replaceChildren(...data.history.map(run => {
    const li = document.createElement('li');
    li.textContent = `${run.route} — ${run.status}`;
    return li;
  }));
});
send('ready');
