import { execFile } from 'node:child_process'
import path from 'node:path'
import { ctx, needTrust, which } from './ctx'
import type { GitCommit, GitFile, GitStatus } from '../shared/types'

// fsmonitor can run a program chosen by the repository, so it stays off even in trusted folders.
const SAFE = ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', '-c', 'color.ui=false']

function git(args: string[], input?: string): Promise<string> {
  needTrust()
  const file = which('git')
  if (!file) return Promise.reject(new Error('NO_GIT'))
  return new Promise((res, rej) => {
    const p = execFile(file, [...SAFE, ...args], { cwd: ctx.root, maxBuffer: 64 * 1024 * 1024, windowsHide: true, env: { ...ctx.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' } }, (err, out, stderr) =>
      err ? rej(new Error((stderr || err.message).trim())) : res(out))
    if (input !== undefined) p.stdin!.end(input)
  })
}

export function parseStatus(out: string): Omit<GitStatus, 'repo'> {
  const s = { branch: '', ahead: 0, behind: 0, upstream: '', files: [] as GitFile[] }
  const parts = out.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const l = parts[i]
    if (l.startsWith('# branch.head ')) s.branch = l.slice(14)
    else if (l.startsWith('# branch.upstream ')) s.upstream = l.slice(18)
    else if (l.startsWith('# branch.ab ')) [s.ahead, s.behind] = l.slice(12).split(' ').map(n => Math.abs(+n))
    else if (l[0] === '1') s.files.push({ x: l[2], y: l[3], path: l.split(' ').slice(8).join(' ') })
    else if (l[0] === '2') s.files.push({ x: l[2], y: l[3], path: l.split(' ').slice(9).join(' '), from: parts[++i] })
    else if (l[0] === 'u') s.files.push({ x: 'U', y: 'U', path: l.split(' ').slice(10).join(' ') })
    else if (l[0] === '?') s.files.push({ x: '.', y: '?', path: l.slice(2) })
  }
  return s
}

export function parseHunks(diff: string) {
  return [...diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map(m => ({
    oldCount: m[2] === undefined ? 1 : +m[2], start: +m[3], count: m[4] === undefined ? 1 : +m[4]
  }))
}

const rel = (p: string) => path.relative(ctx.root, p).replaceAll('\\', '/')

export const gitApi = {
  gitStatus: async (): Promise<GitStatus> => {
    const none = { repo: false, branch: '', ahead: 0, behind: 0, upstream: '', files: [] }
    if (!ctx.root) return none
    try { return { repo: true, ...parseStatus(await git(['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all', '--', '.'])) } } catch { return none }
  },
  gitInit: () => git(['init']),
  gitStage: (files: string[]) => git(['add', '-A', '--', ...files]),
  gitUnstage: (files: string[]) => git(['reset', '-q', '--', ...files]).catch(() => git(['rm', '--cached', '-r', '-q', '--', ...files])),
  gitDiscard: (files: string[]) => git(['restore', '--worktree', '--', ...files]),
  gitCommit: (message: string, amend = false) => git(['commit', '-F', '-', ...(amend ? ['--amend'] : [])], message),
  gitShow: (ref: string, file: string) => git(['show', '--no-ext-diff', '--no-textconv', `${ref}:./${file}`]).catch(() => ''),
  gitHead: (abs: string) => git(['show', '--no-textconv', `HEAD:./${rel(abs)}`]).catch(() => null),
  gitHunks: async (abs: string) => parseHunks(await git(['diff', '--no-ext-diff', '--no-textconv', '-U0', 'HEAD', '--', rel(abs)]).catch(() => '')),
  gitDiffText: (staged: boolean) => git(['diff', '--no-ext-diff', '--no-textconv', ...(staged ? ['--cached'] : []), '--', '.', ':(exclude,glob)**/.env*', ':(exclude,glob)**/*.pem', ':(exclude,glob)**/*.key']),
  gitLog: async (file?: string, n = 200): Promise<GitCommit[]> => {
    const out = await git(['log', `-n${n}`, '--date-order', '--pretty=format:%H%x1f%h%x1f%an%x1f%at%x1f%s%x1f%D%x1f%P%x1e', ...(file ? ['--follow', '--', rel(file)] : [])]).catch(() => '')
    return out.split('\x1e').map(r => r.trim()).filter(Boolean).map(r => {
      const [hash, short, author, time, subject, refs, parents] = r.split('\x1f')
      return { hash, short, author, time: +time * 1000, subject, refs, parents: parents ? parents.split(' ') : [] }
    })
  },
  gitCommitFiles: async (hash: string) => {
    const out = await git(['show', '--no-ext-diff', '--name-status', '--format=', '-m', '--first-parent', hash])
    return out.trim().split('\n').filter(Boolean).map(l => { const p = l.split('\t'); return { status: p[0][0], path: p.at(-1)! } })
  },
  gitBlame: async (abs: string, line: number) => {
    const out = await git(['blame', '--no-textconv', '-L', `${line},${line}`, '--porcelain', '--', rel(abs)]).catch(() => '')
    if (!out || out.startsWith('0000000')) return null
    const f = (k: string) => out.match(new RegExp(`^${k} (.*)$`, 'm'))?.[1] ?? ''
    return { author: f('author'), time: +f('author-time') * 1000, subject: f('summary'), hash: out.slice(0, 8) }
  },
  gitBranches: async () => (await git(['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads', 'refs/remotes'])).split('\n').filter(b => b && !b.endsWith('/HEAD')),
  gitSwitch: (name: string, create = false) => {
    if (name.startsWith('-')) throw new Error('Bad branch name')
    const remote = name.match(/^origin\/(.+)$/)
    return git(create ? ['switch', '-c', name] : ['switch', remote ? remote[1] : name])
  },
  gitSync: async (op: 'pull' | 'push' | 'fetch') => {
    if (op !== 'push') return git([op, ...(op === 'pull' ? ['--ff-only'] : ['--prune'])])
    const st = parseStatus(await git(['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=no']))
    return st.upstream ? git(['push']) : git(['push', '-u', 'origin', st.branch])
  },
  gitStash: (pop = false) => git(['stash', pop ? 'pop' : 'push', ...(pop ? [] : ['-u'])])
}
