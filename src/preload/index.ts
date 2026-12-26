import { contextBridge, ipcRenderer, webUtils } from 'electron'

contextBridge.exposeInMainWorld('bridge', {
  call: async (name: string, args: unknown[]) => {
    const [err, value] = await ipcRenderer.invoke('call', name, args)
    if (err) throw new Error(err)
    return value
  },
  on: (cb: (ch: string, data: unknown) => void) => { ipcRenderer.on('ev', (_e, ch, data) => cb(ch, data)) },
  pathOf: (f: File) => webUtils.getPathForFile(f)
})
