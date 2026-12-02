// Minimal ambient declarations for Node built-ins used by @ldclabs/kip-mcp,
// keeping the package free of external runtime or @types dependencies.
declare module 'node:fs/promises' {
  export function readFile(path: string | URL, encoding: 'utf8'): Promise<string>
}
declare module 'node:fs' {
  export function writeFileSync(path: string, data: string, options: { mode: number }): void
  export function renameSync(from: string, to: string): void
}

declare module 'node:readline' {
  export interface Interface {
    on(event: 'line', listener: (line: string) => void): this
    on(event: 'close', listener: () => void): this
    close(): void
  }
  export function createInterface(options: {
    input: unknown
    crlfDelay?: number
  }): Interface
}

declare const process: {
  pid: number
  env: Record<string, string | undefined>
  stdin: unknown
  stdout: { write(chunk: string): boolean }
  stderr: { write(chunk: string): boolean }
  exitCode?: number
}
