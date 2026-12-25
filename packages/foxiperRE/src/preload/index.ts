import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('fre', {
  call: (name: string, arg?: unknown) => ipcRenderer.invoke('call', name, arg),
  ready: () => ipcRenderer.invoke('ready'),
  on: (channel: 'changed' | 'go', fn: (data: unknown) => void) => {
    if (channel !== 'changed' && channel !== 'go') return () => {};
    const h = (_e: unknown, data: unknown) => fn(data);
    ipcRenderer.on(channel, h);
    return () => { ipcRenderer.off(channel, h); };
  },
  mac: process.platform === 'darwin',
});
