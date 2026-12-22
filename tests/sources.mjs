// A feature split over several files in src/content/, read as the one text it was split from.
// (The build puts the files together in this order: src/content-order.json.)
import fs from 'node:fs';
import vm from 'node:vm';
const FEATURES = {
  'lyrics-panel': [
    'lyrics-candidates.js',
    'lyrics-panes.js',
    'diagnostics.js',
    'lyrics-panel.js',
    'lyrics-panel-build.js'
  ],
  timing: ['timing-offset.js', 'timing-popover.js', 'lyrics-lines.js'],
  practice: ['practice.js', 'practice-fullscreen.js', 'practice-fullscreen-lyrics.js', 'practice-menu.js']
};
export const featureSource = name =>
  FEATURES[name].map(file => fs.readFileSync(new URL('../src/content/' + file, import.meta.url), 'utf8')).join('\n');

// A context with the settings list in it (extension/shared/settings-schema.js), as every place that uses it loads it first.
const schemaSource = fs.readFileSync(new URL('../extension/shared/settings-schema.js', import.meta.url), 'utf8');
export const settingsContext = globals => {
  const context = vm.createContext(globals);
  vm.runInContext(schemaSource, context);
  return context;
};
export const SETTINGS = settingsContext({}).YTMLSSettings;
