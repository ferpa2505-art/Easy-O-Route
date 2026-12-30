import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  buildDesktopEntry,
  buildUnixBootScript,
  buildVbs,
  buildWindowsBootScript,
  detectTrayProcess,
  disableAutostart,
  enableAutostart,
  inspectAutostart,
  readLastBootLine,
} from './autostart';
import { PlatformPaths, findNonAsciiIndex, getPlatformPaths } from './platform';

const makeTempDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'eor-autostart-'));

const fakePaths = (homeDir: string, platform: NodeJS.Platform): PlatformPaths => {
  const omnirouteDir = path.join(homeDir, '.omniroute');
  const startupDir = path.join(homeDir, 'Startup');
  return {
    homeDir,
    platform,
    isWindows: platform === 'win32',
    omnirouteDir,
    autostartDir: path.join(omnirouteDir, 'autostart'),
    autostartLog: path.join(omnirouteDir, 'autostart.log'),
    binDir: path.join(homeDir, '.local', 'bin'),
    startupDir: platform === 'win32' ? startupDir : null,
    vbsPath: platform === 'win32' ? path.join(startupDir, 'OmniRoute.vbs') : null,
    desktopAutostartDir: platform === 'win32' ? null : path.join(homeDir, '.config', 'autostart'),
    desktopEntryPath:
      platform === 'win32'
        ? null
        : path.join(homeDir, '.config', 'autostart', 'easy-o-route-omniroute.desktop'),
  };
};

describe('getPlatformPaths', () => {
  it('derives the Windows Startup and log paths from the profile', () => {
    const paths = getPlatformPaths({
      homeDir: 'C:\\Users\\teste',
      platform: 'win32',
      appData: 'C:\\Users\\teste\\AppData\\Roaming',
    });

    expect(paths.isWindows).toBe(true);
    expect(paths.vbsPath).toBe(
      path.join('C:\\Users\\teste\\AppData\\Roaming', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'OmniRoute.vbs')
    );
    expect(paths.autostartLog).toBe(path.join('C:\\Users\\teste', '.omniroute', 'autostart.log'));
    expect(paths.desktopEntryPath).toBeNull();
  });

  it('uses XDG autostart on Unix', () => {
    const paths = getPlatformPaths({
      homeDir: '/home/teste',
      platform: 'linux',
      configHome: '/home/teste/.config',
    });

    expect(paths.isWindows).toBe(false);
    expect(paths.vbsPath).toBeNull();
    expect(paths.desktopEntryPath).toBe(
      path.join('/home/teste/.config', 'autostart', 'easy-o-route-omniroute.desktop')
    );
  });
});

describe('buildWindowsBootScript', () => {
  const homeDir = path.join('C:', 'Users', 'teste');
  const content = buildWindowsBootScript(
    {
      nodeBinary: path.join('C:', 'Program Files', 'nodejs', 'node.exe'),
      omnirouteCli: path.join(homeDir, 'AppData', 'Roaming', 'npm', 'node_modules', 'omniroute', 'bin', 'omniroute.mjs'),
    },
    homeDir
  );

  it('is pure ASCII (cmd.exe uses the OEM codepage)', () => {
    expect(findNonAsciiIndex(content)).toBe(-1);
  });

  it('rotates the log, validates node/CLI and records boot and exit', () => {
    expect(content).toContain('GTR 2097152');
    expect(content).toContain('if exist "%LOG%"');
    expect(content).toContain('echo ===== boot %DATE% %TIME% =====>>"%LOG%"');
    expect(content).toContain('echo ===== exit %DATE% %TIME% code=%BOOTCODE% =====>>"%LOG%"');
    expect(content).toContain('serve --no-open --tray');
    expect(content).toContain('node.exe not found');
    expect(content).toContain('omniroute CLI not found');
  });

  it('uses %USERPROFILE% for paths inside the profile', () => {
    expect(content).toContain('set "CLI=%USERPROFILE%\\AppData\\Roaming\\npm');
    expect(content).not.toContain(path.join(homeDir, 'AppData'));
  });
});

describe('buildUnixBootScript', () => {
  it('rotates the log and records boot and exit', () => {
    const content = buildUnixBootScript(
      { nodeBinary: '/usr/bin/node', omnirouteCli: '/usr/lib/node_modules/omniroute/bin/omniroute.mjs' },
      '/home/teste'
    );

    expect(content.startsWith('#!/bin/sh')).toBe(true);
    expect(content).toContain('2097152');
    expect(content).toContain('===== boot');
    expect(content).toContain('===== exit');
    expect(content).toContain('serve --no-open --tray');
  });
});

describe('registration artifacts', () => {
  it('builds a VBS that runs the boot script hidden', () => {
    const vbs = buildVbs('C:\\Users\\teste\\.omniroute\\autostart\\omniroute-boot.cmd');
    expect(vbs).toContain('CreateObject("WScript.Shell")');
    expect(vbs).toContain('omniroute-boot.cmd');
    expect(vbs).toContain('0, False');
  });

  it('builds an XDG desktop entry', () => {
    const entry = buildDesktopEntry('/home/teste/.omniroute/autostart/omniroute-boot.sh');
    expect(entry).toContain('[Desktop Entry]');
    expect(entry).toContain('Exec=/home/teste/.omniroute/autostart/omniroute-boot.sh');
    expect(entry).toContain('Type=Application');
  });
});

describe('readLastBootLine', () => {
  it('returns the last boot marker', () => {
    const dir = makeTempDir();
    const log = path.join(dir, 'autostart.log');
    fs.writeFileSync(
      log,
      ['===== boot 01/01/2026 10:00:00 =====', '===== exit 01/01/2026 10:00:05 code=0 =====', ''].join('\r\n'),
      'utf8'
    );

    expect(readLastBootLine(log)).toBe('===== boot 01/01/2026 10:00:00 =====');
  });

  it('returns null when the log does not exist', () => {
    expect(readLastBootLine(path.join(makeTempDir(), 'nada.log'))).toBeNull();
  });
});

describe('enableAutostart / disableAutostart', () => {
  it('writes the boot script and the Startup VBS, then removes them', () => {
    const homeDir = makeTempDir();
    const paths = fakePaths(homeDir, 'win32');

    const result = enableAutostart(paths, {
      nodeBinary: path.join('C:', 'Program Files', 'nodejs', 'node.exe'),
      omnirouteCli: path.join(homeDir, '.omniroute-cli', 'omniroute.mjs'),
    });

    expect(fs.existsSync(result.bootScriptPath)).toBe(true);
    expect(result.registrationPath).not.toBeNull();
    expect(fs.existsSync(result.registrationPath as string)).toBe(true);
    expect(result.warnings.join(' ')).toMatch(/sobrescreve/);

    const status = inspectAutostart(paths);
    expect(status.registrationExists).toBe(true);
    expect(status.mechanism).toBe('startup-vbs');

    const disabled = disableAutostart(paths, { runOmnirouteCli: false });
    expect(disabled.removed.length).toBeGreaterThanOrEqual(2);
    expect(fs.existsSync(result.bootScriptPath)).toBe(false);
    expect(fs.existsSync(result.registrationPath as string)).toBe(false);
  });

  it('backs up the previous artifacts before overwriting', () => {
    const homeDir = makeTempDir();
    const paths = fakePaths(homeDir, 'win32');
    const options = {
      nodeBinary: process.execPath,
      omnirouteCli: path.join(homeDir, 'omniroute.mjs'),
    };

    enableAutostart(paths, options);
    const second = enableAutostart(paths, options);

    expect(second.backups.length).toBeGreaterThanOrEqual(2);
    second.backups.forEach((backup) => expect(fs.existsSync(backup)).toBe(true));
  });

  it('refuses to enable without the OmniRoute CLI', () => {
    const paths = fakePaths(makeTempDir(), 'win32');
    expect(() =>
      enableAutostart(paths, { nodeBinary: process.execPath, omnirouteCli: '' })
    ).toThrow(/omniroute\.mjs/);
  });
});

describe('detectTrayProcess', () => {
  it('returns a boolean or null, never throws', () => {
    const result = detectTrayProcess(process.platform);
    expect([true, false, null]).toContain(result);
  });
});
