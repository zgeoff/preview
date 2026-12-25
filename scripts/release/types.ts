export interface Migration {
  readonly version: number;
  readonly name: string;
}

export interface PublishedImage {
  readonly digest: string;

  // The commit that the image's label names, or null when it names none.
  readonly revision: string | null;
}

export interface ImageRegistry {
  // Null when the registry has no such tag.
  readonly readImage: (ref: string) => Promise<PublishedImage | null>;
  readonly writeImage: (image: ImageBuild) => Promise<void>;
}

export interface ImageBuild {
  readonly ref: string;
  readonly dockerfile: string;
  readonly context: string;

  // The commit that the image is built from, which its label names.
  readonly revision: string;
}

export interface ReleaseStore {
  // The names of the files the tag's release holds whole.
  readonly readAssetNames: (tag: string) => Promise<readonly string[]>;
  readonly writeAsset: (tag: string, path: string) => Promise<void>;
}
