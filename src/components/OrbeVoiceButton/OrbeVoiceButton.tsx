import React, {useCallback, useContext, useEffect, useRef, useState} from 'react';
import {
  Alert,
  PermissionsAndroid,
  Platform,
  Pressable,
  StyleSheet,
} from 'react-native';

import {observer} from 'mobx-react';

import {useTheme} from '../../hooks';
import {chatSessionStore} from '../../store';
import {UserContext} from '../../utils';
import {MessageType} from '../../utils/types';
import {VoiceWaveformIcon, StopIcon} from '../../assets/icons';
import {
  listenOnce,
  speakWithPiper,
  stopListening,
  stopPiper,
} from '../../services/orbe/extras';

type Phase = 'idle' | 'listening' | 'waiting' | 'speaking';

interface Props {
  isStreaming: boolean;
  onSend: (message: MessageType.PartialText) => void;
}

const ensureMic = async (): Promise<boolean> => {
  if (Platform.OS !== 'android') {
    return true;
  }
  const perm = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  if (await PermissionsAndroid.check(perm)) {
    return true;
  }
  return (
    (await PermissionsAndroid.request(perm)) ===
    PermissionsAndroid.RESULTS.GRANTED
  );
};

/**
 * Orbe offline voice: tap = listen (Android on-device recognizer), the text is
 * sent as a normal message, and the reply is read aloud with Piper es_MX.
 * Tap again at any point = stop listening / stop speaking.
 */
export const OrbeVoiceButton: React.FC<Props> = observer(
  ({isStreaming, onSend}) => {
    const theme = useTheme();
    const user = useContext(UserContext);
    const [phase, setPhase] = useState<Phase>('idle');
    const sawStreaming = useRef(false);

    // Waiting for the reply: speak it once streaming finishes.
    useEffect(() => {
      if (phase !== 'waiting') {
        return;
      }
      if (isStreaming) {
        sawStreaming.current = true;
        return;
      }
      if (!sawStreaming.current) {
        return;
      }
      sawStreaming.current = false;
      const reply = chatSessionStore.currentSessionMessages.find(
        m => m.type === 'text' && m.author?.id !== user?.id,
      ) as MessageType.Text | undefined;
      const text = (reply?.text ?? '')
        .replace(/<think>[\s\S]*?<\/think>/g, '')
        .replace(/[*#_`>]/g, '')
        .trim();
      if (!text) {
        setPhase('idle');
        return;
      }
      setPhase('speaking');
      speakWithPiper(text)
        .catch(e => Alert.alert('Voz', String(e?.message ?? e)))
        .finally(() => setPhase(p => (p === 'speaking' ? 'idle' : p)));
    }, [isStreaming, phase, user]);

    const onPress = useCallback(async () => {
      if (phase === 'listening') {
        stopListening();
        setPhase('idle');
        return;
      }
      if (phase === 'speaking' || phase === 'waiting') {
        stopPiper();
        setPhase('idle');
        return;
      }
      if (!(await ensureMic())) {
        Alert.alert('Micrófono', 'Orbe necesita el micrófono para escucharte.');
        return;
      }
      setPhase('listening');
      try {
        const heard = (await listenOnce('es-AR')).trim();
        if (!heard) {
          setPhase('idle');
          return;
        }
        sawStreaming.current = false;
        setPhase('waiting');
        onSend({text: heard, type: 'text'});
      } catch (e: any) {
        setPhase('idle');
        Alert.alert('Voz', String(e?.message ?? e));
      }
    }, [phase, onSend]);

    const active = phase !== 'idle';
    const color = active ? theme.colors.primary : theme.colors.onSurfaceVariant;
    return (
      <Pressable
        style={[
          styles.button,
          active && {backgroundColor: theme.colors.primaryContainer},
        ]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={active ? 'Detener voz' : 'Hablar con Orbe'}
        testID="orbe-voice-button">
        {phase === 'speaking' || phase === 'waiting' ? (
          <StopIcon width={18} height={18} color={color} />
        ) : (
          <VoiceWaveformIcon width={18} height={18} color={color} />
        )}
      </Pressable>
    );
  },
);

const styles = StyleSheet.create({
  button: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 4,
  },
});
