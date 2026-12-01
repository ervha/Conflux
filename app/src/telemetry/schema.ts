import { z } from 'zod';

export const eventKey = z.enum([
  'page_editor', 'page_invite', 'page_parts', 'page_help', 'page_changelog', 'page_research', 'page_sitemap', 'page_privacy', 'page_terms',
  'tour_start', 'tour_complete', 'tour_skip', 'quick_help_open',
  'space_create_guest', 'space_create_cloud', 'space_delete', 'space_leave',
  'auth_login_google', 'auth_login_email', 'auth_login_anonymous', 'auth_migrate_done',
  'share_invite_create', 'share_invite_join', 'share_owner_transfer',
  'part_add', 'part_edit', 'part_duplicate', 'part_delete', 'part_connect_drag',
  'auto_layout', 'channel_bulk_edit', 'undo_redo',
  'sim_start', 'sim_trigger', 'sim_speed_change', 'drawer_checklist', 'checklist_toggle',
  'drawer_diagnostics', 'drawer_timeline', 'drawer_history', 'history_rewind',
  'template_save', 'template_apply', 'version_save', 'version_preview', 'version_restore',
  'export_conflux', 'export_json', 'import_space', 'export_svg', 'export_png', 'report_submit',
  'parts_filter_use',
]);

export const pageKey = z.enum(['editor', 'invite', 'parts', 'help', 'changelog', 'research', 'sitemap', 'privacy', 'terms']);

export const errorArea = z.enum([
  'react_boundary', 'window_error', 'unhandled_rejection', 'space_load', 'space_sync',
  'space_malformed', 'checklist_sync', 'auth', 'sharing', 'io', 'image_export',
  'templates', 'versions', 'idb', 'report',
]);

export const errorClass = z.enum([
  'Unknown', 'Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError',
  'EvalError', 'URIError', 'AggregateError', 'DOMException', 'FirebaseError',
  'InsufficientFreeChannelsError', 'InviteRevocationError', 'StreamSizeError', 'OrderKeyError',
]);

export const errorCode = z.enum([
  'auth/cancelled-popup-request', 'auth/credential-already-in-use', 'auth/popup-blocked',
  'auth/popup-closed-by-user', 'auth/user-not-found',
  'aborted', 'already-exists', 'cancelled', 'data-loss', 'deadline-exceeded', 'failed-precondition',
  'internal', 'invalid-argument', 'not-found', 'out-of-range', 'permission-denied',
  'resource-exhausted', 'unauthenticated', 'unavailable', 'unimplemented', 'unknown',
]);

export const chunkLocation = z.object({
  chunk: z.string().regex(/^[\w-]+-[\w-]{8}\.js$/),
  line: z.int().positive(),
  column: z.int().positive(),
});

const errorDetails = z.object({
  page: pageKey,
  area: errorArea,
  exceptionClass: errorClass,
  code: errorCode.optional(),
  location: chunkLocation.optional(),
  fingerprint: z.string().regex(/^[0-9a-f]{8}$/),
});

export const dimensions = z.object({
  viewport: z.enum(['compact', 'regular']),
  authBucket: z.enum(['guest', 'signed_in']),
});

export const dailyRecord = dimensions.extend({
  schemaVersion: z.literal(1),
  date: z.iso.date(),
  appVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  counts: z.partialRecord(eventKey, z.int().nonnegative()),
  errors: z.array(z.object({ details: errorDetails, count: z.int().positive() })),
});

export type TelemetryEvent = z.infer<typeof eventKey>;
export type TelemetryPage = z.infer<typeof pageKey>;
export type TelemetryArea = z.infer<typeof errorArea>;
export type TelemetryDimensions = z.infer<typeof dimensions>;
export type TelemetryDaily = z.infer<typeof dailyRecord>;
export type TelemetryError = z.infer<typeof errorDetails>;
