const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const NAME = 'Foxiper Real Estate';

// LaunchServices reuses the app's single instance, including a background window.
async function openRealEstate({ home = os.homedir(), exists = fs.existsSync, run = execFile } = {}) {
  const appPath = [path.join(home, 'Applications', `${NAME}.app`), `/Applications/${NAME}.app`].find(exists);
  if (!appPath) return { ok: false, error: 'Foxiper Real Estate needs to be installed. Double-click install-real-estate.command in the Foxiper code folder, then try this button again.' };
  try {
    await new Promise((resolve, reject) => {
      run('/usr/bin/open', ['-a', appPath], { timeout: 15000 }, error => error ? reject(error) : resolve());
    });
    return { ok: true };
  } catch {
    return { ok: false, error: 'Foxiper Real Estate could not open. Run install-real-estate.command in the Foxiper code folder to repair the installation.' };
  }
}

module.exports = { openRealEstate };
