import {NativeModules} from 'react-native';

type OrbeExtrasNative = {
  speak: (text: string, speed: number) => Promise<number>;
  openPdf: (path: string) => Promise<boolean>;
};

const native = NativeModules.OrbeExtras as OrbeExtrasNative | undefined;

/** Piper es_MX voice bundled in the APK (sherpa-onnx). */
export const speakWithPiper = (text: string, speed = 1): Promise<number> => {
  if (!native?.speak) {
    return Promise.reject(new Error('Piper no está en este build'));
  }
  return native.speak(text, speed);
};

/** Opens a PDF already on disk. Web PDFs are not saved unless the caller passes a path. */
export const openPdf = (path: string): Promise<boolean> => {
  if (!native?.openPdf) {
    return Promise.reject(new Error('El visor PDF no está en este build'));
  }
  return native.openPdf(path);
};

type OrbeVoiceNative = {
  stop: () => Promise<boolean>;
  startListening: (language: string) => Promise<string>;
  stopListening: () => Promise<boolean>;
};
const voiceNative = NativeModules.OrbeExtras as OrbeVoiceNative | undefined;

export const stopPiper = (): Promise<boolean> =>
  voiceNative?.stop ? voiceNative.stop() : Promise.resolve(false);

/** Android SpeechRecognizer with EXTRA_PREFER_OFFLINE. Resolves '' on silence. */
export const listenOnce = (language = 'es-AR'): Promise<string> => {
  if (!voiceNative?.startListening) {
    return Promise.reject(new Error('El micrófono no está en este build'));
  }
  return voiceNative.startListening(language);
};

export const stopListening = (): Promise<boolean> =>
  voiceNative?.stopListening
    ? voiceNative.stopListening()
    : Promise.resolve(false);
