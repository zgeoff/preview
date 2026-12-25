// What a `docker` command prints. A command that fails throws.
export async function readDocker(args: readonly string[]): Promise<string> {
  const child = Bun.spawn(['docker', ...args], { stdout: 'pipe', stderr: 'inherit' });

  const [output, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);

  if (code !== 0) {
    throw new Error(`docker ${args.join(' ')} exited ${code}`);
  }

  return output;
}
