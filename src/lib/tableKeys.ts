/**
 * What a scanned table card leaves in this tab.
 *
 * The table code and the storage scoping both need these two names, and the scoping
 * must not import the table module (that would be a cycle), so they live here.
 */
export const TABLE_VISIT_KEY = 'juice-menu-table-visit'
export const TABLE_TOKEN_KEY = 'juice-menu-table-token'
