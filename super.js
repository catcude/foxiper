// Super Foxiper: hands a request to Codex (the `codex` command-line tool, already signed in on this Mac) and
// streams its answer back as if Foxiper said it. Codex works inside the Foxiper/projects folder only
// (workspace-write sandbox), so everything it builds lands where Foxiper can read it.
const { spawn } = require('child_process');
const path = require('path');

const PERSONA = `You are the builder behind Foxiper, a friendly desktop assistant. The person writing to you is not a programmer.
- Work only inside the current folder. Give each new project its own subfolder with a short, plain name.
- When you build or change a project, keep a SUMMARY.md in its folder with these sections: "## What it is", "## Status" (what works now), "## What I need from you" (decisions or questions for her, or "Nothing"), "## Next". Foxiper reads these to keep her up to date.
- Reply in short, warm, plain language, as Foxiper would. No jargon, no code in your replies unless she asks. Say what you built, how to open or use it, and anything she needs to do.`;

// Is this the kind of request the everyday Qwen model should hand over? Words for "make a thing" plus a thing that is software.
// ponytail: a keyword guess; Foxiper's prompt also tells the model to suggest Super Foxiper, which catches what this misses
const MAKE = /\b(build|make|create|write|code|develop|program|automate|set ?up|install|scrape|deploy|refactor|debug)\b/i;
const SOFT = /\b(app|apps|application|website|web ?site|web ?page|program|script|tool|game|bot|plugin|extension|database|api|scraper|dashboard|software|repo|repository|backend|frontend|server|spreadsheet macro|automation|pipeline)\b/i;
const looksComplex = t => { const s = String(t); return !/^\s*\//.test(s) && ((MAKE.test(s) && SOFT.test(s)) || /\b(install|git clone|fix (?:the|my) (?:code|bug|app))\b/i.test(s)); };

function buildArgs({ projects, sessionId, prompt, network = true, sandbox = 'workspace-write', model = '' }) {
  return ['exec', '--json', '--skip-git-repo-check', '--sandbox', sandbox, '-C', projects,
    ...(network ? ['-c', 'sandbox_workspace_write.network_access=true'] : []), ...(model ? ['-m', model] : []),
    ...(sessionId ? ['resume', sessionId] : []), prompt];
}

// Run through a login shell so Codex finds the user's PATH and sign-in. Some
// ChatGPT desktop installs bundle Codex without exposing the `codex` alias to
// GUI-launched shells, so fall back to that bundled executable when present.
const bundledCodex = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';
const viaShell = args => ['/bin/zsh', ['-lic', `if command -v codex >/dev/null 2>&1; then exec codex "$@"; elif [ -x '${bundledCodex}' ]; then exec '${bundledCodex}' "$@"; else echo 'Codex CLI not found in PATH or ChatGPT.app.' >&2; exit 127; fi`, 'codex', ...args]];

// One line of Codex's JSON output -> { kind: 'session'|'say'|'step'|'fail', ... } or null. Tolerant: unknown shapes are ignored.
function readEvent(line) {
  let e; try { e = JSON.parse(line); } catch { return null; }
  if (!e || typeof e !== 'object') return null;
  const it = e.item || {};
  if (e.type === 'thread.started' && e.thread_id) return { kind: 'session', id: e.thread_id };
  if (e.type === 'item.completed' && it.type === 'agent_message' && it.text) return { kind: 'say', text: String(it.text) };
  if (e.type === 'item.started' || e.type === 'item.completed') {
    if (it.type === 'command_execution' && e.type === 'item.started') return { kind: 'step', text: '⚙ ' + String(it.command || 'working').replace(/^(?:\/bin\/)?(?:ba|z)?sh -l?c\s+/, '').replace(/^['"]|['"]$/g, '').slice(0, 90) };
    if (it.type === 'file_change' && e.type === 'item.completed') return { kind: 'step', text: '📝 changing files' };
    if (it.type === 'web_search' && e.type === 'item.started') return { kind: 'step', text: '🔎 looking something up' };
    if (it.type === 'mcp_tool_call' && e.type === 'item.started') return { kind: 'step', text: '🔧 using a tool' };
    if (it.type === 'reasoning' && e.type === 'item.started') return { kind: 'step', text: '🤔 thinking it through' };
  }
  if (e.type === 'turn.failed' || e.type === 'error') return { kind: 'fail', text: String(e.message || (e.error && (e.error.message || e.error)) || 'Codex stopped with an error.') };
  return null;
}

// Runs one request. Resolves { sessionId, reply }; rejects with a plain-language message.
// config: { projects, sessionId, network, sandbox, model, env }. spawnFn is swappable for tests.
function runSuper(text, { projects, sessionId, network, sandbox, model, persona = PERSONA, env = {}, onSay = () => {}, onStep = () => {}, onProc = () => {}, spawnFn = spawn, launch = viaShell, timeoutMs = 30 * 60 * 1000 }) {
  const prompt = sessionId ? text : `${persona}\n\nHer request:\n${text}`;
  const [cmd, args] = launch(buildArgs({ projects, sessionId, prompt, network, sandbox, model }));
  return new Promise((resolve, reject) => {
    const p = spawnFn(cmd, args, { cwd: projects, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    onProc(p);
    let buf = '', err = '', sid = sessionId, failed = '', timedOut = false;
    const said = [];
    const timer = setTimeout(() => { timedOut = true; p.kill(); }, timeoutMs);
    const line = l => {
      const ev = readEvent(l.trim()); if (!ev) return;
      if (ev.kind === 'session') sid = ev.id;
      else if (ev.kind === 'say') { onSay((said.length ? '\n\n' : '') + ev.text); said.push(ev.text); }
      else if (ev.kind === 'step') onStep(ev.text);
      else failed = ev.text;
    };
    p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1); } });
    p.stderr.on('data', d => { err = (err + d).slice(-2000); });
    p.on('error', e => { clearTimeout(timer); reject(new Error(e.code === 'ENOENT' ? codexMissing : e.message)); });
    p.on('close', (code, signal) => {
      clearTimeout(timer); if (buf.trim()) line(buf);
      if (timedOut) return reject(Object.assign(new Error('That was taking too long (30 minutes), so I stopped it. Try asking for a smaller piece.'), { sessionId: sid }));
      if (signal) return resolve({ sessionId: sid, reply: said.join('\n\n') || 'Stopped.', stopped: true });
      if (code !== 0 && !said.length) {
        const gist = failed || err.split('\n').filter(Boolean).pop() || `Codex exited with code ${code}.`;
        return reject(Object.assign(new Error(/login|auth|sign.?in|unauthor|401/i.test(gist) ? `Codex isn't signed in. Open Terminal and run: codex login\n(${gist})` : /command not found|not found: codex/i.test(gist + err) ? codexMissing : gist), { sessionId: null }));
      }
      resolve({ sessionId: sid, reply: said.join('\n\n') || '✅ Done.' });
    });
  });
}
const codexMissing = "Codex isn't installed on this Mac yet. In Terminal, run: npm install -g @openai/codex  then: codex login";

// Is `codex` there? Resolves true/false.
function codexAvailable({ spawnFn = spawn, launch = viaShell } = {}) {
  return new Promise(resolve => {
    const [cmd, args] = launch(['--version']);
    let p; try { p = spawnFn(cmd, args, { stdio: 'ignore' }); } catch { return resolve(false); }
    const t = setTimeout(() => { p.kill(); resolve(false); }, 15000);
    p.on('error', () => { clearTimeout(t); resolve(false); });
    p.on('close', code => { clearTimeout(t); resolve(code === 0); });
  });
}

module.exports = { runSuper, codexAvailable, looksComplex, buildArgs, readEvent, codexMissing, PERSONA };
