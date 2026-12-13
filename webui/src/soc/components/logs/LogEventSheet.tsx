/**
 * Round 19 (EVT SPEC 9): the Round 18 "View event" sheet is now the one event sheet,
 * `EventSheet`. This module only re-exports it under the old name, so a lazy importer that
 * still names this path (SRC's source page adapter) keeps compiling; INT points that
 * adapter at `EventSheet` and deletes this file.
 */
export { EventSheet as LogEventSheet, EventSheet as default } from './EventSheet';
export type { EventSheetProps as LogEventSheetProps } from './EventSheet';
