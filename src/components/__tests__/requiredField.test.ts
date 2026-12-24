/**
 * An attribute that is required anyway is not a choice for the generated
 * Profile: the panel says who requires it and shows no checkbox.
 */

import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RequiredField } from '../RequiredField';
import { modelRegistry } from '../../dexpi/modelSources';
import type { DexpiVersion } from '../../transformer/dexpiVersions';

const PROFILE = [{
  name: 'project.xml',
  xml: `<Model name="project" uri="urn:project">
    <ClassExtension name="PumpingExtension" baseType="Process/Process.Pumping">
      <DataProperty name="Grade" lower="1" upper="1" isOrdered="false" isUnique="false">
        <DataTypeReference type="Builtin/String"/>
      </DataProperty>
      <DataProperty name="Method" lower="1" upper="1" isOrdered="false" isUnique="false">
        <DataTypeReference type="Builtin/String"/>
      </DataProperty>
    </ClassExtension>
  </Model>`,
}];

const field = (dexpiVersion: DexpiVersion, className: string, attributeName: string, required = false) =>
  renderToStaticMarkup(createElement(RequiredField, {
    registry: modelRegistry(dexpiVersion, PROFILE), dexpiVersion, className, attributeName, required, onChange: () => {},
  }));

describe.each(['2.0', '2.0.1'] as const)('required attributes (%s)', version => {
  it('names DEXPI Process for what the standard requires', () => {
    for (const html of [field(version, 'Cooling', 'Method'), field(version, 'Stream', 'Label')]) {
      expect(html).toContain('Required by DEXPI Process');
      expect(html).not.toContain('checkbox');
    }
  });

  it.each(['Grade', 'Method'])('names the Profile for what a loaded Profile requires of a DEXPI class (%s)', name => {
    const html = field(version, 'Pumping', name);
    expect(html).toContain('Required by a loaded Profile');
    expect(html).not.toContain('checkbox');
  });

  it('leaves optional and own attributes to the user', () => {
    for (const name of ['Head', 'MyAttribute', '']) {
      expect(field(version, 'Pumping', name)).toContain('Required in generated Profile');
    }
    expect(field(version, 'Pumping', 'Head')).not.toContain('checked');
    expect(field(version, 'Pumping', 'Head', true)).toContain('checked');
  });
});
