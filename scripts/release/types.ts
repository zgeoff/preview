export interface Migration {
  readonly version: number;
  readonly name: string;
}

export interface ImageRegistry {
  // Null when the registry has no such tag.
  readonly readDigest: (ref: string) => Promise<string | null>;
  readonly writeImage: (image: ImageBuild) => Promise<void>;
}

export interface ImageBuild {
  readonly ref: string;
  readonly dockerfile: string;
  readonly context: string;
}

export interface ReleaseStore {
  // The names of the files the tag's release holds whole.
  readonly readAssetNames: (tag: string) => Promise<readonly string[]>;
  readonly writeAsset: (tag: string, path: string) => Promise<void>;
}
