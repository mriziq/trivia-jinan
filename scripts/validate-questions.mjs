import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateQuestions } from './lib/validation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jsonPath = path.join(root, 'data/questions.json');
const jsPath = path.join(root, 'questions.js');
const strict = process.argv.includes('--strict');

const questions = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const { errors, warnings, counts } = validateQuestions(questions);

for (const warning of warnings) {
  console.warn(`warning: ${warning}`);
}

for (const error of errors) {
  console.error(`error: ${error}`);
}

if (!fs.existsSync(jsPath)) {
  console.error('error: questions.js is missing; run npm run build:questions');
  process.exitCode = 1;
} else {
  const expected = `const questions = ${JSON.stringify(questions, null, 2)};\n`;
  const actual = fs.readFileSync(jsPath, 'utf8');
  if (actual !== expected) {
    console.error('error: questions.js is out of date; run npm run build:questions');
    process.exitCode = 1;
  }
}

console.table(counts);
console.log(`${questions.length} questions across ${Object.keys(counts).length} categories`);

if (errors.length > 0 || (strict && warnings.length > 0)) {
  process.exitCode = 1;
}
