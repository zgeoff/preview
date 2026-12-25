import { onTestFinished } from 'bun:test';
import { removeDeployment } from './remove-deployment.ts';

// A deployment name that no other run has, whose containers and volumes go after the test, also
// when it fails. Call it inside a test.
export function createDeploymentName(): string {
  const deployment = `test-${crypto.randomUUID().slice(0, 8)}`;

  onTestFinished(() => removeDeployment(deployment), 60_000);

  return deployment;
}
