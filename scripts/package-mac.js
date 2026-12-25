const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const out = process.argv[2] || path.join(os.tmpdir(), 'foxiper-package');
const helper = path.join(root, 'native', 'voice-listener');
const iconset = path.join(os.tmpdir(), 'foxiper.iconset');
const icon = path.join(os.tmpdir(), 'foxiper.icns');
const stage = path.join(os.tmpdir(), 'foxiper-app-stage');

fs.mkdirSync(path.dirname(helper), { recursive: true });
execFileSync('/usr/bin/xcrun', ['swiftc', '-O', '-module-cache-path', path.join(os.tmpdir(), 'foxiper-swift-modules'), path.join(root, 'native', 'voice-listener.swift'), '-framework', 'AVFoundation', '-framework', 'Speech', '-o', helper], { stdio: 'inherit' });
fs.rmSync(iconset, { recursive: true, force: true });
fs.mkdirSync(iconset, { recursive: true });
for (const size of [16, 32, 128, 256, 512]) {
  execFileSync('/usr/bin/sips', ['-z', String(size), String(size), path.join(root, 'assets', 'icon.png'), '--out', path.join(iconset, `icon_${size}x${size}.png`)], { stdio: 'ignore' });
}
for (const [size, double] of [[16, 32], [32, 64], [128, 256], [256, 512], [512, 1024]]) {
  const src = path.join(os.tmpdir(), `foxiper-icon-${double}.png`);
  if (double === 64 || double === 1024) execFileSync('/usr/bin/sips', ['-z', String(double), String(double), path.join(root, 'assets', 'icon.png'), '--out', src], { stdio: 'ignore' });
  else fs.copyFileSync(path.join(iconset, `icon_${double}x${double}.png`), src);
  fs.copyFileSync(src, path.join(iconset, `icon_${size}x${size}@2x.png`));
}
const chunks = [[16, 'icp4'], [32, 'icp5'], [64, 'icp6'], [128, 'ic07'], [256, 'ic08'], [512, 'ic09'], [1024, 'ic10']].map(([size, type]) => {
  const file = size === 64 ? path.join(os.tmpdir(), 'foxiper-icon-64.png') : size === 1024 ? path.join(os.tmpdir(), 'foxiper-icon-1024.png') : path.join(iconset, `icon_${size}x${size}.png`);
  const png = fs.readFileSync(file), header = Buffer.alloc(8);
  header.write(type, 0, 4, 'ascii'); header.writeUInt32BE(png.length + 8, 4);
  return Buffer.concat([header, png]);
});
const body = Buffer.concat(chunks), header = Buffer.alloc(8);
header.write('icns', 0, 4, 'ascii'); header.writeUInt32BE(body.length + 8, 4);
fs.writeFileSync(icon, Buffer.concat([header, body]));
fs.mkdirSync(out, { recursive: true });
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
const electronModule = path.join(root, 'node_modules', 'electron');
fs.cpSync(root, stage, { recursive: true, filter: source => !source.includes(`${path.sep}.git${path.sep}`) && !source.endsWith(`${path.sep}.git`) && !source.endsWith(`${path.sep}.bin`) && !source.startsWith(`${root}${path.sep}foxiperRE`) && !source.startsWith(`${root}${path.sep}packages${path.sep}foxiperRE`) && !source.startsWith(`${root}${path.sep}work`) && !source.startsWith(`${root}${path.sep}outputs`) && source !== electronModule && !source.startsWith(electronModule + path.sep) });
const app = path.join(out, 'Foxiper.app');
fs.rmSync(app, { recursive: true, force: true });
const electronVersion = require(path.join(electronModule, 'package.json')).version;
const zipDir = path.join(os.tmpdir(), 'foxiper-electron-zip');
fs.mkdirSync(zipDir, { recursive: true });
const zipFile = path.join(zipDir, `electron-v${electronVersion}-darwin-arm64.zip`);
if (!fs.existsSync(zipFile)) execFileSync('/usr/bin/ditto', ['-c', '-k', path.join(electronModule, 'dist'), zipFile], { stdio: 'inherit' });
const packagerEntry = require.resolve('@electron/packager');
import(packagerEntry).then(({ packager }) => packager({
  dir: stage, out, name: 'Foxiper', platform: 'darwin', arch: 'arm64', electronVersion,
  electronZipDir: zipDir, appVersion: require(path.join(root, 'package.json')).version,
  appBundleId: 'com.catcude.foxiper', appCategoryType: 'public.app-category.productivity',
  icon, overwrite: true, prune: false, osxSign: false,
  extendInfo: {
    NSSpeechRecognitionUsageDescription: 'Foxiper listens for “Hi Foxiper” using on-device speech recognition so you can start voice chats.',
    NSMicrophoneUsageDescription: 'Foxiper uses the microphone for local voice chats and wake phrase detection.',
  },
})).then(paths => {
  const app = path.join(paths[0], 'Foxiper.app');
  fs.copyFileSync(helper, path.join(app, 'Contents', 'Resources', 'voice-listener'));
  fs.copyFileSync(icon, path.join(app, 'Contents', 'Resources', 'foxiper.icns'));
  execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Set :CFBundleIconFile foxiper.icns', path.join(app, 'Contents', 'Info.plist')]);
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  console.log(app);
}).catch(error => { console.error(error); process.exitCode = 1; });
