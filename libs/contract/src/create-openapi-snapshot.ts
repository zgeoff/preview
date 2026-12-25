import { OpenAPIGenerator } from '@orpc/openapi';
import { ZodToJsonSchemaConverter } from '@orpc/zod';
import { errorStatuses } from './constants.ts';
import { contract } from './contract.ts';

// The contract as an OpenAPI document, which the committed snapshot holds.
export async function createOpenAPISnapshot(): Promise<string> {
  const generator = new OpenAPIGenerator({ converters: [new ZodToJsonSchemaConverter()] });

  const document = await generator.generate(contract, {
    base: { info: { title: 'stickybeak', version: '1' } },
    errorStatuses,
  });

  return `${JSON.stringify(document, null, 2)}\n`;
}
