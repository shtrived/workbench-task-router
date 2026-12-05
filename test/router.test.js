'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { classify, commandSpec, makeHandoff, selectRoute, taskText } = require('../router');

test('instruction intent routes review, implementation and repeatable workflows', () => {
  assert.equal(classify('Review the fix before merging'), 'review');
  assert.equal(classify('Fix weekly report generation'), 'coding');
  assert.equal(classify('Draft a weekly runbook'), 'automation');
  assert.equal(classify('Draft a runbook', 'coding'), 'coding');
  assert.equal(classify('Explain this stack'), 'coding');
});

test('task validation accepts multiline text and rejects empty, oversized and NUL-filled input', () => {
  assert.equal(taskText('  first\nsecond  '), 'first\nsecond');
  for (const value of ['', '   ', null, 'x\x00y', 'a'.repeat(12001)]) {
    assert.throws(() => taskText(value));
  }
});

test('adapter substitution preserves shell metacharacters as a single argument', () => {
  const prompt = '$(touch unsafe); --foo\nnext line';
  const spec = { command: process.execPath, args: ['run', '--', '{task}'] };
  assert.deepEqual(commandSpec(spec, { '{task}': prompt }, true), {
    command: process.execPath, args: ['run', '--', prompt]
  });
  assert.throws(() => commandSpec({ command: 'runner', args: ['{task}'] }, {}, true), /absolute/);
  assert.throws(() => commandSpec({ command: process.execPath, args: ['inline={task}'] }, {}, true), /whole-argument/);
  assert.throws(() => commandSpec({ command: process.execPath, args: ['{workspace}'] }), /No value/);
});

test('adapter binds the workflow, model, skill and verification separately', () => {
  const adapter = {
    command: process.execPath, args: ['{workspace}', '{model}', '{skill}', '{role}', '{task}'],
    model: 'coding-model', skill: 'debug', check: { command: process.execPath, args: ['--test'] }
  };
  const route = selectRoute('Fix a bug', 'auto', { adapters: { coding: adapter } }, 'workspace with spaces');
  assert.equal(route.mode, 'adapter');
  assert.deepEqual(route.run.args, ['workspace with spaces', 'coding-model', 'debug', 'coding', 'Fix a bug']);
  assert.deepEqual(route.check.args, ['--test']);
});

test('fallback describes text mode and requires full local settings', () => {
  assert.throws(() => selectRoute('Review this', 'auto', {}, 'repo'), /review adapter/);
  const route = selectRoute('Review this', 'auto', {
    localEndpoint: 'http://127.0.0.1:11434/v1', localModel: 'test'
  }, 'repo');
  assert.equal(route.mode, 'answer');
  assert.equal(route.run, undefined);
  assert.equal(route.role, 'review');
});

test('handoff binds the exact UTF-8 payload and picks a provider without sending', () => {
  const { createHash } = require('node:crypto');
  const draft = makeHandoff('Review an assertion', 'Failure résumé', 'auto');
  assert.equal(draft.provider, 'claude');
  assert.equal(makeHandoff('Fix a test', '', 'auto').provider, 'codex');
  assert.equal(draft.bytes, Buffer.byteLength(draft.payload));
  assert.equal(draft.hash, createHash('sha256').update(draft.payload).digest('hex'));
  assert.throws(() => makeHandoff('Task', 'password=sampleSecretValue123', 'codex'), /credential/);
  assert.throws(() => makeHandoff('Task', '', 'external-service'), /Choose/);
});
