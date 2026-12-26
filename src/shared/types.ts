export type FileData =
  | { kind: 'text'; text: string; encoding: string; size: number; mtime: number }
  | { kind: 'image'; url: string; size: number; mtime: number }
  | { kind: 'binary' | 'large' | 'sqlite'; size: number; mtime: number }

export interface HistoryItem { id: string; time: number; kind: 'save' | 'ai' | 'ok' | 'fail'; note: string; hash: string; size: number }
export interface SearchOptions { query: string; regex?: boolean; caseSensitive?: boolean; word?: boolean; include?: string; exclude?: string }
export interface SearchResult { file: string; matches: { line: number; col: number; end: number; text: string }[] }
export interface GitFile { path: string; from?: string; x: string; y: string }
export interface GitStatus { repo: boolean; branch: string; ahead: number; behind: number; upstream: string; files: GitFile[] }
export interface GitCommit { hash: string; short: string; author: string; time: number; subject: string; refs: string; parents: string[] }
export interface Tool { id: string; name: string; found: string | null; version: string; winget: string; note?: string }
export type Step = [string, ...string[]]
export interface ToolCall { id: string; name: string; args: string }
export interface ChatMessage { role: 'system' | 'user' | 'assistant' | 'tool'; content: string; toolCalls?: ToolCall[]; toolCallId?: string; raw?: unknown }
export interface AiProvider { id: string; name: string; kind: 'ollama' | 'openai' | 'anthropic'; url: string; model: string; fim?: string }
export interface AiTool { name: string; description: string; parameters: Record<string, unknown> }
export interface DirEntry { name: string; path: string; dir: boolean }
