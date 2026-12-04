// The only bridge between the window and the main process.
const { contextBridge, ipcRenderer } = require('electron');
const call = (name, ...a) => ipcRenderer.invoke(name, ...a);

contextBridge.exposeInMainWorld('hq', {
  getState: () => call('state:get'),
  onState: fn => ipcRenderer.on('state', (_e, s) => fn(s)),
  refresh: () => call('refresh'),
  finishSetup: v => call('setup:finish', v),
  pickFiles: () => call('sources:pickFiles'),
  pickFolder: () => call('sources:pickFolder'),
  addUrl: (url, label) => call('sources:addUrl', url, label),
  removeSource: id => call('sources:remove', id),
  setDone: (id, done) => call('task:done', id, done),
  open: url => call('open', url),
  openDashboard: id => call('openDashboard', id),
  summon: prompt => call('summon', prompt),
  copy: text => call('copy', text),
  saveOrder: ids => call('order:save', ids),
  setMetric: (key, value) => call('metrics:set', key, value),
  saveSettings: v => call('settings:save', v),
  setKey: key => call('key:set', key),
  setGame: v => call('game:set', v),
  rejectQuest: key => call('quest:reject', key),
  notify: (title, body) => call('notify', title, body),
  resetAll: () => call('reset:all')
});
