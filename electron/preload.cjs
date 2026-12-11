const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('sygmaDesktop', {
  isElectron: true,
  platform: process.platform,
  arch: process.arch,
  appVersion: '1.0.0',
  vendor: 'SYGMA SMS AIS',
});
