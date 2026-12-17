/**
 * The display names of model provider ids (Round 20 review CX-10): the backend returns
 * lowercase codes (`openai`, `openai_compatible`), which `humanizeToken` alone renders as
 * "Openai" or "Openai compatible". Every surface that names a provider (Models, the model
 * catalogue, Health) reads it through `providerLabel`, so a provider is named the same way
 * everywhere. A small module of its own, so Health takes the names without the Models chunk.
 * The backend's support summary keeps the same table (`engine/health_assess.py`).
 */
import { humanizeToken } from '@/lib/format';

export const PROVIDER_LABELS: Readonly<Record<string, string>> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  azure: 'Azure OpenAI',
  azure_openai: 'Azure OpenAI',
  bedrock: 'AWS Bedrock',
  aws_bedrock: 'AWS Bedrock',
  vertex: 'Google Vertex',
  vertex_ai: 'Google Vertex',
  google: 'Google',
  openai_compatible: 'OpenAI-compatible',
  ollama: 'Ollama',
  cohere: 'Cohere',
  mistral: 'Mistral',
  mock: 'Mock',
};

/** A consistent, correctly cased display label for a provider id (fallback: humanized). */
export function providerLabel(id?: string | null): string {
  if (!id) return humanizeToken(id);
  return PROVIDER_LABELS[id.toLowerCase()] ?? humanizeToken(id);
}
