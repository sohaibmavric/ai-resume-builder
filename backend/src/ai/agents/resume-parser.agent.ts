import type { AgentSpec } from '../ports/agent-runner.js';
import { RESUME_PARSER_PROMPT } from '../prompts/resume-parser.prompt.js';
import { profileDraftSchema } from '../schemas/profile-draft.schema.js';
import { fakeParseResume } from './resume-parser.fake.js';

export const resumeParserAgent: AgentSpec<typeof profileDraftSchema> = {
  name: 'resume_parser',
  instructions: RESUME_PARSER_PROMPT,
  outputType: profileDraftSchema,
  model: 'default',
  temperature: 0,
  fake: fakeParseResume,
};
