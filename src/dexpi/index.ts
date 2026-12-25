import DexpiPaletteProvider from './palette/DexpiPaletteProvider';
import DexpiSubsetFilter from './palette/DexpiSubsetFilter';
import DexpiPaletteLabels from './palette/DexpiPaletteLabels';
import StepFigureOverlays from './figures/StepFigureOverlays';
import DexpiRenderer from './renderer/DexpiRenderer';
import DexpiRules from './rules/DexpiRules';
import PortBehavior from './behavior/PortBehavior';
import AutoTypeBehavior from './behavior/AutoTypeBehavior';
import PasteIdentityBehavior from './behavior/PasteIdentityBehavior';

export default {
  __init__: ['dexpiPaletteProvider', 'dexpiSubsetFilter', 'dexpiPaletteLabels', 'dexpiRenderer', 'dexpiRules', 'portBehavior', 'autoTypeBehavior', 'pasteIdentityBehavior', 'stepFigureOverlays'],
  dexpiPaletteProvider: ['type', DexpiPaletteProvider],
  dexpiSubsetFilter: ['type', DexpiSubsetFilter],
  dexpiPaletteLabels: ['type', DexpiPaletteLabels],
  stepFigureOverlays: ['type', StepFigureOverlays],
  dexpiRenderer: ['type', DexpiRenderer],
  dexpiRules: ['type', DexpiRules],
  portBehavior: ['type', PortBehavior],
  autoTypeBehavior: ['type', AutoTypeBehavior],
  pasteIdentityBehavior: ['type', PasteIdentityBehavior]
};
