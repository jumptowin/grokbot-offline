import type {DeclarativeConfig} from './declarative';

export type Proposal =
  | {
      tier: 1;
      summary: string;
      diff: string;
      patch: Partial<DeclarativeConfig>;
    }
  | {
      tier: 2;
      summary: string;
      diff: string;
      kind: 'dispatch' | 'commit';
      requestText: string;
      files?: {path: string; content: string}[];
    };

const diffOf = (patch: Partial<DeclarativeConfig>) =>
  Object.entries(patch)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join('\n');

/** On-device proposal. The loaded LLM can replace this JSON later; this path always validates. */
export const proposeUpdate = (text: string): Proposal => {
  const trimmed = text.trim();
  if (/voz.*(r[aá]pida|faster)|m[aá]s r[aá]pida/i.test(trimmed)) {
    const patch = {voiceSpeed: 1.3};
    return {tier: 1, summary: 'Subir la velocidad de Piper a 1.3', diff: diffOf(patch), patch};
  }
  if (/voz.*(lenta|lento|slower)/i.test(trimmed)) {
    const patch = {voiceSpeed: 0.8};
    return {tier: 1, summary: 'Bajar la velocidad de Piper a 0.8', diff: diffOf(patch), patch};
  }
  const color = trimmed.match(/#([0-9a-fA-F]{6})/);
  if (/tema|fondo|color/i.test(trimmed) && color) {
    const patch = {themeBackground: `#${color[1]}`};
    return {tier: 1, summary: `Fondo ${patch.themeBackground}`, diff: diffOf(patch), patch};
  }
  const prompt = trimmed.match(/prompt\s*:\s*([\s\S]+)/i);
  if (prompt) {
    const patch = {systemPromptSuffix: prompt[1].trim()};
    return {
      tier: 1,
      summary: 'Agregar un sufijo al system prompt',
      diff: diffOf(patch),
      patch,
    };
  }
  const file = trimmed.match(/^archivo\s+(\S+)\s+([\s\S]+)/i);
  if (file) {
    return {
      tier: 2,
      kind: 'commit',
      summary: `Commit de ${file[1]} en una rama nueva`,
      diff: `--- a/${file[1]}\n+++ b/${file[1]}\n${file[2].trim()}`,
      requestText: trimmed,
      files: [{path: file[1], content: file[2].trim()}],
    };
  }
  return {
    tier: 2,
    kind: 'dispatch',
    summary: 'Crear un issue y disparar self-update.yml',
    diff: trimmed,
    requestText: trimmed,
  };
};
