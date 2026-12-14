const { execFileSync } = require('node:child_process')
const { mkdirSync } = require('node:fs')
const path = require('node:path')

if (process.platform === 'win32') {
  const framework = path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319')
  const metadata = path.join(process.env.SystemRoot, 'System32/WinMetadata')
  const output = path.resolve('native/mayhem/build')
  mkdirSync(output, { recursive: true })

  execFileSync(
    path.join(framework, 'csc.exe'),
    [
      '/nologo',
      '/optimize+',
      '/codepage:65001',
      '/platform:x64',
      `/out:${path.join(output, 'MayhemOcr.exe')}`,
      ...[
        'System.Runtime',
        'System.Runtime.WindowsRuntime',
        'System.Runtime.InteropServices.WindowsRuntime',
        'System.Drawing',
        'System.Web.Extensions'
      ].map((name) => `/reference:${path.join(framework, name + '.dll')}`),
      ...['Foundation', 'Media', 'Graphics', 'Storage', 'Globalization'].map(
        (name) => `/reference:${path.join(metadata, 'Windows.' + name + '.winmd')}`
      ),
      path.resolve('native/mayhem/MayhemOcr.cs'),
      path.resolve('native/mayhem/HudIcons.cs')
    ],
    { stdio: 'inherit', windowsHide: true }
  )
}
