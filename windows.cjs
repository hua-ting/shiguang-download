const { execFile } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
function powershell(script, environment = {}, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const prefix = '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false); $ErrorActionPreference = "Stop"; ';
    execFile(executable, ['-NoProfile', '-STA', '-EncodedCommand', Buffer.from(prefix + script, 'utf16le').toString('base64')], { windowsHide: true, env: { ...process.env, ...environment }, encoding: 'utf8', timeout }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || 'Windows 操作失败，请手动打开显示的目录。')); else resolve(stdout.trim());
    });
  });
}
async function openFolder(directory) {
  if (!fs.existsSync(directory)) throw new Error('目录不存在：' + directory);
  await powershell('$shell = New-Object -ComObject Shell.Application; $shell.Open($env:DOUYIN_OPEN_PATH)', { DOUYIN_OPEN_PATH: directory });
}
let selecting = false;
async function selectFolder(current) {
  if (selecting) throw new Error('文件夹选择窗口已打开，请查看任务栏。');
  selecting = true;
  try {
    return await powershell('Add-Type -AssemblyName System.Windows.Forms; $owner = New-Object System.Windows.Forms.Form; $owner.TopMost = $true; $owner.ShowInTaskbar = $false; $owner.Width = 1; $owner.Height = 1; $owner.Opacity = 0; $owner.Show(); $dialog = New-Object System.Windows.Forms.FolderBrowserDialog; $dialog.Description = "选择下载保存位置"; $dialog.SelectedPath = $env:DOUYIN_OPEN_PATH; $dialog.ShowNewFolderButton = $true; try { if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Write($dialog.SelectedPath) } } finally { $dialog.Dispose(); $owner.Dispose() }', { DOUYIN_OPEN_PATH: current }, 300000);
  } finally { selecting = false; }
}
module.exports = { openFolder, selectFolder, powershell };
