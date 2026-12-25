// A Docker command that failed. Its message holds no environment, so no secret.
export class DockerError extends Error {
  readonly stderr: string;

  constructor(message: string, stderr = '') {
    super(message);

    this.name = 'DockerError';
    this.stderr = stderr;
  }
}
