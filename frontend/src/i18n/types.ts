/**
 * Typed message catalogs. English (messages/en.ts) is the source: its keys and {placeholders} define
 * what every other catalog must provide, and t() checks keys and parameters at compile time.
 */

/** Plural forms, chosen with Intl.PluralRules. Each catalog provides the categories its language uses. */
export interface PluralForms {
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
}

export type Leaf = string | PluralForms;

/** The shape another catalog must match: same keys, strings for strings, plural forms for plurals. */
export type CatalogOf<T> = {
  readonly [K in keyof T]: T[K] extends string ? string : T[K] extends PluralForms ? PluralForms : CatalogOf<T[K]>;
};

/** "a.b.c" paths to every message. A namespace never has a key named "other" (that marks plural forms). */
export type KeyPath<T> = {
  [K in keyof T & string]: T[K] extends string ? K : T[K] extends { other: string } ? K : `${K}.${KeyPath<T[K]>}`;
}[keyof T & string];

/** Paths to namespaces whose children are all messages, for translating API codes (tCode). */
export type NamespacePath<T> = {
  [K in keyof T & string]: T[K] extends Leaf ? never : T[K][keyof T[K]] extends Leaf ? K : `${K}.${NamespacePath<T[K]>}`;
}[keyof T & string];

export type ValueAt<T, P extends string> = P extends `${infer Head}.${infer Rest}`
  ? Head extends keyof T
    ? ValueAt<T[Head], Rest>
    : never
  : P extends keyof T
    ? T[P]
    : never;

type PlaceholderNames<S> = S extends `${string}{${infer Name}}${infer Rest}` ? Name | PlaceholderNames<Rest> : never;

type LeafParamNames<L> = L extends string ? PlaceholderNames<L> : L extends PluralForms ? PlaceholderNames<L[keyof L]> | "count" : never;

export type ParamValue = string | number;

export type ParamsFor<L> = { [P in LeafParamNames<L>]: P extends "count" ? number : ParamValue };

/** t(key) when the message has no placeholders, t(key, params) when it does. */
export type ArgsFor<L> = [LeafParamNames<L>] extends [never] ? [] : [params: ParamsFor<L>];
