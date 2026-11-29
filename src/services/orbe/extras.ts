import {NativeModules} from 'react-native';
import {getDeclarativeConfig} from '../updateChat/declarative';

type OrbeExtrasNative = {
  speak: (text: string, speed: number) => Promise<number>;
  openPdf: (path: string) => Promise<boolean>;
  ensureModel: () => Promise<string>;
};

const native = NativeModules.OrbeExtras as OrbeExtrasNative | undefined;

/** Piper es_MX voice bundled in the APK (sherpa-onnx). */
export const speakWithPiper = (text: string, speed = 1): Promise<number> => {
  if (!native?.speak) {
    return Promise.reject(new Error('Piper no está en este build'));
  }
  return native.speak(text, speed * getDeclarativeConfig().voiceSpeed);
};

/** First launch copies the bundled Qwen2.5-3B GGUF into app storage. */
export const prepareBundledModel = (): Promise<string | null> => {
  if (!native?.ensureModel) {
    return Promise.resolve(null);
  }
  return native.ensureModel();
};

/** Opens a PDF already on disk. Web PDFs are not saved unless the caller passes a path. */
export const openPdf = (path: string): Promise<boolean> => {
  if (!native?.openPdf) {
    return Promise.reject(new Error('El visor PDF no está en este build'));
  }
  return native.openPdf(path);
};
