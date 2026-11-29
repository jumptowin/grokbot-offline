import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'orbe.declarative.v1';
const BACKUP = 'orbe.declarative.v1.bak';

export type DeclarativeConfig = {
  systemPromptSuffix: string;
  voiceSpeed: number;
  themeBackground: string;
  quickActions: {id: string; label: string; prompt: string}[];
};

const EMPTY: DeclarativeConfig = {
  systemPromptSuffix: '',
  voiceSpeed: 1,
  themeBackground: '',
  quickActions: [],
};

let cache: DeclarativeConfig = EMPTY;

export const getDeclarativeConfig = (): DeclarativeConfig => cache;

const hex = /^#([0-9a-fA-F]{6})$/;

export const validateConfig = (value: Partial<DeclarativeConfig>): DeclarativeConfig => {
  const next: DeclarativeConfig = {
    systemPromptSuffix: String(value.systemPromptSuffix ?? '').slice(0, 4000),
    voiceSpeed: Number(value.voiceSpeed ?? 1),
    themeBackground: String(value.themeBackground ?? ''),
    quickActions: Array.isArray(value.quickActions) ? value.quickActions.slice(0, 20) : [],
  };
  if (!Number.isFinite(next.voiceSpeed) || next.voiceSpeed < 0.5 || next.voiceSpeed > 2) {
    throw new Error('La velocidad de la voz tiene que estar entre 0.5 y 2');
  }
  if (next.themeBackground && !hex.test(next.themeBackground)) {
    throw new Error('El color del tema tiene que ser #RRGGBB');
  }
  for (const action of next.quickActions) {
    if (!action.id || !action.label || !action.prompt) {
      throw new Error('Acción rápida incompleta');
    }
  }
  return next;
};

export const hydrateDeclarative = async (): Promise<void> => {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) {
    cache = EMPTY;
    return;
  }
  cache = validateConfig(JSON.parse(raw));
};

/** GUARD: backup, validate, write, re-read. Restore the backup if the read mismatches. */
export const applyDeclarative = async (
  patch: Partial<DeclarativeConfig>,
): Promise<DeclarativeConfig> => {
  const before = cache;
  const next = validateConfig({...before, ...patch});
  await AsyncStorage.setItem(BACKUP, JSON.stringify(before));
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
  const readBack = validateConfig(JSON.parse((await AsyncStorage.getItem(KEY)) || '{}'));
  if (JSON.stringify(readBack) !== JSON.stringify(next)) {
    await AsyncStorage.setItem(KEY, JSON.stringify(before));
    cache = before;
    throw new Error('El cambio no quedó igual al leerlo. Se revirtió.');
  }
  cache = next;
  return next;
};

export const rollbackDeclarative = async (): Promise<DeclarativeConfig> => {
  const raw = await AsyncStorage.getItem(BACKUP);
  if (!raw) {
    throw new Error('No hay respaldo');
  }
  const restored = validateConfig(JSON.parse(raw));
  await AsyncStorage.setItem(KEY, JSON.stringify(restored));
  cache = restored;
  return restored;
};
