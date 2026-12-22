/**
 * three.js comes in from outside: the app has not taken it as a dependency yet, and this package
 * must not bring it in by itself. When it does, this becomes `typeof import("three")`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Three = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Object3 = any;
