const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('voxaDesktop', {
  isDesktop: true,
  pickScreen: () => ipcRenderer.invoke('voxa:pick-screen'),
});

contextBridge.exposeInMainWorld('voxaPicker', {
  onSources: (callback) => {
    ipcRenderer.on('voxa:picker-sources', (_event, list) => callback(list));
  },
  choose: (id) => ipcRenderer.send('voxa:picker-choose', id),
  cancel: () => ipcRenderer.send('voxa:picker-cancel'),
});
