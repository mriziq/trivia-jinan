import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeText } from './lib/validation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mainBankPath = path.join(root, 'data/questions.json');
const importsDir = path.join(root, 'data/imports');
const API_BASE = 'https://opentdb.com';
const LICENSE = 'CC BY-SA 4.0';

const HELP = `Usage:
  node scripts/import-opentdb.mjs --list
  node scripts/import-opentdb.mjs --category 23 --cat "World History" --amount 20
  node scripts/import-opentdb.mjs --category 12,11,14,26 --cat "Pop Culture & Music" --amount 10

Options:
  --list                 List OpenTDB categories
  --category <ids>       Comma-separated OpenTDB category IDs
  --cat <name>           Category name to use in the app (default: OpenTDB category name)
  --amount <n>           Questions per category (default 20, max 500, fetched in batches of 50)
  --difficulty <level>   easy, medium, or hard
  --output <path>        Output JSON path (default: data/imports/opentdb-<timestamp>.json)

Imports are written to a staging file and are not merged into data/questions.json.
OpenTDB data is licensed under ${LICENSE}; keep attribution if you merge it.`;

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  eacute: 'é',
  egrave: 'è',
  agrave: 'à',
  ccedil: 'ç',
  ouml: 'ö',
  uuml: 'ü',
  auml: 'ä',
  ocirc: 'ô',
  ucirc: 'û',
  acirc: 'â',
  ecirc: 'ê',
  icirc: 'î',
  ntilde: 'ñ',
  oslash: 'ø',
  aring: 'å',
  aelig: 'æ',
  szlig: 'ß',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  deg: '°',
  pound: '£',
  euro: '€',
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function decodeEntities(value) {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const code =
        entity[1].toLowerCase() === 'x'
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

function clean(value) {
  let decoded;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    decoded = value;
  }
  return decodeEntities(decoded)
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseArgs(argv) {
  const args = {
    categoryIds: [],
    amount: 20,
    difficulty: '',
    output: '',
    cat: '',
    list: false,
    help: argv.length === 0,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      index += 1;
      const value = argv[index];
      if (value === undefined) throw new Error(`${arg} requires a value`);
      return value;
    };

    switch (arg) {
      case '--list':
        args.list = true;
        break;
      case '--help':
        args.help = true;
        break;
      case '--category':
        args.categoryIds.push(
          ...next().split(',').map((value) => {
            const id = Number.parseInt(value.trim(), 10);
            if (!Number.isInteger(id)) throw new Error(`Invalid category id: ${value}`);
            return id;
          }),
        );
        break;
      case '--amount':
        args.amount = Number.parseInt(next(), 10);
        break;
      case '--difficulty':
        args.difficulty = next();
        break;
      case '--output':
        args.output = next();
        break;
      case '--cat':
        args.cat = next();
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }

  return args;
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.json();
}

async function listCategories() {
  const data = await fetchJson(`${API_BASE}/api_category.php`);
  for (const category of data.trivia_categories) {
    console.log(`${String(category.id).padStart(2, ' ')}  ${category.name}`);
  }
}

async function fetchQuestions({ categoryId, amount, difficulty }) {
  const results = [];
  let remaining = amount;

  while (remaining > 0) {
    const batchSize = Math.min(50, remaining);
    const params = new URLSearchParams({
      amount: String(batchSize),
      category: String(categoryId),
      type: 'multiple',
      encode: 'url3986',
    });
    if (difficulty) params.set('difficulty', difficulty);
    const url = `${API_BASE}/api.php?${params}`;

    let attempts = 0;
    let data;
    while (true) {
      data = await fetchJson(url);
      if (data.response_code === 5 && attempts < 3) {
        attempts += 1;
        await sleep(5000);
        continue;
      }
      break;
    }

    if (data.response_code === 1) {
      console.warn(`warning: OpenTDB has fewer than ${batchSize} questions for category ${categoryId}`);
      break;
    }
    if (data.response_code !== 0) {
      throw new Error(`OpenTDB response code ${data.response_code} for ${url}`);
    }
    if (!Array.isArray(data.results) || data.results.length === 0) break;

    results.push(...data.results);
    remaining -= data.results.length;

    if (data.results.length < batchSize) break;
    if (remaining > 0) await sleep(5000);
  }

  return results;
}

function normalizeOpenTdbQuestion(item, { cat, categoryId, categoryName, index, importedAt }) {
  return {
    id: `opentdb-${categoryId}-${String(index).padStart(3, '0')}`,
    cat: cat || categoryName,
    q: clean(item.question),
    a: clean(item.correct_answer),
    d: item.incorrect_answers.map(clean),
    source: 'opentdb',
    sourceCategory: categoryName,
    sourceCategoryId: categoryId,
    difficulty: item.difficulty,
    license: LICENSE,
    importedAt,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    console.log(HELP);
    return;
  }

  if (args.list) {
    await listCategories();
    return;
  }

  if (args.categoryIds.length === 0) {
    throw new Error('--category is required (or use --list)');
  }
  if (!Number.isInteger(args.amount) || args.amount < 1 || args.amount > 500) {
    throw new Error('--amount must be an integer between 1 and 500');
  }
  if (args.difficulty && !['easy', 'medium', 'hard'].includes(args.difficulty)) {
    throw new Error('--difficulty must be easy, medium, or hard');
  }

  const categoryData = await fetchJson(`${API_BASE}/api_category.php`);
  const categoryNames = new Map(
    categoryData.trivia_categories.map((category) => [category.id, category.name]),
  );

  for (const categoryId of args.categoryIds) {
    if (!categoryNames.has(categoryId)) {
      throw new Error(`Unknown OpenTDB category id: ${categoryId}`);
    }
  }

  await sleep(5000);

  const existing = fs.existsSync(mainBankPath)
    ? JSON.parse(fs.readFileSync(mainBankPath, 'utf8'))
    : [];
  const seen = new Set(existing.map((question) => normalizeText(question.q)));
  const importedAt = new Date().toISOString();
  const imported = [];
  let skipped = 0;

  for (const [categoryIndex, categoryId] of args.categoryIds.entries()) {
    const categoryName = categoryNames.get(categoryId);
    const items = await fetchQuestions({
      categoryId,
      amount: args.amount,
      difficulty: args.difficulty,
    });

    for (const item of items) {
      if (
        !item ||
        item.type !== 'multiple' ||
        !Array.isArray(item.incorrect_answers) ||
        item.incorrect_answers.length !== 3
      ) {
        skipped += 1;
        continue;
      }

      const normalized = normalizeOpenTdbQuestion(item, {
        cat: args.cat,
        categoryId,
        categoryName,
        index: imported.length + 1,
        importedAt,
      });
      const key = normalizeText(normalized.q);
      const options = [normalized.a, ...normalized.d].map(normalizeText);

      if (
        !normalized.q ||
        !normalized.a ||
        normalized.d.some((option) => !option) ||
        new Set(options).size !== 4 ||
        seen.has(key)
      ) {
        skipped += 1;
        continue;
      }

      seen.add(key);
      imported.push(normalized);
    }

    if (categoryIndex < args.categoryIds.length - 1) {
      await sleep(5000);
    }
  }

  if (imported.length === 0) {
    console.warn(`No new questions imported (skipped ${skipped}).`);
    return;
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outputPath = args.output
    ? path.resolve(root, args.output)
    : path.join(importsDir, `opentdb-${timestamp}.json`);

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(imported, null, 2)}\n`);

  console.log(
    `Imported ${imported.length} questions (skipped ${skipped}) to ${path.relative(root, outputPath)}`,
  );
  console.log(
    `OpenTDB data is ${LICENSE}. Review and merge chosen questions into data/questions.json, then run npm run build:questions.`,
  );
}

main().catch((error) => {
  console.error(`error: ${error.message}`);
  process.exit(1);
});
