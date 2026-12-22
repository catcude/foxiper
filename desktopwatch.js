// Tells the app whether any program window is open (not minimized) or only the desktop is showing.
// watchWindows(cb): cb(true) when a window is open, cb(false) when only the desktop shows. Called when it changes.
// Returns stop(). Windows and Mac only; elsewhere it reports "desktop" and never changes.
// ponytail: any visible window over 100x100 counts, even one that doesn't cover her; check position too if that annoys.
const { spawn, execFile } = require('child_process');

// Windows: one long-running PowerShell counts real top-level windows once a second.
const PS = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public class W {
  delegate bool P(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct R { public int L, T, Rt, B; }
  [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  public static int Count(uint me) {
    int n = 0;
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      int cloaked; DwmGetWindowAttribute(h, 14, out cloaked, 4);
      R r; GetWindowRect(h, out r);
      if (pid != me && IsWindowVisible(h) && !IsIconic(h) && cloaked == 0 && GetWindowTextLength(h) > 0
          && (GetWindowLong(h, -20) & 0x80) == 0 && r.Rt - r.L > 100 && r.B - r.T > 100) n++;
      return true;
    }, IntPtr.Zero);
    return n;
  }
}
"@
while (Get-Process -Id __PID__ -ErrorAction SilentlyContinue) { [Console]::Out.WriteLine([W]::Count(__PID__)); [Console]::Out.Flush(); Start-Sleep -Milliseconds 1000 }
`;

// Mac: ask CoreGraphics for the windows on screen. Needs no permission. Layer 0 = normal app windows
// (the desktop, Dock and menu bar are other layers).
const JXA = `function run(a) {
  ObjC.import('CoreGraphics');
  const l = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(17, 0)));
  return String(l.filter(w => w.kCGWindowLayer === 0 && w.kCGWindowOwnerPID !== +a[0] && w.kCGWindowAlpha > 0
    && w.kCGWindowBounds.Width > 100 && w.kCGWindowBounds.Height > 100).length);
}`;

function watchWindows(cb) {
  let last = null, stopped = false, proc = null, timer = null;
  const report = n => { const open = n > 0; if (open !== last) { last = open; cb(open); } };
  if (process.platform === 'win32') {
    proc = spawn('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS.replace(/__PID__/g, process.pid)],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let buf = '';
    proc.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const n = parseInt(buf.slice(0, i), 10); buf = buf.slice(i + 1); if (!isNaN(n)) report(n); } });
    proc.on('error', () => {});
  } else if (process.platform === 'darwin') {
    let busy = false;
    const poll = () => {
      if (busy || stopped) return; busy = true;
      execFile('osascript', ['-l', 'JavaScript', '-e', JXA, String(process.pid)], { timeout: 5000 }, (err, out) => { busy = false; if (!err && !stopped) report(parseInt(out, 10) || 0); });
    };
    timer = setInterval(poll, 1500); poll();
  }
  return () => { stopped = true; clearInterval(timer); if (proc) proc.kill(); };
}

module.exports = { watchWindows };
