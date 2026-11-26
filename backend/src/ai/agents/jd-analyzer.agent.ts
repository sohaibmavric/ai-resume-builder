import type { AgentSpec } from '../ports/agent-runner.js';
import { JD_ANALYZER_PROMPT } from '../prompts/jd-analyzer.prompt.js';
import { jdAnalysisSchema } from '../schemas/jd-analysis.schema.js';
import { fakeAnalyzeJd } from './jd-analyzer.fake.js';

export const jdAnalyzerAgent: AgentSpec<typeof jdAnalysisSchema> = {
  name: 'jd_analyzer',
  instructions: JD_ANALYZER_PROMPT,
  outputType: jdAnalysisSchema,
  model: 'fast',
  temperature: 0,
  fake: fakeAnalyzeJd,
};

export function jdAgentInput(jd: {
  title: string | null;
  company: string | null;
  rawText: string;
}): string {
  return [
    jd.title ? `Title: ${jd.title}` : null,
    jd.company ? `Company: ${jd.company}` : null,
    '',
    jd.rawText,
  ]
    .filter((l) => l !== null)
    .join('\n');
}
