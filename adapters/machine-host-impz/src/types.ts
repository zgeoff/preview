import type { ImpClient, ImpClientOptions } from '@impz/client';
import type { Clock } from '@zgeoff/std';

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

// Opens the WebSocket that a command in a machine runs over.
export type OpenSocket = NonNullable<ImpClientOptions['connect']>;

export interface ImpzConnection {
  readonly url: string;
  readonly token: string;
  readonly fetch: Fetch;
  readonly clock: Clock;
}

export interface ImpzMachineHostOptions extends ImpzConnection {
  readonly openSocket: OpenSocket;

  // A new unique ID on each call, for the retry key of a create and the name of a command's cgroup.
  readonly createID: () => string;

  // The impz project that holds every machine, and nothing else.
  readonly project: string;
  readonly image: string;
  readonly memoryMiB: number;
  readonly maxMemoryMiB: number;

  // The impz secret behind each secret name of the config.
  readonly secrets: Readonly<Record<string, { readonly impzSecret: string }>>;
}

export interface ImpzHostContext {
  readonly options: ImpzMachineHostOptions;
  readonly client: ImpClient;

  // The retry key of each create that got no answer, by its machine's name.
  readonly retryKeys: Map<string, { readonly port: number; readonly key: string }>;

  // The commands of each machine that may still run, because no stop reached them.
  readonly unstopped: Map<string, Set<string>>;
}
