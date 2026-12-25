export class ImpzError extends Error {
  constructor(message: string) {
    super(message);

    this.name = 'ImpzError';
  }
}
