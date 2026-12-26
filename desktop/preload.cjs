const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('mx', {
  run: (op, data) => ipcRenderer.invoke('work', op, data),
  progress: (cb) => ipcRenderer.on('task-progress', (_, data) => cb(data)),
  closing: (cb) => ipcRenderer.on('closing', () => cb()),
  refresh: (cb) => ipcRenderer.on('refreshed', (_, id) => cb(id)),
})
