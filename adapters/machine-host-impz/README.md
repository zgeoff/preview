**machine-host-impz** runs each preview's machine as an imp in one project of an
[impz](https://github.com/zgeoff/impz) host.

```ts
const machines = createImpzMachineHost({
  url: 'https://impz.example.com',
  token,
  project: 'previews',
  image: 'stickybeak-machine',
  memoryMiB: 1024,
  maxMemoryMiB: 2048,
  secrets: { mail: { impzSecret: 'preview-mail' } },
  fetch,
  openSocket: (url) => new WebSocket(url),
  clock: systemClock,
  createID: () => crypto.randomUUID(),
});
```

Read [Machines](../../docs/design/previews/machines.md) for what a machine host does.
