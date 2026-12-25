import { ORPCError, implement } from '@orpc/server';
import { contract, errorItems } from '@stickybeak/contract';
import type { Preview } from '@stickybeak/contract';
import type { PreviewError, PreviewResult, Previews } from '@stickybeak/previews';

// The handlers of the contract: each calls the previews module, and turns its refusal into the
// contract's typed error.
export function createPreviewsRouter(previews: Previews) {
  const api = implement(contract);

  return api.router({
    previews: {
      create: api.previews.create.handler(async (call) => {
        const result = await previews.create(call.input);

        return getPreview(result);
      }),
      get: api.previews.get.handler(async (call) => {
        const result = await previews.read(call.input.previewID);

        return getPreview(result);
      }),
      list: api.previews.list.handler(async (call) => {
        const listed = await previews.list(call.input);

        return listed;
      }),
      open: api.previews.open.handler(async (call) => {
        const result = await previews.open(call.input.previewID);

        return getPreview(result);
      }),
      wait: api.previews.wait.handler(async (call) => {
        const result = await previews.wait(call.input.previewID, call.signal);

        return getPreview(result);
      }),
      redeploy: api.previews.redeploy.handler(async (call) => {
        const result = await previews.redeploy(call.input);

        return getPreview(result);
      }),
      extend: api.previews.extend.handler(async (call) => {
        const result = await previews.extend(call.input);

        return getPreview(result);
      }),
      end: api.previews.end.handler(async (call) => {
        const result = await previews.end(call.input.previewID);

        return getPreview(result);
      }),
      logs: api.previews.logs.handler(async (call) => {
        const result = await previews.readLogs(call.input, call.signal);

        if (result.kind !== 'ok') {
          throw buildContractError(result);
        }

        return streamItems(result.lines);
      }),
      run: api.previews.run.handler(async (call) => {
        const result = await previews.run(call.input, call.signal);

        if (result.kind !== 'ok') {
          throw buildContractError(result);
        }

        return result.result;
      }),
    },
  });
}

function getPreview(result: PreviewResult): Preview {
  if (result.kind !== 'ok') {
    throw buildContractError(result);
  }

  return result.preview;
}

// The one place where a refusal becomes the contract's typed error: its kind is the error's code,
// and its other fields are the error's data.
function buildContractError(refusal: PreviewError) {
  const { kind, ...data } = refusal;

  return new ORPCError(kind, {
    message: errorItems[kind].message,
    data,
  });
}

async function* streamItems<T>(items: AsyncIterable<T>): AsyncGenerator<T, void, undefined> {
  yield* items;
}
