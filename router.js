'use strict';

const path = require('node:path');
const { createHash } = require('node:crypto');

const workflows = new Set(['coding', 'review', 'automation']);
const cloud = new Set(['codex', 'claude']);
const placeholders = new Set(['{task}', '{workspace}', '{model}', '{skill}', '{role}']);

function taskText(value) {
  if (typeof value !== 'string' || !value.trim() || value.includes('\x00') || value.length > 12000) {
    throw new Error('Enter a task between 1 and 12,000 characters.');
  }
  return value.trim();
}

function classify(task, choice = 'auto') {
  if (workflows.has(choice)) return choice;
  if (choice !== 'auto') throw new Error('Unknown workflow.');
  if (/^\s*(review|audit|critique|assess)\b/i.test(task)) return 'review';
  if (/\b(fix|implement|refactor|patch|rename|add)\b/i.test(task)) return 'coding';
  if (/\b(recurring|repeatable|daily|weekly|runbook|checklist|automation)\b/i.test(task)) return 'automation';
  if (/\b(review|audit|critique|assess)\b/i.test(task)) return 'review';
  return 'coding';
}

function commandSpec(spec, values = {}, requireTask = false) {
  if (!spec || typeof spec.command !== 'string' || !path.isAbsolute(spec.command) || spec.command.includes('\x00')) {
    throw new Error('Configure an absolute executable path for this adapter in User Settings.');
  }
  if (!Array.isArray(spec.args) || spec.args.length > 100 || spec.args.some(arg =>
    typeof arg !== 'string' || arg.includes('\x00') || arg.length > 12000)) {
    throw new Error('Adapter arguments must be an array of strings.');
  }
  if (requireTask && !spec.args.includes('{task}')) throw new Error('The adapter needs a whole-argument {task} placeholder.');
  const args = spec.args.map(arg => {
    if (!placeholders.has(arg)) return arg;
    if (typeof values[arg] !== 'string' || values[arg].includes('\x00')) {
      throw new Error(`No value is available for adapter argument ${arg}.`);
    }
    return values[arg];
  });
  return { command: spec.command, args };
}

function selectRoute(task, choice, settings, workspace) {
  const role = classify(task, choice);
  const adapter = settings.adapters?.[role];
  if (!adapter) {
    if (!settings.localEndpoint || !settings.localModel) {
      throw new Error(`Set a ${role} adapter or configure both a local endpoint and model in User Settings.`);
    }
    return { role, engine: 'Local model', model: settings.localModel, mode: 'answer',
      reason: 'Text response. No workspace files or tools are passed to the model.' };
  }
  const values = {
    '{task}': task, '{workspace}': workspace, '{role}': role,
    '{model}': adapter.model, '{skill}': adapter.skill
  };
  const run = commandSpec(adapter, values, true);
  return {
    role, engine: adapter.label || path.basename(adapter.command), model: adapter.model, skill: adapter.skill,
    mode: 'adapter', run,
    check: adapter.check ? commandSpec(adapter.check, { '{workspace}': workspace, '{role}': role }) : null,
    reason: 'Uses the user-configured adapter for this workflow.'
  };
}

function makeHandoff(task, evidence, provider) {
  if (provider === 'auto') provider = classify(task) === 'review' ? 'claude' : 'codex';
  if (!cloud.has(provider)) throw new Error('Choose Codex or Claude Code.');
  if (typeof evidence !== 'string' || evidence.length > 40000) throw new Error('Keep evidence below 40,000 characters.');
  const payload = `Task:\n${taskText(task)}\n\nEvidence explicitly supplied for this handoff:\n${evidence.trim() || '(none supplied)'}\n`;
  const obviousSecret = /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|\b(?:AKIA[A-Z0-9]{16}|(?:sk-|ghp_|gho_|github_pat_)[A-Za-z0-9_-]{16,})\b|(?:api[_-]?key|access[_-]?token|client[_-]?secret|password)\s*[:=]\s*['"]?[A-Za-z0-9_/-]{12,}/i;
  if (obviousSecret.test(payload)) throw new Error('Possible credential detected. Redact it and prepare a new draft.');
  return { provider, payload, bytes: Buffer.byteLength(payload), hash: createHash('sha256').update(payload).digest('hex') };
}

module.exports = { taskText, classify, commandSpec, selectRoute, makeHandoff };
