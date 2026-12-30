import os from 'os';
import path from 'path';

// Everything that depends on the operating system and on the user's home
// directory lives here, so commands and tests can build the same paths.

export interface PlatformContext {
  homeDir: string;
  platform: NodeJS.Platform;
  appData?: string;
  configHome?: string;
}

export interface PlatformPaths {
  homeDir: string;
  platform: NodeJS.Platform;
  isWindows: boolean;
  omnirouteDir: string;
  autostartDir: string;
  autostartLog: string;
  binDir: string;
  startupDir: string | null;
  vbsPath: string | null;
  desktopAutostartDir: string | null;
  desktopEntryPath: string | null;
}

export const STARTUP_VBS_NAME = 'OmniRoute.vbs';
export const DESKTOP_ENTRY_NAME = 'easy-o-route-omniroute.desktop';

export const defaultPlatformContext = (): PlatformContext => ({
  homeDir: os.homedir(),
  platform: process.platform,
  appData: process.env.APPDATA,
  configHome: process.env.XDG_CONFIG_HOME,
});

export const getPlatformPaths = (ctx: PlatformContext = defaultPlatformContext()): PlatformPaths => {
  const isWindows = ctx.platform === 'win32';
  const omnirouteDir = path.join(ctx.homeDir, '.omniroute');
  const autostartDir = path.join(omnirouteDir, 'autostart');

  let startupDir: string | null = null;
  let desktopAutostartDir: string | null = null;

  if (isWindows) {
    const appData = ctx.appData || path.join(ctx.homeDir, 'AppData', 'Roaming');
    startupDir = path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
  } else {
    const configHome = ctx.configHome || path.join(ctx.homeDir, '.config');
    desktopAutostartDir = path.join(configHome, 'autostart');
  }

  return {
    homeDir: ctx.homeDir,
    platform: ctx.platform,
    isWindows,
    omnirouteDir,
    autostartDir,
    autostartLog: path.join(omnirouteDir, 'autostart.log'),
    binDir: path.join(ctx.homeDir, '.local', 'bin'),
    startupDir,
    vbsPath: startupDir ? path.join(startupDir, STARTUP_VBS_NAME) : null,
    desktopAutostartDir,
    desktopEntryPath: desktopAutostartDir
      ? path.join(desktopAutostartDir, DESKTOP_ENTRY_NAME)
      : null,
  };
};

// Expand a leading "~" so paths typed by the user behave like in a shell.
export const expandHome = (filePath: string, homeDir: string): string => {
  if (filePath === '~') {
    return homeDir;
  }
  if (filePath.startsWith('~/') || filePath.startsWith('~\\')) {
    return path.join(homeDir, filePath.slice(2));
  }
  return path.resolve(filePath);
};

const isInside = (parent: string, child: string): boolean => {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

// Use %USERPROFILE% inside generated .cmd files: the launcher keeps working
// even if the profile is moved or renamed later.
export const toCmdPath = (filePath: string, homeDir: string): string => {
  if (isInside(homeDir, filePath)) {
    const rel = path.relative(homeDir, filePath).split(/[\\/]/).join('\\');
    return `%USERPROFILE%\\${rel}`;
  }
  return filePath.split(/[\\/]/).join('\\');
};

// Same idea for sh scripts ($HOME instead of an absolute path).
export const toShellPath = (filePath: string, homeDir: string): string => {
  if (isInside(homeDir, filePath)) {
    const rel = path.relative(homeDir, filePath).split(/[\\/]/).join('/');
    return `$HOME/${rel}`;
  }
  return filePath.split(/[\\/]/).join('/');
};

// .cmd files are read by cmd.exe using the OEM code page. Keeping them pure
// ASCII avoids garbled output and broken commands on non-English Windows.
export const findNonAsciiIndex = (content: string): number => {
  for (let index = 0; index < content.length; index += 1) {
    if (content.charCodeAt(index) > 0x7f) {
      return index;
    }
  }
  return -1;
};

export const isAscii = (content: string): boolean => findNonAsciiIndex(content) === -1;

export const assertAscii = (content: string, label: string): void => {
  const index = findNonAsciiIndex(content);
  if (index !== -1) {
    const excerpt = content.slice(Math.max(0, index - 20), index + 20);
    throw new Error(`Conteúdo não-ASCII em ${label} (perto de "${excerpt}")`);
  }
};
