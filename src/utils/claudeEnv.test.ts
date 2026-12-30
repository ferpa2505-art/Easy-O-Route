import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  DEFAULT_TIER_MAP,
  buildClaudeEnv,
  buildUnixLauncher,
  buildWindowsLauncher,
  defaultLauncherName,
  findClaudeLaunchers,
  resolveLauncherKeyFile,
  sanitizeLauncherName,
  writeLauncher,
} from './claudeEnv';
import { findNonAsciiIndex } from './platform';

const FAKE_KEY = 'sk-teste-ficticio-000';

const makeTempDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'eor-claude-'));

describe('buildClaudeEnv', () => {
  it('maps each tier to its combo by default (tier map ligado)', () => {
    const env = buildClaudeEnv('economico');

    expect(env.ANTHROPIC_BASE_URL).toBe('http://localhost:20128');
    expect(env.ANTHROPIC_MODEL).toBe('combo/economico');
    expect(env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe('combo/rapido');
    expect(env.ANTHROPIC_DEFAULT_SONNET_MODEL).toBe('combo/economico');
    expect(env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe('combo/melhores');
    expect(env.ANTHROPIC_SMALL_FAST_MODEL).toBe('combo/rapido');
    expect(env.CLAUDE_CODE_SUBAGENT_MODEL).toBe('combo/rapido');
    expect(env.CLAUDE_CODE_AUTO_COMPACT_WINDOW).toBe('100000');
    expect(env.CLAUDE_CODE_AUTO_MODE_SERVER).toBe('0');
  });

  it('points every variable to the same combo without tier map', () => {
    const env = buildClaudeEnv('melhores', { tierMap: null });

    expect(env.ANTHROPIC_MODEL).toBe('combo/melhores');
    expect(env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe('combo/melhores');
    expect(env.ANTHROPIC_DEFAULT_SONNET_MODEL).toBe('combo/melhores');
    expect(env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe('combo/melhores');
    expect(env.ANTHROPIC_SMALL_FAST_MODEL).toBe('combo/melhores');
  });

  it('accepts a custom tier map', () => {
    const env = buildClaudeEnv('economico', {
      tierMap: { ...DEFAULT_TIER_MAP, opus: 'rapido' },
    });

    expect(env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe('combo/rapido');
  });

  it('never exposes a key in the env', () => {
    const env = buildClaudeEnv('economico');
    expect(Object.values(env).some((value) => value.startsWith('sk-'))).toBe(false);
  });
});

describe('launcher naming', () => {
  it('derives the name from the combo', () => {
    expect(defaultLauncherName('economico')).toBe('claude-eco');
    expect(defaultLauncherName('rapido')).toBe('claude-rapido');
    expect(defaultLauncherName('melhores')).toBe('claude-melhores');
  });

  it('uses --name as a prefix and strips a duplicated claude-', () => {
    expect(defaultLauncherName('economico', 'teste')).toBe('claude-teste');
    expect(defaultLauncherName('economico', 'claude-teste')).toBe('claude-teste');
  });

  it('sanitizes unsafe characters', () => {
    expect(sanitizeLauncherName('meu nome/feio', 'eco')).toBe('meu-nome-feio');
    expect(sanitizeLauncherName('   ', 'eco')).toBe('eco');
  });
});

describe('launcher builders', () => {
  const homeDir = path.join('C:', 'Users', 'teste');
  const keyFile = path.join(homeDir, '.omniroute', 'gateway.key');

  it('generates an ASCII-only .cmd that reads the key at run time', () => {
    const content = buildWindowsLauncher({
      combo: 'economico',
      keyFile,
      claudeBinary: path.join(homeDir, '.local', 'bin', 'claude.exe'),
      homeDir,
      name: 'claude-eco',
    });

    expect(findNonAsciiIndex(content)).toBe(-1);
    expect(content).toContain('set /p ANTHROPIC_AUTH_TOKEN=<"%KEYFILE%"');
    expect(content).toContain('set "ANTHROPIC_API_KEY="');
    expect(content).toContain('set "ANTHROPIC_BASE_URL=http://localhost:20128"');
    expect(content).toContain('set "ANTHROPIC_DEFAULT_HAIKU_MODEL=combo/rapido"');
    expect(content).toContain('%*');
    expect(content).not.toContain(FAKE_KEY);
  });

  it('generates a sh script with exec and the combo env', () => {
    const content = buildUnixLauncher({
      combo: 'rapido',
      keyFile: '/home/teste/.omniroute/gateway.key',
      claudeBinary: 'claude',
      homeDir: '/home/teste',
      name: 'claude-rapido',
    });

    expect(content.startsWith('#!/bin/sh')).toBe(true);
    expect(content).toContain('exec claude "$@"');
    expect(content).toContain('export ANTHROPIC_MODEL="combo/rapido"');
    expect(content).toContain('unset ANTHROPIC_API_KEY');
  });
});

describe('writeLauncher (idempotência)', () => {
  it('does not overwrite an existing launcher without force', () => {
    const dir = makeTempDir();
    const filePath = path.join(dir, 'claude-eco.cmd');
    fs.writeFileSync(filePath, 'original', 'utf8');

    const result = writeLauncher(filePath, 'novo');

    expect(result.written).toBe(false);
    expect(fs.readFileSync(filePath, 'utf8')).toBe('original');
  });

  it('overwrites with a backup when force is used', () => {
    const dir = makeTempDir();
    const filePath = path.join(dir, 'claude-eco.cmd');
    fs.writeFileSync(filePath, 'original', 'utf8');

    const result = writeLauncher(filePath, 'novo', { force: true });

    expect(result.written).toBe(true);
    expect(result.backupPath).toBe(`${filePath}.bak`);
    expect(fs.readFileSync(filePath, 'utf8')).toBe('novo');
    expect(fs.readFileSync(`${filePath}.bak`, 'utf8')).toBe('original');
  });

  it('creates the bin directory when it does not exist', () => {
    const dir = makeTempDir();
    const filePath = path.join(dir, 'bin', 'claude-eco.cmd');

    const result = writeLauncher(filePath, 'novo');

    expect(result.written).toBe(true);
    expect(fs.existsSync(filePath)).toBe(true);
  });
});

describe('resolveLauncherKeyFile', () => {
  it('falls back to a default path when no key exists', () => {
    const dir = makeTempDir();
    const result = resolveLauncherKeyFile({ omnirouteDir: dir });

    expect(result.exists).toBe(false);
    expect(result.path.endsWith('.key')).toBe(true);
  });

  it('picks the first *.key found in the omniroute dir', () => {
    const dir = makeTempDir();
    const keyPath = path.join(dir, 'gateway.key');
    fs.writeFileSync(keyPath, FAKE_KEY, 'utf8');

    const result = resolveLauncherKeyFile({ omnirouteDir: dir });

    expect(result.exists).toBe(true);
    expect(result.path).toBe(keyPath);
  });
});

describe('findClaudeLaunchers', () => {
  it('detects launchers that point to the local gateway', () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, 'claude-eco.cmd'),
      'set "ANTHROPIC_BASE_URL=http://localhost:20128"\r\nset "ANTHROPIC_MODEL=combo/economico"\r\n',
      'utf8'
    );
    fs.writeFileSync(path.join(dir, 'claude-antigo.cmd'), '@echo off\r\nclaude %*\r\n', 'utf8');

    const launchers = findClaudeLaunchers(dir);

    expect(launchers).toHaveLength(2);
    const eco = launchers.find((launcher) => launcher.path.endsWith('claude-eco.cmd'));
    const antigo = launchers.find((launcher) => launcher.path.endsWith('claude-antigo.cmd'));
    expect(eco?.pointsToLocalGateway).toBe(true);
    expect(eco?.combo).toBe('economico');
    expect(antigo?.pointsToLocalGateway).toBe(false);
  });
});
