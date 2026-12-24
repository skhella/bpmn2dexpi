import DexpiPaletteProvider from './palette/DexpiPaletteProvider';
import DexpiSubsetFilter from './palette/DexpiSubsetFilter';
import DexpiRenderer from './renderer/DexpiRenderer';
import DexpiRules from './rules/DexpiRules';
import PortBehavior from './behavior/PortBehavior';
import AutoTypeBehavior from './behavior/AutoTypeBehavior';
import PasteIdentityBehavior from './behavior/PasteIdentityBehavior';

export default {
  __init__: ['dexpiPaletteProvider', 'dexpiSubsetFilter', 'dexpiRenderer', 'dexpiRules', 'portBehavior', 'autoTypeBehavior', 'pasteIdentityBehavior'],
  dexpiPaletteProvider: ['type', DexpiPaletteProvider],
  dexpiSubsetFilter: ['type', DexpiSubsetFilter],
  dexpiRenderer: ['type', DexpiRenderer],
  dexpiRules: ['type', DexpiRules],
  portBehavior: ['type', PortBehavior],
  autoTypeBehavior: ['type', AutoTypeBehavior],
  pasteIdentityBehavior: ['type', PasteIdentityBehavior]
};
