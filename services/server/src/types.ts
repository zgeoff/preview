import type { RepoConfig } from '@stickybeak/previews';

export interface TokenConfig {
  readonly name: string;
  readonly sha256: string;
}

export interface ServerConfig {
  readonly apiListen: string;
  readonly publicURL: string;
  readonly databasePath: string;
  readonly tokens: readonly TokenConfig[];
  readonly repos: readonly RepoConfig[];
  readonly expiry: { readonly default: string; readonly cap: string };
  readonly idleAfter: string;
  readonly github: {
    readonly appClientID: string;
    readonly appKeyFile: string;
    readonly webhook?: { readonly listen: string; readonly secretFile: string } | undefined;
    readonly pollEvery?: string | undefined;
  };
  readonly machines: {
    readonly kind: 'impz' | 'docker';
    readonly secrets: Readonly<Record<string, unknown>>;
  };
}
