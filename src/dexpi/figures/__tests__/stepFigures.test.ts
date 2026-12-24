import { describe, expect, it } from 'vitest';
import { figureFor, figureSvg, type ClassTree } from '../stepFigures';

const parents: Record<string, string[]> = {
  ProcessStep: [],
  Separating: ['ProcessStep'],
  Distilling: ['Separating'],
  StrippingDistilling: ['Distilling'],
  ProfileOnlyStep: ['StrippingDistilling'],
  Loop: ['Loop'],
};
const tree: ClassTree = {
  getClass: (name) => (parents[name] ? { superTypes: parents[name] } : undefined),
};

describe('figureFor', () => {
  it('takes the nearest ancestor that has a picture', () => {
    expect(figureFor('Separating', tree)).toBe('separator');
    expect(figureFor('StrippingDistilling', tree)).toBe('column');
  });

  it('covers classes a Profile adds, and custom types by their supertype', () => {
    expect(figureFor('ProfileOnlyStep', tree)).toBe('column');
    expect(figureFor('NotInTheModel', tree, 'Distilling')).toBe('column');
  });

  it('gives nothing for unknown classes and survives a cycle', () => {
    expect(figureFor('NotInTheModel', tree)).toBeNull();
    expect(figureFor('Loop', tree)).toBeNull();
  });

  it('draws every figure it names', () => {
    expect(figureSvg('column')).toMatch(/^<svg[\s\S]+<\/svg>$/);
  });
});
