# Workbench Task Router

[![MIT license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Extension checks](https://github.com/shtrived/workbench-task-router/actions/workflows/ci.yml/badge.svg)](https://github.com/shtrived/workbench-task-router/actions/workflows/ci.yml)

Workbench Task Router is a VS Code extension for developers who use more than one coding agent. Describe the task in one panel. The extension picks a configured workflow, shows the runner it selected, and brings the output back into the editor.

## Why I built it

I had OpenCode for repo work, Hermes for repeatable workflows, and Codex and Claude Code for a second opinion. I liked having those options. What wore me down was deciding which tool to open, which model to pick, and how to carry the task and its test results into the next session while I was trying to think about the code.

That became a privacy problem as well as a workflow problem. I wanted to use models running on my Mac Studio for code and prompts I intended to keep local. When I wanted help from a cloud model, I wanted to see exactly what I was choosing to share. I built this extension to give those decisions a consistent place in VS Code.

## What it does

| Workflow | What happens |
| --- | --- |
| **Coding** | Runs your configured coding adapter and optionally runs a verification command after it succeeds. |
| **Review** | Uses a separate reviewer adapter, so review can have different tools and permissions from implementation. |
| **Automation** | Uses your procedural or repeatable-work adapter. Automatic routing recognizes requests such as drafting a runbook. |
| **Local text answer** | Calls an OpenAI-compatible HTTP endpoint on loopback. It sends the prompt and model ID, with no workspace files or tools. |
| **Cloud handoff** | Prepares a draft from the task and evidence you paste. You review the exact text, approve copying it, and can open a Codex or Claude Code terminal in an empty directory. You submit it yourself. |

```mermaid
flowchart TD
    U["Task entered in VS Code"] --> R["Workbench Task Router"]
    R -->|"Coding, review, or automation"| A["User-configured runner"]
    A --> C["Optional verification command"]
    R -->|"No runner for this workflow"| L["Loopback model · text response"]
    R -->|"Explicit handoff"| H["Review exact text, approve, copy"]
    H --> T["Optional provider terminal · manual submission"]
    C --> O["Output in VS Code"]
    L --> O
```

Automatic routing uses an inspectable intent classifier. Configure the model, skill, and runner for each workflow. You can override the workflow when the intent is ambiguous. The panel shows its choice and keeps it for that run.

## Get started

1. Download the `.vsix` from the [latest release](https://github.com/shtrived/workbench-task-router/releases/latest).
2. In desktop VS Code, choose **Extensions → … → Install from VSIX…**, or run `code --install-extension workbench-task-router.vsix`.
3. Open a trusted local workspace and run **Workbench Task Router: Open** from the Command Palette.
4. Under **Setup**, open User Settings and configure a loopback model or one of your runners.

### Start with a local model

Use the exact model ID already served by your local OpenAI-compatible endpoint. For example, add this to **User** `settings.json`, replacing the model ID:

```json
{
  "workbenchRouter.localEndpoint": "http://127.0.0.1:11434/v1",
  "workbenchRouter.localModel": "your-local-model"
}
```

For an authenticated endpoint, set `workbenchRouter.localKeyEnv` to the **name** of an environment variable available to VS Code. Store the token outside VS Code settings. The built-in client accepts an HTTP loopback address and rejects redirects.

### Bring your own harness

A runner is an absolute executable path and an argument array. Write the arguments for your installed version. The extension starts the runner in the chosen workspace without wrapping it in a shell. Whole-argument placeholders are `{task}`, `{workspace}`, `{role}`, `{model}`, and `{skill}`. Each adapter needs a `{task}` argument. Optional verification uses a separate command.

The [settings example](examples/settings.jsonc) shows OpenCode for coding, a separate reviewer, Hermes for automation, and provider terminals for manual handoffs. Configure the native harnesses and permissions first. For private work, verify that your local runner uses the intended endpoint and egress policy.

### Try a task

> Fix the rounding bug in the invoice subtotal, and keep the existing tests intact.

Keep **Choose automatically** selected and click **Run task**. With a coding adapter configured, you’ll see the runner it chose and the result of the optional verification command. With only a loopback endpoint configured, you’ll get a text answer and the workspace will stay untouched.

## Privacy and scope

- The extension contains no telemetry uploader and never submits a cloud handoff. The built-in client sends its request to the configured loopback endpoint.
- Configured adapters run as your user. Their tool permissions, network access, and billing depend on the runner and its environment. Use a process sandbox or an isolated network when you need enforced offline execution.
- Handoff approval records the payload hash, destination, and byte count in a local decision log. It does not store the payload in that log. The credential-pattern check is a review aid. Read every draft before sharing it.
- This is an early release for trusted local desktop workspaces. Remote extension hosts and browser VS Code are outside the current scope. The automated test matrix covers macOS and Linux.

## Develop and test

```sh
git clone https://github.com/shtrived/workbench-task-router.git
cd workbench-task-router
npm run check
npm test
npm run package
```

There are no npm runtime dependencies. Tests use Node’s built-in test runner and synthetic loopback fixtures. Packaging uses Python 3’s standard library. Run `integration/run-vscode-smoke.sh` for an isolated desktop smoke test with a fake local model and adapter. Set `CODE_BIN` to your VS Code CLI path if `code` is missing from your shell.

## Contributing

Adapter examples, accessibility improvements, and reproducible routing or security reports are welcome. See [Contributing](CONTRIBUTING.md) and [Security](SECURITY.md).

[MIT](LICENSE) · Sid Trivedi
