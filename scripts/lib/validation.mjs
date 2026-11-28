const CURRENT_EVENTS_PATTERN = /^current events/i;
const STALE_DAYS = 90;

export function normalizeText(value) {
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function categoryCounts(questions) {
  const counts = {};
  for (const question of questions) {
    counts[question.cat] = (counts[question.cat] ?? 0) + 1;
  }
  return counts;
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateQuestions(questions, { now = new Date() } = {}) {
  const errors = [];
  const warnings = [];

  if (!Array.isArray(questions)) {
    return { errors: ['questions must be an array'], warnings, counts: {} };
  }

  if (questions.length === 0) {
    errors.push('questions array is empty');
  }

  const seenIds = new Map();
  const seenQuestions = new Map();
  const currentEventDates = [];

  questions.forEach((question, index) => {
    const label = question?.id ? question.id : `#${index + 1}`;

    if (!question || typeof question !== 'object' || Array.isArray(question)) {
      errors.push(`${label}: question must be an object`);
      return;
    }

    if (typeof question.id !== 'string' || !question.id.trim()) {
      errors.push(`${label}: id must be a non-empty string`);
    } else if (seenIds.has(question.id)) {
      errors.push(`${label}: duplicate id (also ${seenIds.get(question.id)})`);
    } else {
      seenIds.set(question.id, label);
    }

    if (typeof question.cat !== 'string' || !question.cat.trim()) {
      errors.push(`${label}: cat must be a non-empty string`);
    }

    if (typeof question.q !== 'string' || !question.q.trim()) {
      errors.push(`${label}: q must be a non-empty string`);
    } else {
      const normalized = normalizeText(question.q);
      if (seenQuestions.has(normalized)) {
        errors.push(`${label}: duplicate question text (also ${seenQuestions.get(normalized)})`);
      } else {
        seenQuestions.set(normalized, label);
      }
    }

    if (typeof question.a !== 'string' || !question.a.trim()) {
      errors.push(`${label}: a must be a non-empty string`);
    }

    if (!Array.isArray(question.d) || question.d.length !== 3) {
      errors.push(`${label}: d must be an array of exactly 3 distractors`);
    } else {
      question.d.forEach((option, optionIndex) => {
        if (typeof option !== 'string' || !option.trim()) {
          errors.push(`${label}: d[${optionIndex}] must be a non-empty string`);
        }
      });

      if (typeof question.a === 'string' && question.d.every((option) => typeof option === 'string')) {
        const options = [question.a, ...question.d].map(normalizeText);
        if (new Set(options).size !== options.length) {
          errors.push(`${label}: answer and distractors must be unique`);
        }

        const correctLength = question.a.trim().length;
        const longestDistractor = Math.max(...question.d.map((option) => option.trim().length));
        if (correctLength > 20 && correctLength > longestDistractor * 2) {
          warnings.push(
            `${label}: correct answer is much longer than every distractor (${correctLength} vs ${longestDistractor} chars)`,
          );
        }
      }
    }

    if (typeof question.cat === 'string' && CURRENT_EVENTS_PATTERN.test(question.cat)) {
      if (typeof question.verifiedAt !== 'string') {
        errors.push(`${label}: current-events question requires verifiedAt (YYYY-MM-DD)`);
      } else if (!isValidDate(question.verifiedAt)) {
        errors.push(`${label}: verifiedAt must be a valid YYYY-MM-DD date`);
      } else {
        const verified = new Date(`${question.verifiedAt}T00:00:00Z`);
        if (verified > now) {
          warnings.push(`${label}: verifiedAt is in the future (${question.verifiedAt})`);
        }
        currentEventDates.push(verified);
      }
    }

    if (question.source !== undefined && (typeof question.source !== 'string' || !question.source.trim())) {
      errors.push(`${label}: source must be a non-empty string when present`);
    }
  });

  const counts = categoryCounts(questions);

  for (const [category, count] of Object.entries(counts)) {
    if (count < 5) {
      warnings.push(`category "${category}" has only ${count} questions; a 5-question round will be short`);
    }
  }

  if (currentEventDates.length > 0) {
    const oldest = new Date(Math.min(...currentEventDates));
    const ageDays = Math.floor((now - oldest) / 86400000);
    if (ageDays > STALE_DAYS) {
      warnings.push(
        `current-events questions are at least ${ageDays} days old (oldest ${oldest.toISOString().slice(0, 10)}); refresh them`,
      );
    }
  }

  return { errors, warnings, counts };
}
