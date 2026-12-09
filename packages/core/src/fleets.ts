/* Browser-safe fleet rules for the settings screens (`@ava/core/fleets`): the
 * shape of a fleet, its seat checks, and nothing that touches files. */
export * from './auto/fleet-shape.js';
export * from './auto/fleet-checks.js';
export * from './auto/fleet-share.js';
export { LEAN_CONTEXT_THRESHOLD } from './agent/lean-threshold.js';
export type { FleetTemplate, CopyableFleet } from './auto/fleet-templates.js';
export type { FleetsState, FleetStart, FleetImportPreview } from './auto/fleet-settings.js';
export type { FleetRetirement } from './auto/fleet-retirements.js';
