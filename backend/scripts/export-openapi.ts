/** Writes the OpenAPI document to docs/openapi.json (run with: npm run openapi). */
import { writeFileSync } from 'fs';
import { resolve } from 'path';
import { openApiDocument } from '../src/openapi';

const target = resolve(__dirname, '../../docs/openapi.json');
writeFileSync(target, `${JSON.stringify(openApiDocument, null, 2)}\n`, 'utf8');
console.log(`OpenAPI document written to ${target}`);
