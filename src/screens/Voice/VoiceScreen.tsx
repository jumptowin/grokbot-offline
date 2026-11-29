import React, {useEffect, useState} from 'react';
import {NativeEventEmitter, NativeModules, PermissionsAndroid, Pressable, StyleSheet, Text, View} from 'react-native';

import {speakWithPiper} from '../../services/orbe/extras';

const voice = NativeModules.OrbeExtras as {
  startVoice: () => Promise<boolean>;
  stopVoice: () => Promise<string>;
};

export const VoiceScreen = () => {
  const [partial, setPartial] = useState('');
  const [vad, setVad] = useState('en silencio');
  const [wake, setWake] = useState('sin palabra clave');
  const [status, setStatus] = useState(
    'STT en español (zipformer), VAD Silero y palabras clave del modelo GigaSpeech.',
  );

  useEffect(() => {
    const events = new NativeEventEmitter(NativeModules.OrbeExtras);
    const partialSub = events.addListener('OrbePartial', (text: string) => setPartial(text));
    const vadSub = events.addListener('OrbeVad', (flag: string) =>
      setVad(flag === '1' ? 'hablando' : 'en silencio'),
    );
    const wakeSub = events.addListener('OrbeWake', (keyword: string) => setWake(keyword));
    return () => {
      partialSub.remove();
      vadSub.remove();
      wakeSub.remove();
    };
  }, []);

  return (
    <View style={styles.root}>
      <Text style={styles.title}>Voz</Text>
      <Text style={styles.body}>{status}</Text>
      <Text style={styles.body}>VAD: {vad}</Text>
      <Text style={styles.body}>Palabra clave: {wake}</Text>
      <Text style={styles.partial}>{partial || '…'}</Text>
      <Pressable
        style={styles.button}
        onPress={async () => {
          const granted = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
          );
          if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
            setStatus('Sin permiso de micrófono.');
            return;
          }
          try {
            await voice.startVoice();
            setStatus('Escuchando.');
          } catch (error) {
            setStatus(error instanceof Error ? error.message : String(error));
          }
        }}>
        <Text style={styles.buttonText}>Escuchar</Text>
      </Pressable>
      <Pressable
        style={styles.button}
        onPress={async () => {
          const text = await voice.stopVoice();
          setPartial(text);
          setStatus('Detenido.');
        }}>
        <Text style={styles.buttonText}>Colgar</Text>
      </Pressable>
      <Pressable
        style={styles.button}
        onPress={() =>
          speakWithPiper(partial || 'Hola, soy la voz en español.').catch(error =>
            setStatus(String(error)),
          )
        }>
        <Text style={styles.buttonText}>Hablar con Piper</Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#000', padding: 16, gap: 10},
  title: {color: '#fff', fontSize: 18, fontWeight: '600'},
  body: {color: '#ddd'},
  partial: {color: '#fff', fontSize: 22, minHeight: 64},
  button: {backgroundColor: '#1c1c1c', borderRadius: 12, padding: 14},
  buttonText: {color: '#fff'},
});
