/**
 * Small pictures of process steps, by DEXPI class.
 *
 * A class is matched by walking up its supertypes, so only the branches of the
 * hierarchy that deserve their own picture are listed here. Every other class,
 * including those a loaded Profile adds, gets the picture of its nearest
 * listed ancestor.
 */

/** The part of the class registry this module needs. */
export interface ClassTree {
  getClass(name: string): { superTypes: string[] } | undefined;
}

const FIGURE_OF_CLASS: Record<string, string> = {
  ProcessStep: 'step',
  ReactingChemicals: 'reactor',
  Mixing: 'mixer',
  RemovingThermalEnergy: 'cold',
  SupplyingThermalEnergy: 'heat',
  ExchangingThermalEnergy: 'exchanger',
  GeneratingFlow: 'pump',
  Compressing: 'compressor',
  Separating: 'separator',
  Distilling: 'column',
  Absorbing: 'column',
  Adsorbing: 'column',
  SeparatingMechanically: 'sieve',
  Drying: 'heat',
  Splitting: 'split',
  SteeringFlow: 'valve',
  StoringEnergy: 'battery',
  StoringMaterial: 'tank',
  TransportingFluids: 'pipe',
  TransportingSolids: 'belt',
  FormingSolidMaterial: 'solids',
  IncreasingParticleSize: 'solids',
  ReducingParticleSize: 'mill',
  Packaging: 'box',
  Flaring: 'flame',
  Emitting: 'cloud',
  SupplyingElectricalEnergy: 'power',
  TransportingElectricalEnergy: 'power',
  SupplyingMechanicalEnergy: 'motor',
  SupplyingFluids: 'tank',
  SupplyingSolids: 'solids',
  Source: 'source',
  Sink: 'sink',
  InstrumentationActivity: 'gauge',
  ControllingProcessVariable: 'controller',
  CalculatingProcessVariable: 'formula',
  ConveyingSignal: 'signal',
};

// Drawn on a 32 px grid. a = main fill, b = second fill, no class = line only.
const FIGURES: Record<string, string> = {
  step: '<rect class="a" x="6" y="8" width="20" height="16" rx="4"/><path d="M11 16h10M17.500 12.500L21 16l-3.500 3.500"/>',
  reactor: '<path class="a" d="M9 9.500C9 6 23 6 23 9.500v11c0 5-14 5-14 0z"/><path class="b" d="M9 16c4-2 9 2 14 0v4.500c0 5-14 5-14 0z"/><path d="M16 3v15.500M12.500 18.500h7M13.500 3h5"/>',
  mixer: '<path class="a" d="M6 10h20l-3 14.500H9z"/><path d="M16 4v14M11.500 18c1.500-2.500 3-2.500 4.500 0s3 2.500 4.500 0"/>',
  cold: '<circle class="a" cx="16" cy="16" r="11"/><path d="M16 8.500v15M9.500 12.200l13 7.600M22.500 12.200l-13 7.600M14 9.700l2 2 2-2M14 22.300l2-2 2 2"/>',
  heat: '<rect class="a" x="5" y="6" width="22" height="20" rx="5"/><path d="M11 21c-2.500-3.500 2-5 0-10M16 21c-2.500-3.500 2-5 0-10M21 21c-2.500-3.500 2-5 0-10"/>',
  exchanger: '<circle class="a" cx="16" cy="16" r="10.500"/><path d="M2.500 16H11l3-5.500 4 11 3-5.500h8.500"/>',
  pump: '<path class="b" d="M8 27l3-6h10l3 6z"/><circle class="a" cx="16" cy="15" r="9.500"/><path d="M11.500 8.500L25.500 15l-14 6.500"/>',
  compressor: '<path class="a" d="M5 6.500v19l22-5.500v-8z"/><path d="M11 12.500v7M16 13.500v5M21 14.500v3"/>',
  separator: '<rect class="a" x="4" y="9" width="24" height="14" rx="7"/><path class="b" d="M5 17.500h22c-1 3.500-3.500 5.500-6 5.500H11c-2.500 0-5-2-6-5.500z"/><path d="M10 9V5M22 23v4"/>',
  column: '<path class="a" d="M10 8c0-5 12-5 12 0v16c0 5-12 5-12 0z"/><path d="M10 11.500h8M14 16h8M10 20.500h8"/>',
  sieve: '<path class="a" d="M6 6h20L18.500 17v8l-5 2.500V17z"/><path d="M9 10.500h14" stroke-dasharray="2 2.500"/>',
  split: '<circle class="a" cx="9" cy="16" r="4.500"/><circle class="b" cx="24" cy="8" r="3.500"/><circle class="b" cx="24" cy="24" r="3.500"/><path d="M13 14l7.700-4.200M13 18l7.700 4.200"/>',
  valve: '<path class="a" d="M4 11v13l12-6.500zM28 11v13l-12-6.500z"/><path class="b" d="M10.500 8.500c0-5.500 11-5.500 11 0z"/><path d="M16 8.500v9"/>',
  battery: '<rect class="a" x="4" y="10" width="22" height="13" rx="3"/><path d="M28.500 14.500v4"/><path class="b" d="M16.500 11.500L11 17.500h4l-1 4.500 5.500-6h-4z"/>',
  tank: '<path class="a" d="M6 10c0-4.500 20-4.500 20 0v14c0 4-20 4-20 0z"/><path class="b" d="M6 16c5 2.500 15 2.500 20 0v8c0 4-20 4-20 0z"/>',
  pipe: '<path class="a" d="M3 12h26v8H3z"/><path class="b" d="M7 9.500h4v13H7zM21 9.500h4v13h-4z"/>',
  belt: '<rect class="a" x="3" y="17" width="26" height="8" rx="4"/><circle cx="7.500" cy="21" r="1.200"/><circle cx="16" cy="21" r="1.200"/><circle cx="24.500" cy="21" r="1.200"/><path class="b" d="M9 9h7v8H9zM19 12h5v5h-5z"/>',
  solids: '<circle class="b" cx="16" cy="10" r="4.500"/><circle class="a" cx="10" cy="20" r="5.500"/><circle class="a" cx="22" cy="20" r="5.500"/>',
  mill: '<circle class="a" cx="10.500" cy="14" r="6.500"/><circle class="a" cx="21.500" cy="14" r="6.500"/><circle cx="10.500" cy="14" r="1.500"/><circle cx="21.500" cy="14" r="1.500"/><path d="M12 25h.01M16 27h.01M20 25h.01M16 23.500h.01"/>',
  box: '<path class="a" d="M5 10l11-5 11 5v12l-11 5-11-5z"/><path d="M5 10l11 5 11-5M16 15v12"/>',
  flame: '<path class="a" d="M16 3c1 6 8 8 8 15.500a8 8 0 01-16 0c0-4 2.500-5.500 3-9 3 1.500 5-2 5-6.500z"/><path class="b" d="M16 16c.500 3 3.500 3.500 3.500 6.500a3.500 3.500 0 01-7 0c0-2.500 2.500-3 3.500-6.500z"/>',
  cloud: '<path class="a" d="M9 24a5.500 5.500 0 01-.500-11A7.500 7.500 0 0123 11.500 6.300 6.300 0 0122.500 24z"/>',
  power: '<circle class="a" cx="16" cy="16" r="11"/><path class="b" d="M18 6l-8 11.500h5.500L14 26l8-11.500h-5.500z"/>',
  motor: '<circle class="a" cx="16" cy="16" r="11"/><path d="M11 21V11.500l5 6 5-6V21"/>',
  source: '<circle class="a" cx="16" cy="16" r="11"/><path d="M10.500 16h11M17 11.500l4.500 4.500-4.500 4.500"/>',
  sink: '<circle class="a" cx="16" cy="16" r="11"/><path d="M10.500 16l4 4 7-8"/>',
  gauge: '<circle class="a" cx="16" cy="16" r="11"/><path d="M9 19.500a7.500 7.500 0 1114 0M16 18.500l4-6"/><circle class="b" cx="16" cy="18.500" r="1.800"/>',
  controller: '<rect class="a" x="4" y="7" width="24" height="18" rx="4"/><path d="M8.500 13h15M8.500 19h15"/><circle class="b" cx="13" cy="13" r="2.500"/><circle class="b" cx="20" cy="19" r="2.500"/>',
  formula: '<rect class="a" x="6" y="4" width="20" height="24" rx="4"/><path d="M20.500 10h-9l5 6-5 6h9"/>',
  signal: '<circle class="b" cx="8" cy="22" r="3"/><path d="M8 13.500a8.500 8.500 0 018.500 8.500M8 7a15 15 0 0115 15"/>',
};

/** Name of the figure for a class; `fallback` is tried when the class itself
 *  is unknown (a custom type with a declared supertype). */
export function figureFor(className: string, tree: ClassTree, fallback?: string): string | null {
  for (const start of [className, fallback]) {
    if (!start) continue;
    const queue = [start];
    const seen = new Set<string>();
    while (queue.length > 0) {
      const name = queue.shift() as string;
      if (seen.has(name)) continue;
      seen.add(name);
      if (FIGURE_OF_CLASS[name]) return FIGURE_OF_CLASS[name];
      queue.push(...(tree.getClass(name)?.superTypes ?? []));
    }
  }
  return null;
}

export function figureSvg(figure: string): string {
  return `<svg viewBox="0 0 32 32" aria-hidden="true">${FIGURES[figure] ?? FIGURES.step}</svg>`;
}
