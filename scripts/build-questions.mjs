import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateQuestions } from './lib/validation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jsonPath = path.join(root, 'data/questions.json');
const outputPath = path.join(root, 'questions.js');

const questions = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const { errors, warnings, counts } = validateQuestions(questions);

for (const warning of warnings) {
  console.warn(`warning: ${warning}`);
}

if (errors.length > 0) {
  for (const error of errors) {
    console.error(`error: ${error}`);
  }
  process.exit(1);
}

const output = `const questions = ${JSON.stringify(questions, null, 2)};\n`;
fs.writeFileSync(outputPath, output);

console.log(`Wrote ${questions.length} questions to ${path.relative(root, outputPath)}`);
console.table(counts);
