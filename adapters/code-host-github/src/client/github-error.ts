// A request to GitHub that failed. Its message names the request and the status, and never a
// token or a response body.
export class GitHubError extends Error {
  override readonly name = 'GitHubError';

  // Null when GitHub gave no answer.
  readonly status: number | null;

  constructor(message: string, status: number | null) {
    super(message);

    this.status = status;
  }
}
