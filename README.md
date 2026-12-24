<img src="./src/assets/noncropped_logo.png" alt="BPMN2DEXPI Logo" width="400" />

[![DOI](https://zenodo.org/badge/1142310809.svg)](https://zenodo.org/badge/latestdoi/1142310809)

A web-based tool for modeling chemical processes in BPMN 2.0 and exporting to DEXPI 2.0 or 2.0.1 compliant block flow and process flow diagrams, validated against the official DEXPI XML Schema.

**Use it in your browser — no installation:** [skhella.github.io/bpmn2dexpi](https://skhella.github.io/bpmn2dexpi/). Everything runs client-side; diagrams are autosaved locally and never leave your machine. A start screen and an interactive step-by-step tour walk through modeling a BFD/PFD with DEXPI semantics, and the Tennessee Eastman example loads with one click.

## Features

- **Visual modeling** — drag-and-drop BPMN 2.0 editor with a DEXPI-aware palette
- **DEXPI 2.0 and 2.0.1 export** — choose the version in the export dialog or with `--dexpi-version`; XSD-validated output, with a structural fallback in browser contexts
- **Dropdowns that follow the model** — step types, attribute names, enumeration values, units and material types are read from the DEXPI models of the chosen version plus the loaded Profiles
- **DEXPI import** — open an existing DEXPI 2.0 or 2.0.1 Process file as an editable BPMN diagram with automatic layout; content round-trips completely (see below). The importer reads DEXPI Process documents only; given a P&ID (a DEXPI Plant model, or a Proteus XML file in the DEXPI 1.x format) it explains what the file is and that this tool does not draw P&IDs.
- **Strict-mode fidelity check** — five-dimensional validation against the information model of the chosen DEXPI version: property names and kinds, data types, reference targets, cardinality, and class existence
- **Profile-based extensibility** — declare custom classes or property extensions in a Profile XML, or auto-generate a Profile from any model to close vocabulary gaps
- **Material library** — materials, compositions, and thermodynamic states
- **Typed ports & streams** — Material / Energy / Information, with flow rates, compositions, and qualified parameters
- **Instrumentation variables on ProcessStep** — measured / controlled variables author canonically on the connected ProcessStep (DEXPI 2.0 spec p.900); a dedicated panel on connected `DataObject`s offers a property dropdown sourced from the connected step's class
- **CLI tool** — batch-convert BPMN to DEXPI 2.0 or 2.0.1 XML from the terminal or Python; validate existing DEXPI 2.0 and 2.0.1 files — Process (BFD/PFD) *and* Plant (P&ID) — with `--validate`
- **Neo4j export** — push the process graph to Neo4j: steps and instrumentation as nodes, typed flow relationships (material, thermal, electrical, mechanical energy), section hierarchy, port-level entry/exit links, material library with fractions, and every quantity as a property

## Prerequisites

- **Node.js** 20 LTS or newer (jsdom 29 requires Node 20+)
- **npm** 9+
- **xmllint** (for XSD validation in Node/CLI — `libxml2-utils` on Linux, `brew install libxml2` on macOS). Browser contexts use a structural fallback.

## Quick Start

The fastest way to try the tool is the hosted app: [skhella.github.io/bpmn2dexpi](https://skhella.github.io/bpmn2dexpi/) — no setup needed. To run it locally instead:

```bash
git clone https://github.com/skhella/bpmn2dexpi.git
cd bpmn2dexpi
npm install
npm run dev        # web app at http://localhost:5173
```

## CLI

```bash
npm run transform input.bpmn output.xml
# also writes output.profile.xml (imported by output.xml) when the model
# uses properties or classes beyond the DEXPI 2.0 vocabulary;
# --no-profile opts out

# DEXPI 2.0.1 instead of the default 2.0
npm run transform -- --dexpi-version 2.0.1 input.bpmn output.xml

# validate an existing DEXPI 2.0 or 2.0.1 XML file (Process or Plant/P&ID, from any
# tool) — XSD + all five fidelity dimensions; load the Profiles it was
# written against via --profile
npm run transform -- --validate existing-dexpi.xml

# or install globally
npm install -g bpmn2dexpi
bpmn2dexpi input.bpmn output.xml
```

## Python

```python
from bpmn2dexpi import transform

transform('input.bpmn', 'output.xml')   # save to file
xml = transform('input.bpmn')           # get as string
transform('input.bpmn', 'output.xml', dexpi_version='2.0.1')
```

See [CLI_USAGE.md](./CLI_USAGE.md) for more.

## Web Interface

Open the [hosted app](https://skhella.github.io/bpmn2dexpi/) (or `http://localhost:5173` when running locally), drag elements from the palette, connect with typed flows, configure ports and stream properties in the side panel that opens for the selected element, edit instrumentation variables on connected `DataObject`s, and export to DEXPI XML, BPMN, SVG or Neo4j. The *DEXPI version* chosen in the top bar or in the export dialog also decides which classes and properties the side panel offers; it is remembered for the next visit. *Ctrl+K* finds any step, stream or command by name.

*File → Open file* takes a BPMN diagram or a DEXPI XML document and tells them apart by itself; dropping the file on the canvas does the same. A DEXPI 2.0 or 2.0.1 Process document opens as an editable diagram and sets the editor to the version of the file: process steps, typed ports, streams, subprocesses, instrumentation wiring, stream quantities with their qualifiers, and the full material library (templates, components, states, compositions) are reconstructed, and an obstacle-aware layout engine places everything automatically — DEXPI Process carries no diagram geometry, so the layout is heuristic. Content survives the cycle completely: exporting the imported diagram reproduces the original document's information-model content object-for-object (an integration test pins this on the Tennessee Eastman benchmark; element order and per-run ids may differ).

Another page can hand the app a diagram in its link: `https://skhella.github.io/bpmn2dexpi/#bpmn=<payload>`, where the payload is the BPMN XML compressed with raw DEFLATE and written in base64url without padding (in Python: `base64.urlsafe_b64encode(zlib.compress(xml, 9, wbits=-15)).rstrip(b"=")`). The app opens it like *Open file* (it replaces the diagram on the canvas) and then removes the fragment from the address bar. The fragment is never sent to the server, so the diagram stays in the browser as with a file import.

<img src="./examples/Web-Interface-Screenshot.png" alt="The web interface with the Tennessee Eastman example" width="90%" />

The palette button switches the colours: three plain themes and four playful ones, which also put a small picture of its DEXPI class on every step. Themes change the screen only; exported files, SVG included, always carry the standard colours.

<img src="./examples/Web-Interface-Themes.png" alt="Four of the colour themes" width="90%" />

## Architecture

The transformer is a standalone, framework-independent TypeScript module — usable independently of the React frontend:

```
src/transformer/
├── BpmnToDexpiTransformer.ts        # Core BPMN → DEXPI transformation
├── DexpiToBpmnTransformer.ts        # DEXPI → BPMN import (heuristic layout)
├── dexpiVersions.ts                 # Supported DEXPI versions and what was renamed between them
├── DexpiProcessClassRegistry.ts     # Loads the DEXPI schemas + any Profiles
├── DexpiOutputValidator.ts          # XSD validation + structural fallback
├── DexpiPropertyNameValidator.ts    # Strict-mode fidelity checks
├── DexpiDataTypeValidator.ts        #   (property names, data types,
├── DexpiReferenceValidator.ts       #    reference targets, cardinality,
├── DexpiCardinalityValidator.ts     #    class existence)
├── DexpiClassExistenceValidator.ts  #
├── DexpiProfileGenerator.ts         # Generates a Profile XML closing strict gaps
├── TransformerLogger.ts
├── types.ts
└── __tests__/

dexpi-schema-files/
├── DEXPI_XML_Schema.xsd             # Official DEXPI XML Schema (the same in 2.0.0 and 2.0.1)
├── Process.xml                      # DEXPI 2.0 Process model (BFD/PFD)
├── Plant.xml                        # DEXPI 2.0 Plant model (P&ID) — used by --validate
├── Core.xml                         # DEXPI 2.0 Core model (shared foundation)
├── 2.0.1/                           # The same three models in version 2.0.1
└── DEXPI_XML_Schema_1.1.0_RC_1.xsd  # Draft schema 1.1.0 (reference only, not used)
```

## Validation

Every export is checked against the official DEXPI XML Schema, so the file you get is always exchangeable with other DEXPI tools.

The export follows the Process model as declared, which matters to strict consumers: instrumentation activities sit under `ProcessModel.InstrumentationSystemActivities` and reference the step they observe (never inside `SubProcessSteps`, which admits process steps only); `Description` is written as `MultiLanguageString` wherever the model declares it so, and a step's `bpmn:documentation` becomes its `Description`; `MoleFlow` sits on `Composition`; and every step carries `HierarchyLevel` — `ProcessSection` for a step with sub-steps, `UnitOperation` otherwise, or an explicit level set on the element.

Turn on **Strict mode** (*Check* menu, `--strict` CLI flag, or `{ strict: true }` on `transformer.transform()`) for deeper fidelity checks: property names, data types, reference targets, required-property cardinality, and class existence. Strict mode never blocks the export — it produces a summary dialog (or CLI output) listing what doesn't match the schema. Because every export ships with its own generated Profile, the strict checks run with that Profile loaded: extension properties the export declares are not findings, and what remains is what a Profile cannot fix. With `--no-profile` (or the library's default of no generated Profile) strict checks against the standard vocabulary plus the Profiles you loaded, so the extension properties show up as findings again.

The data-type check is tight: every enumeration reference — including each measurement's unit, carried in the canonical `PhysicalQuantity` shape — is resolved against the imported model, so a reference to an undeclared enumeration or literal is flagged rather than passed through (and is auto-closeable via a generated Profile).

The same checks also run standalone on existing DEXPI 2.0 and 2.0.1 files from any tool: `--validate file.xml` on the CLI performs the XSD check plus all five fidelity dimensions, with CI-friendly exit codes. Validation loads the complete published vocabulary of the version the document imports — the Process (BFD/PFD), Plant (P&ID), and Core models — so both DEXPI document kinds check cleanly; documents importing models outside that vocabulary (plus any loaded Profiles) are flagged as such rather than misreported.

## Extension mechanisms

A Profile is a DEXPI XML model file that adds project-specific classes or properties on top of the DEXPI 2.0 standard vocabulary — useful when your project needs concepts the standard doesn't cover. Profiles live per-session; re-import after page reload.

- **Import** — UI: *Check → Import Profile*. CLI: `--profile FILE` (repeatable). Library: `profileXmls` option on `transformer.transform()`.
- **Generate** — every DEXPI export produces its own Profile automatically (see [Profile imports in exported documents](#profile-imports-in-exported-documents)). To get the Profile on its own: UI: *Generate Profile*. CLI: `--generate-profile FILE` names where the export's Profile goes. Output is deterministic — safe to commit.

Reference Profiles live in `examples/profiles/` (`sample-extension.xml`, `tep-generated.xml`).

### Profile format

A profile is written in the same grammar as `Process.xml` and `Core.xml` and validates against the official `DEXPI_XML_Schema.xsd`:

```xml
<Model name="my_profile" uri="https://example.org/profiles/my_profile">
  <Import prefix="Core" source="https://data.dexpi.org/models/2.0.0/Core.xml"/>
  <Import prefix="Process" source="https://data.dexpi.org/models/2.0.0/Process.xml"/>

  <!-- add properties to a class the imported models declare -->
  <ClassExtension name="CustomMaterialComponentExtension" baseType="Process/Process.CustomMaterialComponent">
    <CompositionProperty name="AntoineA" lower="0" upper="1"> … </CompositionProperty>
  </ClassExtension>

  <!-- declare a genuinely new class -->
  <ConcreteClass name="BiologicalReactor" superTypes="Process/Process.ReactingChemicals"> … </ConcreteClass>
</Model>
```

`<ClassExtension>` is the DEXPI 2.0 XML Schema's own element for adding properties to an existing class. The generator emits one `<ClassExtension name="<Class>Extension">` per extended class and a `<ConcreteClass>` only for classes the imported models do not declare; it never re-declares a standard class. The registry applies extensions by `baseType` on load. The older style — re-declaring a standard class by name to add properties — still loads, with a deprecation warning, so existing profile files keep working.

### Profile imports in exported documents

An export is self-describing: the exporter generates the document's Profile automatically, as part of the export, and the document names it after the Core and Process imports:

```xml
<Import prefix="Core" source="https://data.dexpi.org/models/2.0.0/Core.xml"/>
<Import prefix="Process" source="https://data.dexpi.org/models/2.0.0/Process.xml"/>
<Import prefix="Profile" source="tep.profile.xml"/>
```

The Profile is produced whenever the model uses a class or property that the DEXPI 2.0 vocabulary (plus any loaded Profiles) does not declare — for the Tennessee Eastman example, the thermodynamic material attributes — or makes an optional property required. It is written next to the document with the same base name and the suffix `.profile.xml` (`tep.xml` → `tep.profile.xml`), and the document imports it by that relative path, so the two files travel together. When the model needs nothing beyond the standard vocabulary, no Profile is written and nothing is imported.

- **CLI** — `node cli.js model.bpmn tep.xml` writes `tep.profile.xml` alongside; `--generate-profile FILE` chooses another path (and always writes the file); `--no-profile` opts out. When the document goes to stdout there is no file to sit next to, so no Profile is written unless `--generate-profile FILE` names one; the CLI says on stderr when the model would have needed one.
- **UI** — the DEXPI export downloads `<name>.profile.xml` together with `<name>.xml` and says so in the export message. *Generate Profile* still produces the Profile on its own.
- **Library** — `transformer.transform(bpmn, { generateProfile: { source: 'tep.profile.xml' } })` adds the import when there is something to declare and leaves the Profile XML in `transformer.lastGeneratedProfile` for the caller to write; off unless asked for. Profiles loaded with `profileXmls` are declared through `profileImports: [{ prefix, source }]` (the CLI derives these from each `--profile FILE`, the UI from the loaded profile's file name).

Use an absolute URL as `source` when the profile has a published home. `--validate --profile FILE` treats an import whose file name matches a loaded profile as satisfied, so validate an export with its Profile loaded: `--validate tep.xml --profile tep.profile.xml`.

Extension properties are serialised by their bare name (`<Components property="AntoineA">`), the same way the standard properties are. The schema's `property` attribute also allows the qualified form `Profile/CustomMaterialComponentExtension.AntoineA`; the *Profiles for DEXPI* draft does not prescribe either, so bare names are kept until it does.

A profile can make an optional property of a class required, by declaring it again with `lower="1"` in a `<ClassExtension>`. Tick *Required in generated Profile* on an attribute and the generated profile says so; once a profile like that is loaded, the editor treats the property as required and strict mode reports where it is missing. A profile cannot make a required property optional. The rest of the restriction half of a profile (constraints, allowed classes) is not implemented here; it depends on schema 1.1.0.

## Standards tracking

The tool exports **DEXPI 2.0** (specification 2.0.0, the default) and **DEXPI 2.0.1**, published 30 September 2026 as the release replacing 2.0.0 (sources at [gitlab.com/dexpi/Specification](https://gitlab.com/dexpi/Specification)). The same diagram exports to either version. Class names, property names and kinds, units and enumeration literals are read from the bundled models of the chosen version, so the two exports differ where the models do:

| | DEXPI 2.0 | DEXPI 2.0.1 |
|---|---|---|
| Imports of the document and its Profile | `models/2.0.0/` | `models/2.0.1/` |
| State type of a `MaterialState` | reference into `ProcessModel.MaterialStateTypes` | contained in the state; one that several states share is written once per state |
| `Composition` of a state type | reference into `ProcessModel.Compositions` | contained in the state type |
| Mole fractions | `MoleFractiona` | `MoleFractions` |
| Unit of fractions | `PercentageUnit` | `RatioUnit` |
| Capacity of a storage step | `StoringEnergy.Capacity` | `StoringEnergy.ChargeCapacity` |
| Enumeration values such as `Method` and `Display` | text | reference to the literal |
| `SupplyingMaterial`, `TransportingEnergy` and the six other new step classes | custom class, declared by the export's Profile | standard class |

Not used yet: the `InformationPorts` that 2.0.1 adds to `InstrumentationActivity`, the separate `Phases` of a `MaterialState` (the import says so when a file has them), and the `MeasuredVariable` property, which 2.0.1 types by the `MeasuredQuantity` enumeration. As before, the export names the measured variable through `MeasuredVariableReference`.

One newer document affects the tool:

- **DEXPI Profile / XML Schema 1.1.0** (working draft) — the profile mechanism: meta-element reference properties, a `Core.Constraints` package, and a `Templates` link for the Process Type Library. See `dexpi-schema-files/README.md`.

## Testing

```bash
npm test              # run the test suite
npm run test:watch    # watch mode
npm run test:coverage # with coverage
```

Unit tests (transformer, registry, validation) plus an end-to-end integration benchmark using the Tennessee Eastman PFD. CI runs on Node.js 20 / 22 / 24 via GitHub Actions.

## Based on Research

To cite the tool itself, use *Cite* in the app's help menu or [CITATION.cff](./CITATION.cff). It implements the representation methodology described in:

> Shady Khella, Markus Schichtel, Erik Esche, Frauke Weichhardt, and Jens-Uwe Repke. *Representing DEXPI Process in BPMN 2.0 for graphical modeling and exchange of block flow and process flow diagrams*. Digital Chemical Engineering (2026), in press. DOI: [10.1016/j.dche.2026.100326](https://doi.org/10.1016/j.dche.2026.100326).

## Technology

React 19, TypeScript, [bpmn.io](https://bpmn.io/) (bpmn-js), Vite 7, Vitest. Schema: [DEXPI 2.0](https://dexpi.gitlab.io/-/Specification).

## License

MIT — see [LICENSE](./LICENSE).

bpmn-js is licensed under the bpmn.io License (modified MIT). The bpmn.io watermark must remain visible and unmodified.

DEXPI Specification is licensed under CC BY 4.0.

---

v0.4.1
