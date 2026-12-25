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
  readonly machines: ImpzConfig | DockerConfig;
}

export interface ImpzConfig {
  readonly kind: 'impz';
  readonly url: string;
  readonly tokenFile: string;
  readonly project: string;
  readonly image: string;
  readonly memoryMiB: number;
  readonly maxMemoryMiB: number;
  readonly secrets: Readonly<Record<string, { readonly impzSecret: string }>>;
}

export interface DockerConfig {
  readonly kind: 'docker';
  readonly deployment: string;
  readonly allowPrivileged: true;
  readonly maxAwake: number;
  readonly secrets: Readonly<
    Record<string, { readonly variable: string; readonly valueFile: string }>
  >;
}
