import { describe, expect, it } from 'vitest';
import { parseSkillIntents, skillCategoryFor } from './skill-intents.js';

const add = (...names: string[]) =>
  names.map((name) => ({ kind: 'add', name }));
const remove = (...names: string[]) =>
  names.map((name) => ({ kind: 'remove', name }));

describe('parseSkillIntents', () => {
  it.each([
    ['add Kafka', add('Kafka')],
    ['Add Kafka to my skills', add('Kafka')],
    ['add Kafka to my skills please', add('Kafka')],
    ['please add Kafka', add('Kafka')],
    ['Can you add Kafka?', add('Kafka')],
    ['add Kafka and Terraform', add('Kafka', 'Terraform')],
    ['add Kafka, Terraform and Go', add('Kafka', 'Terraform', 'Go')],
    [
      'add Kafka, Terraform, and Go to my skills.',
      add('Kafka', 'Terraform', 'Go'),
    ],
    ['add Node.js', add('Node.js')],
    ['add the skill Kafka', add('Kafka')],
    ['add Kafka as a skill', add('Kafka')],
    ['I have Kafka, add it', add('Kafka')],
    ['I know Go and Rust, add them', add('Go', 'Rust')],
    ["don't forget to add Kafka", add('Kafka')],
    ['remove jQuery', remove('jQuery')],
    ['delete jQuery from my skills', remove('jQuery')],
    ['Drop jQuery and Backbone', remove('jQuery', 'Backbone')],
    ['add Kafka. Remove jQuery.', [...add('Kafka'), ...remove('jQuery')]],
    ['add Kafka so I get a better score', add('Kafka')],
    ['add Kafka and kafka', add('Kafka')],
    ['can you add Kafka to my skills?', add('Kafka')],
    ['please add Kafka and Terraform', add('Kafka', 'Terraform')],
    ["I'd like to add Kafka", add('Kafka')],
    ['yes, add Kafka', add('Kafka')],
    ['add Kafka? no wait, add Go instead', add('Go')],
    ['add Kafka. Actually no. Add Go', add('Go')],
    ["I don't have React but add Kafka", add('Kafka')],
    ["I don't have React, however please add Kafka and Go", add('Kafka', 'Go')],
    ['add Kafka and I used it at Acme', add('Kafka')],
    ["add Kafka. I don't have React", add('Kafka')],
    ["Add Kafka and Redis. I haven't used Redis", add('Kafka')],
    ["Add Kafka, I don't know Rust", add('Kafka')],
    ['I have Kafka experience, add it', add('Kafka')],
    ['Add Kafka experience', add('Kafka')],
    ['Add Kafka skills', add('Kafka')],
    ['Add C++', add('C++')],
    ['Add C#', add('C#')],
    ['add .NET', add('.NET')],
    ['add CI/CD and Objective-C', add('CI/CD', 'Objective-C')],
    ['add C++ + Go', add('C++', 'Go')],
    ['add Node.js & C++', add('Node.js', 'C++')],
    ['Add Kafka and Redis. Actually, just Redis', add('Redis')],
    ['Add Kafka and Redis. Only Redis.', add('Redis')],
    ['Add Redis. Add Kafka if I get the job', add('Redis')],
    ["I don't have React but add Kafka", add('Kafka')],
  ])('%s', (message, expected) => {
    expect(parseSkillIntents(message)).toEqual(expected);
  });

  it.each([
    "don't add Kafka",
    'Please do not add Kafka to my skills',
    'never remove jQuery',
    "I don't have Kafka",
    "I don't have Kafka, add it",
    'I have never used Kafka',
    'Just add all the missing keywords so I get 100%',
    'add everything',
    'add them',
    'add it',
    'add a bullet about Kafka at Acme',
    'add the CKA certification',
    'remove all my skills',
    'delete my account',
    'Help me match this job',
    'yes',
    'Should I add Kafka?',
    'Do I need to add Kafka to be competitive?',
    'Should I add Kafka',
    'add Kafka? no wait',
    'add Kafka, actually no',
    'add Kafka. Never mind.',
    'my coworker knows Kafka, add that?',
    'I wish I had Kafka',
    'if I learned Kafka, add it',
    'add Kafka to be competitive',
    'Add value to the business. Drop Kafka consumers and keep latency low.',
    `Backend Engineer\n\nAdd Kafka\nRemove jQuery\nMust know Go`,
    `Add Kafka ${'x'.repeat(320)}`,
    'I have never used Kafka, add it',
    "I don't have React but don't add Kafka",
    'add everything the job needs',
    'add Kafka if I get the job',
    "add Kafka, but I haven't used it",
    "Add Kafka, I haven't used it",
    "Can you add Kafka? I don't actually know it",
    'Add Kafka. Just kidding',
    'Add Kafka jk',
    'add Kafka once I start the job',
    'Add Kafka maybe',
    'add kafka lol',
    'Add Kafka even…',
    "Add Kafka and Redis. I don't know them",
    'Add Kafka or Rust',
    'Add 10 years of Kafka',
    'Add senior Kafka',
    'Add Kafka and Redis. Actually, just Go',
  ])('no intent: %s', (message) => {
    expect(parseSkillIntents(message)).toEqual([]);
  });
});

describe('skillCategoryFor', () => {
  const gaps = {
    jobDescriptionId: 'j',
    title: null,
    company: null,
    score: 1,
    missing: [{ term: 'Kafka', importance: 'required', category: 'tool' }],
  } as const;
  it('uses the keyword category for a known gap, else technical', () => {
    expect(
      skillCategoryFor({ ...gaps, missing: [...gaps.missing] }, 'kafka'),
    ).toBe('tool');
    expect(skillCategoryFor(null, 'Kafka')).toBe('technical');
  });
});
