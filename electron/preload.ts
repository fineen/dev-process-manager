import { contextBridge, ipcRenderer } from 'electron'
import type { Api, LogPayload, ProcessInput, Settings, StatePayload } from '../shared/types'

const api: Api = {
  list: () => ipcRenderer.invoke('processes:list'),
  create: (input: ProcessInput) => ipcRenderer.invoke('processes:create', input),
  update: (id: string, input: ProcessInput) => ipcRenderer.invoke('processes:update', id, input),
  remove: (id: string) => ipcRenderer.invoke('processes:delete', id),
  reorder: (ids: string[]) => ipcRenderer.invoke('processes:reorder', ids),
  start: (id: string) => ipcRenderer.invoke('processes:start', id),
  stop: (id: string) => ipcRenderer.invoke('processes:stop', id),
  restart: (id: string) => ipcRenderer.invoke('processes:restart', id),
  startAll: () => ipcRenderer.invoke('processes:startAll'),
  stopAll: () => ipcRenderer.invoke('processes:stopAll'),
  restartAll: () => ipcRenderer.invoke('processes:restartAll'),
  getLogs: (id: string) => ipcRenderer.invoke('logs:get', id),
  clearLogs: (id: string) => ipcRenderer.invoke('logs:clear', id),
  updateUi: (ui: Partial<Settings['ui']>) => ipcRenderer.invoke('settings:update', ui),
  selectDirectory: () => ipcRenderer.invoke('dialog:selectDirectory'),
  listOpenWith: () => ipcRenderer.invoke('openwith:list'),
  openWith: (appId: string, directory: string) => ipcRenderer.invoke('openwith:open', appId, directory),
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  onState: (cb: (payload: StatePayload) => void) => {
    const handler = (_event: unknown, payload: StatePayload): void => cb(payload)
    ipcRenderer.on('process:state', handler)
    return () => ipcRenderer.off('process:state', handler)
  },
  onLogs: (cb: (payload: LogPayload) => void) => {
    const handler = (_event: unknown, payload: LogPayload): void => cb(payload)
    ipcRenderer.on('process:logs', handler)
    return () => ipcRenderer.off('process:logs', handler)
  }
}

contextBridge.exposeInMainWorld('api', api)
